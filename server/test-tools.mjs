#!/usr/bin/env node
/**
 * test-tools.mjs – Test suite for the Sunvale Health demo MCP server
 * Usage: npm test   (server running on PORT, default 3200)
 * Tip: run POST /demo/reset or restart the server before running the suite.
 */

const BASE = `http://localhost:${process.env.PORT || 3200}`;
const HEADERS = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
if (process.env.MCP_API_KEY) HEADERS.Authorization = `Bearer ${process.env.MCP_API_KEY}`;

let passed = 0, failed = 0;

async function mcpCall(method, params = {}) {
  const res = await fetch(`${BASE}/mcp`, {
    method: "POST", headers: HEADERS,
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now(), method, params }),
  });
  const text = await res.text();
  const m = text.match(/^data: (.+)$/m);
  return JSON.parse(m ? m[1] : text);
}

async function tool(name, args) {
  const r = await mcpCall("tools/call", { name, arguments: args });
  const raw = r.result?.content?.[0]?.text;
  return { isError: !!r.result?.isError, data: raw ? JSON.parse(raw) : r };
}

function check(label, cond, extra = "") {
  if (cond) { passed++; console.log(`  \x1b[32m✓\x1b[0m ${label}`); }
  else { failed++; console.log(`  \x1b[31m✗ ${label}\x1b[0m ${extra}`); }
}
const section = (t) => console.log(`\n\x1b[1m\x1b[36m━━ ${t} ━━\x1b[0m`);
const voice = (d) => d.voice_summary && console.log(`    \x1b[2m🔊 ${d.voice_summary}\x1b[0m`);

