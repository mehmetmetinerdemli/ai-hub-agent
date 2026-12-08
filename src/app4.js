/* ================= Calendar Guard ================= */
/* Scenario clock: the evening of 18 November 2026, when an invite went out for the wrong day. */
const CG_NOW = "2026-11-18T22:10";
const CG_TODAY = CG_NOW.slice(0, 10);
const TZ = { "Europe/Brussels": 1, "Europe/Berlin": 1, "Europe/Paris": 1, "Europe/Warsaw": 1, "Europe/London": 0, "Asia/Dubai": 4 };
const HOME_TZ = "Europe/Brussels", WORK_FROM = 8, WORK_TO = 18;
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

const pad = n => String(n).padStart(2, "0");
const parseLocal = s => new Date(s + ":00");
const fmtLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/* the analyst's existing calendar */
const CG_BUSY = (() => {
  const out = []; const d = parseLocal("2026-11-16T00:00");
  for (let i = 0; i < 21; i++) {
    const iso = fmtLocal(d).slice(0, 10);
    if (d.getDay() % 6) out.push({ title: "Daily stand-up", start: iso + "T09:00", min: 15 });
    d.setDate(d.getDate() + 1);
  }
  return out.concat([
    { title: "Weekly catch-up", start: "2026-11-24T10:00", min: 30 },
    { title: "Lectures, Thomas More", start: "2026-11-23T13:00", min: 240 },
    { title: "Town hall, on-site AV support", start: "2026-11-26T14:00", min: 120 },
    { title: "HAM upload sync", start: "2026-11-27T11:00", min: 45 },
  ]);
})();

/* invites waiting to be sent */
const CG_DRAFTS = [
  { id: "CG-01", title: "Intro call, new project", with: [{ name: "Colleague in Germany", tz: "Europe/Berlin", remote: true }], start: "2026-11-18T14:30", min: 30, teams: true,
    thread: [["Colleague in Germany", "This week is quite busy in my calendar, but I'd suggest a call on Monday or Wednesday afternoon. Please send me a Teams invite."], ["You", "I'll send you a Teams invite for Wednesday 25 November at 14:30."]] },
  { id: "CG-02", title: "Laptop swap, Bram Claes", with: [{ name: "Bram Claes", tz: "Europe/Brussels" }], start: "2026-11-26T14:30", min: 45, teams: false,
    thread: [["Bram Claes", "Thursday 26 November in the afternoon works for me. I'll bring the old laptop."]] },
  { id: "CG-03", title: "Stock transfer call, Dubai stockroom", with: [{ name: "Omar Al Mansoori", tz: "Asia/Dubai", remote: true }], start: "2026-11-27T16:30", min: 30, teams: true,
    thread: [["Omar Al Mansoori", "Friday 27 November works, any time that suits you."]] },
  { id: "CG-04", title: "Laptop swap, Lotte Peeters", with: [{ name: "Lotte Peeters", tz: "Europe/Brussels" }], start: "2026-11-28T09:30", min: 45, teams: false,
    thread: [["Lotte Peeters", "Any morning next week works for me."]] },
  { id: "CG-05", title: "Service review prep with the team lead", with: [{ name: "Team lead", tz: "Europe/Paris", remote: true }], start: "2026-11-24T11:00", min: 60, teams: false,
    thread: [["Team lead", "Tuesday 24 November at 11:00 is fine, I'll join remotely from France."]] },
  { id: "CG-06", title: "Monthly service review", with: [{ name: "Site owner", tz: "Europe/Brussels" }], start: "2026-11-25T10:00", min: 60, teams: true,
    thread: [["Site owner", "Let's keep Wednesday 25 November at 10:00."]] },
];

const addMin = (s, m) => { const d = parseLocal(s); d.setMinutes(d.getMinutes() + m); return fmtLocal(d); };
const niceWhen = s => { const d = parseLocal(s); return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) + ", " + s.slice(11); };
const cgInvite = d => Object.assign({}, d, S.cg[d.id] || {});

/* what the conversation agreed: pattern match by default, AI reading when it has run */
function cgPattern(d) {
  const txt = d.thread.map(t => t[1]).join("\n"); const re = new RegExp(`(\\d{1,2})\\s+(${MONTHS.join("|")})(?:\\s+(?:at\\s+)?(\\d{1,2})[.:](\\d{2}))?`, "ig");
  let m, last = null; while ((m = re.exec(txt))) last = m;
  if (!last) return { date: null, time: null, source: "pattern" };
  return { date: `2026-${pad(MONTHS.indexOf(last[2].toLowerCase()) + 1)}-${pad(+last[1])}`, time: last[3] ? `${pad(+last[3])}:${last[4]}` : null, source: "pattern" };
}
const cgAgreed = d => (S.cgAi && S.cgAi[d.id]) || cgPattern(d);

