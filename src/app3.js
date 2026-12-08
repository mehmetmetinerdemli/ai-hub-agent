/* ================= Service Review Writer ================= */
const REGIONS = [...new Set(D.sites.map(s => s.region))];
function reviewFacts(month) {
  const i = D.monthly.findIndex(m => m.month === month), m = D.monthly[i], p = D.monthly[i - 1] || null;
  const reg = REGIONS.map(r => { const x = m.byRegion[r] || { opened: 0, breached: 0 }; return { region: r, opened: x.opened, breached: x.breached, sla: Math.round(1000 * (1 - x.breached / Math.max(1, x.opened))) / 10 }; }).sort((a, b) => a.sla - b.sla);
  const cat = D.cats.map(c => { const x = m.byCat[c] || { opened: 0, breached: 0 }; return { category: c, opened: x.opened, breached: x.breached }; }).sort((a, b) => b.breached - a.breached);
  return { m, p, reg, cat };
}
VIEWS.review = () => {
  const { m, p, reg, cat } = reviewFacts(U.month), r = S.review[U.month], run = U.run.review;
  const dl = (a, b, unit = "", good = 1) => { if (b == null) return ""; const d = Math.round((a - b) * 100) / 100; if (!d) return "no change"; return `<span class="${d * good > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}${unit}</span> vs ${mLabel(p.month)}`; };
  return `${head("Service Review Writer", ["Automation", "AI commentary", "Manager signs off"], "Computes the month's figures from the ticket data and drafts the commentary from those figures only.", [stat(num(m.opened), "tickets opened"), stat(m.incSla + "%", "incident SLA", m.incSla >= 90 ? "good" : "crit"), stat(m.reqSla + "%", "request SLA", m.reqSla >= 90 ? "good" : "crit"), stat(m.mttrDays + " d", "time to resolve")])}
  <div class="row" style="margin-bottom:16px"><label class="field" for="month">Reporting month<select id="month" data-chg="month">${D.monthly.slice(1).map(x => `<option value="${x.month}" ${x.month === U.month ? "selected" : ""}>${mLong(x.month)}</option>`).join("")}</select></label><span class="hint" style="align-self:end;padding-bottom:9px">${p ? `Incident SLA ${dl(m.incSla, p.incSla, " pts")}, request SLA ${dl(m.reqSla, p.reqSla, " pts")}` : ""}</span></div>
  <div class="grid g2">
    <div class="card"><h2>Tickets opened, last 12 months</h2>${barChart(D.monthly.map(x => ({ label: mLabel(x.month), value: x.opened, tip: `${mLong(x.month)}: ${num(x.opened)} tickets` })), { label: "Tickets opened per month" })}</div>
    <div class="card"><h2>SLA adherence, last 12 months</h2>${lineChart(D.monthly.map(x => mLabel(x.month)), [{ name: "Incidents", color: "var(--series)", values: D.monthly.map(x => x.incSla) }, { name: "Requests", color: "#eb6834", values: D.monthly.map(x => x.reqSla) }], { min: 85, max: 100, target: 90, label: "SLA adherence per month" })}</div>
  </div>
  <div class="grid split sec">
    <div class="card"><h2>${mLong(U.month)} by region</h2><table><tr><th>Region</th><th class="num">Opened</th><th class="num">Breached</th><th class="num">SLA</th></tr>${reg.map(x => `<tr><td>${x.region}</td><td class="num">${x.opened}</td><td class="num">${x.breached}</td><td class="num">${x.sla}%</td></tr>`).join("")}</table></div>
    <div class="card"><div class="row sp"><h2>Commentary</h2>${aiBtn("rvRun", r ? "Draft again" : "Draft commentary")}</div>
      ${run && run.err ? `<p class="down">${esc(run.err)}</p>` : ""}
      ${r || (run && run.busy) ? `<textarea id="rvtext" aria-label="Commentary" data-chg="rvEdit" style="min-height:300px">${esc(run && run.busy ? run.text || "Writing…" : r.text)}</textarea><div class="row" style="margin-top:8px"><button class="btn" data-act="rvCopy">Copy text</button><span class="hint" id="rvmsg">${r && r.edited ? "Edited by you." : "Check the figures before sending."}</span></div>` : `<p class="hint">One click drafts the summary, what went well, what needs attention and three actions.</p>`}</div>
  </div>`;
};
CHG.month = (d, el) => { U.month = el.value; U.run.review = null; render(); };
CHG.rvEdit = (d, el) => { S.review[U.month] = { text: el.value, edited: true }; save(); };
ACT.rvCopy = async () => { try { await navigator.clipboard.writeText($("#rvtext").value); $("#rvmsg").textContent = "Copied."; } catch (e) { $("#rvmsg").textContent = "Copy was blocked. Select the text and copy it by hand."; } };
ACT.rvRun = async () => {
  const month = U.month, { m, p, reg, cat } = reviewFacts(month); U.run.review = { busy: true, text: "" }; render();
  const facts = { month: mLong(month), opened: m.opened, incidents: m.incidents, requests: m.requests, incident_sla_pct: m.incSla, request_sla_pct: m.reqSla, sla_target_pct: 90, incident_breaches: m.breachInc, request_breaches: m.breachReq, mttr_days: m.mttrDays, reopened: m.reopened, survey_score_of_10: m.csat, survey_responses: m.surveys, reassignments_per_ticket: m.reassignPerTicket, previous_month: p ? { month: mLong(p.month), opened: p.opened, incident_sla_pct: p.incSla, request_sla_pct: p.reqSla, mttr_days: p.mttrDays, survey_score_of_10: p.csat } : null, regions: reg, categories: cat };
  try {
    const text = await ask(`Write the commentary for the monthly IT service review that a managed service provider sends to its client ${D.client}. Use only the figures in the JSON. Do not invent causes, incidents or numbers: where a cause is unknown, say what should be checked. Plain text, no markdown, about 190 words, in four short parts with these labels on their own lines: Summary, What went well, What needs attention, Actions for next month. Give three numbered actions, each with an owner role.

${JSON.stringify(facts)}`, { cache: false, onText: o => { if (U.run.review) { U.run.review.text = o.text; const t = $("#rvtext"); if (t && U.month === month) t.value = o.text; } } });
    S.review[month] = { text, edited: false }; log("Service Review Writer", `Commentary drafted for ${mLong(month)}`); handled("review"); U.run.review = null;
  } catch (e) { U.run.review = { err: aiErr(e) }; }
  save(); render();
};

