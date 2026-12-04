#!/usr/bin/env python3
"""DCM Daily updater.

Pulls podcasts, news, new-issue headlines, watchlist themes and free market
data, then writes data/latest.json for the web app. Standard library only, so
GitHub Actions needs no installs. Every source is optional: if one fails, the
last good copy from the previous run is kept and the failure is logged.
"""
import csv
import datetime as dt
import email.utils
import html
import io
import json
import os
import pathlib
import re
import sys
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "data" / "latest.json"
UA = "Mozilla/5.0 (compatible; DCM-Daily feed reader/1.0)"
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/131.0 Safari/537.36")
NOW = dt.datetime.now(dt.timezone.utc)
health = []


# ---------- helpers ----------

def fetch(url, timeout=25, tries=3, ua=None):
    last = None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={
                "User-Agent": ua or UA,
                "Accept": "application/rss+xml, application/xml, text/xml, application/json, text/csv, */*",
            })
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:  # noqa: BLE001
            last = e
            time.sleep(1.5 * (attempt + 1))
    raise last


def log(kind, name, ok, detail=""):
    health.append({"kind": kind, "name": name, "ok": ok, "detail": str(detail)[:200]})
    print(f"[{'ok' if ok else 'FAIL'}] {kind}: {name} {detail}", file=sys.stderr)


def local(tag):
    return tag.rsplit("}", 1)[-1] if "}" in tag else tag


def child(el, name):
    for c in el:
        if local(c.tag) == name:
            return c
    return None


def children(el, name):
    return [c for c in el if local(c.tag) == name]


def text(el, name):
    c = child(el, name)
    return (c.text or "").strip() if c is not None and c.text else ""


def clean(s, limit=None):
    s = re.sub(r"<[^>]+>", " ", s or "")
    s = html.unescape(s)
    s = re.sub(r"\s+", " ", s).strip()
    if limit and len(s) > limit:
        s = s[:limit].rsplit(" ", 1)[0] + "…"
    return s


AD_PATTERNS = [
    r"See omnystudio\.com/listener[^.]*\.?", r"Learn more about your ad choices[^.]*\.?(\s*Visit \S+)?",
    r"Hosted on Acast\.[^.]*\.?", r"See acast\.com/privacy[^.]*\.?", r"Privacy Policy[^.]*\.?",
    r"Subscribe to [^.]*\.", r"Send us (fan mail|a text)\s*[◆•]?", r"Follow us on [^.]*\.", r"\S+@\S+\.\S+",
]


