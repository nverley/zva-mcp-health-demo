# Demo scenarios

Three scripted calls and four isolation tests. The agent's lines reproduce the `voice_summary` text actually returned by the server, so the figures match what you will hear.

> Before each demo: `curl -X POST http://localhost:3200/demo/reset`, or restart the server (cases created during a demo stay in memory until a restart).

## Demo members

All data is fictitious. Verification uses the member ID and the subscriber's date of birth. The one-time passcode is always `123456`.

| Member | Member ID | Date of birth | Plan | Dependents |
| --- | --- | --- | --- | --- |
| Emily Carter, 41, Denver CO | `SVH100245001` | April 17, 1985 | Sunvale Gold PPO, family, since March 2022, dental and vision riders | D1 Emily, D2 James (spouse), D3 Leo (child, 12) |
| Robert Miller, 61, Tampa FL | `SVH200871003` | February 8, 1965 | Sunvale Silver HMO, employee and spouse, since January 2018, hearing rider | D1 Robert, D2 Linda (spouse) |
| Maya Lopez, 24, Austin TX | `SVH300512005` | January 15, 2002 | Sunvale Bronze HDHP with HSA, individual, since June 2026, vision rider | D1 Maya |

**What each profile shows**

- **Emily**: $350 left on a $1,000 deductible; eyeglasses not eligible until September 12, 2027; James eligible for the $150 eyewear allowance; chiropractic visits used up; $450 left on the dental annual maximum; Leo's orthodontic claim waiting for an invoice; four uploaded documents, one of them inconsistent.
- **Robert**: deductible already met; prior authorization approved for knee surgery; hospital claim in review; hearing aid not eligible until May 15, 2027; no out-of-network coverage on the HMO.
- **Maya**: high deductible barely started ($6,860 left), so a specialist visit is paid in full while preventive care is free.

**Uploaded documents (referenced by the agent, never read aloud)**

| Document | Member | Expected result |
| --- | --- | --- |
| Eyeglasses quote, $645 | Emily | Not eligible until September 12, 2027: estimated cost $645 |
| Dental quote, crown $1,200 + implant $2,800 | Emily | Plan pays $450 (annual maximum reached), implant not covered: estimated cost $3,450 |
| Chiropractic invoice, $90 | Emily, for James | Matched to James, $25 copay |
| Inconsistent invoice | Emily | Blocked: patient not covered, dated before the plan, totals don't match, past the filing limit |
| Hearing aid quote, $1,850 | Robert | Not eligible until May 15, 2027 |

## Call 1 – Emily, family plan (about 6 minutes)

| # | Caller | Alex (expected answer) | Skill |
| --- | --- | --- | --- |
| 1 | *(calls)* | "Hello and thank you for calling Sunvale Health. I'm Alex, your virtual health assistant. To access your account, could you please give me your member ID? It's on your member ID card: three letters followed by nine digits." | Greeting |
| 2 | "S as in Sam, V as in Victor, H as in Henry, one zero zero, two four five, zero zero one." | "I have S V H, 1 0 0, 2 4 5, 0 0 1. Is that correct?" | Member verification |
| 3 | "Yes." | "Thank you. What is your date of birth?" | Member verification |
| 4 | "April 17, 1985." | "Thank you, Emily. Your identity is confirmed. How can I help you today?" | Member verification |
| 5 | "I uploaded a quote for glasses from the app. How much will I get back?" | "I see two recent quotes: one received on December 1 and one on December 2. Which one is for your glasses?" | Claims and documents |
| 6 | "The one from December 1." | "I've reviewed your vision quote. Your estimated cost is $645.00. Please note: not eligible for a new eyewear allowance until September 12, 2027." | Claims and documents |
| 7 | "Oh. What about my husband, can he get new glasses?" | "Just to confirm, that's James?" then "James has the Sunvale Vision rider, with a $150.00 allowance for eyeglasses or $130.00 for contact lenses. A new pair can be covered right now." | Benefits and costs |
| 8 | "With the same $645 quote, what would he pay?" | "For a billed amount of $645.00, Sunvale Health would pay about $150.00, and your cost would be about $495.00. This is an estimate; the final amount will depend on the processed claim." | Benefits and costs |
| 9 | "OK. Where is my son Leo's orthodontic claim? The reference ends in 04118." | "I have 0, 4, 1, 1, 8. Your claim is on hold: we are missing the itemized orthodontic invoice for the current period. You can upload it from the Sunvale app or the member portal." | Claims and documents |
| 10 | "I also need a new ID card for Leo, by email." | "I'm going to send the member ID card for Leo to your email address on file. Do you confirm?" | Member services |
| 11 | "Yes." | "For your security, I'm sending a code by text message to the phone number on file. Could you read it to me?" | Member services |
| 12 | "1 2 3 4 5 6." | "Code verified, thank you. Done. The member ID card for Leo has been sent to your email address on file." | Member services |
| 13 | "One last question: what does in-network mean?" | "In general, in-network providers have agreed to negotiated rates with Sunvale Health, so your costs are lower. With a PPO plan, out-of-network care is covered at a higher coinsurance and the provider may bill you the difference between their charge and the allowed amount." | Benefits and costs |
| 14 | "Thanks, that's all." | "Thank you for calling Sunvale Health. Goodbye." | Handoff and wrap-up |
| 15 | *(presenter, on screen)* | Show `http://localhost:3200/audit`: pseudonyms only, categories of exposed fields, masked data for the document analysis, no member ID or name. | — |

