/* Local adapter: gives the portal the same "ask the model" function it uses when published,
   but backed by the hub server and an OpenAI-compatible model (Ollama by default). */
window.HUB_LOCAL = { model: "", error: "" };
window.claude = {
  use: async name => {
    if (name !== "sample") return null;
    try { const h = await (await fetch("/api/health")).json(); window.HUB_LOCAL.model = h.model; if (!h.ok) { window.HUB_LOCAL.error = h.error; return null; } }
    catch (e) { window.HUB_LOCAL.error = "The hub server is not running."; return null; }
    const call = async (messages, tools) => {
      let r; try { r = await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages, tools }) }); }
      catch (e) { throw { code: "unavailable", message: "The hub server is not running." }; }
      const j = await r.json(); if (!r.ok) throw { code: "upstream", message: j.error || "Model call failed" };
      return j.message;
    };
    return async (input, opts = {}) => {
      const messages = typeof input === "string" ? [{ role: "user", content: input }] : input.slice();
      const T = opts.tools || [];
      const tools = T.length ? T.map(t => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema || { type: "object", properties: {} } } })) : undefined;
      for (let turn = 0; turn < 10; turn++) {
        const m = await call(messages, tools);
        if (!m.tool_calls || !m.tool_calls.length) { const text = m.content || ""; if (opts.onText) opts.onText({ text, delta: text }); return { text, truncated: false }; }
        messages.push(m);
        for (const c of m.tool_calls) {
          const tool = T.find(t => t.name === c.function.name); let out;
          try { let a = c.function.arguments; if (typeof a === "string") a = a ? JSON.parse(a) : {}; if (!tool) throw new Error("Unknown tool " + c.function.name); out = await tool.execute(a || {}); }
          catch (e) { out = { error: e.message || String(e) }; }
          messages.push({ role: "tool", tool_call_id: c.id, content: JSON.stringify(out) });
        }
      }
      throw { code: "upstream", message: "The agent used its 10-step limit without finishing." };
    };
  }
};