def strip_ads(s, limit=900):
    for pat in AD_PATTERNS:
        s = re.sub(pat, "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > limit:
        s = s[:limit].rsplit(" ", 1)[0] + "…"
    return s


def parse_date(s):
    if not s:
        return None
    s = s.strip()
    try:
        d = email.utils.parsedate_to_datetime(s)
    except (TypeError, ValueError, IndexError):
        d = None
    if d is None:
        try:
            d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
        except ValueError:
            return None
    if d.tzinfo is None:
        d = d.replace(tzinfo=dt.timezone.utc)
    return d.astimezone(dt.timezone.utc)


def iso(d):
    return d.strftime("%Y-%m-%dT%H:%M:%SZ") if d else None


def duration_secs(s):
    if not s:
        return None
    s = s.strip()
    if s.isdigit():
        return int(s)
    parts = s.split(":")
    try:
        nums = [int(float(p)) for p in parts]
    except ValueError:
        return None
    secs = 0
    for n in nums:
        secs = secs * 60 + n
    return secs


def parse_feed(raw):
    """Return (channel_info, items) for RSS 2.0 or Atom."""
    root = ET.fromstring(raw)
    items, info = [], {}
    if local(root.tag) == "feed":  # Atom
        info["title"] = text(root, "title")
        for e in children(root, "entry"):
            link = ""
            for l in children(e, "link"):
                if l.get("rel", "alternate") == "alternate":
                    link = l.get("href", "")
            items.append({
                "title": clean(text(e, "title")),
                "link": link,
                "date": parse_date(text(e, "updated") or text(e, "published")),
                "summary": clean(text(e, "summary") or text(e, "content"), 260),
            })
        return info, items

    channel = child(root, "channel")
    if channel is None:
        return info, items
    info["title"] = text(channel, "title")
    img = child(channel, "image")
    for c in channel:
        if local(c.tag) == "image" and c.get("href"):
            info["image"] = c.get("href")
    if "image" not in info and img is not None:
        info["image"] = text(img, "url")
    for it in children(channel, "item"):
        enc = child(it, "enclosure")
        src = child(it, "source")
        ep_img = None
        for c in it:
            if local(c.tag) == "image" and c.get("href"):
                ep_img = c.get("href")
        items.append({
            "title": clean(text(it, "title")),
            "link": text(it, "link"),
            "date": parse_date(text(it, "pubDate") or text(it, "date")),
            "summary": clean(text(it, "description") or text(it, "summary"), 260),
            "notes": strip_ads(clean(text(it, "encoded") or text(it, "description") or text(it, "summary"))),
            "audio": enc.get("url") if enc is not None and "audio" in (enc.get("type") or "audio") else None,
            "duration": duration_secs(text(it, "duration")),
            "image": ep_img,
            "publisher": (src.text or "").strip() if src is not None and src.text else None,
        })
    return info, items


def gnews_url(q, days=3):
    query = f"{q} when:{days}d"
    return "https://news.google.com/rss/search?" + urllib.parse.urlencode(
        {"q": query, "hl": "en-GB", "gl": "GB", "ceid": "GB:en"})


def norm_title(t):
    return re.sub(r"[^a-z0-9 ]", "", t.lower())[:80]


def news_from_source(src, days=3):
    if src["type"] == "gnews":
        url, name = gnews_url(src["q"], days), "Google News: " + src["q"]
    else:
        url, name = src["url"], src.get("name", src["url"])
    raw = fetch(url)
    _, items = parse_feed(raw)
    out = []
    for it in items:
        title, publisher = it["title"], it.get("publisher")
        if src["type"] == "gnews":
            # Google News titles end with " - Publisher"
            if publisher and title.endswith(" - " + publisher):
                title = title[: -(len(publisher) + 3)]
            summary = ""  # Google News summaries just repeat the title
        else:
            publisher = publisher or src.get("name")
            summary = it["summary"]
        if not title:
            continue
        out.append({"title": title, "link": it["link"], "date": it["date"],
                    "publisher": publisher or "", "summary": summary})
    return name, out


def gather(sources, limit, max_age_days=4):
    seen, pool = set(), []
    for src in sources:
        try:
            name, items = news_from_source(src)
            log("news", name, True, f"{len(items)} items")
        except Exception as e:  # noqa: BLE001
            log("news", src.get("name") or src.get("q") or src.get("url"), False, e)
            continue
        for it in items:
            key = norm_title(it["title"])
            if key in seen:
                continue
            seen.add(key)
            pool.append(it)
    cutoff = NOW - dt.timedelta(days=max_age_days)
    fresh = [i for i in pool if i["date"] and i["date"] >= cutoff]
    if len(fresh) < 4:  # quiet day: fall back to anything dated
        fresh = [i for i in pool if i["date"]]
    fresh.sort(key=lambda i: i["date"], reverse=True)
    for i in fresh:
        i["date"] = iso(i["date"])
    return fresh[:limit]


# ---------- podcasts ----------

def itunes(params):
    url = "https://itunes.apple.com/" + params
    return json.loads(fetch(url).decode("utf-8")).get("results", [])


def resolve_podcast(p):
    if p.get("feed"):
        return {"feedUrl": p["feed"]}
    if p.get("apple_id"):
        try:
            res = itunes(f"lookup?id={p['apple_id']}&entity=podcast")
            if res and res[0].get("feedUrl"):
                return res[0]
        except Exception:  # noqa: BLE001
            pass
    res = itunes("search?" + urllib.parse.urlencode(
        {"term": p["search"], "media": "podcast", "entity": "podcast", "limit": 5}))
    want = p["name"].lower().split(" (")[0]
    for r in res:
        if want in r.get("collectionName", "").lower() and r.get("feedUrl"):
            return r
    for r in res:
        if r.get("feedUrl"):
            return r
    raise RuntimeError("not found on Apple Podcasts")


def podcasts(cfg):
    shows = []
    for p in cfg:
        try:
            meta = resolve_podcast(p)
            info, items = parse_feed(fetch(meta["feedUrl"]))
            eps = []
            for it in items:
                if not it.get("audio"):
                    continue
                eps.append({
                    "title": it["title"], "date": iso(it["date"]), "audio": it["audio"],
                    "duration": it["duration"], "summary": it["summary"], "notes": it.get("notes"),
                    "link": it["link"], "image": it.get("image"),
                })
                if len(eps) >= 8:
                    break
            shows.append({
                "id": p["id"], "name": p["name"], "color": p.get("color", "#7c3aed"),
                "why": p.get("why", ""), "learn": p.get("learn", ""), "dcm": bool(p.get("dcm")),
                "art": meta.get("artworkUrl600") or info.get("image"),
                "apple": meta.get("collectionViewUrl"),
                "feed": meta["feedUrl"], "episodes": eps,
            })
            log("podcast", p["name"], True, f"{len(eps)} episodes")
        except Exception as e:  # noqa: BLE001
            log("podcast", p["name"], False, e)
    return shows


# ---------- market data ----------

FRED_KEY = os.environ.get("FRED_API_KEY", "").strip()
_fred_down = False


def fred(series):
    """FRED data. Uses the free API if FRED_API_KEY is set, otherwise the public CSV download.
    If FRED doesn't answer once, skip it for the rest of the run instead of waiting on every series."""
    global _fred_down
    if _fred_down:
        raise RuntimeError("FRED unreachable this run")
    start = (NOW - dt.timedelta(days=200)).strftime("%Y-%m-%d")
    try:
        if FRED_KEY:
            url = ("https://api.stlouisfed.org/fred/series/observations?"
                   + urllib.parse.urlencode({"series_id": series, "api_key": FRED_KEY,
                                             "file_type": "json", "observation_start": start}))
            obs = json.loads(fetch(url, timeout=30, tries=2).decode())["observations"]
            rows = [[o["date"], o["value"]] for o in obs]
        else:
            raw = fetch(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={series}&cosd={start}",
                        timeout=30, tries=1, ua=BROWSER_UA).decode()
            rows = list(csv.reader(io.StringIO(raw)))[1:]
    except Exception:
        _fred_down = True
        raise
    pts = []
    for r in rows:
        if len(r) < 2 or r[1] in (".", ""):
            continue
        try:
            pts.append((r[0], float(r[1])))
        except ValueError:
            continue
    return pts


TREASURY_COLS = {"DGS2": "BC_2YEAR", "DGS5": "BC_5YEAR", "DGS10": "BC_10YEAR", "DGS30": "BC_30YEAR"}
_treasury_cache = {}


def treasury_rows():
    """US Treasury daily par yield curve, official XML feed (free). Last ~6 months."""
    if _treasury_cache:
        return _treasury_cache
    try:
        return treasury_csv_rows()
    except Exception as e:  # noqa: BLE001
        print(f"Treasury CSV failed ({e}), trying XML", file=sys.stderr)
    months, d = [], NOW.date().replace(day=1)
    for _ in range(6):
        months.append(d.strftime("%Y%m"))
        d = (d - dt.timedelta(days=1)).replace(day=1)
    for ym in months:
        url = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?"
               f"data=daily_treasury_yield_curve&field_tdr_date_value_month={ym}")
        root = ET.fromstring(fetch(url, timeout=45, ua=BROWSER_UA))
        for props in root.iter():
            if local(props.tag) != "properties":
                continue
            vals = {local(c.tag): (c.text or "").strip() for c in props}
            date = vals.get("NEW_DATE", "")[:10]
            if date:
                _treasury_cache[date] = vals
    return _treasury_cache


