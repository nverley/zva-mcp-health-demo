# Architecture

## The idea in one sentence

The conversational AI never sees protected health information: it only sees answers. Everything sensitive is computed on the insurer's side and reached through a small set of narrow MCP tools.

## Four layers

```
 Caller
   │  voice
   ▼
┌──────────────────────────────────────────────────────────────┐
│ 1. Channel – Zoom Contact Center                              │
│    Speech recognition · text-to-speech · transfer to advisors │
└──────────────────────────────────────────────────────────────┘
   │
   ▼
┌──────────────────────────────────────────────────────────────┐
│ 2. Orchestration – Zoom Virtual Agent 3.0 ("Alex")            │
│    Guidance: persona, tone, safeguards                        │
│    5 skills triggered by intent                               │
│    Understands, collects parameters, picks the tool           │
│    Never calculates, never stores sensitive data              │
└──────────────────────────────────────────────────────────────┘
   │  MCP (Streamable HTTP or SSE)
   ▼
┌──────────────────────────────────────────────────────────────┐
│ 3. MCP boundary – Sunvale Health MCP server (12 tools)        │
│    Opaque sessions · step-up passcode · pseudonymized         │
│    dependents · masking · contacts on file only · audit log   │
└──────────────────────────────────────────────────────────────┘
   │
   ▼
┌──────────────────────────────────────────────────────────────┐
│ 4. Protected data – insurer-controlled environment            │
│    Eligibility and plans · claims · documents and OCR ·       │
│    knowledge base · optional in-house LLM                     │
└──────────────────────────────────────────────────────────────┘
```

**1. Channel.** Zoom Contact Center takes the call, turns speech into text and the agent's answer back into speech, and hands the call to a live advisor when needed.

**2. Orchestration.** Zoom Virtual Agent 3.0 runs the conversation. The guidance sets the persona, tone and safeguards; five skills are triggered by the caller's intent. The model understands the request, collects parameters by voice and chooses the tool. It does not compute amounts or keep sensitive data.

**3. MCP boundary.** The MCP server is the only door into the insurer's systems. Each tool has a deliberately narrow purpose ("estimate a cost", "get a claim status", "send an ID card"); no tool allows a free query of the data. The server also enforces security:

- opaque session token after verification, with sliding expiry and revocation at the end of the call;
- step-up verification with a one-time passcode before any member document is sent;
- dependents identified only by pseudonymous references (D1, D2…) with first name, relationship and age;
- masking of identity data (Social Security number, bank details, address, full names, document contents);
- delivery only to the contact details on file, returned masked;
- lockout after three failed verifications;
- pseudonymized audit log of every tool call and of the categories of data exposed.

**4. Protected data.** Eligibility, plan rules, claims, document processing, the knowledge base and, optionally, an in-house language model stay in the insurer's environment. Cost estimates, document analysis and free-form answers are produced there; only the minimum result goes back to the agent.

## Skills and tools

| Skill | Tools | What it shows |
| --- | --- | --- |
| Member verification | `verify_member`, `Save_session_and_dependents` | Secure session, isolation |
| Benefits and costs | `get_benefits`, `estimate_cost`, `ask_plan_assistant`, `search_knowledge` | Plan data, deterministic cost engine, protected LLM, remote knowledge base |
| Claims and documents | `list_claims`, `get_claim_status`, `analyze_document`, `submit_document` | Claim tracking, document analysis with consistency checks |
| Member services | `verify_otp`, `request_member_document` | Step-up passcode, delivery to contacts on file |
| Handoff and wrap-up | `end_session`, `Transfer_to_live_agent` | Session revocation, warm transfer |

`Save_session_and_dependents` and `Transfer_to_live_agent` are Zoom Virtual Agent actions; the other twelve are MCP tools. The agent uses two variables: `global_custom.assurance.session_token` and `global_custom.assurance.beneficiaires`.

## What stays where

| Data | Stays on the protected side | Reaches the agent |
| --- | --- | --- |
| Identity | Social Security number, address, full names, bank details, phone, email | First names, relationships, ages; masked email and phone |
| Plan | Full plan record, premium, accumulators as stored | Plan name and type, deductible, copays, remaining balances |
| Costs | Rate tables, rules engine | Plan pays, member pays, rule applied, alerts |
| Documents | Patient identity, OCR text, provider identifiers | Classification, service lines and amounts, checks, estimate |
| Claims | Bank details, clinical details | Steps, status, missing items, amounts |
| Free-form questions | Data the protected LLM reasons over | Written answer only (`raw_data_exposed: false`) |

## Why it matters for a US health insurer

- **HIPAA "minimum necessary".** Protected health information stays with the covered entity; the conversational layer receives only what each answer needs. A Business Associate Agreement with the platform provider is still required.
- **Reliable answers.** Deductibles, copays and allowances are computed by the plan rules, not guessed by a language model. The model rephrases a computed result.
- **Auditability.** Every tool call is logged with the categories of data exposed, which supports compliance reviews, complaints and internal audits.
- **AI transparency.** The greeting states that the caller is talking to a virtual assistant.
- **Reuse your own AI.** Behind any tool there can be an existing system or an in-house model; MCP is an open standard, so the same tools can serve other channels or platforms.
- **Operational gains.** High-volume, low-complexity calls (deductible, claim status, ID cards, cost estimates) are handled at any hour; advisors receive the calls that need them, with context.

## Demo simplifications

- Data is in memory and fictitious; a restart resets it.
- The passcode is not actually sent: it is always `123456`.
- The protected LLM is simulated with answer templates; the demo shows the pattern, not the writing quality.
- The cost engine simplifies real plans (individual accumulators only, simplified rates, no embedded family deductible logic).
- The "subscriber only" rule for dependents is enforced by the prompt; the server treats any verified caller as the subscriber.

## Moving to production

A real deployment would add: a privacy and security review, hosting of the MCP server in the insurer's environment, a real passcode service, connection to eligibility, claims and document management systems, validation of the cost rules by the plan teams, and a Business Associate Agreement covering the platform.
