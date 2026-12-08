"""IT Support AI Hub - local server.

Serves the portal, forwards model calls to any OpenAI-compatible endpoint
(Ollama by default), and keeps session state and an audit trail in SQLite.
Standard library only: run with  python server.py
"""
import json, os, sqlite3, sys, threading, time, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
CFG = json.load(open(os.path.join(ROOT, "config.json"), encoding="utf-8"))
# environment variables win over config.json, so keys never have to be written to a file
BASE = os.environ.get("HUB_BASE_URL", CFG["base_url"]).rstrip("/")
MODEL = os.environ.get("HUB_MODEL", CFG["model"])
KEY = os.environ.get("HUB_API_KEY", CFG.get("api_key", ""))
PORT = int(os.environ.get("HUB_PORT", CFG.get("port", 8787)))
TIMEOUT = int(CFG.get("timeout_seconds", 300))
LOCK = threading.Lock()
DB = sqlite3.connect(os.path.join(ROOT, "hub.db"), check_same_thread=False)
DB.executescript("""
CREATE TABLE IF NOT EXISTS state(k TEXT PRIMARY KEY, v TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, agent TEXT, kind TEXT, text TEXT);
CREATE TABLE IF NOT EXISTS llm_calls(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, model TEXT, ms INTEGER, prompt_chars INTEGER, tools TEXT, tool_calls TEXT, ok INTEGER, error TEXT);
""")
now = lambda: time.strftime("%Y-%m-%d %H:%M:%S")


def upstream(path, payload=None):
    headers = {"Content-Type": "application/json"}
    if KEY:
        headers["Authorization"] = "Bearer " + KEY
    headers.update(CFG.get("extra_headers", {}))
    data = json.dumps(payload).encode() if payload is not None else None
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method="POST" if data else "GET")
    with urllib.request.urlopen(req, timeout=TIMEOUT if data else 5) as r:
        return json.loads(r.read().decode())


def health():
    try:
        models = [m.get("id") for m in upstream("/models").get("data", [])]
    except Exception as e:
        return {"ok": False, "model": MODEL, "base_url": BASE, "error": "Cannot reach the model server at %s (%s)" % (BASE, e)}
    found = any(m == MODEL or str(m).split(":")[0] == MODEL for m in models)
    out = {"ok": found, "model": MODEL, "base_url": BASE, "models": models}
    if not found:
        out["error"] = "Model '%s' is not installed. Installed: %s" % (MODEL, ", ".join(map(str, models)) or "none")
    return out


def chat(body):
    payload = {"model": MODEL, "messages": body["messages"], "stream": False, "temperature": CFG.get("temperature", 0.2)}
    if body.get("tools"):
        payload["tools"] = body["tools"]
    t0, err, msg = time.time(), None, {}
    try:
        msg = upstream("/chat/completions", payload)["choices"][0]["message"]
    except urllib.error.HTTPError as e:
        err = "Model server answered %s: %s" % (e.code, e.read().decode(errors="replace")[:300])
    except Exception as e:
        err = "Model server not reachable: %s" % e
    with LOCK:
        DB.execute("INSERT INTO llm_calls(ts,model,ms,prompt_chars,tools,tool_calls,ok,error) VALUES(?,?,?,?,?,?,?,?)",
                   (now(), MODEL, int((time.time() - t0) * 1000), sum(len(str(m.get("content") or "")) for m in body["messages"]),
                    ",".join(t["function"]["name"] for t in body.get("tools", [])),
                    ",".join(c["function"]["name"] for c in (msg.get("tool_calls") or [])), 0 if err else 1, err))
        DB.commit()
    if err:
        raise RuntimeError(err)
    return {"message": msg}


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def send(self, code, obj=None, ctype="application/json", raw=None):
        data = raw if raw is not None else json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n).decode() or "{}")

    def do_GET(self):
        p = self.path.split("?")[0]
        if p in ("/", "/index.html"):
            return self.send(200, raw=open(os.path.join(ROOT, "static", "index.html"), "rb").read(), ctype="text/html; charset=utf-8")
        if p == "/api/health":
            return self.send(200, health())
        if p == "/api/state":
            with LOCK:
                row = DB.execute("SELECT v FROM state WHERE k='session'").fetchone()
            return self.send(200, {"state": json.loads(row[0]) if row else None})
        if p == "/api/audit":
            with LOCK:
                rows = DB.execute("SELECT ts,agent,kind,text FROM audit ORDER BY id DESC LIMIT 500").fetchall()
                calls = DB.execute("SELECT ts,model,ms,prompt_chars,tools,tool_calls,ok,error FROM llm_calls ORDER BY id DESC LIMIT 500").fetchall()
            return self.send(200, {"audit": rows, "llm_calls": calls})
        self.send(404, {"error": "not found"})

    def do_POST(self):
        try:
            if self.path == "/api/chat":
                return self.send(200, chat(self.body()))
            if self.path == "/api/audit":
                b = self.body()
                with LOCK:
                    DB.execute("INSERT INTO audit(ts,agent,kind,text) VALUES(?,?,?,?)", (now(), b.get("agent"), b.get("kind"), b.get("text")))
                    DB.commit()
                return self.send(200, {"ok": True})
            self.send(404, {"error": "not found"})
        except RuntimeError as e:
            self.send(502, {"error": str(e)})
        except Exception as e:
            self.send(400, {"error": "Bad request: %s" % e})

    def do_PUT(self):
        if self.path != "/api/state":
            return self.send(404, {"error": "not found"})
        try:
            b = self.body()
            with LOCK:
                DB.execute("INSERT INTO state(k,v,updated) VALUES('session',?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v, updated=excluded.updated", (json.dumps(b.get("state")), now()))
                DB.commit()
            self.send(200, {"ok": True})
        except Exception as e:
            self.send(400, {"error": "Bad request: %s" % e})


if __name__ == "__main__":
    h = health()
    print("IT Support AI Hub  ->  http://127.0.0.1:%d" % PORT)
    print("Model server: %s   model: %s   %s" % (BASE, MODEL, "ready" if h["ok"] else "NOT READY - " + h["error"]))
    try:
        ThreadingHTTPServer(("127.0.0.1", PORT), H).serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