CSV_COLS = {"BC_2YEAR": "2 Yr", "BC_5YEAR": "5 Yr", "BC_10YEAR": "10 Yr", "BC_30YEAR": "30 Yr"}


def treasury_csv_rows():
    for year in sorted({NOW.year, (NOW - dt.timedelta(days=200)).year}):
        url = ("https://home.treasury.gov/resource-center/data-chart-center/interest-rates/"
               f"daily-treasury-rates.csv/{year}/all?type=daily_treasury_yield_curve"
               f"&field_tdr_date_value={year}&submit=time+series+1")
        text_ = fetch(url, timeout=45, tries=2, ua=BROWSER_UA).decode("utf-8-sig")
        for r in csv.DictReader(io.StringIO(text_)):
            try:
                date = dt.datetime.strptime(r["Date"], "%m/%d/%Y").strftime("%Y-%m-%d")
            except (KeyError, ValueError):
                continue
            _treasury_cache[date] = {k: r.get(v, "") for k, v in CSV_COLS.items()}
    if not _treasury_cache:
        raise RuntimeError("empty CSV")
    return _treasury_cache


def treasury(series):
    col = TREASURY_COLS[series]
    pts = []
    for date, vals in treasury_rows().items():
        try:
            pts.append((date, float(vals[col])))
        except (KeyError, ValueError):
            continue
    return sorted(pts)