function cgCheck(d) {
  const inv = cgInvite(d), ag = cgAgreed(d), issues = [];
  const date = inv.start.slice(0, 10), time = inv.start.slice(11), end = addMin(inv.start, inv.min), wd = parseLocal(inv.start).getDay();
  if (ag.date && ag.date !== date) issues.push({ sev: "crit", what: "Wrong day", why: `The conversation says ${niceWhen(ag.date + "T" + (ag.time || time)).split(",")[0]}, the invite says ${niceWhen(inv.start).split(",")[0]}.`, fix: { start: ag.date + "T" + (ag.time || time) } });
  else if (ag.time && ag.time !== time) issues.push({ sev: "serious", what: "Wrong time", why: `The conversation says ${ag.time}, the invite says ${time}.`, fix: { start: date + "T" + ag.time } });
  if (inv.start < CG_NOW) issues.push({ sev: "crit", what: "Already in the past", why: `It starts ${niceWhen(inv.start)}. It is now ${niceWhen(CG_NOW)}.`, fix: ag.date && ag.date !== date ? null : { start: (() => { const x = parseLocal(inv.start); do x.setDate(x.getDate() + 1); while (!(x.getDay() % 6)); return fmtLocal(x); })() } });
  if (!(wd % 6)) issues.push({ sev: "warn", what: "Falls on a weekend", why: `${parseLocal(inv.start).toLocaleDateString("en-GB", { weekday: "long" })} is not a working day.`, fix: { start: (() => { const x = parseLocal(inv.start); while (!(x.getDay() % 6)) x.setDate(x.getDate() + 1); return fmtLocal(x); })() } });
  const clash = CG_BUSY.find(b => b.start < end && addMin(b.start, b.min) > inv.start);
  if (clash) issues.push({ sev: "serious", what: "Clashes with your calendar", why: `Overlaps "${clash.title}", ${clash.start.slice(11)} to ${addMin(clash.start, clash.min).slice(11)}.`, fix: { start: addMin(clash.start, clash.min) } });
  inv.with.forEach(p => {
    const off = (TZ[p.tz] ?? 1) - TZ[HOME_TZ]; const h0 = parseLocal(inv.start).getHours() + parseLocal(inv.start).getMinutes() / 60 + off, h1 = h0 + inv.min / 60;
    if (h0 < WORK_FROM || h1 > WORK_TO) { const latest = WORK_TO - inv.min / 60 - off; const hh = Math.floor(latest), mm = Math.round((latest - hh) * 60); issues.push({ sev: "warn", what: "Outside their working hours", why: `${inv.start.slice(11)} in Brussels is ${pad(Math.floor(h0))}:${pad(Math.round((h0 % 1) * 60))} for ${p.name} (${p.tz.split("/")[1]}).`, fix: { start: date + "T" + pad(hh) + ":" + pad(mm - (mm % 15)) } }); }
  });
  if (inv.with.some(p => p.remote) && !inv.teams) issues.push({ sev: "warn", what: "No Teams link", why: "Someone is joining remotely and the invite has no meeting link.", fix: { teams: true } });
  const o = { crit: 0, serious: 1, warn: 2 }; return { inv, ag, issues: issues.sort((a, b) => o[a.sev] - o[b.sev]) };
}
const cgOpen = () => CG_DRAFTS.filter(d => !(S.cg[d.id] && S.cg[d.id].sent));
const cgFlagged = () => cgOpen().filter(d => cgCheck(d).issues.length).length;

