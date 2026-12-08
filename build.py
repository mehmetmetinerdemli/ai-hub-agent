"""Builds static/index.html from the files in src/. Run: python build.py"""
import os
H = os.path.dirname(os.path.abspath(__file__))
src = lambda n: open(os.path.join(H, "src", n), encoding="utf-8").read()
shell = src("shell.html")
data = src("data.json").replace("</", "<\\/")
app = "\n".join(src(n) for n in ["local.js", "app1.js", "app2.js", "app4.js", "app3.js"])
html = shell.replace("/*DATA*/", data).replace("/*APP*/", app).replace("AI is live;", "AI runs on a model on this computer;")
open(os.path.join(H, "static", "index.html"), "w", encoding="utf-8").write(html)
print("static/index.html", len(html) // 1024, "KB")