def boe(series):
    start = (NOW - dt.timedelta(days=200)).strftime("%d/%b/%Y")
    url = ("https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?"
           + urllib.parse.urlencode({"csv.x": "yes", "Datefrom": start, "Dateto": "now",
                                     "SeriesCodes": series, "CSVF": "TN", "UsingCodes": "Y",
                                     "VPD": "Y", "VFD": "N"}))
    raw = fetch(url).decode("utf-8", "replace")
    pts = []
    for r in csv.reader(io.StringIO(raw)):
        if len(r) < 2:
            continue
        try:
            d = dt.datetime.strptime(r[0].strip(), "%d %b %Y").strftime("%Y-%m-%d")
            pts.append((d, float(r[1])))
        except ValueError:
            continue
    return pts


def market(cfg):
    out = []
    for m in cfg:
        try:
            src_name = "FRED (ICE BofA / US Treasury)" if m["src"] == "fred" else "Bank of England"
            if m["src"] == "boe":
                pts = boe(m["series"])
            else:
                try:
                    pts = fred(m["series"])
                except Exception:  # noqa: BLE001
                    if m["series"] not in TREASURY_COLS:
                        raise
                    pts, src_name = treasury(m["series"]), "US Treasury"
            if len(pts) < 2:
                raise RuntimeError("no data points")
            scale = m.get("scale", 1)
            pts = [(d, round(v * scale, 3)) for d, v in pts][-130:]
            last_d, last = pts[-1]

            def back(days):
                target = (dt.date.fromisoformat(last_d) - dt.timedelta(days=days)).isoformat()
                older = [v for d, v in pts if d <= target]
                return older[-1] if older else pts[0][1]

            out.append({
                "id": m["id"], "label": m["label"], "unit": m["unit"], "color": m.get("color"),
                "why": m.get("why", ""), "asof": last_d, "value": last,
                "chg1d": round(last - pts[-2][1], 3), "chg1w": round(last - back(7), 3),
                "chg1m": round(last - back(30), 3),
                "source": src_name,
                "points": pts,
            })
            log("market", m["label"], True, f"{last} on {last_d}")
        except Exception as e:  # noqa: BLE001
            log("market", m["label"], False, e)
    return out


# ---------- main ----------

def main():
    cfg = json.loads((ROOT / "sources.json").read_text())
    try:
        prev = json.loads(OUT.read_text())
    except Exception:  # noqa: BLE001
        prev = {}

    data = {"generated": iso(NOW), "stale": []}

    data["podcasts"] = podcasts(cfg["podcasts"])

    data["news"] = []
    for sec in cfg["news"]:
        items = gather(sec["sources"], limit=15)
        data["news"].append({k: sec[k] for k in ("id", "title", "emoji", "color")} | {"items": items})

    data["new_issues"] = gather(cfg["new_issues"], limit=15, max_age_days=3)

    data["watchlist"] = []
    for w in cfg["watchlist"]:
        items = gather([{"type": "gnews", "q": w["q"]}], limit=4, max_age_days=7)
        data["watchlist"].append({k: w[k] for k in ("id", "title", "emoji", "color", "why")} | {"items": items})

    data["market"] = market(cfg["market"])

    # Keep last good copies for anything that came back empty
    def keep(key, idkey="id", inner=None):
        old = {x[idkey]: x for x in prev.get(key, []) if isinstance(x, dict) and idkey in x}
        have = {x[idkey] for x in data[key]}
        for oid, ox in old.items():
            if oid not in have:
                data[key].append(ox)
                data["stale"].append(f"{key}:{oid}")
        if inner:
            for x in data[key]:
                if not x.get(inner) and x[idkey] in old and old[x[idkey]].get(inner):
                    x[inner] = old[x[idkey]][inner]
                    data["stale"].append(f"{key}:{x[idkey]}")

    keep("podcasts", inner="episodes")
    keep("market")
    keep("news", inner="items")
    keep("watchlist", inner="items")
    if not data["new_issues"] and prev.get("new_issues"):
        data["new_issues"] = prev["new_issues"]
        data["stale"].append("new_issues")

    # Restore config order after any re-added entries
    for key, conf in (("podcasts", "podcasts"), ("market", "market"), ("news", "news"), ("watchlist", "watchlist")):
        order = {c["id"]: i for i, c in enumerate(cfg[conf])}
        data[key] = [x for x in data[key] if x["id"] in order]
        data[key].sort(key=lambda x: order[x["id"]])

    data["health"] = health
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
    ok = sum(1 for h in health if h["ok"])
    print(f"Wrote {OUT} - {ok}/{len(health)} sources ok", file=sys.stderr)


if __name__ == "__main__":
    main()