/* week view of the invite against the calendar */
function cgWeek(r) {
  const inv = r.inv, fix = r.issues.find(i => i.fix && i.fix.start), mon = parseLocal(inv.start); mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7)); mon.setHours(0, 0, 0, 0);
  const W = 560, H = 380, L = 40, T = 26, B = 6, cw = (W - L) / 7, y = h => T + (H - T - B) * (h - 7.5) / 11, days = [];
  for (let i = 0; i < 7; i++) { const x = new Date(mon); x.setDate(x.getDate() + i); days.push(fmtLocal(x).slice(0, 10)); }
  const blk = (s, min, cls, label) => { const i = days.indexOf(s.slice(0, 10)); if (i < 0) return ""; const h = +s.slice(11, 13) + +s.slice(14) / 60; return `<g class="${cls}"><rect x="${L + i * cw + 3}" y="${y(h)}" width="${cw - 6}" height="${Math.max(10, y(h + min / 60) - y(h))}" rx="5"/><text x="${L + i * cw + 8}" y="${y(h) + 11.5}">${esc(label)}</text></g>`; };
  let g = ""; for (let h = 8; h <= 18; h += 2) g += `<line x1="${L}" x2="${W}" y1="${y(h)}" y2="${y(h)}" class="gl"/><text x="${L - 6}" y="${y(h) + 4}" text-anchor="end">${pad(h)}:00</text>`;
  const heads = days.map((d, i) => `<text x="${L + i * cw + cw / 2}" y="14" text-anchor="middle" class="${d === CG_TODAY ? "today" : ""}">${parseLocal(d + "T00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric" })}</text>${i > 4 ? `<rect x="${L + i * cw}" y="${T}" width="${cw}" height="${H - T - B}" class="we"/>` : ""}`).join("");
  const busy = CG_BUSY.map(b => blk(b.start, b.min, "busy", b.min >= 60 ? b.title.split(",")[0] : "")).join("");
  const sugg = fix && fix.fix.start.slice(0, 10) >= days[0] && fix.fix.start.slice(0, 10) <= days[6] ? blk(fix.fix.start, inv.min, "sugg", "suggested") : "";
  return `<svg class="week" viewBox="0 0 ${W} ${H}" role="img" aria-label="Week view with the invite and your existing meetings">${heads}${g}${busy}${sugg}${blk(inv.start, inv.min, r.issues.length ? "inv bad" : "inv ok", "this invite")}</svg>${fix && !sugg ? `<p class="hint">Suggested slot is in another week: ${niceWhen(fix.fix.start)}.</p>` : ""}`;
}

