# IT Support AI Hub

An agentic AI application for on-site IT support, running fully on a local machine with Ollama.

The main agent handles laptop replacement follow-ups. A user answers the replacement invitation in free text, in any language. The agent reads the reply, decides which tools to call, and either books a swap slot, drafts a reply, or hands the case to a person for approval. Around it, a web portal shows seven more solutions for the same IT service, from ticket triage to a meeting-invite checker.

All data in the project is invented: the IT provider Corvane IT, its client Halvorsen Foods, every person, device, ticket and figure.

Author: Metin Erdemli, Thomas More, 2026.

## Assignment requirements

| Requirement | Where it is met |
|---|---|
| A working AI agent using Ollama | `server.py` sends every model call to Ollama (default model `llama3.1`). The Lifecycle Agent runs a tool-calling loop: the model asks for a tool, the tool runs, its result goes back to the model, until the model gives its final answer (maximum 10 rounds). |
| At least one tool | The Lifecycle Agent has six tools: `get_asset_record`, `list_swap_slots`, `book_swap_slot`, `update_tracker`, `request_human_approval`, `send_reply`. |
| A demo that does not crash | Every model call has a timeout and an error path. If Ollama is down or a model is missing, the server says so at start-up, the page shows a clear message, and nothing in the data is changed. Rule-based parts keep working without a model. |

### Extensions

- **Choosing the model.** The model is one setting in `config.json`. The Evidence page runs two labelled test sets against whichever model is configured: 30 tickets in six languages for triage, and 24 user replies for the agent (two of them try to give the agent instructions). Running both tests per model gives a direct comparison. Every model call is also logged in `hub.db` with its duration and the tools it called.
- **Context and knowledge.** The agent's prompt carries the replacement policy and a fixed decision procedure. The Knowledge Finder retrieves articles with BM25 search and lets the model answer only from what it retrieved; with no match it does not answer.
- **Memory.** Session state, decisions and an audit trail are stored in SQLite (`hub.db`) and survive a restart.
- **Safety.** The reply from the user is treated as untrusted text. What the agent may do is enforced inside the tools, not only in the prompt: it can only touch the sender's own device and site, and only set statuses from a fixed list. Exceptions and unclear cases go to a human approval queue.

## How it works

```
Browser (portal)  ──►  server.py  ──►  Ollama (llama3.1, on this machine)
      ▲   tools run here      │
      └──── results ◄─────────┘   hub.db: state, audit trail, model calls
```

1. You press **Run agent** on a case.
2. The page sends the prompt and the tool list to `server.py`, which forwards it to Ollama.
3. When the model asks for a tool, the page runs it on the invented data and sends the result back.
4. This repeats until the model answers. Each step is shown on screen under "What the agent did".

Nothing is sent outside the machine. Mail, calendar, ticketing and identity systems are simulated inside the page.

## Run it

Requirements: Python 3.9 or later (no packages needed) and [Ollama](https://ollama.com).

```bash
ollama pull llama3.1
python3 server.py
```

Then open http://127.0.0.1:8787. The bottom-left box shows "AI connected" and the model name.

Use another model by changing `model` in `config.json`, after `ollama pull <model>`. The agent needs a model that supports tool calling (`ollama show <model>` lists "tools" under capabilities).

## What is in the portal

| Solution | Method | What it does |
|---|---|---|
| Lifecycle Agent | Agent with 6 tools | Reads a user's reply and books a swap, replies, or escalates |
| Ticket Copilot | LLM | Suggests category, priority and team, writes a summary and a reply |
| Knowledge Finder | Search + LLM | Answers from retrieved articles only |
| Calendar Guard | LLM + rules | Checks a meeting invite against the email thread and the calendar |
| Asset Guardian | Rules | Finds data problems in device records |
| SLA Radar | Logistic regression | Scores open tickets for the risk of missing their deadline |
| Onboarding Orchestrator | Workflow | Runs new-starter steps with retries and a clean stop on failure |
| Service Review Writer | Figures + LLM | Drafts the monthly service review text from computed figures |

## Project structure

| Path | Purpose |
|---|---|
| `server.py` | Local server: serves the portal, forwards calls to Ollama, stores state in SQLite |
| `config.json` | Model endpoint, model name, port, timeout |
| `static/index.html` | The built portal |
| `src/` | Portal source: layout, agent logic, tools, invented data |
| `build.py` | Rebuilds `static/index.html` from `src/` |
| `tools/gen_data.py` | Generates the invented data and trains the SLA model (needs numpy and scikit-learn) |

## Limits

- Small local models are slower and make more mistakes than large cloud models. On a laptop without a GPU, one agent run can take 20 seconds or more.
- External systems are simulated. Connecting real ones means moving the tools into the server and calling real APIs with limited service accounts.
- The SLA model is trained on generated tickets, so its scores show that the method works, not how it would perform on real data.
