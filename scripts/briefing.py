#!/usr/bin/env python3
"""Write today's spoken briefing and record it with a natural neural voice.

Usage: python scripts/briefing.py <site_dir>
Reads <site_dir>/data/latest.json, writes <site_dir>/data/briefing.mp3 and adds a
"briefing" entry to that copy of latest.json. The MP3 is deployed to GitHub Pages
but never committed, so the repo stays small.

The voice comes from the free `edge-tts` package (Microsoft Edge's read-aloud
voices). It's unofficial, so if it fails the app simply falls back to the phone's
own voice.
"""
import datetime as dt
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
site = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else "_site")
data_path = site / "data" / "latest.json"
data = json.loads(data_path.read_text())
cfg = json.loads((ROOT / "sources.json").read_text())
glossary = json.loads((ROOT / "glossary.json").read_text())
voice = cfg.get("briefing_voice", "en-GB-SoniaNeural")

now = dt.datetime.now(dt.timezone.utc)
london_hour = now.hour  # UTC equals London time in winter; close enough for a greeting


def clean(t):
    t = re.sub(r"\s+", " ", t or "").strip()
    return t.rstrip(".") + "."


def say_num(m):
    if m["unit"] == "bp":
        return f"{round(m['value'])} basis points"
    return f"{m['value']:.2f} percent"


def move(m):
    bp = round(m["chg1d"] if m["unit"] == "bp" else m["chg1d"] * 100)
    if bp == 0:
        return "unchanged on the day"
    return f"{'up' if bp > 0 else 'down'} {abs(bp)} basis point{'s' if abs(bp) != 1 else ''}"


parts = []
greet = "Good morning" if london_hour < 12 else "Good afternoon" if london_hour < 18 else "Good evening"
parts.append(f"{greet}, Matty. This is your DCM Daily briefing for {now.strftime('%A %-d %B')}.")

mk = {m["id"]: m for m in data.get("market", [])}
lines = []
if "ust10" in mk:
    lines.append(f"The US ten-year Treasury is at {say_num(mk['ust10'])}, {move(mk['ust10'])}.")
if "gilt10" in mk:
    lines.append(f"The ten-year gilt is at {say_num(mk['gilt10'])}, {move(mk['gilt10'])}.")
if "usig" in mk:
    lines.append(f"US investment-grade spreads are {say_num(mk['usig'])}, {move(mk['usig'])}.")
if "ushy" in mk:
    lines.append(f"High-yield spreads are {say_num(mk['ushy'])}, {move(mk['ushy'])}.")
if lines:
    parts.append("First, markets. " + " ".join(lines))

issues = data.get("new_issues", [])[:3]
if issues:
    parts.append("On the new-issue front. " + " ".join(clean(i["title"]) for i in issues))

dcm = next((s for s in data.get("news", []) if s["id"] == "dcm"), None)
if dcm and dcm["items"]:
    parts.append("In the wider D.C.M. news. " + " ".join(clean(i["title"]) for i in dcm["items"][:4]))

eps = sorted((dict(e, show=s["name"]) for s in data.get("podcasts", []) for e in s.get("episodes", [])),
             key=lambda e: e.get("date") or "", reverse=True)
if eps:
    parts.append(f"If you've got time for a listen, the newest episode is from {eps[0]['show']}: {clean(eps[0]['title'])}")

day = now.timetuple().tm_yday
t = [g for g in glossary if g.get("ask")]
term = t[day % len(t)] if t else None
if term:
    parts.append(f"Your term of the day is {term['term']}. {term['def']} Try answering this out loud: {term['ask']}")

parts.append("That's your briefing. Have a great day.")
text = "\n\n".join(parts)

import asyncio
import shutil
import time

try:
    import edge_tts
except ImportError:  # running locally without the package
    edge_tts = None

BUDGET_SECS = 240  # stop recording extras after this, so the deploy is never held up
T0 = time.monotonic()


async def _tts(text, path, rate):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".part")
    await asyncio.wait_for(edge_tts.Communicate(text, voice, rate=rate).save(str(tmp)), timeout=60)
    if tmp.stat().st_size < 3000:
        raise RuntimeError("audio too small")
    tmp.replace(path)


async def record_many(jobs, parallel=6):
    """jobs: list of (text, path, rate). Returns set of paths written."""
    if edge_tts is None:
        return set()
    sem, done = asyncio.Semaphore(parallel), set()

    async def one(text, path, rate):
        if time.monotonic() - T0 > BUDGET_SECS:
            return
        async with sem:
            try:
                await _tts(text, path, rate)
                done.add(path)
            except Exception as e:  # noqa: BLE001
                print(f"Voice generation failed for {path.name}: {e!r}", file=sys.stderr)

    await asyncio.gather(*(one(*j) for j in jobs))
    return done


(site / "data" / "briefing.txt").write_text(text)
brief_mp3 = site / "data" / "briefing.mp3"
ok = brief_mp3 in asyncio.run(record_many([(text, brief_mp3, "+4%")]))
data["briefing"] = {
    "text": text,
    "audio": "data/briefing.mp3" if ok else None,
    "voice": voice if ok else None,
    "generated": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
}

audio = {"headlines": {}, "glossary": {}}
if ok:  # only bother with the rest if the voice service is working today
    jobs, head_paths, gloss = [], {}, {}
    sections = list(data.get("news", []))
    seen, merged = set(), []
    for sec in sections:
        for i in sec["items"]:
            if i["title"] not in seen:
                seen.add(i["title"]); merged.append(i)
    merged.sort(key=lambda i: i.get("date") or "", reverse=True)
    sections.append({"id": "all", "title": "all sections", "items": merged})
    for sec in sections:
        items = sec["items"][:10]
        if items:
            spoken = f"Here are the latest headlines in {sec['title']}.\n\n" + "\n\n".join(clean(i["title"]) for i in items)
            path = site / "data" / "audio" / f"headlines-{sec['id']}.mp3"
            head_paths[sec["id"]] = path
            jobs.append((spoken, path, "+4%"))

    # Glossary definitions are recorded once and kept in the Actions cache (glossary-audio/)
    cache_dir = ROOT / "glossary-audio"
    for g in glossary:
        slug = re.sub(r"[^a-z0-9]+", "-", g["term"].lower()).strip("-")
        mp3 = cache_dir / f"{voice}-{slug}.mp3"
        gloss[g["term"]] = mp3
        if not mp3.exists():
            jobs.append((f"{g['term']}. {g['def']}", mp3, "+0%"))

    written = asyncio.run(record_many(jobs))
    for sid, path in head_paths.items():
        if path in written:
            audio["headlines"][sid] = f"data/audio/{path.name}"
    (site / "glossary-audio").mkdir(exist_ok=True)
    for term, mp3 in gloss.items():
        if mp3.exists():
            shutil.copy(mp3, site / "glossary-audio" / mp3.name)
            audio["glossary"][term] = f"glossary-audio/{mp3.name}"

data["audio"] = audio
data_path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")))
print(f"Briefing {'recorded with ' + voice if ok else 'text only'} in {time.monotonic() - T0:.0f}s: "
      f"{len(audio['headlines'])} headline clips, {len(audio['glossary'])} glossary clips", file=sys.stderr)