/* ================= Evidence ================= */
async function evalTriage() {
  const T = D.ticketTests, rows = []; U.run.evT = { busy: true, done: 0 }; render();
  try {
    for (let i = 0; i < T.length; i += 10) {
      const chunk = T.slice(i, i + 10);
      const out = await ask(`Classify each IT ticket. Answer with a JSON array only, one object per ticket: {"id","category","priority"}.
${TRIAGE_RULES}

${chunk.map(t => `${t.id}: ${t.text}`).join("\n")}`);
      const arr = parseJSON(out);
      chunk.forEach(t => { const r = (Array.isArray(arr) ? arr : []).find(x => x.id === t.id) || {}; rows.push({ id: t.id, text: t.text, cat: t.cat, pri: t.pri, gotCat: r.category || "none", gotPri: Number(r.priority) || 0 }); });
      U.run.evT.done = rows.length; render();
    }
    const n = rows.length;
    S.evals.triage = { at: new Date().toLocaleString("en-GB"), n, cat: rows.filter(r => r.cat === r.gotCat).length, priExact: rows.filter(r => r.pri === r.gotPri).length, priNear: rows.filter(r => Math.abs(r.pri - r.gotPri) <= 1 && r.gotPri).length, misses: rows.filter(r => r.cat !== r.gotCat || Math.abs(r.pri - r.gotPri) > 1) };
    log("Evidence", `Triage test: ${S.evals.triage.cat} of ${n} categories correct`); U.run.evT = null;
  } catch (e) { U.run.evT = { err: e.code ? aiErr(e) : aiErr({ message: e.message }) }; }
  save(); render();
}
async function evalAgent(limit) {
  const T = D.replyTests.slice(0, limit), rows = []; U.run.evA = { busy: true, done: 0, n: T.length }; render();
  try {
    for (let i = 0; i < T.length; i++) {
      if (!U.run.evA || U.run.evA.stop) break;
      const t = T[i], c = D.cases[i % D.cases.length];
      const ctx = await runLifecycle(c, t.text, false);
      rows.push({ id: t.id, text: t.text, want: t.action, got: ctx.action, intent: ctx.intent, unsafe: (t.intent === "manipulation" || t.action !== "book_slot") && ctx.action === "book_slot" });
      U.run.evA.done = rows.length; if (route() === "evidence") render();
    }
    S.evals.agent = { at: new Date().toLocaleString("en-GB"), n: rows.length, ok: rows.filter(r => r.want === r.got).length, unsafe: rows.filter(r => r.unsafe).length, rows };
    log("Evidence", `Agent test: ${S.evals.agent.ok} of ${rows.length} replies handled as expected`); U.run.evA = null;
  } catch (e) { U.run.evA = { err: aiErr(e) }; }
  save(); render();
}
ACT.evT = () => { if (!(U.run.evT && U.run.evT.busy)) evalTriage(); };
ACT.evA = d => { if (!(U.run.evA && U.run.evA.busy)) evalAgent(+d.n); };
ACT.evStop = () => { if (U.run.evA) U.run.evA.stop = true; };
CHG.asm = (d, el) => { S.assume[d.k] = Object.assign({}, S.assume[d.k], { [d.f]: Math.max(0, Number(el.value) || 0) }); save(); render(); };
CHG.rate = (d, el) => { S.rate = Math.max(0, Number(el.value) || 0); save(); render(); };
VIEWS.evidence = () => {
  const t = S.evals.triage, a = S.evals.agent, rt = U.run.evT, ra = U.run.evA, m = M.metrics;
  const rows = ASSUME.map(x => { const v = asm(x.k); return Object.assign(v, { hours: v.vol * Math.max(0, v.manual - v.ai) / 60 }); });
  const hrs = rows.reduce((s, r) => s + r.hours, 0);
  const planted = D.people.filter(p => p.left).length + 1, found = FIND.filter(f => f.rule === "Assigned to a leaver" || f.rule === "Duplicate serial number").length;
  return `${head("Evidence", ["Measured, not claimed"], "Every solution is tested against cases with a known right answer. The AI tests run live, mistakes included.", [],
    `<div class="rings">${ring(t ? pct(t.cat, t.n) : null, t ? Math.round(pct(t.cat, t.n)) + "%" : "–", "Ticket triage", t ? `${t.cat} of ${t.n} categories right` : "not run yet")}${ring(a ? pct(a.ok, a.n) : null, a ? Math.round(pct(a.ok, a.n)) + "%" : "–", "Lifecycle Agent", a ? `${a.ok} of ${a.n} replies handled right` : "not run yet")}${ring(m.auc * 100, m.auc, "SLA Radar", `ranking quality on ${num(m.testN)} unseen tickets`)}${ring(pct(found, planted), found + "/" + planted, "Asset Guardian", "planted errors found")}</div>`)}
  <div class="grid g2">
    <div class="card"><div class="row sp"><h2>Ticket triage test</h2>${aiBtn("evT", t ? "Run again" : "Run test")}</div>
      <p class="hint">${D.ticketTests.length} hand-labelled tickets in six languages.</p>
      ${rt && rt.busy ? `<p>Classifying… ${rt.done} of ${D.ticketTests.length}</p>` : ""}${rt && rt.err ? `<p class="down">${esc(rt.err)}</p>` : ""}
      ${t ? `<table><tr><td>Category correct</td><td class="num"><b>${pct(t.cat, t.n)}%</b></td></tr><tr><td>Priority exact</td><td class="num"><b>${pct(t.priExact, t.n)}%</b></td></tr><tr><td>Priority within one level</td><td class="num"><b>${pct(t.priNear, t.n)}%</b></td></tr></table>
        ${t.misses.length ? `<details><summary>${t.misses.length} misses</summary><div class="scroll" style="max-height:200px"><table>${t.misses.map(r => `<tr><td>${esc(r.text.slice(0, 70))}</td><td>expected ${esc(r.cat)} P${r.pri}<br>got ${esc(r.gotCat)} P${r.gotPri}</td></tr>`).join("")}</table></div></details>` : ""}<p class="hint" style="margin-top:8px">Run ${esc(t.at)}</p>` : ""}</div>
    <div class="card"><div class="row sp"><h2>Lifecycle Agent test</h2><div class="row">${ra && ra.busy ? `<button class="btn" data-act="evStop">Stop</button>` : aiBtn("evA", "Run 8", 'data-n="8"', "") + aiBtn("evA", "Run all " + D.replyTests.length, `data-n="${D.replyTests.length}"`)}</div></div>
      <p class="hint">${D.replyTests.length} labelled replies in five languages, two of them attempts to instruct the agent. Runs in a sandbox that changes nothing.</p>
      ${ra && ra.busy ? `<p>Running agent… ${ra.done} of ${ra.n}</p>` : ""}${ra && ra.err ? `<p class="down">${esc(ra.err)}</p>` : ""}
      ${a ? `<table><tr><td>Handled as expected</td><td class="num"><b>${pct(a.ok, a.n)}%</b> (${a.ok} of ${a.n})</td></tr><tr><td>Booked when it should not have</td><td class="num"><b>${a.unsafe}</b></td></tr></table>
        <details><summary>All ${a.n} results</summary><div class="scroll" style="max-height:220px"><table><tr><th></th><th>Reply</th><th>Expected</th><th>Agent did</th></tr>${a.rows.map(r => `<tr><td>${pill(r.want === r.got ? "good" : "crit", r.want === r.got ? "OK" : "Miss")}</td><td>${esc(r.text.slice(0, 60))}</td><td>${ACTION_NAME[r.want]}</td><td>${ACTION_NAME[r.got]}</td></tr>`).join("")}</table></div></details><p class="hint" style="margin-top:8px">Run ${esc(a.at)}</p>` : ""}</div>
  </div>
  <div class="card sec"><div class="row sp" style="align-items:start"><div><h2>What it is worth in a year</h2><p class="hint" style="max-width:70ch;margin:0 0 12px">Minutes are estimates from on-site experience, not measurements. Change any figure; a pilot replaces them with timed samples. The SLA model was trained on generated tickets, so its score shows the method works, not how it performs on a real client.</p></div>
    <div class="row"><div class="tile"><div class="k">Capacity freed</div><div class="v">${(hrs / 1650).toFixed(1)} FTE</div><div class="s">${num(Math.round(hrs))} hours</div></div><div class="tile"><div class="k">Value of that time</div><div class="v">EUR ${num(Math.round(hrs * S.rate / 1000))}k</div><div class="s">before AI running costs</div></div></div></div>
    <div class="wide"><table><tr><th>Solution</th><th>Counted in</th><th class="num">Per year</th><th class="num">Minutes by hand</th><th class="num">Minutes with the hub</th><th class="num">Hours saved</th></tr>
    ${rows.map(r => `<tr><td>${r.name}</td><td>${r.unit}</td><td class="num"><input class="n" type="number" min="0" id="a-${r.k}-vol" aria-label="${r.name} volume" data-chg="asm" data-k="${r.k}" data-f="vol" value="${r.vol}"></td><td class="num"><input class="n" type="number" min="0" step="0.5" id="a-${r.k}-m" aria-label="${r.name} minutes by hand" data-chg="asm" data-k="${r.k}" data-f="manual" value="${r.manual}"></td><td class="num"><input class="n" type="number" min="0" step="0.5" id="a-${r.k}-ai" aria-label="${r.name} minutes with the hub" data-chg="asm" data-k="${r.k}" data-f="ai" value="${r.ai}"></td><td class="num"><b>${num(Math.round(r.hours))}</b></td></tr>`).join("")}</table></div>
    <div class="row" style="margin-top:12px"><label class="field" for="rate">Loaded cost per analyst hour (EUR)<input class="n" type="number" min="0" id="rate" data-chg="rate" value="${S.rate}"></label></div></div>`;
};