VIEWS.calendar = () => {
  const sel = CG_DRAFTS.find(d => d.id === U.cg) || CG_DRAFTS[0], r = cgCheck(sel), st = S.cg[sel.id] || {}, run = U.run["cg" + sel.id];
  const caught = (S.cgCaught || 0), sent = CG_DRAFTS.filter(d => S.cg[d.id] && S.cg[d.id].sent).length;
  return `${head("Calendar Guard", ["AI reads the thread", "Rules check the invite"], "Checks every meeting invite against the conversation and your calendar before it goes out.", [stat(cgOpen().length, "invites waiting"), stat(cgFlagged(), "need a fix", cgFlagged() ? "crit" : "good"), stat(caught, "mistakes caught", "good")])}
  <div class="grid split">
    <div class="card"><h2>Invites waiting to be sent</h2><table><tr><th>Invite</th><th>When</th><th>Check</th></tr>${CG_DRAFTS.map(d => { const x = cgCheck(d), s = S.cg[d.id] || {}; return `<tr class="click ${d.id === sel.id ? "sel" : ""}" data-act="cgSel" data-id="${d.id}"><td>${esc(d.title)}</td><td class="mono">${niceWhen(x.inv.start)}</td><td>${s.sent ? pill(s.anyway ? "crit" : "good", s.anyway ? "Sent anyway" : "Sent") : x.issues.length ? pill(x.issues[0].sev, x.issues.length + (x.issues.length > 1 ? " issues" : " issue")) : pill("good", "Ready")}</td></tr>`; }).join("")}</table></div>
    <div class="card">
      <div class="row sp"><h2>${esc(sel.title)}</h2><span class="mono">${sel.id}</span></div>
      <dl class="kv"><dt>Invite</dt><dd>${niceWhen(r.inv.start)} to ${addMin(r.inv.start, r.inv.min).slice(11)} \u00b7 ${r.inv.min} min${r.inv.teams ? " \u00b7 Teams" : ""}</dd><dt>With</dt><dd>${r.inv.with.map(p => esc(p.name) + (p.remote ? " (remote, " + p.tz.split("/")[1] + ")" : "")).join(", ")}</dd><dt>Agreed</dt><dd>${r.ag.date ? niceWhen(r.ag.date + "T" + (r.ag.time || "00:00")).split(",")[0] + (r.ag.time ? ", " + r.ag.time : "") : "no fixed date in the thread"} <span class="hint">read by ${r.ag.source === "ai" ? "AI" : "pattern match"}</span></dd></dl>
      <details ${r.issues.some(i => i.what.startsWith("Wrong")) ? "open" : ""}><summary>Conversation</summary>${sel.thread.map(t => `<div class="msg" style="margin-bottom:6px"><small>${esc(t[0])}</small>${esc(t[1])}</div>`).join("")}</details>
      ${cgWeek(r)}
      ${st.sent ? `<p>${pill(st.anyway ? "crit" : "good", st.anyway ? "Sent anyway" : "Sent")}</p>` :
      `${r.issues.length ? `<div class="trace">${r.issues.map(i => `<div class="step ${i.sev === "warn" ? "human" : "err"}"><b>${esc(i.what)}</b><span>${esc(i.why)}</span></div>`).join("")}</div>` : `<p>${pill("good", "All checks passed")} <span class="hint">Right day, right time, no clashes, working hours for everyone.</span></p>`}
      <div class="row">${r.issues.length ? `<button class="btn pri" data-act="cgFix" data-id="${sel.id}">Fix ${r.issues.length > 1 ? "everything" : "it"}</button><button class="btn" data-act="cgSend" data-id="${sel.id}" data-anyway="1">Send anyway</button>` : `<button class="btn pri" data-act="cgSend" data-id="${sel.id}">Send invite</button>`}${aiBtn("cgRead", r.ag.source === "ai" ? "Read again with AI" : "Read thread with AI", `data-id="${sel.id}"`, "")}</div>
      ${run && run.busy ? `<p class="hint">Reading the conversation\u2026</p>` : ""}${run && run.err ? `<p class="down">${esc(run.err)}</p>` : ""}`}
    </div>
  </div>`;
};
ACT.cgSel = d => { U.cg = d.id; render(); };
ACT.cgFix = d => {
  const draft = CG_DRAFTS.find(x => x.id === d.id); let n = 0, before = cgCheck(draft).issues.length;
  for (let k = 0; k < 6; k++) { const r = cgCheck(draft), f = r.issues.find(i => i.fix); if (!f) break; S.cg[d.id] = Object.assign({}, S.cg[d.id], f.fix); n++; }
  const left = cgCheck(draft).issues.length; S.cgCaught = (S.cgCaught || 0) + (before - left);
  log("Calendar Guard", `${draft.title}: ${before - left} issue${before - left === 1 ? "" : "s"} fixed, now ${niceWhen(cgInvite(draft).start)}${left ? ", " + left + " left for you" : ""}`); handled("calendar"); render();
};
ACT.cgSend = d => {
  const draft = CG_DRAFTS.find(x => x.id === d.id); S.cg[d.id] = Object.assign({}, S.cg[d.id], { sent: true, anyway: !!d.anyway });
  log("Calendar Guard", d.anyway ? `${draft.title}: sent despite open issues` : `${draft.title}: invite sent for ${niceWhen(cgInvite(draft).start)}`, d.anyway ? "err" : "info"); save(); render();
};
ACT.cgRead = async d => {
  const draft = CG_DRAFTS.find(x => x.id === d.id), key = "cg" + d.id; U.run[key] = { busy: true }; render();
  try {
    const out = await ask(`Today is ${parseLocal(CG_NOW).toLocaleDateString("en-GB", { weekday: "long" })} ${CG_TODAY}. Read the email conversation and find the meeting date and time the people agreed on, as the latest message states it. Answer with JSON only: {"date": "YYYY-MM-DD" or null, "time": "HH:MM" or null}. Use null when the conversation does not fix a specific date or time.

${draft.thread.map(t => t[0] + ": " + t[1]).join("\n")}`);
    const j = parseJSON(out); S.cgAi = S.cgAi || {};
    S.cgAi[d.id] = { date: /^\d{4}-\d\d-\d\d$/.test(j.date || "") ? j.date : null, time: /^\d\d:\d\d$/.test(j.time || "") ? j.time : null, source: "ai" };
    log("Calendar Guard", `${draft.title}: AI read the thread as ${S.cgAi[d.id].date || "no fixed date"}${S.cgAi[d.id].time ? " " + S.cgAi[d.id].time : ""}`); U.run[key] = null;
  } catch (e) { U.run[key] = { err: e.code ? aiErr(e) : aiErr({ message: e.message }) }; }
  save(); render();
};
