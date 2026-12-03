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

  // ---------- glossary: term of the day ----------
  const GLOSSARY = [
    ["New issue concession (NIC)", "The extra yield a new bond offers over the issuer's existing bonds trading in the secondary market. It's the 'discount' that pulls investors into a new deal.", "If a deal prices with a negative NIC, what does that tell you about demand?"],
    ["Initial price thoughts (IPTs)", "The first indicative spread or yield the syndicate desk announces when a deal opens. Guidance then tightens as the order book builds.", "Why do books usually tighten from IPTs to final pricing?"],
    ["Oversubscription / book cover", "Total orders divided by deal size. A $1bn deal with a $4bn book is 4x covered.", "Is a very high cover always good for the issuer?"],
    ["Option-adjusted spread (OAS)", "The yield spread of a bond over government bonds, adjusted for any embedded options like calls. Index OAS is how the market tracks credit risk premium.", "What would make IG OAS tighten?"],
    ["Mid-swaps (MS)", "The benchmark most euro and many sterling corporate and FIG bonds are priced against: e.g. 'MS+95bp'.", "Why do euro deals price over mid-swaps and dollar deals over Treasuries?"],
    ["Reverse Yankee", "A US company issuing bonds in euros or sterling rather than dollars, often to tap cheaper funding or match foreign assets.", "When does a reverse Yankee make sense for a US issuer?"],
    ["Bookrunner vs co-manager", "Bookrunners run the order book and allocations and earn most of the fee. Co-managers are smaller roles that help distribution.", "How does a bank win a bookrunner mandate?"],
    ["Mandate announcement", "The public 'Issuer X has mandated banks A, B, C' screen message that usually precedes investor calls and a deal.", "What's typically in a mandate announcement?"],
    ["Roadshow / investor calls", "Meetings where the issuer explains its credit story to investors before a debut or unusual deal.", "Why would a frequent issuer skip a roadshow?"],
    ["Tenor", "The time until a bond matures (e.g. 5-year, 10-year). Issuers pick tenors to match their funding needs and investor demand.", "Why might an issuer choose a 30-year over a 10-year?"],
    ["Make-whole call", "A clause letting the issuer repay early by paying investors the present value of remaining payments, discounted at government yield plus a small spread.", "Why is a make-whole call friendly to investors?"],
    ["Covenants", "Promises in the bond terms that restrict the issuer. HY bonds have many (debt limits, asset sale rules); IG bonds have few.", "Why do IG investors accept so few covenants?"],
    ["Investment grade vs high yield", "IG is rated BBB-/Baa3 or higher; HY (junk) is below. The line matters because many funds can only hold IG.", "What is a 'fallen angel'?"],
    ["SSA", "Sovereigns, supranationals and agencies: e.g. the EU, EIB, KfW, World Bank. Huge, frequent issuers and a core European DCM franchise.", "Why are SSA deals priced so tightly?"],
    ["FIG", "Financial institutions group: banks, insurers and asset managers. Banks issue senior preferred, senior non-preferred, Tier 2 and AT1 debt.", "Why does a bank issue AT1?"],
    ["AT1 (Additional Tier 1)", "Perpetual bank bonds that can be written down or converted to equity if capital falls too low. High yield, high risk; Credit Suisse's 2023 write-off is the famous case.", "What did the Credit Suisse AT1 write-down teach the market?"],
    ["Green bond", "A bond whose proceeds go to eligible environmental projects under a published framework, usually aligned with ICMA's Green Bond Principles.", "What is the 'greenium' and does it exist?"],
    ["Sustainability-linked bond", "A bond whose coupon steps up if the issuer misses stated sustainability targets. Proceeds can be used for anything.", "How does an SLB differ from a green bond?"],
    ["Rule 144A / Reg S", "US private placement rules. 144A lets issuers sell to large US institutions without full SEC registration; Reg S covers sales outside the US.", "Why do many European issuers sell 144A/Reg S dollar bonds?"],
    ["Yankee bond", "A dollar bond sold in the US by a non-US issuer.", "Why would a European bank issue Yankees?"],
    ["Liability management", "Tender offers, exchanges and buybacks an issuer uses to reshape its debt, often alongside a new issue.", "Why pair a tender offer with a new bond?"],
    ["Rating agencies", "S&P, Moody's and Fitch. Ratings drive pricing and which investors can buy. DCM teams often work with rating advisory colleagues.", "How might a downgrade change an issuer's funding plan?"],
    ["Debut issuer", "A company issuing public bonds for the first time. Needs ratings, documentation, a roadshow and usually pays a bigger concession.", "What makes a debut deal harder to execute?"],
    ["Spread vs yield", "Yield is the total return; spread is the extra yield over a benchmark. Issuers care about the all-in yield, investors often think in spread.", "If Treasuries rally 20bp and spreads widen 10bp, what happens to an issuer's all-in cost?"],
    ["Primary vs secondary market", "Primary is where new bonds are sold to investors; secondary is where existing bonds trade. New-issue pricing is set off secondary levels.", "How does secondary performance after a deal reflect on the bookrunners?"],
    ["Hybrid capital", "Deeply subordinated corporate bonds that rating agencies treat partly as equity. Used by utilities and telcos to protect ratings.", "Why would a utility issue a hybrid?"],
    ["Medium-term note (MTN) programme", "A shelf framework that lets frequent issuers launch bonds quickly using pre-agreed documentation.", "Why do frequent issuers keep an MTN programme?"],
    ["Fixed vs floating rate (FRN)", "Fixed bonds pay a set coupon; FRNs pay a benchmark (like SOFR or SONIA) plus a margin. FRN demand rises when rates are expected to stay high.", "When would investors prefer FRNs?"],
    ["Pricing day timeline", "Typical day: mandate and IPTs in the morning, books open, guidance revised, books close, final terms set, then allocations and pricing in the afternoon.", "Walk through a deal day in 60 seconds."],
    ["League tables", "Rankings of banks by volume of deals led, compiled by Dealogic, LSEG and Bloomberg. Banks use them to pitch for mandates.", "Why do league tables matter to clients?"],
  ];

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
    return GLOSSARY[day % GLOSSARY.length];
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
      <button class="save ${on ? "on" : ""}" data-save="${esc(key)}" aria-label="Save for later">${on ? "★" : "☆"}</button>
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
    const [term, def, ask] = termToday();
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

      <section class="card term">
        <div class="tag">Term of the day</div>
        <h3>${esc(term)}</h3>
        <p>${esc(def)}</p>
        <div class="ask">💬 Practise: ${esc(ask)}</div>
      </section>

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

  function renderListen() {
    const shows = DATA.podcasts || [];
    let eps = allEpisodes();
    if (state.show !== "all") eps = eps.filter((e) => e.show.id === state.show);
    const sel = shows.find((s) => s.id === state.show);
    view.innerHTML = `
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
      ${sel ? `<div class="card" style="margin:8px 0 12px"><div style="font-size:14px;line-height:1.45">${esc(sel.why)}</div>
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
            ${w.items.map((it) => `<a class="hl" ${ext(it.link)}><div class="t">${esc(it.title)}</div><div class="m">${esc(it.publisher)} · ${ago(it.date)}</div></a>`).join("") || `<div class="why">Quiet this week.</div>`}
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

  function findEp(url) { return allEpisodes().find((e) => e.audio === url); }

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
  };
  $(".player-bar").onclick = (ev) => {
    if (!audio.duration) return;
    const r = ev.currentTarget.getBoundingClientRect();
    audio.currentTime = ((ev.clientX - r.left) / r.width) * audio.duration;
  };

  // ---------- read aloud ----------
  let speaking = false;
  function stopSpeech() { if ("speechSynthesis" in window) speechSynthesis.cancel(); speaking = false; }
  function say(text) {
    if (!("speechSynthesis" in window)) { toast("Read-aloud isn't supported on this browser"); return; }
    if (speaking) { stopSpeech(); render(); return; }
    audio.pause();
    speechSynthesis.cancel();
    const voices = speechSynthesis.getVoices();
    const voice = voices.find((v) => /en-GB/i.test(v.lang) && /Daniel|Serena|Kate|Google UK/i.test(v.name)) || voices.find((v) => /en-GB/i.test(v.lang));
    // Split into sentences; iOS cuts off very long utterances
    const parts = text.match(/[^.!?]+[.!?]*/g) || [text];
    parts.forEach((p, i) => {
      const u = new SpeechSynthesisUtterance(p.trim());
      if (voice) u.voice = voice;
      u.lang = "en-GB"; u.rate = 1.02;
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
    const [t, def] = termToday();
    out.push(`Term of the day: ${t}. ${def}`);
    out.push("That's it. Have a great day.");
    return out.join(" ");
  }

  // ---------- events ----------
  document.addEventListener("click", (ev) => {
    const el = ev.target.closest("[data-tab],[data-go],[data-play],[data-show],[data-sec],[data-save],#brief,#readNews,#refresh");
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
    } else if (el.id === "brief") {
      say(briefingText());
    } else if (el.id === "readNews") {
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