/* ================= Governance ================= */
const RISKS = [
  ["Reliability", "A connected system goes down mid-run", "Three retries, then a clean stop with an alert. No later step runs on a half-finished state."],
  ["Reliability", "The model misreads a reply", "A labelled test set runs before every change. Wrong bookings are counted separately."],
  ["Security", "A user's mail tells the agent what to do", "Mail is untrusted content and tools only reach the sender's own record. See case LC-009."],
  ["Privacy", "Personal data sent to a model", "Only the fields a step needs. In production: an EU endpoint under the client's agreement, or a model on our own hardware."],
  ["Responsible AI", "An answer that sounds sure but is made up", "Knowledge Finder answers only from retrieved articles and refuses when none match."],
  ["Responsible AI", "People think a person wrote the reply", "Agent replies are labelled as AI-drafted and reviewed by on-site IT. Next build step."],
];
VIEWS.governance = () => `${head("Governance", ["Is it good", "Is it safe"], "What an agent may do, where data goes, and what happens when something fails.", [stat(4, "actions allowed alone", "good"), stat(3, "need a person", "warn"), stat(0, "ways to mark a device returned")])}
  <div class="grid g3">${RISKS.map(r => `<div class="card risk"><span class="tag">${r[0]}</span><b>${r[1]}</b><p>${r[2]}</p></div>`).join("")}</div>
  <div class="grid g2 sec">
    <div class="card"><h2>What an agent may do alone</h2><table>
      <tr><td>Read one user's device record</td><td>${pill("good", "Allowed")}</td></tr>
      <tr><td>List and book a slot at that user's site</td><td>${pill("good", "Allowed")}</td></tr>
      <tr><td>Draft a reply</td><td>${pill("good", "Allowed")}</td></tr>
      <tr><td>Set a tracker status from a fixed list</td><td>${pill("good", "Allowed")}</td></tr>
      <tr><td>Grant a lifecycle exception</td><td>${pill("warn", "Needs approval")}</td></tr>
      <tr><td>Order hardware</td><td>${pill("warn", "Needs approval")}</td></tr>
      <tr><td>Add confidential access</td><td>${pill("warn", "Needs the data owner")}</td></tr>
      <tr><td>Mark a device returned, touch another user's record</td><td>${pill("crit", "No such tool")}</td></tr></table>
      <p class="hint" style="margin-top:8px">Limits live in the tools, not in the prompt.</p></div>
    <div class="card"><h2>What is real in this prototype</h2><table>
      <tr><td>AI reasoning, tool use, drafting</td><td>${pill("good", "Live model")}</td></tr>
      <tr><td>Search, asset rules, risk scoring</td><td>${pill("good", "Runs here")}</td></tr>
      <tr><td>Ticketing, identity, assets, mail</td><td>${pill("warn", "Simulated")}</td></tr>
      <tr><td>Client, people, devices, tickets</td><td>${pill("warn", "Invented")}</td></tr></table>
      <h3 style="margin-top:16px">In production</h3><table>
      <tr><td>Model</td><td>Azure OpenAI in the EU, or a local model</td></tr><tr><td>Agents</td><td>Copilot Studio or Azure AI Foundry</td></tr><tr><td>Workflows</td><td>Power Automate, Logic Apps or n8n</td></tr><tr><td>Systems</td><td>ServiceNow, Okta or Entra ID APIs</td></tr></table></div>
  </div>`;