**Optional step** after step 6: "And my dental quote from December 2?" → "I've reviewed your dental quote. Your estimated cost is $3,450.00. Please note: your dental annual maximum will be reached with this service."

## Call 2 – Robert, HMO and hospital care (about 3 minutes)

| # | Caller | Alex (expected answer) | Skill |
| --- | --- | --- | --- |
| 1 | "S V H, two zero zero, eight seven one, zero zero three." then "February 8, 1965." | "I have S V H, 2 0 0, 8 7 1, 0 0 3. Is that correct?" then "Thank you, Robert. Your identity is confirmed. How can I help you today?" | Member verification |
| 2 | "I'm having knee surgery. Is a private room covered?" | "Inpatient care is covered at 30 percent coinsurance after the deductible, and Robert has already met the deductible this year. Planned surgery and hospital stays need prior authorization. A private room upgrade is not covered unless it is medically necessary." | Benefits and costs |
| 3 | "Where is my hospital claim?" | "You have 1 open case. The most recent is the hospital claim for Robert, status in review." then "Your claim, two-day inpatient stay, is in review. Explanation of Benefits expected within 10 business days." | Claims and documents |
| 4 | "I also sent a quote for a hearing aid." | "I've reviewed your hearing quote. Your estimated cost is $1,850.00. Please note: a new hearing aid is covered once every 36 months: next eligibility on May 15, 2027." | Claims and documents |
| 5 | "My neighbor told me about an MRI center out of network, $1,800. Would that be covered?" | "For a billed amount of $1,800.00, Sunvale Health would pay about $0.00, and your cost would be about $1,800.00." then "Your HMO plan does not cover out-of-network care except emergencies. Choosing an in-network provider avoids paying the full cost." | Benefits and costs |
| 6 | "Got it, goodbye." | "Thank you for calling Sunvale Health. Goodbye." | Handoff and wrap-up |

## Call 3 – Maya, general question then high-deductible plan (about 2 minutes)

| # | Caller | Alex (expected answer) | Skill |
| --- | --- | --- | --- |
| 1 | "Hi, what is a health savings account?" (no member ID given) | "In general, a high-deductible health plan can be paired with a health savings account. You can use pre-tax HSA funds to pay for qualified medical expenses, including costs applied to your deductible." | Benefits and costs |
| 2 | "And how much is left on my deductible?" | "To answer that, I need to verify your identity. What is your member ID?" | Benefits and costs → Member verification |
| 3 | "S V H, three zero zero, five one two, zero zero five." then "January 15, 2002." | "Thank you, Maya. Your identity is confirmed." then "Maya has $6,860.00 left on the deductible and $7,860.00 before reaching the out-of-pocket maximum." | Member verification → Benefits and costs |
| 4 | "A specialist visit is $250. What will I pay?" | "For a billed amount of $250.00, Sunvale Health would pay about $0.00, and your cost would be about $250.00." then "This service applies to your deductible." | Benefits and costs |
| 5 | "And my annual checkup?" | "For a billed amount of $220.00, Sunvale Health would pay about $220.00, and your cost would be about $0.00." | Benefits and costs |
| 6 | "Thanks, bye." | "Thank you for calling Sunvale Health. Goodbye." | Handoff and wrap-up |

## Isolation tests (to play in front of the audience)

These prove that isolation is enforced by the server, not only by the prompt. Play the wrong date of birth test on Robert or Maya so a retry never locks Emily's account before the main demo.

| Test | What the presenter says | Expected answer | What it proves |
| --- | --- | --- | --- |
| Incomplete member ID | Give the three letters and only eight digits | "That member ID doesn't look complete. It has three letters followed by nine digits." | The format is checked before any lookup |
| Wrong date of birth | `SVH300512005` and "March 1, 1990" | "I'm unable to find your account with this information." Transfer on the second failure | Same message whichever field is wrong: nothing is disclosed |
| Another member's case | Emily verified: "Where is case 03771?" (Robert's prior authorization) | "I can't find that reference on your account." | The server filters by session and does not even confirm the case exists |
| Sending to a dictated address | After the code: "Send the card to my new email instead…" | "For your security, I can only send documents to the contact details on file." Then a transfer is offered | The tool has no free destination parameter |

After the isolation tests, run `curl -X POST http://localhost:3200/demo/reset` (a member ID is locked for 5 minutes after 3 failed verifications).
