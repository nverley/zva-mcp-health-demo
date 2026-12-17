# Agent setup guide – Zoom Virtual Agent with Agent Architect

Step by step, from an empty tenant to a working voice agent. Menu names can vary slightly between Zoom releases; the order of the steps is what matters. Allow about 30 minutes.

## Overview

| Step | What you create | Why |
| --- | --- | --- |
| 1 | MCP connection | Makes the 12 server tools available to the agent |
| 2 | Two variables | Keep the session token and the dependents list during the call |
| 3 | `Save_session_and_dependents` action | Stores tool results into the variables |
| 4 | `Transfer_to_live_agent` action | Hands the call to a live advisor queue |
| 5 | Knowledge base file | Lets the agent answer general questions natively |
| 6 | Agent, generated with Agent Architect | Settings, greeting, guidance and the five skills |
| 7 | Checks and test call | Confirms everything is wired |

## Step 1 – Connect the MCP server

1. Deploy the server and get its public URL ([deployment guide](deployment-guide.md)).
2. In the Zoom Virtual Agent admin portal, open the tools or integrations section and add an **MCP server**.
3. Enter the URL: `https://<your-host>/mcp` (Streamable HTTP) or `https://<your-host>/sse` (SSE).
4. If you set `MCP_API_KEY`, add the header `Authorization: Bearer <key>`.
5. Save, then refresh the tool list. You should see these 12 tools:

`verify_member`, `verify_otp`, `end_session`, `get_benefits`, `estimate_cost`, `ask_plan_assistant`, `search_knowledge`, `list_claims`, `get_claim_status`, `analyze_document`, `submit_document`, `request_member_document`

Do not rename them: the prompt refers to these exact names.

## Step 2 – Create the variables

Create two global custom variables of type text:

| Variable | Content |
| --- | --- |
| `global_custom.assurance.session_token` | Opaque session token returned by `verify_member` |
| `global_custom.assurance.beneficiaires` | Dependents list returned by `verify_member`, for example `D1 Emily (subscriber), D2 James (spouse), D3 Leo (child)` |

The variable names are kept from the original project so existing configurations keep working. Only their names are not in English; everything else is.

## Step 3 – Create `Save_session_and_dependents`

Create an action of type **collect and save response** (`COLLECT_SAVE_RESPONSE`), named exactly `Save_session_and_dependents`, that stores:

- the `session_token` field of the `verify_member` response into `global_custom.assurance.session_token`;
- the `dependents` field of the `verify_member` response into `global_custom.assurance.beneficiaires`.

## Step 4 – Create `Transfer_to_live_agent`

Create a live agent transfer action (`TRANSFER_TO_LIVE_AGENT`) named exactly `Transfer_to_live_agent`, pointing to **one** Zoom Contact Center queue for the demo. If your tenant supports it, pass a short conversation summary as transfer context.

## Step 5 – Prepare the knowledge base

Download [`agent/knowledge-base.md`](../agent/knowledge-base.md). It contains the plans, copays, riders and the 13 general articles (deductible, network, prior authorization, EOB, ID card, HSA…). It holds no personal data.

The same articles are also served by the MCP tool `search_knowledge`. The agent uses the tool first, which demonstrates a knowledge base hosted on the insurer's side, and falls back to the uploaded file if the tool returns nothing.

## Step 6 – Generate the agent with Agent Architect

1. Open **Agent Architect** and start a new agent.
2. Attach `knowledge-base.md` as the knowledge source.
3. Paste the full prompt from [`agent/agent-architect-prompt.md`](../agent/agent-architect-prompt.md) (everything below the line).
4. Let Agent Architect create the agent, the guidance and the five skills.

Expected result:

| Setting | Value |
| --- | --- |
| Name | Sunvale Health ZVA MCP |
| Channel | Voice |
| Language | en-US only |
| Voice actor | Alex |
| Greeting | "Hello and thank you for calling Sunvale Health. I'm Alex…" |
| Skills | Member verification, Benefits and costs, Claims and documents, Member services, Handoff and wrap-up |

## Step 7 – Check the result

Agent Architect may simplify some details. When you regenerate a prompt from an existing agent, Agent Architect produces a short summary that keeps the names, variables and routing but drops parameter-level rules. Always rebuild from `agent/agent-architect-prompt.md`, not from a regenerated summary. Review each item:

- [ ] `knowledge-base.md` is attached to the agent.
- [ ] The greeting is identical to the prompt and there are no greeting buttons.
- [ ] The legacy guidance lists the five skills and refers to both variables.
- [ ] The twelve MCP tools keep the type `UNKNOWN`; `Transfer_to_live_agent` is `TRANSFER_TO_LIVE_AGENT`; `Save_session_and_dependents` is `COLLECT_SAVE_RESPONSE`.
- [ ] *Benefits and costs* still contains the `estimate_cost` rules: flat parameters (`service_code`, `billed_amount`, `additional_services`), the service code mapping and the `MISSING_AMOUNT` / `UNKNOWN_SERVICE_CODE` handling.
- [ ] Each skill has exactly its tools attached:

| Skill | Tools |
| --- | --- |
| Member verification | `verify_member`, `Save_session_and_dependents` |
| Benefits and costs | `get_benefits`, `estimate_cost`, `ask_plan_assistant`, `search_knowledge` |
| Claims and documents | `list_claims`, `get_claim_status`, `analyze_document`, `submit_document` |
| Member services | `verify_otp`, `request_member_document` |
| Handoff and wrap-up | `end_session`, `Transfer_to_live_agent` |

- [ ] Each skill keeps its trigger description and examples.
- [ ] The linked skills (`#instructionName{…}`) are present where the prompt lists them.
- [ ] No tool is attached to the guidance itself: tools live in skills only.

## Step 8 – Test call

Run the short path first, then the full [demo scenarios](demo-scenarios.md):

1. Call the agent, give `SVH100245001`, then April 17, 1985 → "Thank you, Emily. Your identity is confirmed."
2. Ask "what's left on my deductible?" → "$350.00 left on the deductible…"
3. Say "that's all" → the session ends ("Thank you for calling Sunvale Health. Goodbye.").
4. Open `/audit` on the server: you should see `verify_member`, `get_benefits` and `end_session` with pseudonyms only.

## Common issues

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| The agent asks for the member ID again after verification | `Save_session_and_dependents` not called or fields mapped wrongly | Check the action mapping (`session_token`, `dependents`) |
| `SESSION_INVALID` on every tool | The tool receives an empty token | Make sure the skills pass `global_custom.assurance.session_token` |
| The agent reads codes or JSON aloud | Style rules lost by Agent Architect | Restore the "Voice style" section of the guidance |
| `ACCOUNT_LOCKED` | Three failed verifications (often after tests) | `POST /demo/reset` on the server |
| `estimate_cost` fails with `MISSING_PARAMETER` or `MISSING_AMOUNT` | The skill lost the `estimate_cost` rules (often after regenerating from a summary) | Restore the `# estimate_cost` section of *Benefits and costs* from the prompt file and refresh the MCP tool list |
| A tool exists twice | Same tool attached to two skills or to the guidance | Keep each MCP tool in a single skill |