async function run() {
  console.log("\x1b[1m\x1b[35m╔════════════════════════════════════════════╗\x1b[0m");
  console.log("\x1b[1m\x1b[35m║  Sunvale Health MCP server – Test suite    ║\x1b[0m");
  console.log("\x1b[1m\x1b[35m╚════════════════════════════════════════════╝\x1b[0m");

  await fetch(`${BASE}/demo/reset`, { method: "POST", headers: HEADERS });
  await mcpCall("initialize", { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } });
  const tools = await mcpCall("tools/list");
  check(`12 tools exposed (${tools.result?.tools?.length})`, tools.result?.tools?.length === 12);

  section("Member verification and isolation");
  let r = await tool("verify_member", { member_id: "SVH10024500", date_of_birth: "1985-04-17" });
  check("Malformed member ID → INVALID_MEMBER_ID_FORMAT", r.isError && r.data.error.code === "INVALID_MEMBER_ID_FORMAT");
  r = await tool("verify_member", { member_id: "svh 1002 4500 1", date_of_birth: "1999-01-01" });
  check("Wrong date of birth → generic VERIFICATION_FAILED", r.isError && r.data.error.code === "VERIFICATION_FAILED");
  r = await tool("get_benefits", { session_token: "sess_fake" });
  check("Unknown token → SESSION_INVALID", r.isError && r.data.error.code === "SESSION_INVALID");
  r = await tool("verify_member", { member_id: "SVH100245001", date_of_birth: "1985-04-17" });
  const T1 = r.data.session_token; voice(r.data);
  check("Verification OK, opaque token", T1?.startsWith("sess_"));
  check("Dependents returned as pseudonymized list", r.data.dependents === "D1 Emily (subscriber), D2 James (spouse), D3 Leo (child)");
  check("No PII in the response", !JSON.stringify(r.data).match(/ssn|bank|address|CARTER|@/i));
  const rB = await tool("verify_member", { member_id: "SVH200871003", date_of_birth: "1965-02-08" });
  const T2 = rB.data.session_token;
  r = await tool("get_claim_status", { session_token: T1, case_ref: "03771" });
  check("Another member's case is not reachable", r.isError && r.data.error.code === "CLAIM_NOT_FOUND");

  section("Benefits and costs");
  r = await tool("get_benefits", { session_token: T1, section: "medical" }); voice(r.data);
  check("Gold PPO, $1,000 deductible", r.data.plan_name === "Sunvale Gold PPO" && r.data.detail?.deductible?.individual === 1000);
  r = await tool("get_benefits", { session_token: T1, section: "balances", dependent_ref: "D1" }); voice(r.data);
  check("Emily: $350 deductible left, chiropractic visits used up", r.data.deductible?.remaining === 350 && r.data.chiropractic_visits?.remaining === 0);
  r = await tool("estimate_cost", { session_token: T1, dependent_ref: "D1", service_code: "EYEGLASSES", billed_amount: 645 });
  check("Emily eyeglasses: not eligible → $0", r.data.detail?.[0]?.plan_pays === 0);
  r = await tool("estimate_cost", { session_token: T1, dependent_ref: "D2", service_code: "EYEGLASSES", billed_amount: 645 }); voice(r.data);
  check("James eyeglasses: $150 allowance", r.data.detail?.[0]?.plan_pays === 150 && r.data.total?.member_pays === 495);
  r = await tool("estimate_cost", { session_token: T1, dependent_ref: "D1", service_code: "MRI", billed_amount: 1500 });
  check("MRI: deductible then 20% coinsurance, prior auth alert", r.data.detail?.[0]?.plan_pays === 600 && r.data.detail?.[0]?.alerts.some((a) => a.includes("prior authorization")));
  r = await tool("estimate_cost", { session_token: T2, service_code: "MRI", billed_amount: 1800, network: "out_of_network" });
  check("HMO out-of-network → not covered", r.data.detail?.[0]?.plan_pays === 0);
  r = await tool("estimate_cost", { session_token: T1, dependent_ref: "D2", services: ["EYEGLASSES"] });
  check("Nested list sent by mistake → clear MISSING_PARAMETER", r.isError && r.data.error.code === "MISSING_PARAMETER");
  r = await tool("estimate_cost", { session_token: T1, dependent_ref: "D2", service_code: "EYEGLASSES" });
  check("Missing amount → MISSING_AMOUNT", r.isError && r.data.error.code === "MISSING_AMOUNT");
  r = await tool("estimate_cost", { session_token: T1, dependent_ref: "D2", service_code: "eyeglasses", billed_amount: "$645" });
  check("Amount as text and lower-case code accepted", r.data.total?.plan_pays === 150);
  r = await tool("estimate_cost", { session_token: T1, service_code: "DENTAL_CROWN", billed_amount: 1200, additional_services: "DENTAL_IMPLANT:2800" });
  check("Several services through additional_services", r.data.detail?.length === 2 && r.data.total?.member_pays === 3450);
  r = await tool("estimate_cost", { session_token: T1, service_code: "GLASSES", billed_amount: 100 });
  check("Unknown code → UNKNOWN_SERVICE_CODE", r.isError && r.data.error.code === "UNKNOWN_SERVICE_CODE");
  r = await tool("ask_plan_assistant", { session_token: T1, dependent_ref: "D1", question: "Can I get new glasses?" }); voice(r.data);
  check("Protected LLM: no raw data exposed", r.data.raw_data_exposed === false && r.data.answer.includes("September 12, 2027"));
  r = await tool("search_knowledge", { question: "what is a deductible" }); voice(r.data);
  check("Knowledge base: deductible article first", r.data.results?.[0]?.article_id === "KB-001");

  section("Claims and documents");
  r = await tool("analyze_document", { session_token: T1 });
  check("4 uploaded documents listed for Emily", r.data.documents?.length === 4);
  r = await tool("analyze_document", { session_token: T1, document_ref: "DEMO-CHIRO-INVOICE-01" }); voice(r.data);
  check("Chiropractic invoice matched to D2, acceptable", r.data.dependent?.dependent_ref === "D2" && r.data.acceptable);
  check("Patient name masked", !JSON.stringify(r.data).includes("CARTER"));
  const okAnalysis = r.data.analysis_id;
  r = await tool("analyze_document", { session_token: T1, document_ref: "DEMO-INCONSISTENT-INVOICE-01" }); voice(r.data);
  check("Inconsistent invoice → not acceptable", r.data.acceptable === false);
  const badAnalysis = r.data.analysis_id;
  r = await tool("submit_document", { session_token: T1, analysis_id: badAnalysis, request_type: "claim" });
  check("Submission blocked by a blocking check", r.isError && r.data.error.code === "BLOCKING_CHECK");
  r = await tool("analyze_document", { session_token: T1, document_ref: "DEMO-EYEGLASSES-QUOTE-01" });
  r = await tool("submit_document", { session_token: T1, analysis_id: r.data.analysis_id, request_type: "claim" });
  check("A quote cannot become a claim", r.isError && r.data.error.code === "REQUEST_TYPE_MISMATCH");
  r = await tool("submit_document", { session_token: T1, analysis_id: okAnalysis, request_type: "claim" }); voice(r.data);
  check("Claim created", r.data.case_ref?.startsWith("CLM-"));
  r = await tool("analyze_document", { session_token: T2, document_ref: "DEMO-EYEGLASSES-QUOTE-01" });
  check("Another member's document is not reachable", r.isError);
  r = await tool("analyze_document", { session_token: T1, dependent_ref: "D2", raw_text: "Quote dated 12/02/2026; chiropractic adjustment $80" });
  check("Dictated document analyzed", r.data.classification?.document_type === "quote");
  r = await tool("list_claims", { session_token: T1, status: "open" }); voice(r.data);
  check("Open cases and recent EOBs listed", r.data.cases?.length >= 1 && r.data.recent_processed_claims?.length === 3);
  check("No bank details in claims", !JSON.stringify(r.data).match(/bank|account/i));
  r = await tool("get_claim_status", { session_token: T1, case_ref: "04118" }); voice(r.data);
  check("Status by last 5 digits, missing item", r.data.missing_items?.length === 1);

  section("Member services");
  r = await tool("request_member_document", { session_token: T1, document_type: "id_card", dependent_ref: "D3" });
  check("Without OTP → STEP_UP_REQUIRED", r.isError && r.data.error.code === "STEP_UP_REQUIRED");
  r = await tool("verify_otp", { session_token: T1, otp_code: "000000" });
  check("Wrong OTP → OTP_INVALID", r.isError && r.data.error.code === "OTP_INVALID");
  r = await tool("verify_otp", { session_token: T1, otp_code: "123456" }); voice(r.data);
  check("OTP verified", r.data.auth_level === "step_up");
  r = await tool("request_member_document", { session_token: T1, document_type: "id_card", dependent_ref: "D3", channel: "email" }); voice(r.data);
  check("ID card sent to masked email", r.data.destination?.includes("•••"));
  r = await tool("request_member_document", { session_token: T1, document_type: "form_1095", channel: "email" });
  check("Channel not allowed for form 1095", r.isError && r.data.error.code === "CHANNEL_NOT_ALLOWED");
  r = await tool("request_member_document", { session_token: T1, document_type: "prior_authorization", provider_name: "Denver Imaging Center (fictitious)", service: "MRI of the knee", service_date: "2027-01-12" }); voice(r.data);
  check("Prior authorization submitted", r.data.request_ref?.startsWith("REQ-"));

  section("End of call");
  await tool("end_session", { session_token: T1 });
  r = await tool("list_claims", { session_token: T1 });
  check("Token revoked after end_session", r.isError);
  const audit = await (await fetch(`${BASE}/audit`, { headers: HEADERS })).json();
  check("Audit log is pseudonymized", audit.entries?.length > 0 && !JSON.stringify(audit).includes("SVH100245001"));

  console.log(`\n\x1b[1m${failed ? "\x1b[31m" : "\x1b[32m"}${passed} passed, ${failed} failed\x1b[0m\n`);
  process.exit(failed ? 1 : 0);
}

run().catch((e) => { console.error("\x1b[31mError:", e.message, "\x1b[0m\n→ Is the server running on", BASE, "?"); process.exit(1); });
