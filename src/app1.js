"use strict";
const D = JSON.parse(document.getElementById("data").textContent);
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const P = Object.fromEntries(D.people.map(p => [p.id, p]));
const SITE = Object.fromEntries(D.sites.map(s => [s.code, s]));
const A = Object.fromEntries(D.assets.map(a => [a.id, a]));
const TODAY = new Date(D.today + "T00:00:00");
const dt = iso => new Date(iso + "T00:00:00");
const daysAgo = iso => Math.round((TODAY - dt(iso)) / 864e5);
const fmtD = iso => dt(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
const wd = iso => dt(iso).toLocaleDateString("en-GB", { weekday: "long" });
const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 : 0;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const num = n => Number(n).toLocaleString("en-GB");

/* ---------- state (one viewer's session; resets with "Reset demo") ---------- */
const KEY = "aihub-concept-1";
const fresh = () => ({ log: [], approvals: [], handled: {}, cases: {}, slots: {}, evals: {}, assume: {}, tasks: {}, onb: {}, reserved: {}, tick: {}, review: {}, cg: {}, cgAi: {}, cgCaught: 0, rate: 45, outage: false, seq: 1 });
let S = fresh();
try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(fresh(), JSON.parse(raw)); } catch (e) { }
const LOCAL = window.HUB_LOCAL || null;
let saveT = 0;
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { } if (LOCAL) { clearTimeout(saveT); saveT = setTimeout(() => fetch("/api/state", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ state: S }) }).catch(() => { }), 400); } };
function log(agent, text, kind = "info") {
  S.log.unshift({ t: new Date().toTimeString().slice(0, 5), agent, text, kind });
  S.log = S.log.slice(0, 200); save();
  if (LOCAL) fetch("/api/audit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ agent, kind, text }) }).catch(() => { });
}
function handled(k, n = 1) { S.handled[k] = (S.handled[k] || 0) + n; save(); }
function addApproval(a) { a.id = "AP-" + String(S.seq++).padStart(3, "0"); a.status = "Pending"; S.approvals.unshift(a); save(); return a; }

/* ---------- time-saving assumptions (editable on the Evidence page) ---------- */
const tickYear = Math.round(D.monthly.reduce((a, m) => a + m.opened, 0));
const incYear = Math.round(D.monthly.reduce((a, m) => a + m.incidents, 0));
const users = D.sites.reduce((a, s) => a + s.users, 0);
const ASSUME = [
  { k: "lifecycle", name: "Lifecycle Agent", unit: "user replies handled", vol: Math.round(users / 4 * 1.6), manual: 6, ai: 1, src: "4-year refresh on " + num(users) + " users, 1.6 replies per device" },
  { k: "triage", name: "Ticket Copilot", unit: "tickets triaged and summarised", vol: tickYear, manual: 2.5, ai: 0.5, src: "12 months of ticket volume in the dataset" },
  { k: "kb", name: "Knowledge Finder", unit: "fix look-ups", vol: Math.round(incYear * 0.2), manual: 8, ai: 2, src: "1 in 5 incidents needs a look-up" },
  { k: "assets", name: "Asset Guardian", unit: "site data checks", vol: D.sites.length * 12, manual: 240, ai: 45, src: "monthly check per site" },
  { k: "sla", name: "SLA Radar", unit: "daily backlog reviews", vol: 7 * 250, manual: 15, ai: 4, src: "7 regions, 250 working days" },
  { k: "onboard", name: "Onboarding Orchestrator", unit: "new starters", vol: Math.round(users * 0.12), manual: 55, ai: 15, src: "12% yearly intake" },
  { k: "calendar", name: "Calendar Guard", unit: "invites checked", vol: 3 * 4 * 250, manual: 1.5, ai: 0.2, src: "3 analysts, 4 invites a day" },
  { k: "review", name: "Service Review Writer", unit: "monthly reviews", vol: 12, manual: 600, ai: 150, src: "one executive review per month" },
];
const asm = k => Object.assign({}, ASSUME.find(a => a.k === k), S.assume[k] || {});
const savedMin = () => ASSUME.reduce((t, a) => { const x = asm(a.k); return t + (S.handled[a.k] || 0) * Math.max(0, x.manual - x.ai); }, 0);
const fmtMin = m => m >= 60 ? (Math.round(m / 6) / 10) + " h" : Math.round(m) + " min";

/* ---------- AI layer: the page asks Claude through the artifact runtime ---------- */
let AI = null, aiState = "checking", busy = 0;
async function initAI() {
  if (LOCAL) { try { const j = await (await fetch("/api/state")).json(); if (j.state) { S = Object.assign(fresh(), j.state); render(); } } catch (e) { } }
  try { AI = window.claude && window.claude.use ? await window.claude.use("sample") : null; } catch (e) { AI = null; }
  aiState = AI ? "ready" : "none"; renderAI(); render();
}
function renderAI() {
  const el = $("#aistat"); if (!el) return;
  const m = busy ? ["busy", "AI working", "A model call is in progress."] :
    aiState === "ready" ? ["on", "AI connected", "Agents call a live model. The first call asks for your consent."] :
      aiState === "checking" ? ["", "Checking AI connection", ""] :
        ["off", "AI not available here", LOCAL ? (LOCAL.error || "Model server not ready.") + " Rule-based modules still work." : "Open the published page while signed in to run the agents. Rule-based modules still work."];
  if (LOCAL && aiState === "ready" && !busy) m[2] = "Model " + LOCAL.model + " through the local hub server.";
  el.innerHTML = `<b><i class="dot ${m[0]}"></i>${m[1]}</b>${m[2]}`;
}
function aiErr(e) {
  const c = e && e.code;
  if (c === "not_granted") return "AI access was not granted for this page. Allow it and run again.";
  if (c === "rate_limited") return "The AI rate limit was reached. Wait a minute, then run again.";
  if (c === "unavailable") return LOCAL ? "The model is not reachable. Check that Ollama and the hub server are running." : "AI is not available in this view. Open the published page while signed in.";
  return "The AI call failed: " + ((e && e.message) || "unknown error") + ". Nothing was changed; run it again.";
}
async function ask(input, opts) {
  if (!AI) throw { code: "unavailable" };
  busy++; renderAI();
  try { const r = await AI(input, opts || { cache: false }); return (r && r.text) || ""; }
  finally { busy--; renderAI(); }
}
function parseJSON(t) {
  t = String(t).replace(/```(?:json)?/g, "").trim();
  try { return JSON.parse(t); } catch (e) { }
  const i = t.search(/[\[{]/); if (i < 0) throw new Error("The model did not return structured data");
  const close = t[i] === "[" ? "]" : "}"; const j = t.lastIndexOf(close);
  return JSON.parse(t.slice(i, j + 1));
}
const aiBtn = (act, label, extra = "", cls = "pri") => `<button class="btn ${cls}" data-act="${act}" ${extra} ${AI ? "" : "disabled title=\"AI is not available in this view\""}>${label}</button>`;

/* ---------- knowledge search (BM25, runs in the page, no AI) ---------- */
const STOP = new Set("the a an and or of to in on for is are was be with my i it this that not no at from by as after when has have do does can cannot how what our we they them their there you your me will would should need please".split(" "));
const toks = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").split(/[^a-z0-9]+/).filter(w => w.length > 2 && !STOP.has(w));
const KBI = D.kb.map(k => { const t = toks(k.title + " " + k.title + " " + k.cat + " " + k.body); const f = {}; t.forEach(w => f[w] = (f[w] || 0) + 1); return { k, f, len: t.length }; });
const AVG = KBI.reduce((a, x) => a + x.len, 0) / KBI.length;
const DF = {}; KBI.forEach(x => Object.keys(x.f).forEach(w => DF[w] = (DF[w] || 0) + 1));
function kbSearch(q, n = 4) {
  const qt = [...new Set(toks(q))];
  return KBI.map(x => {
    let s = 0;
    qt.forEach(w => { const f = x.f[w]; if (!f) return; const idf = Math.log(1 + (KBI.length - DF[w] + 0.5) / (DF[w] + 0.5)); s += idf * f * 2.2 / (f + 1.2 * (0.25 + 0.75 * x.len / AVG)); });
    return { k: x.k, score: Math.round(s * 10) / 10 };
  }).filter(r => r.score > 0).sort((a, b) => b.score - a.score).slice(0, n);
}
const KB_MIN = 4;

/* ---------- SLA risk model (logistic regression trained offline, scored live here) ---------- */
const M = D.slaModel;
function slaScore(t) {
  const x = [t.reassign, t.vendor ? 1 : 0, t.channel === "Email" ? 1 : 0, t.pri <= 2 ? 1 : 0, t.ageRatio, t.offhours ? 1 : 0, t.siteLoad].concat(M.cats.slice(1).map(c => t.cat === c ? 1 : 0));
  let z = M.intercept; const parts = [];
  x.forEach((v, i) => { const c = M.coef[i] * (v - M.mu[i]) / M.sd[i]; z += c; if (v !== 0) parts.push({ f: M.features[i], c, v }); });
  return { p: 1 / (1 + Math.exp(-z)), drivers: parts.filter(d => d.c > 0.05).sort((a, b) => b.c - a.c).slice(0, 3) };
}
const SCORED = D.openTickets.map(t => Object.assign({ t }, slaScore(t))).sort((a, b) => b.p - a.p);
const atRisk = () => SCORED.filter(s => s.p >= M.threshold);

/* ---------- asset integrity rules ---------- */
function assetFindings() {
  const out = []; const seen = {};
  D.assets.forEach(a => {
    const u = a.user && P[a.user];
    if (u && u.left) out.push({ sev: "crit", rule: "Assigned to a leaver", a, why: `${u.name} left ${fmtD(u.left)}; device still shows In use`, fix: "Recover the device and revoke its access" });
    if (a.status === "In use" && a.lastCheckin && daysAgo(a.lastCheckin) > 30) out.push({ sev: "serious", rule: "No check-in for 30+ days", a, why: `Last seen ${daysAgo(a.lastCheckin)} days ago`, fix: "Contact the user; mark Missing after 60 days" });
    if (!a.user && daysAgo(a.lastAudit) > 90) out.push({ sev: "warn", rule: "Stock audit overdue", a, why: `Last audited ${daysAgo(a.lastAudit)} days ago; limit is 90`, fix: "Scan in the next stockroom audit and record it the same day" });
    if (a.status === "Pending disposal" && daysAgo(a.eol) > 90) out.push({ sev: "warn", rule: "Disposal overdue", a, why: `End of life passed ${daysAgo(a.eol)} days ago`, fix: "Wipe, attach certificate, book collection" });
    if (seen[a.serial]) out.push({ sev: "serious", rule: "Duplicate serial number", a, why: `Serial ${a.serial} also on ${seen[a.serial]}`, fix: "Verify both devices physically and correct the record" });
    else seen[a.serial] = a.id;
  });
  const o = { crit: 0, serious: 1, warn: 2 };
  return out.sort((x, y) => o[x.sev] - o[y.sev]);
}
const FIND = assetFindings();
const eolInUse = D.assets.filter(a => a.status === "In use" && daysAgo(a.eol) >= 0);
function auditBySite() {
  return D.sites.map(s => { const st = D.assets.filter(a => a.site === s.code && !a.user); const ok = st.filter(a => daysAgo(a.lastAudit) <= 90).length; return { site: s.code, city: s.city, n: st.length, ok, rate: pct(ok, st.length) }; });
}

/* ---------- charts ---------- */
function barChart(rows, o = {}) {
  const W = 640, H = o.h || 190, L = 44, R = 10, T = 12, B = 24; const div = o.div || 3; const nice = v => { const p = Math.pow(10, Math.floor(Math.log10(v))); return [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= v); }; const max = o.max || div * nice(Math.max(...rows.map(r => r.value), 1) / div);
  const bw = (W - L - R) / rows.length; const y = v => T + (H - T - B) * (1 - v / max); const fmt = o.fmt || (v => num(Math.round(v)));
  let g = ""; for (let i = 0; i <= div; i++) { const v = max * i / div; g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${fmt(v)}</text>`; }
  const bars = rows.map((r, i) => { const h = Math.max(1, H - B - y(r.value)); return `<rect class="b" x="${L + i * bw + 1}" y="${y(r.value)}" width="${Math.max(2, Math.min(bw - 2, 38))}" height="${h}" rx="3"><title>${esc(r.tip || r.label + ": " + fmt(r.value))}</title></rect><text x="${L + i * bw + Math.min(bw - 2, 38) / 2 + 1}" y="${H - 8}" text-anchor="middle">${esc(r.label)}</text>`; }).join("");
  const tg = o.target != null ? `<line class="tg" x1="${L}" x2="${W - R}" y1="${y(o.target)}" y2="${y(o.target)}"/><text x="${W - R}" y="${y(o.target) - 4}" text-anchor="end">${esc(o.targetLabel || "target")}</text>` : "";
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || "")}" style="width:100%;height:auto">${g}<line class="ax" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>${bars}${tg}</svg>`;
}
function lineChart(labels, series, o = {}) {
  const W = 640, H = 190, L = 44, R = 96, T = 12, B = 24; const min = o.min, max = o.max;
  const x = i => L + (W - L - R) * i / (labels.length - 1), y = v => T + (H - T - B) * (1 - (v - min) / (max - min));
  let g = ""; for (let i = 0; i <= 3; i++) { const v = min + (max - min) * i / 3; g += `<line class="gl" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${Math.round(v * 10) / 10}%</text>`; }
  const xs = labels.map((l, i) => i % 2 === 1 ? "" : `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`).join("");
  const ls = series.map(s => { const last = s.values.length - 1; return `<polyline style="fill:none;stroke:${s.color};stroke-width:2" points="${s.values.map((v, i) => x(i) + "," + y(v)).join(" ")}"/>` + s.values.map((v, i) => `<circle cx="${x(i)}" cy="${y(v)}" r="${i === last ? 4.5 : 7}" fill="${i === last ? s.color : "transparent"}" stroke="${i === last ? "var(--panel)" : "none"}" stroke-width="2"><title>${esc(labels[i])} ${esc(s.name)}: ${v}%</title></circle>`).join("") + `<text x="${x(last) + 9}" y="${y(s.values[last]) + 4}" style="fill:var(--ink2)">${esc(s.name)} ${s.values[last]}%</text>`; }).join("");
  const tg = o.target != null ? `<line class="tg" x1="${L}" x2="${W - R}" y1="${y(o.target)}" y2="${y(o.target)}"/><text x="${W - R - 4}" y="${y(o.target) + 13}" text-anchor="end">target ${o.target}%</text>` : "";
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.label || "")}" style="width:100%;height:auto">${g}<line class="ax" x1="${L}" x2="${W - R}" y1="${H - B}" y2="${H - B}"/>${xs}${tg}${ls}</svg>`;
}
const pill = (cls, t) => `<span class="pill ${cls}">${esc(t)}</span>`;
const sevName = { crit: "Critical", serious: "Serious", warn: "Warning" };
const mLabel = m => new Date(m + "-01T00:00:00").toLocaleDateString("en-GB", { month: "short" });
const mLong = m => new Date(m + "-01T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/* ---------- routing ---------- */
const ROUTES = [
  ["overview", "Command centre", "Hub"], ["approvals", "Approvals", "Hub"],
  ["lifecycle", "Lifecycle Agent", "Agents and automations"], ["tickets", "Ticket Copilot", "Agents and automations"], ["knowledge", "Knowledge Finder", "Agents and automations"],
  ["assets", "Asset Guardian", "Agents and automations"], ["sla", "SLA Radar", "Agents and automations"], ["onboarding", "Onboarding Orchestrator", "Agents and automations"], ["review", "Service Review Writer", "Agents and automations"], ["calendar", "Calendar Guard", "Agents and automations"],
  ["evidence", "Evidence", "Proof and control"], ["governance", "Governance", "Proof and control"], ["portfolio", "Use case portfolio", "Proof and control"],
];
const VIEWS = {}, ACT = {}, CHG = {};
const ICON = {
  overview: '<circle cx="8" cy="8" r="2.2"/><circle cx="8" cy="2" r="1"/><circle cx="13.2" cy="5" r="1"/><circle cx="13.2" cy="11" r="1"/><circle cx="8" cy="14" r="1"/><circle cx="2.8" cy="11" r="1"/><circle cx="2.8" cy="5" r="1"/>',
  approvals: '<circle cx="8" cy="8" r="6"/><path d="M5.3 8.2l1.9 1.9 3.5-3.9"/>',
  lifecycle: '<path d="M13.5 8a5.5 5.5 0 0 1-9.6 3.7M2.5 8a5.5 5.5 0 0 1 9.6-3.7"/><path d="M12.3 1.8v2.7H9.6M3.7 14.2v-2.7h2.7"/>',
  tickets: '<path d="M2 4.5h12v2a1.5 1.5 0 0 0 0 3v2H2v-2a1.5 1.5 0 0 0 0-3z"/><path d="M9.5 4.5v7" stroke-dasharray="1.5 1.8"/>',
  knowledge: '<circle cx="7" cy="7" r="4.5"/><path d="M10.4 10.4L14 14"/>',
  assets: '<path d="M8 1.8l5 1.8v4c0 3.2-2.1 5.5-5 6.6-2.9-1.1-5-3.4-5-6.6v-4z"/><path d="M5.8 8l1.6 1.6 2.8-3"/>',
  sla: '<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.6"/><path d="M8 8l4.2-4.2"/>',
  onboarding: '<circle cx="6" cy="5.2" r="2.6"/><path d="M1.5 13.5c.4-2.6 2.2-4 4.5-4s4.1 1.4 4.5 4M12.5 4.5v4M10.5 6.5h4"/>',
  review: '<path d="M3.5 1.8h6l3 3v9.4h-9z"/><path d="M5.8 11.5V9M8 11.5V7M10.2 11.5V9.8"/>',
  calendar: '<rect x="2" y="3" width="12" height="11" rx="2"/><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3M5.8 10.2l1.6 1.5 3-3"/>',
  evidence: '<path d="M6 1.8h4M6.6 1.8v4L3 12.6a1 1 0 0 0 .9 1.6h8.2a1 1 0 0 0 .9-1.6L9.4 5.8v-4"/><path d="M5 10h6"/>',
  governance: '<rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.2 7V5a2.8 2.8 0 0 1 5.6 0v2"/>',
  portfolio: '<path d="M8 1.8l6 3-6 3-6-3z"/><path d="M2 8l6 3 6-3M2 11.2l6 3 6-3"/>',
};
const MOTION = !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
function hubMap(agents) {
  const cx = 500, cy = 190, rx = 285, ry = 128; const col = { good: "#2fd36b", warn: "#fab219", serious: "#ec835a", crit: "#e5484d", info: "#4da3ff" };
  const nodes = agents.map((a, i) => { const t = (-90 + i * 360 / agents.length) * Math.PI / 180; return Object.assign({ x: Math.round(cx + rx * Math.cos(t)), y: Math.round(cy + ry * Math.sin(t)) }, a); });
  return `<svg class="map" viewBox="0 0 1000 400" role="img" aria-label="The hub connected to its eight solutions, each with its current workload">
    ${nodes.map(n => `<path class="ln" d="M${n.x} ${n.y} L${cx} ${cy}"/>`).join("")}
    ${MOTION ? nodes.map((n, i) => `<circle class="sig" r="3.2"><animateMotion dur="${2.6 + (i % 3) * 0.7}s" begin="${i * 0.45}s" repeatCount="indefinite" path="M${n.x} ${n.y} L${cx} ${cy}"/></circle>`).join("") : ""}
    <circle class="hubring" cx="${cx}" cy="${cy}" r="52"/><circle class="hub" cx="${cx}" cy="${cy}" r="44"/><text class="hubt" x="${cx}" y="${cy + 5}">HUB</text>
    ${nodes.map(n => { const top = Math.abs(n.x - cx) < 30, below = top && n.y > cy, right = n.x > cx; const lx = top ? n.x : n.x + (right ? 32 : -32), ly = below ? n.y + 42 : top ? n.y - 46 : n.y - 3, anc = top ? "middle" : right ? "start" : "end";
      return `<a href="#${n.id}"><circle class="nd" cx="${n.x}" cy="${n.y}" r="22" stroke="${col[n.cls]}"/><text class="nc" x="${n.x}" y="${n.y + 4.5}">${esc(n.count)}</text><text class="nl" x="${lx}" y="${ly}" text-anchor="${anc}">${esc(n.name)}</text><text class="ns" x="${lx}" y="${ly + 16}" text-anchor="${anc}">${esc(n.sub)}</text></a>`; }).join("")}
  </svg>`;
}
const U = { lc: D.cases[0].id, tk: D.openTickets[0].id, on: D.onboard[0].id, q: "", kbAns: null, month: D.monthly[D.monthly.length - 1].month, pf: "All", cg: "CG-01", run: {} };
const route = () => { const h = location.hash.replace("#", ""); return VIEWS[h] ? h : "overview"; };
const lcWaiting = () => D.cases.filter(c => !S.cases[c.id]).length;
const pending = () => S.approvals.filter(a => a.status === "Pending").length;
function navCount(r) {
  if (r === "approvals") return pending() ? `<span class="n hot">${pending()}</span>` : "";
  if (r === "lifecycle") return `<span class="n">${lcWaiting()}</span>`;
  if (r === "assets") return `<span class="n">${FIND.length}</span>`;
  if (r === "sla") return `<span class="n">${atRisk().length}</span>`;
  if (r === "calendar") return cgFlagged() ? `<span class="n hot">${cgFlagged()}</span>` : "";
  if (r === "tickets") return `<span class="n">${D.openTickets.length}</span>`;
  return "";
}
function render() {
  const r = route(); let grp = "";
  $("#nav").innerHTML = ROUTES.map(([id, name, g]) => (g !== grp ? (grp = g, `<h6>${g}</h6>`) : "") + `<a href="#${id}" ${id === r ? 'aria-current="page"' : ""}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[id]}</svg><span class="l">${name}</span>${navCount(id)}</a>`).join("");
  $("#view").innerHTML = VIEWS[r]();
}
addEventListener("hashchange", () => { render(); scrollTo(0, 0); });
document.addEventListener("click", e => { const el = e.target.closest("[data-act]"); if (!el || el.disabled) return; const f = ACT[el.dataset.act]; if (f) { e.preventDefault(); f(el.dataset, el); } });
document.addEventListener("change", e => { const el = e.target.closest("[data-chg]"); if (!el) return; const f = CHG[el.dataset.chg]; if (f) f(el.dataset, el); });
document.addEventListener("submit", e => { e.preventDefault(); const f = ACT[e.target.dataset.sub]; if (f) f(e.target.dataset, e.target); });
const stat = (v, k, cls = "") => `<div class="stat ${cls}"><div class="v">${v}</div><div class="k">${k}</div></div>`;
const FLOW = {
  "Lifecycle Agent": ["A user replies to the swap invitation", "The agent reads the reply and the device record", "A slot is booked, or a person is asked"],
  "Ticket Copilot": ["A ticket arrives in any language", "The copilot proposes routing, summary and reply", "The analyst accepts or corrects"],
  "Knowledge Finder": ["An analyst describes a problem", "Search finds what other sites wrote", "AI answers from those articles only"],
  "Asset Guardian": ["Every device record is checked", "Five rules look for data that cannot be right", "A task is raised before a device goes missing"],
  "SLA Radar": ["Every open ticket is scored", "The model shows the risk and the reasons", "Analysts work the risky ones first"],
  "Calendar Guard": ["You draft an invite", "AI reads what was agreed, rules check day, time, clashes and time zones", "You send it, or fix it in one click"],
  "Service Review Writer": ["The month closes", "Figures are computed from the ticket data", "AI drafts, the manager signs off"],
};
const head = (title, methods, lede, stats = [], extra = "") => `<div class="hero page"><div class="hrow"><div class="htext"><p class="eyebrow">${methods.map(m => `<span>${m}</span>`).join("")}</p><h1>${title}</h1><p class="lede">${lede}</p></div>${stats.length ? `<div class="stats">${stats.join("")}</div>` : ""}</div>${FLOW[title] ? `<div class="flow">${FLOW[title].map((f, i) => `<div><b>${i + 1}</b>${f}</div>`).join("")}</div>` : ""}${extra ? `<div class="hx">${extra}</div>` : ""}</div>`;
function ring(p, text, label, sub) { const r = 34, c = 2 * Math.PI * r; return `<div class="ring"><svg viewBox="0 0 84 84" width="84" height="84" aria-hidden="true"><circle cx="42" cy="42" r="${r}" fill="none" stroke="#232c52" stroke-width="7"/>${p == null ? "" : `<circle cx="42" cy="42" r="${r}" fill="none" stroke="#8f84ff" stroke-width="7" stroke-linecap="round" stroke-dasharray="${c * p / 100} ${c}" transform="rotate(-90 42 42)"/>`}<text x="42" y="47" text-anchor="middle">${text}</text></svg><div><b>${label}</b><span>${sub}</span></div></div>`; }

/* ---------- command centre ---------- */
VIEWS.overview = () => {
  const total = Object.values(S.handled).reduce((a, b) => a + b, 0);
  const soon = D.onboard.filter(o => daysAgo(o.start) > -8).length;
  const agents = [
    { id: "lifecycle", name: "Lifecycle Agent", meth: "Agent", count: lcWaiting(), sub: "replies waiting", text: `${lcWaiting()} user replies waiting`, cls: lcWaiting() ? "warn" : "good" },
    { id: "tickets", name: "Ticket Copilot", meth: "AI assist", count: D.openTickets.length, sub: "open tickets", text: `${D.openTickets.length} open tickets in queue`, cls: "info" },
    { id: "knowledge", name: "Knowledge Finder", meth: "AI assist", count: D.kb.length, sub: "articles indexed", text: `${D.kb.length} articles from ${new Set(D.kb.map(k => k.site)).size} sites indexed`, cls: "good" },
    { id: "assets", name: "Asset Guardian", meth: "Monitoring", count: FIND.length, sub: "data issues", text: `${FIND.length} data issues open`, cls: FIND.some(f => f.sev === "crit") ? "crit" : "warn" },
    { id: "sla", name: "SLA Radar", meth: "Prediction", count: atRisk().length, sub: "likely to breach", text: `${atRisk().length} tickets likely to breach`, cls: atRisk().length ? "serious" : "good" },
    { id: "onboarding", name: "Onboarding Orchestrator", meth: "Automation", count: soon, sub: "start within 7 days", text: `${soon} starters within 7 days`, cls: soon ? "warn" : "good" },
    { id: "review", name: "Service Review Writer", meth: "Automation + AI", count: mLabel(U.month), sub: "figures ready", text: `${mLong(U.month)} figures ready`, cls: "info" },
    { id: "calendar", name: "Calendar Guard", meth: "AI + rules", count: cgFlagged(), sub: "invites need a fix", text: `${cgFlagged()} of ${cgOpen().length} invites need a fix`, cls: cgFlagged() ? "crit" : "good" },
  ];
  const PROB = { lifecycle: "Chasing users for laptop swaps takes weeks of mail", tickets: "Tickets bounce between teams and users explain twice", knowledge: "A fix found at one site never reaches the others", assets: "Asset records drift until devices are reported missing", sla: "SLA breaches are noticed after they happen", onboarding: "New starters wait for a laptop, an account or access", review: "The monthly review costs a day of copying numbers", calendar: "Invites go out for the wrong day and the other side notices first" };
  return `<div class="hero"><div class="row sp" style="align-items:start"><div><p class="eyebrow"><span>IT Support AI Hub</span><span>Command centre</span></p><h1>Eight solutions.<br>One control room.</h1><p class="lede">AI agents, automations and prediction for an on-site managed IT service. Each solution uses the simplest method that solves its problem.</p></div><button class="btn" data-act="reset">Reset demo</button></div>${hubMap(agents)}<div class="scale"><span><b>8</b> working solutions</span><span><b>${D.portfolio.length}</b> use cases mapped</span><span><b>6</b> service lines</span><span><b>${num(users)}</b> users</span><span><b>${D.sites.length}</b> sites</span><span><b>${num(tickYear)}</b> tickets a year</span></div></div>
  <div class="grid g3 sec">
    <div class="tile"><div class="k">Handled this session</div><div class="v">${total}</div><div class="s">items across all solutions</div></div>
    <div class="tile"><div class="k">Analyst time saved</div><div class="v">${fmtMin(savedMin())}</div><div class="s">this session, see <a href="#evidence">Evidence</a></div></div>
    <div class="tile"><div class="k">Waiting for a person</div><div class="v">${pending()}</div><div class="s"><a href="#approvals">Open approvals</a></div></div>
  </div>
  <div class="card sec"><h2>What each one solves</h2><div class="solve">${agents.map((x, i) => `<a href="#${x.id}"><span class="i">${i + 1}</span><span class="p">${PROB[x.id]}</span><span class="s"><b>${x.name}</b><span>${x.text}</span></span><span class="meth" style="margin:0">${x.meth}</span></a>`).join("")}</div></div>
  <div class="card sec"><h2>Activity</h2>${feed(8)}</div>`;
};
const feed = n => S.log.length ? `<div class="feed">${S.log.slice(0, n).map(l => `<div><time>${l.t}</time><b>${esc(l.agent)}</b><span>${esc(l.text)}</span></div>`).join("")}</div>` : `<p class="hint">Nothing has run in this session yet. Open an agent and run it; every action it takes is recorded here.</p>`;
ACT.reset = () => { S = fresh(); save(); U.kbAns = null; U.run = {}; render(); };

/* ---------- approvals ---------- */
VIEWS.approvals = () => { const c = k => S.approvals.filter(a => a.status === k).length; return `${head("Approvals", ["Human in the loop"], "Agents prepare the decisions they are not allowed to take. A person decides here.", [stat(c("Pending"), "waiting", c("Pending") ? "warn" : ""), stat(c("Approved"), "approved"), stat(c("Rejected"), "rejected")])}
  <div class="card wide">${S.approvals.length ? `<table><tr><th>ID</th><th>Raised by</th><th>Decision needed</th><th>Why</th><th>Status</th><th></th></tr>${S.approvals.map(a => `<tr><td class="mono">${a.id}</td><td>${esc(a.source)}</td><td><b>${esc(a.title)}</b></td><td>${esc(a.detail)}</td><td>${pill(a.status === "Pending" ? "warn" : a.status === "Approved" ? "good" : "crit", a.status)}</td><td>${a.status === "Pending" ? `<div class="row"><button class="btn sm pri" data-act="decide" data-id="${a.id}" data-d="Approved">Approve</button><button class="btn sm" data-act="decide" data-id="${a.id}" data-d="Rejected">Reject</button></div>` : ""}</td></tr>`).join("")}</table>` : `<p class="hint">Nothing is waiting. Run the Lifecycle Agent on a budget objection, or onboard the HR Business Partner, and the request lands here.</p>`}</div>`; };
ACT.decide = d => { const a = S.approvals.find(x => x.id === d.id); if (!a) return; a.status = d.d; if (a.caseId && S.cases[a.caseId]) S.cases[a.caseId].status = a.kind === "exception" ? (d.d === "Approved" ? "Exception approved for 6 months" : "Exception rejected, swap required") : (d.d === "Approved" ? "Reviewed by analyst" : "Returned to queue"); log("Approvals", `${a.id} ${d.d.toLowerCase()}: ${a.title}`); render(); };
