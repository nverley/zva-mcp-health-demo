# Zoom Virtual Agent + MCP – Health insurance demo

A ready-to-run demo of a **Zoom Virtual Agent** voice assistant connected to an **MCP server** for a fictitious US health insurer, **Sunvale Health**.

The agent, "Alex", answers members about their deductible, costs, claims and documents, and sends ID cards, without ever seeing protected health information: everything sensitive is computed behind 12 narrow MCP tools on the insurer's side.

> Sunvale Health is fictitious. All members, plans, amounts and rules are invented and simplify real US health insurance.

## What's inside

| Folder | Content |
| --- | --- |
| [`server/`](server/) | MCP server (Node.js), 12 tools, test suite (41 tests), demo data |
| [`agent/agent-architect-prompt.md`](agent/agent-architect-prompt.md) | Agent Architect prompt that recreates the full voice agent |
| [`agent/knowledge-base.md`](agent/knowledge-base.md) | Member knowledge base to attach to the agent (plans, copays, riders, 13 articles) |
| [`docs/architecture.md`](docs/architecture.md) | How it works, what stays where, why it matters |
| [`docs/demo-scenarios.md`](docs/demo-scenarios.md) | Demo members, three scripted calls, four isolation tests |
| [`docs/deployment-guide.md`](docs/deployment-guide.md) | Deploy the MCP server step by step |
| [`docs/agent-setup-guide.md`](docs/agent-setup-guide.md) | Configure the agent with Agent Architect step by step |
| [`slides/zoom-slides-prompt.md`](slides/zoom-slides-prompt.md) | Prompt to generate the presentation deck with Zoom Slides |

## Quick start

```bash
git clone https://github.com/nverley/zva-mcp-health-demo.git
cd zva-mcp-health-demo/server
npm install
npm start          # http://localhost:3200
npm test           # in a second terminal: 41 passed
ngrok http 3200    # public URL for Zoom Virtual Agent
```

Then follow the [agent setup guide](docs/agent-setup-guide.md): connect `https://<your-host>/mcp`, create two variables and two actions, attach the [knowledge base](agent/knowledge-base.md), and paste the [Agent Architect prompt](agent/agent-architect-prompt.md).

## How it works

```
Caller ─► Zoom Contact Center ─► Zoom Virtual Agent "Alex" ─► MCP server ─► Protected data
          voice, transfer        guidance + 5 skills          12 tools,       plans, claims,
                                 (never computes or stores)   security,       documents,
                                                              audit log       in-house AI
```

| Skill | MCP tools |
| --- | --- |
| Member verification | `verify_member` (+ `Save_session_and_dependents` action) |
| Benefits and costs | `get_benefits`, `estimate_cost`, `ask_plan_assistant`, `search_knowledge` |
| Claims and documents | `list_claims`, `get_claim_status`, `analyze_document`, `submit_document` |
| Member services | `verify_otp`, `request_member_document` |
| Handoff and wrap-up | `end_session` (+ `Transfer_to_live_agent` action) |

Security enforced by the server: opaque sessions, one-time passcode before sending documents, pseudonymized dependents, masked identity data, delivery to contact details on file only, lockout after three failed verifications, pseudonymized audit log.

## Demo members

| Member | Member ID | Date of birth | Plan |
| --- | --- | --- | --- |
| Emily Carter (family) | `SVH100245001` | 1985-04-17 | Gold PPO, dental and vision |
| Robert Miller (with spouse) | `SVH200871003` | 1965-02-08 | Silver HMO, hearing |
| Maya Lopez (individual) | `SVH300512005` | 2002-01-15 | Bronze HDHP with HSA, vision |

One-time passcode: `123456`. Full scripts in [demo scenarios](docs/demo-scenarios.md).

## Server endpoints

| Endpoint | Purpose |
| --- | --- |
| `POST /mcp` | MCP over Streamable HTTP (stateless) |
| `GET /sse` + `POST /messages` | MCP over SSE |
| `GET /audit` | Pseudonymized audit log (show it at the end of the demo) |
| `POST /demo/reset` | Unlock member IDs and revoke sessions |
| `GET /` | Server info and tool list |

## License

MIT – see [LICENSE](LICENSE).