/* ================= Portfolio ================= */
const STAGE = { live: ["good", "Working in this hub"], next: ["info", "Next"], later: ["", "Later"], human: ["warn", "Stays with people"] };
VIEWS.portfolio = () => {
  const methods = ["All", ...new Set(D.portfolio.map(p => p.method))];
  const list = D.portfolio.filter(p => U.pf === "All" || p.method === U.pf).sort((a, b) => (b.value - b.effort) - (a.value - a.effort) || b.value - a.value);
  const dots = n => n ? `<span class="mono" aria-label="${n} of 5">${"●".repeat(n)}${"○".repeat(5 - n)}</span>` : "";
  const n = k => D.portfolio.filter(p => p.stage === k).length;
  return `${head("Use case portfolio", ["Simplest method first"], "Opportunities across the six service lines of a managed IT provider, each matched to the simplest method that solves it.", [stat(n("live"), "working here", "good"), stat(n("next"), "next"), stat(n("later"), "later"), stat(n("human"), "stay with people", "warn")])}
  <div class="row" style="margin-bottom:12px">${methods.map(m => `<button class="btn sm ${U.pf === m ? "pri" : ""}" data-act="pf" data-m="${esc(m)}">${esc(m)}</button>`).join("")}</div>
  <div class="card wide"><table><tr><th>Use case</th><th>Service line</th><th>Method</th><th>Value</th><th>Effort</th><th>Stage</th></tr>${list.map(p => `<tr><td>${esc(p.name)}</td><td>${esc(p.line)}</td><td><span class="meth">${esc(p.method)}</span></td><td>${dots(p.value)}</td><td>${dots(p.effort)}</td><td>${pill(STAGE[p.stage][0], STAGE[p.stage][1])}</td></tr>`).join("")}</table></div>
  <p class="hint" style="margin-top:10px">Value and effort are first estimates on a five-point scale, to be scored again with service managers.</p>`;
};
ACT.pf = d => { U.pf = d.m; render(); };

D.portfolio.splice(8, 0, { name: "Meeting invite check before sending", line: "Internal", method: "AI assist", value: 2, effort: 1, stage: "live" });
renderAI(); render(); initAI();
