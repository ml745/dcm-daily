/* DCM Daily: front end. Reads data/latest.json (written by scripts/update.py via GitHub Actions). */
(() => {
  "use strict";

  // ---------- small helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const view = $("#view");
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem("dcm:" + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem("dcm:" + k, JSON.stringify(v)); } catch { /* private mode */ } },
  };
  const ago = (iso) => {
    if (!iso) return "";
    const s = (Date.now() - new Date(iso).getTime()) / 1000;
    if (s < 3600) return Math.max(1, Math.round(s / 60)) + "m ago";
    if (s < 86400) return Math.round(s / 3600) + "h ago";
    if (s < 86400 * 7) return Math.round(s / 86400) + "d ago";
    return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  };
  const dur = (sec) => {
    if (!sec) return "";
    const m = Math.round(sec / 60);
    return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
  };
  const clock = (t) => {
    t = Math.max(0, Math.floor(t || 0));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = String(t % 60).padStart(2, "0");
    return h ? `${h}:${String(m).padStart(2, "0")}:${s}` : `${m}:${s}`;
  };
  const toast = (msg) => {
    const t = document.createElement("div");
    t.className = "toast"; t.textContent = msg; document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  };
  const ext = (href) => `href="${esc(href)}" target="_blank" rel="noopener"`;

  // ---------- glossary (glossary.json): term of the day + tap-to-explain ----------
  let GLOSSARY = [];

  // ---------- state ----------
  let DATA = null;
  const state = {
    tab: store.get("tab", "today"),
    newsSec: store.get("newsSec", "all"),
    show: store.get("show", "all"),
    saved: store.get("saved", {}),
    prog: store.get("prog", {}),
  };

  // ---------- data ----------
  async function load(force) {
    const btn = $("#refresh");
    btn.classList.add("spin");
    try {
      const res = await fetch("data/latest.json?t=" + (force ? Date.now() : Math.floor(Date.now() / 600000)), { cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      DATA = await res.json();
      if (!GLOSSARY.length) {
        try { GLOSSARY = await (await fetch("glossary.json")).json(); } catch { /* offline */ }
      }
      const g = new Date(DATA.generated);
      $("#updated").textContent = "Updated " + g.toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" });
      if (force) toast("Up to date");
    } catch (e) {
      if (!DATA) $("#updated").textContent = "Offline, no data yet";
      else toast("Couldn't refresh, showing saved copy");
    }
    btn.classList.remove("spin");
    render();
  }

  const allEpisodes = () => {
    if (!DATA) return [];
    const eps = [];
    for (const s of DATA.podcasts || []) for (const e of s.episodes || []) eps.push({ ...e, show: s });
    return eps.sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  };

  const fmtVal = (m) => (m.unit === "bp" ? Math.round(m.value) : m.value.toFixed(2));
  const toBp = (m, x) => (m.unit === "bp" ? x : x * 100);
  const chg = (m, x, label) => {
    const bp = Math.round(toBp(m, x));
    const cls = bp > 0 ? "up" : bp < 0 ? "down" : "flat";
    return `<span class="chg ${cls}">${bp > 0 ? "▲ +" : bp < 0 ? "▼ " : ""}${bp}bp${label ? " " + label : ""}</span>`;
  };
  function spark(points, color, h = 38, n = 66) {
    const pts = (points || []).slice(-n);
    if (pts.length < 2) return "";
    const vals = pts.map((p) => p[1]);
    const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1, w = 100;
    const xy = vals.map((v, i) => [(i / (vals.length - 1)) * w, h - 3 - ((v - min) / span) * (h - 6)]);
    const d = xy.map((p, i) => (i ? "L" : "M") + p[0].toFixed(2) + " " + p[1].toFixed(2)).join(" ");
    const id = "g" + Math.random().toString(36).slice(2, 8);
    return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".45"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
      <path d="${d} L ${w} ${h} L 0 ${h} Z" fill="url(#${id})"/>
      <path d="${d}" fill="none" stroke="${color}" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    </svg>`;
  }

  const termToday = () => {
    const start = new Date(new Date().getFullYear(), 0, 0);
    const day = Math.floor((Date.now() - start) / 86400000);
    const pool = GLOSSARY.filter((g) => g.ask);
    return pool.length ? pool[day % pool.length] : { term: "", def: "", ask: "" };
  };

  // ---------- render pieces ----------
  const newsItem = (it, color) => {
    const key = it.link;
    const on = !!state.saved[key];
    return `<div class="item">
      <span class="dot" style="background:${esc(color || "var(--violet)")}"></span>
      <a class="body" ${ext(it.link)}>
        <div class="t">${esc(it.title)}</div>
        <div class="m">${esc(it.publisher || "")}${it.publisher ? " · " : ""}${ago(it.date)}</div>
        ${it.summary ? `<div class="sum">${esc(it.summary)}</div>` : ""}
      </a>
      <div class="acts">
        <button class="save ${on ? "on" : ""}" data-save="${esc(key)}" aria-label="Save for later">${on ? "★" : "☆"}</button>
        <button class="xpl" data-explain="${esc(key)}" aria-label="Explain this story">✨</button>
      </div>
    </div>`;
  };

  const epRow = (e) => {
    const p = state.prog[e.audio];
    const pct = p && p.d ? Math.min(100, (p.t / p.d) * 100) : 0;
    const done = p && p.done;
    return `<div class="item ep ${done ? "done" : ""}">
      <img src="${esc(e.image || e.show.art || "icons/icon-192.png")}" alt="" loading="lazy">
      <div class="body">
        <div class="t">${esc(e.title)}</div>
        <div class="m">${esc(e.show.name)} · ${ago(e.date)}${e.duration ? " · " + dur(e.duration) : ""}${done ? " · ✓ played" : ""}</div>
        ${pct && !done ? `<div class="prog"><i style="width:${pct}%"></i></div>` : ""}
      </div>
      <button class="play" style="background:${esc(e.show.color)}" data-play="${esc(e.audio)}" aria-label="Play">${current && current.audio === e.audio && !audio.paused ? "❚❚" : "▶"}</button>
    </div>`;
  };

  function renderToday() {
    const now = new Date();
    const dayName = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const hr = now.getHours();
    const greet = hr < 12 ? "Good morning, Matty" : hr < 18 ? "Good afternoon, Matty" : "Good evening, Matty";
    const eps = allEpisodes().slice(0, 8);
    const dcm = (DATA.news || []).find((s) => s.id === "dcm");
    const top = (dcm?.items || []).slice(0, 5);
    const issues = (DATA.new_issues || []).slice(0, 4);
    const { term, def, ask } = termToday();
    const talk = issues[0] || top[0];

    view.innerHTML = `
      <div class="hero">
        <div class="day">${esc(dayName)}</div>
        <h2>${esc(greet)}. Here's your DCM briefing.</h2>
        <div class="row">
          <button class="pill solid" id="brief">${speaking ? "■ Stop briefing" : "🔊 Play briefing"}</button>
          ${eps[0] ? `<button class="pill" data-play="${esc(eps[0].audio)}">🎧 Latest: ${esc(eps[0].show.name)}</button>` : ""}
        </div>
      </div>

      ${DATA.market?.length ? `<section>
        <div class="h2"><h2>Markets</h2><button class="more" data-go="bonds">See all →</button></div>
        <div class="scroller">${DATA.market.map((m) => `
          <div class="tile"><span class="stripe" style="background:${esc(m.color)}"></span>
            <div class="lbl">${esc(m.label)}</div>
            <div class="val">${fmtVal(m)}<small>${m.unit === "bp" ? "bp" : "%"}</small></div>
            ${chg(m, m.chg1d, "1d")}
            ${spark(m.points, m.color)}
          </div>`).join("")}</div>
      </section>` : ""}

      ${term ? `<section class="card term">
        <div class="tag">Term of the day</div>
        <h3>${esc(term)}</h3>
        <p>${esc(def)}</p>
        <div class="ask">💬 Practise: ${esc(ask)}</div>
        <div style="margin-top:10px"><button class="chip" data-askterm="${esc(term)}">✨ Explain more</button></div>
      </section>` : ""}

      ${eps.length ? `<section>
        <div class="h2"><h2>Fresh episodes</h2><button class="more" data-go="listen">All →</button></div>
        <div class="scroller">${eps.map((e) => `
          <button class="ep-card" data-play="${esc(e.audio)}">
            <div class="artwrap"><img class="art" src="${esc(e.image || e.show.art || "icons/icon-192.png")}" alt="" loading="lazy"><span class="fab">▶</span></div>
            <div class="t">${esc(e.title)}</div>
            <div class="s">${esc(e.show.name)} · ${ago(e.date)}</div>
          </button>`).join("")}</div>
      </section>` : ""}

      ${issues.length ? `<section>
        <div class="h2"><h2>💸 New issues</h2><button class="more" data-go="bonds">More →</button></div>
        <div class="list">${issues.map((i) => newsItem(i, "var(--orange)")).join("")}</div>
      </section>` : ""}

      ${talk ? `<section class="card talk">
        <div class="tag">Interview drill</div>
        <h3>“${esc(talk.title)}”</h3>
        <ol>
          <li>Who is the issuer, and how is it rated?</li>
          <li>Why issue now: refinancing, M&amp;A, capex or opportunistic?</li>
          <li>Which currency and tenor, and why?</li>
          <li>What does it say about the market backdrop and investor demand?</li>
        </ol>
      </section>` : ""}

      ${top.length ? `<section>
        <div class="h2"><h2>🏦 DCM headlines</h2><button class="more" data-go="news">All news →</button></div>
        <div class="list">${top.map((i) => newsItem(i, dcm.color)).join("")}</div>
      </section>` : ""}
    `;
  }

  // How relevant an episode is to DCM, from its title and show notes
  const DCM_WORDS = [
    [/\bbonds?\b/gi, 2], [/\bcredit\b/gi, 2], [/\bdebt\b/gi, 2], [/\bissu(ance|er|ers|ing|e)\b/gi, 2],
    [/\bspreads?\b/gi, 2], [/\byields?\b/gi, 1], [/high[- ]yield|junk/gi, 2], [/investment[- ]grade/gi, 2],
    [/private credit|direct lending/gi, 3], [/leveraged (loan|finance|buyout)s?|\bLBO/gi, 2], [/refinanc/gi, 2],
    [/\bgilts?\b|treasur(y|ies)/gi, 1], [/fixed income/gi, 2], [/\bCLOs?\b/g, 2], [/default/gi, 1],
    [/rating|downgrade/gi, 1], [/syndicat|bookrunner|order ?book/gi, 3], [/capital markets|primary market|DCM/gi, 3],
    [/\bborrow/gi, 1], [/\bloans?\b/gi, 1], [/\bAT1|covered bond|\bSSA\b|sovereign/gi, 2], [/interest rates?|central bank|\bFed\b|Bank of England|\bECB\b/gi, 1],
  ];
  function dcmScore(e) {
    const text = `${e.title} ${e.title} ${e.notes || e.summary || ""}`;
    let sc = e.show.dcm ? 3 : 0;
    for (const [re, w] of DCM_WORDS) sc += Math.min(3, (text.match(re) || []).length) * w;
    return sc;
  }
  const firstSentences = (t, max = 300) => {
    t = (t || "").replace(/\s+/g, " ").trim();
    if (t.length <= max) return t;
    const cut = t.slice(0, max);
    const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
    return (end > 120 ? cut.slice(0, end + 1) : cut.replace(/\s\S*$/, "") + "…");
  };
  // Show notes often list topics separated by ◆ or • : turn those into bullets
  function learnHtml(notes) {
    const parts = notes.split(/\s+[◆•▪■]\s+|\s*[◆•▪■]\s*(?=[A-Z])/).map((x) => x.trim()).filter(Boolean);
    if (parts.length >= 3) {
      const tail = parts.pop();
      const lastSentence = tail.match(/^(.{8,120}?[a-z0-9)])\s+([A-Z].*)$/);
      if (lastSentence) parts.push(lastSentence[1]);
      else parts.push(tail.length > 120 ? tail.slice(0, 120).replace(/\s\S*$/, "") + "…" : tail);
      return `<ul>${parts.slice(0, 5).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
    }
    return `<p>${esc(firstSentences(notes))}</p>`;
  }
  function dcmEpCard(e) {
    const p = state.prog[e.audio];
    const playing = current && current.audio === e.audio && !audio.paused;
    const terms = findTerms(`${e.title} ${e.notes || e.summary || ""}`).slice(0, 5);
    const notes = e.notes || e.summary || "";
    return `<div class="dcm-ep">
      <div class="ept">
        <img src="${esc(e.image || e.show.art || "icons/icon-192.png")}" alt="" loading="lazy">
        <div class="body">
          <div class="s" style="color:${esc(e.show.color)}">${esc(e.show.name)}</div>
          <div class="t">${esc(e.title)}</div>
          <div class="m">${ago(e.date)}${e.duration ? " · " + dur(e.duration) : ""}${p && p.done ? " · ✓ played" : ""}</div>
        </div>
        <button class="play" style="background:${esc(e.show.color)}" data-play="${esc(e.audio)}" aria-label="Play">${playing ? "❚❚" : "▶"}</button>
      </div>
      ${notes ? `<div class="learn"><b>What you'll learn</b>${learnHtml(notes)}</div>` : ""}
      ${terms.length ? `<div class="learn-terms"><span>Terms to know:</span>${termChips(terms)}</div>` : ""}
      <div class="arow">
        <button class="chip" data-epclaude="${esc(e.audio)}">✨ Summarise in Claude ↗</button>
        ${notes.length > 300 ? `<details class="notes"><summary>Full show notes</summary><p>${esc(notes)}</p></details>` : ""}
      </div>
    </div>`;
  }

  function renderListen() {
    const shows = DATA.podcasts || [];
    const lv = store.get("listenView", "dcm");
    const toggle = `<div class="chips">
        <button class="chip ${lv === "dcm" ? "on" : ""}" style="--c:#0891b2" data-lv="dcm">🏦 DCM podcasts</button>
        <button class="chip ${lv === "all" ? "on" : ""}" data-lv="all">🎧 All shows</button>
      </div>`;
    if (lv === "dcm") {
      const dcmShows = shows.filter((s) => s.dcm);
      const scored = allEpisodes().map((e) => ({ e, sc: dcmScore(e) })).sort((a, b) => b.sc - a.sc);
      let chosen = scored.filter((x) => x.sc >= 7);
      if (chosen.length < 8) chosen = scored.filter((x) => x.sc >= 4).slice(0, 8);
      const picks = chosen.slice(0, 15).sort((a, b) => (b.e.date || "").localeCompare(a.e.date || "")).map((x) => x.e);
      view.innerHTML = `${toggle}
        <section>
          <div class="h2"><h2>🏦 DCM shows</h2></div>
          <div class="scroller">${dcmShows.map((s) => `
            <div class="dcm-show">
              <img src="${esc(s.art || "icons/icon-192.png")}" alt="" loading="lazy">
              <div class="n">${esc(s.name)}</div>
              <div class="l"><b>You'll learn:</b> ${esc(s.learn || s.why)}</div>
              ${s.episodes && s.episodes[0] ? `<button class="chip" data-play="${esc(s.episodes[0].audio)}">▶ Latest episode</button>` : ""}
            </div>`).join("")}</div>
        </section>
        <section>
          <div class="h2"><h2>🎯 Episodes for DCM</h2></div>
          <div class="fine" style="margin:-4px 0 10px">Picked from all your shows by how much they cover bonds, credit and capital markets. Summaries come from each episode's show notes.</div>
          <div class="list">${picks.length ? picks.map(dcmEpCard).join("") : `<div class="empty">No DCM-heavy episodes this week.</div>`}</div>
        </section>`;
      return;
    }
    let eps = allEpisodes();
    if (state.show !== "all") eps = eps.filter((e) => e.show.id === state.show);
    const sel = shows.find((s) => s.id === state.show);
    view.innerHTML = `${toggle}
      <section>
        <div class="h2"><h2>🎧 Your shows</h2></div>
        <div class="shows">${shows.map((s) => `
          <button class="show ${state.show === s.id ? "on" : ""}" data-show="${esc(s.id)}">
            <img src="${esc(s.art || "icons/icon-192.png")}" alt="" loading="lazy">${esc(s.name)}
          </button>`).join("")}</div>
      </section>
      <div class="chips">
        <button class="chip ${state.show === "all" ? "on" : ""}" data-show="all">All shows</button>
      </div>
      ${sel ? `<div class="card" style="margin:8px 0 12px"><div style="font-size:14px;line-height:1.45">${esc(sel.why)}</div>${sel.learn ? `<div style="font-size:14px;line-height:1.45;margin-top:6px"><b>You'll learn:</b> ${esc(sel.learn)}</div>` : ""}
        ${sel.apple ? `<div style="margin-top:8px;font-size:13px"><a ${ext(sel.apple)} style="color:var(--pink);font-weight:650">Open in Apple Podcasts ↗</a></div>` : ""}</div>` : ""}
      <div class="list">${eps.length ? eps.map(epRow).join("") : `<div class="empty">No episodes yet.</div>`}</div>
    `;
  }

  function renderNews() {
    const secs = DATA.news || [];
    let items;
    if (state.newsSec === "saved") {
      items = Object.values(state.saved).sort((a, b) => (b.date || "").localeCompare(a.date || ""));
    } else if (state.newsSec === "all") {
      const seen = new Set();
      items = secs.flatMap((s) => s.items.map((i) => ({ ...i, color: s.color })))
        .filter((i) => (seen.has(i.title) ? false : seen.add(i.title)))
        .sort((a, b) => (b.date || "").localeCompare(a.date || "")).slice(0, 50);
    } else {
      const s = secs.find((x) => x.id === state.newsSec);
      items = (s?.items || []).map((i) => ({ ...i, color: s.color }));
    }
    view.innerHTML = `
      <div class="chips">
        <button class="chip ${state.newsSec === "all" ? "on" : ""}" data-sec="all">✨ All</button>
        ${secs.map((s) => `<button class="chip ${state.newsSec === s.id ? "on" : ""}" style="--c:${esc(s.color)}" data-sec="${esc(s.id)}">${esc(s.emoji)} ${esc(s.title)}</button>`).join("")}
        <button class="chip ${state.newsSec === "saved" ? "on" : ""}" style="--c:#eab308" data-sec="saved">★ Saved (${Object.keys(state.saved).length})</button>
      </div>
      <div style="display:flex;justify-content:flex-end;margin:4px 0 10px">
        <button class="chip" id="readNews">${speaking ? "■ Stop" : "🔊 Read headlines aloud"}</button>
      </div>
      <div class="list">${items.length ? items.map((i) => newsItem(i, i.color)).join("") : `<div class="empty">${state.newsSec === "saved" ? "Tap ☆ on any story to save it here." : "Nothing new in this section today."}</div>`}</div>
      <div class="note">Headlines come from free RSS feeds and Google News searches. Some links (FT, Bloomberg, GlobalCapital, IFR) are paywalled. Citi staff usually get access once you start.</div>
    `;
  }

  function renderBonds() {
    const mk = DATA.market || [];
    const issues = DATA.new_issues || [];
    view.innerHTML = `
      <section>
        <div class="h2"><h2>📊 Market dashboard</h2></div>
        <div class="grid2">${mk.map((m) => `
          <div class="card mkt">
            <div class="top-row"><div style="font-weight:700">${esc(m.label)}</div><div class="val" style="color:${esc(m.color)}">${fmtVal(m)}<small style="font-size:14px;color:var(--muted)">${m.unit === "bp" ? "bp" : "%"}</small></div></div>
            ${spark(m.points, m.color, 70, 130)}
            <div class="chgs">${chg(m, m.chg1d, "1d")} ${chg(m, m.chg1w, "1w")} ${chg(m, m.chg1m, "1m")}</div>
            <div class="why">${esc(m.why)}</div>
            <div class="m" style="font-size:11px;color:var(--muted);margin-top:6px">As of ${esc(m.asof)} · ${esc(m.source)}</div>
          </div>`).join("") || `<div class="empty">Market data is loading on the next update.</div>`}</div>
      </section>

      <section>
        <div class="h2"><h2>💸 New issues & pricings</h2></div>
        <div class="list">${issues.length ? issues.map((i) => newsItem(i, "var(--orange)")).join("") : `<div class="empty">No pricing announcements picked up today.</div>`}</div>
      </section>

      <section>
        <div class="h2"><h2>👀 Bonds & themes to follow</h2></div>
        <div class="list">${(DATA.watchlist || []).map((w, i) => `
          <details class="watch" ${i === 0 ? "open" : ""}>
            <summary>
              <span class="emoji" style="background:${esc(w.color)}33">${esc(w.emoji)}</span>
              <div><h3>${esc(w.title)}</h3><div class="count">${w.items.length} recent headline${w.items.length === 1 ? "" : "s"}</div></div>
              <span class="chev">›</span>
            </summary>
            <div class="why">${esc(w.why)}</div>
            ${w.items.map((it) => `<div class="hl"><a ${ext(it.link)}><div class="t">${esc(it.title)}</div><div class="m">${esc(it.publisher)} · ${ago(it.date)}</div></a><button class="xpl" data-explain="${esc(it.link)}" aria-label="Explain this story">✨</button></div>`).join("") || `<div class="why">Quiet this week.</div>`}
          </details>`).join("")}</div>
      </section>

      <div class="note">
        <b>What's free and what isn't.</b> Spreads and yields here are index-level end-of-day data from FRED (ICE BofA indices, US Treasury) and the Bank of England, usually one business day behind. ICE BofA data on FRED covers roughly the last three years only. Deal flow comes from public press releases and news headlines. Live bond prices, order books, IPTs and new-issue concessions sit behind paid terminals (Bloomberg, IFR, GlobalCapital, Dealogic), so they aren't here.
      </div>
    `;
  }

  function render() {
    document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === state.tab));
    if (!DATA) { view.innerHTML = `<div class="empty" style="padding-top:60px">Loading your briefing…</div>`; return; }
    ({ today: renderToday, listen: renderListen, news: renderNews, bonds: renderBonds })[state.tab]();
  }

  // ---------- audio player ----------
  const audio = $("#audio");
  const player = $("#player");
  let current = null;
  const speeds = [1, 1.25, 1.5, 1.75, 2];
  let speed = store.get("speed", 1);

  const briefingEp = () => {
    const b = DATA && DATA.briefing;
    if (!b || !b.audio || !store.get("natural", true)) return null;
    return {
      audio: b.audio + "?v=" + encodeURIComponent(b.generated || ""), title: "Today's DCM briefing", date: b.generated,
      show: { name: "DCM Daily briefing", art: "icons/icon-512.png", color: "#db2777" },
    };
  };
  // Short clips recorded with the natural voice (headlines, glossary terms)
  const clips = {};
  function clipEp(path, title) {
    if (!path || !store.get("natural", true)) return null;
    const url = path + "?v=" + encodeURIComponent((DATA.briefing && DATA.briefing.generated) || "");
    clips[url] = { audio: url, title, show: { name: "DCM Daily", art: "icons/icon-512.png", color: "#8b5cf6" } };
    return url;
  }
  function findEp(url) {
    const b = briefingEp();
    if (b && b.audio === url) return b;
    if (clips[url]) return clips[url];
    return allEpisodes().find((e) => e.audio === url);
  }

  function play(url) {
    if (current && current.audio === url) { audio.paused ? audio.play() : audio.pause(); return; }
    const e = findEp(url);
    if (!e) return;
    stopSpeech();
    current = e;
    audio.src = e.audio;
    const p = state.prog[e.audio];
    audio.addEventListener("loadedmetadata", function once() {
      audio.removeEventListener("loadedmetadata", once);
      if (p && p.t && !p.done && p.t < (audio.duration || Infinity) - 10) audio.currentTime = p.t;
      audio.playbackRate = speed;
    });
    audio.play().catch(() => {});
    audio.playbackRate = speed;
    player.hidden = false;
    $("#p-art").src = e.image || e.show.art || "icons/icon-192.png";
    $("#p-title").textContent = e.title;
    $("#p-show").textContent = e.show.name;
    $("#p-speed").textContent = speed + "×";
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: e.title, artist: e.show.name, album: "DCM Daily",
        artwork: [{ src: e.show.art || "icons/icon-512.png", sizes: "600x600" }],
      });
      navigator.mediaSession.setActionHandler("play", () => audio.play());
      navigator.mediaSession.setActionHandler("pause", () => audio.pause());
      navigator.mediaSession.setActionHandler("seekbackward", () => (audio.currentTime -= 15));
      navigator.mediaSession.setActionHandler("seekforward", () => (audio.currentTime += 30));
    }
  }

  let lastSave = 0;
  audio.addEventListener("timeupdate", () => {
    if (!current || !audio.duration) return;
    $("#pbar").style.width = (audio.currentTime / audio.duration) * 100 + "%";
    syncNp();
    $("#p-show").textContent = `${current.show.name} · ${clock(audio.currentTime)} / ${clock(audio.duration)}`;
    if (Date.now() - lastSave > 5000) {
      lastSave = Date.now();
      const done = audio.duration - audio.currentTime < 30;
      state.prog[current.audio] = { t: audio.currentTime, d: audio.duration, done };
      store.set("prog", trimProg(state.prog));
    }
  });
  const syncBtn = () => {
    $("#p-play").textContent = audio.paused ? "▶" : "❚❚";
    $("#np-play").textContent = audio.paused ? "▶" : "❚❚";
    if (state.tab === "listen") render();
  };
  audio.addEventListener("play", syncBtn);
  audio.addEventListener("pause", syncBtn);
  audio.addEventListener("ended", () => {
    if (current) { state.prog[current.audio] = { t: 0, d: audio.duration, done: true }; store.set("prog", state.prog); }
    syncBtn();
  });
  const trimProg = (p) => {
    const keys = Object.keys(p);
    if (keys.length > 200) keys.slice(0, keys.length - 200).forEach((k) => delete p[k]);
    return p;
  };

  $("#p-play").onclick = () => (audio.paused ? audio.play() : audio.pause());
  $("#p-back").onclick = () => (audio.currentTime = Math.max(0, audio.currentTime - 15));
  $("#p-fwd").onclick = () => (audio.currentTime += 30);
  $("#p-speed").onclick = () => {
    speed = speeds[(speeds.indexOf(speed) + 1) % speeds.length];
    audio.playbackRate = speed; store.set("speed", speed);
    $("#p-speed").textContent = speed + "×";
    $("#np-speed").textContent = speed + "×";
  };

  // ---------- full-screen player ----------
  const np = $("#np"), seek = $("#np-seek");
  let scrubbing = false;
  function syncNp() {
    if (np.hidden || !current) return;
    const d = audio.duration || current.duration || 0;
    if (!scrubbing && d) seek.value = Math.round((audio.currentTime / d) * 1000);
    const t = scrubbing && d ? (seek.value / 1000) * d : audio.currentTime;
    $("#np-cur").textContent = clock(t);
    $("#np-left").textContent = d ? "-" + clock(d - t) : "";
    seek.style.setProperty("--pct", (seek.value / 10) + "%");
  }
  function openNp() {
    if (!current) return;
    $("#np-art").src = current.image || current.show.art || "icons/icon-512.png";
    $("#np-show").textContent = current.show.name;
    $("#np-title").textContent = current.title;
    $("#np-desc").textContent = current.summary || "";
    $("#np-speed").textContent = speed + "×";
    $("#np-play").textContent = audio.paused ? "▶" : "❚❚";
    np.hidden = false; document.body.classList.add("locked");
    syncNp();
  }
  function closeNp() { np.hidden = true; if (sheet.hidden) document.body.classList.remove("locked"); }
  document.querySelectorAll("[data-np]").forEach((el) => (el.onclick = openNp));
  $("#np-close").onclick = closeNp;
  $("#np-play").onclick = () => (audio.paused ? audio.play() : audio.pause());
  $("#np-back").onclick = () => { audio.currentTime = Math.max(0, audio.currentTime - 15); syncNp(); };
  $("#np-fwd").onclick = () => { audio.currentTime = Math.min(audio.duration || Infinity, audio.currentTime + 30); syncNp(); };
  $("#np-speed").onclick = () => $("#p-speed").onclick();
  // Dragging the bar previews the time; letting go jumps there
  seek.addEventListener("input", () => { scrubbing = true; syncNp(); });
  seek.addEventListener("change", () => {
    if (audio.duration) audio.currentTime = (seek.value / 1000) * audio.duration;
    scrubbing = false; syncNp();
  });
  // Swipe down on the top bar to close
  let swipeY = null;
  $(".np-top").addEventListener("touchstart", (e) => { swipeY = e.touches[0].clientY; }, { passive: true });
  $(".np-top").addEventListener("touchend", (e) => {
    if (swipeY != null && e.changedTouches[0].clientY - swipeY > 60) closeNp();
    swipeY = null;
  });

  // ---------- read aloud ----------
  let speaking = false;
  function stopSpeech() { if ("speechSynthesis" in window) speechSynthesis.cancel(); speaking = false; }
  function say(text) {
    if (!("speechSynthesis" in window)) { toast("Read-aloud isn't supported on this browser"); return; }
    if (speaking) { stopSpeech(); render(); return; }
    audio.pause();
    speechSynthesis.cancel();
    const voice = pickVoice();
    // Split into sentences; iOS cuts off very long utterances
    const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.trim());
      if (voice) u.voice = voice;
      u.lang = voice ? voice.lang : "en-GB"; u.rate = store.get("rate", 1);
      if (i === parts.length - 1) u.onend = () => { speaking = false; render(); };
      speechSynthesis.speak(u);
    });
    speaking = true; render();
  }
  const spokenMove = (m) => {
    const bp = Math.round(toBp(m, m.chg1d));
    const lvl = m.unit === "bp" ? `${Math.round(m.value)} basis points` : `${m.value.toFixed(2)} percent`;
    const mv = bp === 0 ? "unchanged" : `${bp > 0 ? "up" : "down"} ${Math.abs(bp)} basis point${Math.abs(bp) === 1 ? "" : "s"}`;
    return `${m.label.replace("(OAS)", "")} at ${lvl}, ${mv}.`;
  };
  function briefingText() {
    const d = new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" });
    const out = [`Good ${new Date().getHours() < 12 ? "morning" : "day"} Matty. Here's your DCM briefing for ${d}.`];
    const mk = DATA.market || [];
    if (mk.length) out.push("Markets. " + mk.map(spokenMove).join(" "));
    const iss = (DATA.new_issues || []).slice(0, 3);
    if (iss.length) out.push("New issues. " + iss.map((i) => i.title.replace(/[.]$/, "") + ".").join(" "));
    const dcm = (DATA.news || []).find((s) => s.id === "dcm");
    const top = (dcm?.items || []).slice(0, 4);
    if (top.length) out.push("D C M headlines. " + top.map((i) => i.title.replace(/[.]$/, "") + ".").join(" "));
    const ep = allEpisodes()[0];
    if (ep) out.push(`Newest episode: ${ep.show.name}, ${ep.title}.`);
    const { term: t, def } = termToday();
    if (t) out.push(`Term of the day: ${t}. ${def}`);
    out.push("That's it. Have a great day.");
    return out.join(" ");
  }

  // ---------- voices ----------
  function englishVoices() {
    if (!("speechSynthesis" in window)) return [];
    const q = (v) => (/premium|enhanced|natural|neural|siri/i.test(v.name) ? 0 : 1) + (/en-GB/i.test(v.lang) ? 0 : 0.5);
    return speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang)).sort((a, b) => q(a) - q(b) || a.name.localeCompare(b.name));
  }
  function pickVoice() {
    const all = englishVoices();
    const want = store.get("voice", "");
    return all.find((v) => v.voiceURI === want) || all.find((v) => /en-GB/i.test(v.lang)) || all[0] || null;
  }

  // ---------- bottom sheet ----------
  const sheet = document.createElement("div");
  sheet.className = "sheet-wrap"; sheet.hidden = true;
  sheet.innerHTML = `<div class="sheet-bg" data-close></div><div class="sheet" role="dialog" aria-modal="true"><div class="sheet-top" data-close><div class="grab"></div><button class="close" data-close aria-label="Close">✕</button></div><div class="sheet-body"></div></div>`;
  document.body.appendChild(sheet);
  const sheetBody = $(".sheet-body", sheet);
  function openSheet(html) {
    sheetBody.innerHTML = html; sheet.hidden = false; document.body.classList.add("locked");
    sheetBody.scrollTop = 0;
  }
  function closeSheet() { sheet.hidden = true; if (np.hidden) document.body.classList.remove("locked"); stopSpeech(); }
  sheet.addEventListener("click", (ev) => { if (ev.target.closest("[data-close]")) { ev.preventDefault(); closeSheet(); } });
  // Swipe the sheet's top bar down to close it, and Escape on keyboards
  let sheetY = null;
  $(".sheet-top", sheet).addEventListener("touchstart", (e) => { sheetY = e.touches[0].clientY; }, { passive: true });
  $(".sheet-top", sheet).addEventListener("touchend", (e) => {
    if (sheetY != null && e.changedTouches[0].clientY - sheetY > 50) closeSheet();
    sheetY = null;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!sheet.hidden) closeSheet(); else if (!np.hidden) closeNp();
  });

  // ---------- glossary helpers ----------
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  function findTerms(text) {
    const found = [];
    for (const g of GLOSSARY) {
      const names = [g.term.replace(/\s*\(.*\)$/, ""), ...(g.aliases || [])];
      const hit = names.some((n) => {
        const cs = n.length <= 4 && n === n.toUpperCase(); // short acronyms: match case exactly
        return new RegExp(`(^|[^A-Za-z])${reEsc(n)}([^A-Za-z]|$)`, cs ? "" : "i").test(text);
      });
      if (hit) found.push(g);
    }
    return found.slice(0, 8);
  }
  const termChips = (terms) => terms.length
    ? `<div class="tchips">${terms.map((g) => `<button class="tchip" data-term="${esc(g.term)}">${esc(g.term)}</button>`).join("")}</div>`
    : "";

  // Minimal, safe markdown: escape first, then **bold** and "- " bullets
  function md(text) {
    const lines = esc(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").split(/\n/);
    let html = "", inList = false;
    for (const raw of lines) {
      const l = raw.trim();
      if (/^[-•*]\s+/.test(l)) {
        if (!inList) { html += "<ul>"; inList = true; }
        html += `<li>${l.replace(/^[-•*]\s+/, "")}</li>`;
      } else {
        if (inList) { html += "</ul>"; inList = false; }
        if (l) html += `<p>${l.replace(/^#+\s*/, "")}</p>`;
      }
    }
    return html + (inList ? "</ul>" : "");
  }

  // ---------- Claude ----------
  const MODELS = [
    ["claude-opus-5-5", "Claude Opus 5.5 (best explanations)"],
    ["claude-sonnet-5-5", "Claude Sonnet 5.5 (faster, cheaper)"],
    ["claude-haiku-5-5", "Claude Haiku 5.5 (fastest, cheapest)"],
  ];
  const SYSTEM = `You explain finance news to Matty, a UK business student about to start a placement in the Debt Capital Markets (DCM) origination team at Citi in London.

Write in plain British English, like a friendly senior analyst explaining over coffee. Keep it short: under 170 words unless Matty asks for more. Use short paragraphs and at most four bullet points. No headings. When you use a specialist term, explain it in a few words the first time.

You only see the headline and sometimes a one-line summary, not the full article, because most sources are paywalled. Explain what the headline means and the likely context, but never invent specific facts that aren't given, such as deal sizes, spreads, banks involved or dates. If the answer depends on details you don't have, say so in one sentence.

When it helps, finish with one line that starts "DCM angle:" saying why a DCM banker would care.`;

  let AnthropicCls = null;
  async function claudeClient() {
    const key = store.get("apikey", "");
    if (!key) throw Object.assign(new Error("No API key"), { code: "nokey" });
    if (!AnthropicCls) ({ Anthropic: AnthropicCls } = await import("./vendor/anthropic-sdk-1.9.0.mjs"));
    return new AnthropicCls({ apiKey: key, dangerouslyAllowBrowser: true });
  }
  function friendlyError(e) {
    if (e.code === "nokey") return "nokey";
    const A = AnthropicCls;
    if (A && e instanceof A.AuthenticationError) return "Your API key was rejected. Check it in ⚙️ Settings.";
    if (A && e instanceof A.PermissionDeniedError) return "This key doesn't have access to that model. Try another model in ⚙️ Settings.";
    if (A && e instanceof A.RateLimitError) return "Too many requests for now. Wait a minute and try again.";
    if (A && e instanceof A.APIConnectionError) return "Couldn't reach Claude. Check your connection.";
    if (A && e instanceof A.APIError) return `Claude returned an error (${e.status ?? "unknown"}). Try again shortly.`;
    return "Something went wrong. Try again.";
  }
  // conv: messages array (kept so follow-up questions have context). onText streams text as it arrives.
  async function askClaude(conv, onText) {
    const client = await claudeClient();
    const model = store.get("model", "claude-opus-5-5");
    const params = {
      model, max_tokens: 2000, system: SYSTEM, messages: conv,
      output_config: { effort: "low" }, // short explanatory answers: keep them quick
    };
    if (model !== "claude-haiku-5-5") {
      // If a request is declined by a safety check, let the API retry it on a suitable fallback model
      params.betas = ["server-side-fallback-2026-07-01"];
      params.fallbacks = "default";
    }
    const stream = client.beta.messages.stream(params);
    let text = "";
    stream.on("text", (d) => { text += d; onText(text); });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw Object.assign(new Error("refused"), { code: "refusal" });
    conv.push({ role: "assistant", content: msg.content }); // keep the full content for follow-ups
    return msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  }

  const cacheGet = (k) => store.get("xcache", {})[k];
  function cacheSet(k, v) {
    const c = store.get("xcache", {});
    c[k] = v;
    const keys = Object.keys(c);
    if (keys.length > 120) keys.slice(0, keys.length - 120).forEach((x) => delete c[x]);
    store.set("xcache", c);
  }

  const noKeyHtml = `<div class="nokey">
      <b>Add your Claude API key to turn this on.</b>
      <p>It's pay-as-you-go: a typical explanation costs around 1p on Claude Opus 5.5, less on Sonnet or Haiku. Get a key at <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">platform.claude.com</a> (add a few pounds of credit and set a monthly limit), then paste it in ⚙️ Settings.</p>
      <button class="pill solid sm" id="goSettings">Open settings</button>
    </div>`;

  // ---------- free hand-off to the Claude app ----------
  const ABOUT_ME = "I'm a UK business student about to start a placement in the Debt Capital Markets (DCM) origination team at Citi in London. Please answer in plain British English, keep it short, and explain any jargon.";
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); return true; } catch { return false; }
  }
  // Opens claude.ai with the prompt pre-filled (the Claude app takes over if installed), and copies it as a backup
  // Mode "one": everything goes to one ongoing Claude chat (copied, then pasted there). Mode "new": a fresh chat each time.
  const oneChat = () => store.get("chatmode", "new") === "one";
  const intro = () => (oneChat() ? "" : ABOUT_ME + "\n\n");
  const SETUP_PROMPT = `${ABOUT_ME}\n\nThis chat is my DCM Daily study thread. From now on I'll paste in news stories, bond-market terms and podcast episodes from my DCM Daily app, each with a question. Keep every answer short and practical, explain jargon in plain English, and where useful end with one line starting "DCM angle:". Also connect new things to anything we've already discussed in this chat. Reply with a one-line hello to start.`;
  async function handoff(fullPrompt) {
    const copied = await copyText(fullPrompt);
    if (oneChat()) {
      const link = store.get("chatlink", "");
      if (link) window.open(link, "_blank", "noopener");
      toast(copied ? (link ? "Copied ✓ Paste it into your DCM chat" : "Copied ✓ Now paste it into your ⭐ DCM chat in Claude") : "Couldn't copy on this browser");
      return;
    }
    window.open("https://claude.ai/new?q=" + encodeURIComponent(fullPrompt), "_blank", "noopener");
    toast(copied ? "Opening Claude… (prompt copied too)" : "Opening Claude…");
  }
  const episodePrompt = (e) =>
    `${intro()}Podcast: ${e.show.name}, "${e.title}"${e.date ? " (" + new Date(e.date).toDateString() + ")" : ""}\nShow notes: ${(e.notes || e.summary || "(none)").slice(0, 700)}\n\nBased on the show notes, what will I learn from this episode, which bits matter most for DCM, and what terms should I know before listening? Keep it brief.`;
  const storyPrompt = (it, ask) =>
    `${intro()}Story: ${it.title}\nSource: ${it.publisher || "unknown"}${it.date ? ", " + new Date(it.date).toDateString() : ""}\nLink: ${it.link}${it.summary ? "\nSummary: " + it.summary : ""}\n\n${ask}`;
  const termPrompt = (name, g) =>
    `${intro()}Explain the bond-market term "${name}" simply, with one short example of how it comes up on a DCM deal.${g ? " (My glossary says: " + g.def + ")" : ""}`;

  // ---------- explain a story ----------
  function findStory(link) {
    const all = [
      ...(DATA.news || []).flatMap((s) => s.items), ...(DATA.new_issues || []),
      ...(DATA.watchlist || []).flatMap((w) => w.items), ...Object.values(state.saved),
    ];
    return all.find((i) => i.link === link);
  }
  const ACTIONS = [
    ["simple", "🧒 Explain simply", "Explain this story simply, as if I'm new to finance."],
    ["dcm", "🏦 Why it matters for DCM", "Why does this matter for debt capital markets? What would an origination team at a bank like Citi take from it?"],
    ["terms", "📖 Define the jargon", "List the specialist terms in this story and define each one in a single line."],
    ["interview", "🎤 Turn it into an interview answer", "Give me a 30-second answer I could say in an interview if asked about this story. Keep it natural, not scripted."],
  ];
  let explainConv = null;

  function openExplain(link) {
    const it = findStory(link);
    if (!it) return;
    stopSpeech();
    const terms = findTerms(`${it.title} ${it.summary || ""}`);
    const hasKey = !!store.get("apikey", "");
    explainConv = null;
    openSheet(`
      <div class="xhead">
        <div class="tag">✨ Explain this</div>
        <h3>${esc(it.title)}</h3>
        <div class="m">${esc(it.publisher || "")}${it.publisher ? " · " : ""}${ago(it.date)} · <a ${ext(it.link)}>Open article ↗</a></div>
      </div>
      ${terms.length ? `<div class="sub">Terms in this story <span>(tap for a quick definition)</span></div>${termChips(terms)}` : ""}
      <div class="sub">Ask Claude ${hasKey ? "" : "<span>(free: opens in your Claude app)</span>"}</div>
      <div class="xacts">${ACTIONS.map(([id, label]) => `<button class="chip" data-act="${id}">${label}${hasKey ? "" : " ↗"}</button>`).join("")}</div>
      <div id="xout"></div>
      <form id="xform" class="xform"><input id="xq" placeholder="Ask your own question about this story…" autocomplete="off"><button class="play-btn sm" aria-label="Ask">➤</button></form>
      <div class="arow"><button class="chip" id="xcopy">📋 Copy prompt</button>${hasKey ? `<button class="chip" id="xapp">Open in Claude app ↗</button>` : ""}</div>
      <div class="fine">${hasKey
        ? `Answers appear here using your API key. Claude sees the headline${it.summary ? " and summary" : ""} only.`
        : `Uses your existing Claude subscription, so there's nothing extra to pay. Want answers right here in the app instead? Add an API key in ⚙︎ Settings.`}</div>
    `);
    const out = $("#xout", sheet);
    const run = async (prompt, cacheKey) => {
      const cached = cacheKey && cacheGet(cacheKey);
      const block = document.createElement("div");
      block.className = "answer";
      block.innerHTML = `<div class="q">${esc(prompt)}</div><div class="a"><span class="dots">Thinking</span></div>`;
      out.appendChild(block);
      block.scrollIntoView({ behavior: "smooth", block: "start" });
      const a = $(".a", block);
      const finish = (text) => {
        a.innerHTML = md(text) + termChips(findTerms(text).filter((g) => !terms.includes(g))) +
          `<div class="arow"><button class="chip" data-speak>🔊 Read aloud</button></div>`;
        $("[data-speak]", a).onclick = () => say(text.replace(/\*\*/g, ""));
      };
      if (cached) { finish(cached); return; }
      if (!explainConv) {
        explainConv = [{ role: "user", content: `Story headline: ${it.title}\nSource: ${it.publisher || "unknown"}${it.date ? ", " + new Date(it.date).toDateString() : ""}\nSummary: ${it.summary || "(none)"}\n\n${prompt}` }];
      } else {
        explainConv.push({ role: "user", content: prompt });
      }
      try {
        const text = await askClaude(explainConv, (t) => { a.innerHTML = md(t); });
        finish(text);
        if (cacheKey && explainConv.length === 2) cacheSet(cacheKey, text);
      } catch (e) {
        explainConv.pop(); // drop the unanswered question so the conversation stays valid
        if (!explainConv.length) explainConv = null;
        const msg = e.code === "refusal" ? "Claude couldn't answer that one. Try rephrasing." : friendlyError(e);
        a.innerHTML = msg === "nokey" ? noKeyHtml : `<p class="err">${esc(msg)}</p>`;
        const go = $("#goSettings", a); if (go) go.onclick = openSettings;
      }
    };
    let lastAsk = ACTIONS[0][2];
    $("#xcopy", sheet).onclick = async () => toast((await copyText(storyPrompt(it, lastAsk))) ? "Prompt copied. Paste it into Claude." : "Couldn't copy on this browser");
    const appBtn = $("#xapp", sheet);
    if (appBtn) appBtn.onclick = () => handoff(storyPrompt(it, lastAsk));
    sheet.querySelectorAll("[data-act]").forEach((b) => {
      b.onclick = () => {
        const [id, label, prompt] = ACTIONS.find((x) => x[0] === b.dataset.act);
        lastAsk = prompt;
        if (!hasKey) { handoff(storyPrompt(it, prompt)); return; }
        run(prompt, `${link}|${id}|${store.get("model", "claude-opus-5-5")}`).then(() => {});
        b.disabled = true; b.textContent = label;
      };
    });
    $("#xform", sheet).onsubmit = (ev) => {
      ev.preventDefault();
      const q = $("#xq", sheet).value.trim();
      if (!q) return;
      $("#xq", sheet).value = "";
      lastAsk = q;
      if (!hasKey) { handoff(storyPrompt(it, q)); return; }
      run(q, null);
    };
  }

  // ---------- explain a term ----------
  function openTerm(name, autoAsk) {
    const g = GLOSSARY.find((x) => x.term === name);
    stopSpeech();
    openSheet(`
      <div class="xhead"><div class="tag">📖 Glossary</div><h3>${esc(name)}</h3></div>
      ${g ? `<div class="def">${esc(g.def)}</div>${g.ask ? `<div class="m" style="margin-top:8px">💬 Practise: ${esc(g.ask)}</div>` : ""}` : ""}
      <div class="arow"><button class="chip" id="tSpeak">🔊 Read aloud</button><button class="chip" id="tMore">✨ Explain more with an example</button></div>
      <div id="tout"></div>
    `);
    $("#tSpeak", sheet).onclick = () => {
      const clip = clipEp(DATA.audio && DATA.audio.glossary && DATA.audio.glossary[name], name);
      if (clip) play(clip); else say(`${name}. ${g ? g.def : ""}`);
    };
    const more = async () => {
      const out = $("#tout", sheet);
      $("#tMore", sheet).disabled = true;
      const key = `term|${name}|${store.get("model", "claude-opus-5-5")}`;
      const cached = cacheGet(key);
      const show = (t) => {
        out.innerHTML = `<div class="answer"><div class="a">${md(t)}<div class="arow"><button class="chip" data-speak>🔊 Read aloud</button></div></div></div>`;
        $("[data-speak]", out).onclick = () => say(t.replace(/\*\*/g, ""));
      };
      if (cached) return show(cached);
      out.innerHTML = `<div class="answer"><div class="a"><span class="dots">Thinking</span></div></div>`;
      try {
        const conv = [{ role: "user", content: `Explain the bond-market term "${name}" simply, with one short real-world style example of how it comes up on a DCM deal. ${g ? "Glossary definition for reference: " + g.def : ""}` }];
        const t = await askClaude(conv, (x) => { $(".a", out).innerHTML = md(x); });
        show(t); cacheSet(key, t);
      } catch (e) {
        const msg = e.code === "refusal" ? "Claude couldn't answer that one." : friendlyError(e);
        out.innerHTML = msg === "nokey" ? noKeyHtml : `<p class="err">${esc(msg)}</p>`;
        const go = $("#goSettings", out); if (go) go.onclick = openSettings;
        $("#tMore", sheet).disabled = false;
      }
    };
    const hasKey = !!store.get("apikey", "");
    if (!hasKey) $("#tMore", sheet).textContent = "✨ Explain more in Claude ↗";
    $("#tMore", sheet).onclick = () => (hasKey ? more() : handoff(termPrompt(name, g)));
    if (autoAsk && hasKey) more();
  }

  // ---------- settings ----------
  function openSettings() {
    const voices = englishVoices();
    const cur = pickVoice();
    const hasKey = !!store.get("apikey", "");
    const natural = store.get("natural", true);
    const model = store.get("model", "claude-opus-5-5");
    const b = DATA && DATA.briefing;
    openSheet(`
      <div class="xhead"><div class="tag">⚙️ Settings</div><h3>Voice and explanations</h3></div>

      <div class="sub">🎙️ Morning briefing voice</div>
      <label class="row-opt"><input type="checkbox" id="sNatural" ${natural ? "checked" : ""}>
        <span><b>Natural AI voice</b><br><small>${b && b.audio ? `Recorded fresh with each update (${esc((b.voice || "").replace(/^en-GB-|Neural$/g, ""))}, a British neural voice).` : "Not available in today's update, so the phone voice is used instead."}</small></span></label>

      <div class="fine">The natural voice also reads the headline lists and glossary definitions.</div>

      <div class="sub">📱 Phone voice <span>(for Claude's explanations)</span></div>
      <div id="voiceWrap">${voices.length ? `<select id="sVoice">${voices.map((v) => `<option value="${esc(v.voiceURI)}" ${cur && v.voiceURI === cur.voiceURI ? "selected" : ""}>${esc(v.name)} · ${esc(v.lang)}</option>`).join("")}</select>` : `<div class="fine">No voices found in this browser.</div>`}</div>
      <label class="row-opt"><span style="flex:1">Speed</span><input type="range" id="sRate" min="0.8" max="1.4" step="0.05" value="${store.get("rate", 1)}"></label>
      <button class="chip" id="sTest">🔊 Test voice</button>
      <details class="tip"><summary>Why can't I see my downloaded iPhone voice?</summary>
        <p><b>iPhone:</b> Apple doesn't let websites or home-screen web apps use the Premium and Enhanced voices you download in Settings (such as Jamie). Only the basic built-in voices appear here. That's why the briefing, headlines and glossary use the natural recorded voice instead. Claude's explanations are written on the spot, so they use one of the voices above. Tip: “Daniel” is the clearest built-in British voice.</p>
        <p><b>Android:</b> Settings → search “Text-to-speech” → Preferred engine: Speech Services by Google → ⚙️ → Install voice data → English (United Kingdom) → pick a voice.</p>
      </details>

      <div class="sub">💬 Where ✨ questions go</div>
      <label class="row-opt"><input type="radio" name="cm" value="new" ${!oneChat() ? "checked" : ""}><span><b>A new Claude chat each time</b><br><small>Opens Claude with the question already filled in.</small></span></label>
      <label class="row-opt"><input type="radio" name="cm" value="one" ${oneChat() ? "checked" : ""}><span><b>One DCM chat for everything</b><br><small>Copies the question so you paste it into the same chat, building one running study thread.</small></span></label>
      <div id="oneSetup" ${oneChat() ? "" : "hidden"}>
        <div class="fine"><b>Set it up once:</b> 1) Tap <i>Start my DCM chat</i> and send the message. 2) In Claude, star ⭐ that chat (or rename it “DCM Daily”) so it sits at the top. 3) From then on, ✨ copies each question; switch to Claude and paste it in.</div>
        <div class="arow"><button class="pill solid sm" id="sStart">Start my DCM chat ↗</button></div>
        <div class="fine">Optional: if you use Claude in Safari, paste that chat's web address here (claude.ai/chat/…) and the app will open it for you each time.</div>
        <input id="sLink" placeholder="https://claude.ai/chat/…" value="${esc(store.get("chatlink", ""))}" autocomplete="off">
      </div>

      <div class="sub">✨ Explanations by Claude</div>
      <div class="fine"><b>Free by default:</b> without a key, the ✨ buttons open your own Claude app with the question already written, so it's covered by your Claude subscription.</div>
      <div class="fine"><b>Optional:</b> to get answers inside this app instead, add an API key. It uses your own Anthropic API key, saved only on this phone. Pay-as-you-go, roughly 1p per explanation on Opus 5.5. Answers you've already had are saved, so reopening them is free. Set a monthly spend limit in the Claude Console to be safe.</div>
      <input id="sKey" type="password" placeholder="${hasKey ? "Key saved ✓ (paste to replace)" : "Paste your API key (sk-ant-…)"}" autocomplete="off">
      <select id="sModel">${MODELS.map(([id, label]) => `<option value="${id}" ${id === model ? "selected" : ""}>${label}</option>`).join("")}</select>
      <div class="arow">
        <button class="pill solid sm" id="sSave">Save</button>
        ${hasKey ? `<button class="chip" id="sRemove">Remove key</button>` : ""}
        <a class="chip" href="https://platform.claude.com/settings/keys" target="_blank" rel="noopener">Get a key ↗</a>
      </div>
      <div id="sMsg" class="fine"></div>

      <div class="sub">📖 Look up a term</div>
      <input id="sSearch" placeholder="Search ${GLOSSARY.length} DCM terms, or ask about any term…" autocomplete="off">
      <div id="sResults" class="tchips"></div>
    `);
    sheet.querySelectorAll("input[name=cm]").forEach((r) => (r.onchange = () => {
      store.set("chatmode", r.value); $("#oneSetup", sheet).hidden = r.value !== "one";
    }));
    $("#sStart", sheet).onclick = () => window.open("https://claude.ai/new?q=" + encodeURIComponent(SETUP_PROMPT), "_blank", "noopener");
    $("#sLink", sheet).onchange = (e) => {
      const v = e.target.value.trim();
      if (v && !/^https:\/\/claude\.ai\//.test(v)) { toast("That should be a claude.ai link"); return; }
      store.set("chatlink", v); toast(v ? "Chat link saved" : "Chat link removed");
    };
    const vSel = $("#sVoice", sheet);
    if (vSel) vSel.onchange = () => store.set("voice", vSel.value);
    $("#sRate", sheet).oninput = (e) => store.set("rate", parseFloat(e.target.value));
    $("#sNatural", sheet).onchange = (e) => store.set("natural", e.target.checked);
    $("#sTest", sheet).onclick = () => { stopSpeech(); say("Morning Matty. Investment grade spreads are 94 basis points, and the books on today's deals look healthy."); };
    $("#sModel", sheet).onchange = (e) => store.set("model", e.target.value);
    $("#sSave", sheet).onclick = () => {
      const k = $("#sKey", sheet).value.trim();
      store.set("model", $("#sModel", sheet).value);
      if (k) {
        if (!/^sk-ant-/.test(k)) { $("#sMsg", sheet).textContent = "That doesn't look like an Anthropic key (they start with sk-ant-)."; return; }
        store.set("apikey", k);
      }
      toast("Saved"); openSettings();
    };
    const rm = $("#sRemove", sheet);
    if (rm) rm.onclick = () => { store.set("apikey", ""); toast("Key removed"); openSettings(); };
    const search = $("#sSearch", sheet), res = $("#sResults", sheet);
    search.oninput = () => {
      const q = search.value.trim().toLowerCase();
      if (!q) { res.innerHTML = ""; return; }
      const hits = GLOSSARY.filter((g) => g.term.toLowerCase().includes(q) || (g.aliases || []).some((a) => a.toLowerCase().includes(q))).slice(0, 10);
      res.innerHTML = hits.map((g) => `<button class="tchip" data-term="${esc(g.term)}">${esc(g.term)}</button>`).join("") +
        `<button class="tchip ask" id="sAsk">✨ Ask Claude about “${esc(search.value.trim())}”</button>`;
      $("#sAsk", res).onclick = () => openTerm(search.value.trim(), true);
    };
  }
  // Voices load asynchronously on some browsers
  // Voices load asynchronously on some browsers: refresh the list if settings is open
  if ("speechSynthesis" in window) speechSynthesis.onvoiceschanged = () => {
    const wrap = document.getElementById("voiceWrap");
    if (!wrap || sheet.hidden) return;
    const cur = pickVoice();
    wrap.innerHTML = `<select id="sVoice">${englishVoices().map((v) => `<option value="${esc(v.voiceURI)}" ${cur && v.voiceURI === cur.voiceURI ? "selected" : ""}>${esc(v.name)} · ${esc(v.lang)}</option>`).join("")}</select>`;
    $("#sVoice", wrap).onchange = (e) => store.set("voice", e.target.value);
  };

  // ---------- events ----------
  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-tab],[data-go],[data-play],[data-show],[data-sec],[data-save],[data-explain],[data-askterm],[data-term],[data-lv],[data-epclaude],#brief,#readNews,#refresh,#settings");
    if (!el) return;
    if (el.dataset.tab || el.dataset.go) {
      state.tab = el.dataset.tab || el.dataset.go; store.set("tab", state.tab);
      render(); window.scrollTo({ top: 0, behavior: "smooth" });
    } else if (el.dataset.play) {
      ev.preventDefault(); play(el.dataset.play);
    } else if (el.dataset.show) {
      state.show = el.dataset.show; store.set("show", state.show); render();
    } else if (el.dataset.sec) {
      state.newsSec = el.dataset.sec; store.set("newsSec", state.newsSec); render();
    } else if (el.dataset.save) {
      const k = el.dataset.save;
      if (state.saved[k]) delete state.saved[k];
      else {
        const all = [...(DATA.news || []).flatMap((s) => s.items), ...(DATA.new_issues || [])];
        const it = all.find((i) => i.link === k);
        if (it) state.saved[k] = { title: it.title, link: it.link, publisher: it.publisher, date: it.date, summary: it.summary };
      }
      store.set("saved", state.saved); render();
    } else if (el.dataset.lv) {
      store.set("listenView", el.dataset.lv); render();
    } else if (el.dataset.epclaude) {
      const e = allEpisodes().find((x) => x.audio === el.dataset.epclaude);
      if (e) handoff(episodePrompt(e));
    } else if (el.dataset.explain) {
      ev.preventDefault(); openExplain(el.dataset.explain);
    } else if (el.dataset.askterm) {
      openTerm(el.dataset.askterm, true);
    } else if (el.dataset.term) {
      openTerm(el.dataset.term, false);
    } else if (el.id === "settings") {
      openSettings();
    } else if (el.id === "brief") {
      const b = briefingEp();
      if (b) play(b.audio); else say(briefingText());
    } else if (el.id === "readNews") {
      const sec = (DATA.news || []).find((x) => x.id === state.newsSec);
      const clip = clipEp(DATA.audio && DATA.audio.headlines && DATA.audio.headlines[state.newsSec],
        `Headlines: ${state.newsSec === "all" ? "all news" : sec ? sec.title : ""}`);
      if (clip) { play(clip); return; }
      const items = [...view.querySelectorAll(".item .t")].slice(0, 10).map((n) => n.textContent.replace(/[.]$/, "") + ".");
      say(items.join(" "));
    } else if (el.id === "refresh") {
      load(true);
    }
  });

  // Refresh when coming back to the app after a while
  let hiddenAt = 0;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (Date.now() - hiddenAt > 30 * 60 * 1000) load(false);
  });

  // Fall back to the app icon if podcast artwork fails to load
  document.addEventListener("error", (ev) => {
    const img = ev.target;
    if (img.tagName === "IMG" && !img.dataset.fb) { img.dataset.fb = "1"; img.src = "icons/icon-192.png"; }
  }, true);

  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
  if ("speechSynthesis" in window) speechSynthesis.getVoices();
  render();
  load(false);
})();
