# Zoom Slides prompt

Copy the prompt below into Zoom's slide generator. It produces a 10-slide deck presenting the concept and the value of a Zoom Virtual Agent connected to an MCP server. Adjust the presenter name and date on slide 1.

---

Create a 10-slide presentation in English titled "Zoom Virtual Agent + MCP: AI that answers members without exposing their data".

Audience: business and IT leaders at health insurers, mixed technical and non-technical. Tone: clear, confident, concrete, no jargon without an explanation. Visual style: clean and modern, white background, one accent color (deep teal), large titles, at most 4 short bullets per slide, one simple diagram or icon set per slide. Use "Sunvale Health" as the example insurer and state on the last slide that it is fictitious.

Slide 1 – Title
Title: Zoom Virtual Agent + MCP
Subtitle: AI that answers your members without exposing their data
Footer: [Presenter name] · [Date]

Slide 2 – The challenge
Title: Members want instant answers. Their data must stay protected.
- Calls are dominated by a few questions: deductible, claim status, ID cards, "how much will I pay?"
- These answers need personal and health data
- Health data is regulated (HIPAA) and must stay under the insurer's control
- Generic chatbots either can't answer, or need too much access
Visual: a phone call on one side, a locked database on the other, a question mark between them.

Slide 3 – The approach
Title: The AI sees answers, never the data
- Zoom Virtual Agent runs the conversation
- An MCP server is the only door into the insurer's systems
- Each tool does one narrow job: "estimate a cost", "get a claim status", "send an ID card"
- Calculations happen on the insurer's side; only the result comes back
Visual: a conversation bubble, a narrow gate labeled MCP, a vault.

Slide 4 – Architecture in four layers
Title: Four layers, one clear boundary
Show a vertical diagram with four stacked boxes and arrows:
1. Channel – Zoom Contact Center (voice, transfer to advisors)
2. Orchestration – Zoom Virtual Agent "Alex" (guidance + 5 skills)
3. MCP boundary – 12 business tools, security rules, audit log
4. Protected data – eligibility, claims, documents, knowledge base, in-house AI
Highlight the line between layers 3 and 4 as "data never crosses".

Slide 5 – What MCP is
Title: MCP: an open standard to plug AI into your systems
- Model Context Protocol: a common way for AI agents to use tools
- You expose business tools; the agent decides when to call them
- Works with your existing systems and your own AI models
- Open standard: no lock-in, reusable across channels and platforms
Visual: a universal plug connecting an AI agent to several systems.

Slide 6 – Five skills, one agent
Title: One voice agent, five skills
Show five cards:
- Member verification – secure session in seconds
- Benefits and costs – deductible, copays, "how much will I pay?"
- Claims and documents – claim status, analysis of an uploaded quote or invoice
- Member services – ID card, proof of coverage, prior authorization, with a text-message code
- Handoff and wrap-up – warm transfer with context, session closed

Slide 7 – Security built in
Title: Security enforced by the server, not just the prompt
- Opaque session after verification, closed at the end of the call
- One-time passcode before sending any document
- Dependents referenced by pseudonyms, identity data masked
- Documents sent only to contact details on file
- Every tool call logged with pseudonyms
Visual: shield icon with five small check marks.

Slide 8 – A call in practice
Title: "How much will I pay for my husband's glasses?"
Show a short dialogue in chat bubbles:
- Member: "Can my husband get new glasses? The quote is $645."
- Alex: "James has a $150 allowance and is eligible now. Sunvale Health would pay about $150, and your cost would be about $495."
Side note box: "Computed by the plan rules on the insurer's side. The AI only rephrases the result."

Slide 9 – Value for the insurer
Title: Why it matters
Two columns.
Members: instant answers at any hour · accurate amounts · no repeating themselves when transferred.
Insurer: protected data stays in house · reuse of existing systems and in-house AI · advisors focus on complex calls · full audit trail.

Slide 10 – Next steps
Title: From demo to production
- Live demo: three calls and four isolation tests
- Connect real eligibility, claims and document systems
- Host the MCP server in the insurer's environment, review privacy and security
- Pilot on one use case, measure containment and satisfaction
Footer: "Sunvale Health is a fictitious insurer. All data in this demo is invented."

Speaker notes: for each slide, add 2 to 3 sentences of notes that explain the slide in plain language for a non-technical audience.
