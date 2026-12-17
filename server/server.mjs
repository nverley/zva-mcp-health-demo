/**
 * ============================================================
 *  Sunvale Health – Demo MCP server for Zoom Virtual Agent
 *  US health insurance · fictitious data · tool-only access
 *  Transports: SSE + Streamable HTTP
 *
 *  ⚠ Sunvale Health is a fictitious insurer. All members, plans,
 *    amounts and rules are invented for demonstration purposes
 *    and simplify real US health insurance mechanics.
 * ============================================================
 */

import express from "express";
import cors from "cors";
import crypto from "node:crypto";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

// ── Configuration (environment variables) ───────────────────
const CONFIG = {
  PORT: Number(process.env.PORT || 3200),
  MCP_API_KEY: process.env.MCP_API_KEY || "", // empty = no auth (local demo)
  SESSION_TTL_MIN: Number(process.env.SESSION_TTL_MIN || 15),
  OTP_DEMO_CODE: process.env.OTP_DEMO_CODE || "123456",
  MAX_VERIFY_ATTEMPTS: 3,
  LOCK_MINUTES: Number(process.env.LOCK_MINUTES || 5),
  BRAND: "Sunvale Health",
};

// ── Colored console helper ───────────────────────────────────
const C = {
  reset: "\x1b[0m", cyan: "\x1b[36m", green: "\x1b[32m", yellow: "\x1b[33m",
  magenta: "\x1b[35m", blue: "\x1b[34m", red: "\x1b[31m", bold: "\x1b[1m",
};
const log = (color, tag, msg) =>
  console.log(`${color}${C.bold}[${tag}]${C.reset}${color} ${msg}${C.reset}`);

// ── Response helpers ─────────────────────────────────────────
const ok = (data, voice_summary) => ({
  content: [{ type: "text", text: JSON.stringify({ ...data, voice_summary }, null, 2) }],
});
const fail = (code, message) => ({
  isError: true,
  content: [{ type: "text", text: JSON.stringify({ error: { code, message } }, null, 2) }],
});
const r2 = (n) => Math.round(n * 100) / 100;
const usd = (n) => "$" + r2(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const hash8 = (s) => crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 8);
const isoDate = (d) => new Date(d).toISOString().split("T")[0];
const spokenDate = (d) => new Date(d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
const ageOn = (dob, ref = new Date()) => {
  const d = new Date(dob);
  let a = ref.getUTCFullYear() - d.getUTCFullYear();
  if (ref < new Date(Date.UTC(ref.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))) a--;
  return a;
};
const yearsSince = (date) => (Date.now() - new Date(date).getTime()) / (365.25 * 86400000);
const addMonths = (date, n) => { const d = new Date(date); d.setUTCMonth(d.getUTCMonth() + n); return d; };
const LABELS = {
  pending_information: "pending information", in_review: "in review", received: "received",
  approved: "approved", completed: "completed", paid: "paid", denied: "denied",
  claim: "claim", prior_authorization: "prior authorization", pre_estimate: "pre-service estimate",
  invoice: "invoice", quote: "quote", medical: "medical", vision: "vision", dental: "dental",
  hearing: "hearing", hospital: "hospital", chiropractic: "chiropractic",
};
const label = (k) => LABELS[k] || String(k).replace(/_/g, " ");

// ════════════════════════════════════════════════════════════
//  PROTECTED DATA STORE (never exposed as such)
// ════════════════════════════════════════════════════════════

// ── Plans ────────────────────────────────────────────────────
// copay: fixed amount per visit (not subject to deductible unless hdhp)
// coins: member coinsurance after deductible
const PLANS = {
  GOLD_PPO: {
    name: "Sunvale Gold PPO", type: "PPO", hdhp: false,
    deductible: { individual: 1000, family: 2000 },
    oop_max: { individual: 4000, family: 8000 },
    coins_in: 0.2, coins_out: 0.4, out_of_network_covered: true,
    copays: { OFFICE_VISIT_PCP: 25, OFFICE_VISIT_SPECIALIST: 50, URGENT_CARE: 75, ER_VISIT: 300, TELEHEALTH: 0, GENERIC_DRUG_30DAY: 10, BRAND_DRUG_30DAY: 45, CHIROPRACTIC_VISIT: 25, MENTAL_HEALTH_THERAPY: 25 },
    chiropractic_visits: 12,
  },
  SILVER_HMO: {
    name: "Sunvale Silver HMO", type: "HMO", hdhp: false,
    deductible: { individual: 3000, family: 6000 },
    oop_max: { individual: 7500, family: 15000 },
    coins_in: 0.3, coins_out: 1, out_of_network_covered: false,
    copays: { OFFICE_VISIT_PCP: 35, OFFICE_VISIT_SPECIALIST: 70, URGENT_CARE: 100, ER_VISIT: 450, TELEHEALTH: 10, GENERIC_DRUG_30DAY: 15, BRAND_DRUG_30DAY: 60, CHIROPRACTIC_VISIT: 35, MENTAL_HEALTH_THERAPY: 35 },
    chiropractic_visits: 20,
  },
  BRONZE_HDHP: {
    name: "Sunvale Bronze HDHP with HSA", type: "HDHP", hdhp: true,
    deductible: { individual: 7000, family: 14000 },
    oop_max: { individual: 8000, family: 16000 },
    coins_in: 0.2, coins_out: 0.5, out_of_network_covered: true,
    copays: {}, // HDHP: everything except preventive care goes to the deductible first
    chiropractic_visits: 10,
  },
};

const RIDERS = {
  dental: { name: "Sunvale Dental", deductible: 50, annual_max: 1500, preventive: 1, basic: 0.8, major: 0.5, ortho: 0.5, ortho_lifetime_max: 1500, ortho_max_age: 18 },
  vision: { name: "Sunvale Vision", exam_copay: 10, eyeglasses_allowance: 150, contacts_allowance: 130, months_adult: 24, months_child: 12 },
  hearing: { name: "Sunvale Hearing", allowance_per_ear: 1000, months: 36 },
};

// ── Service catalog (negotiated in-network rates, simplified) ──
const SERVICES = {
  PREVENTIVE_VISIT: { label: "Annual preventive checkup", category: "medical", rate: 220, rule: "preventive" },
  OFFICE_VISIT_PCP: { label: "Primary care office visit", category: "medical", rate: 120, rule: "copay" },
  OFFICE_VISIT_SPECIALIST: { label: "Specialist office visit", category: "medical", rate: 210, rule: "copay" },
  TELEHEALTH: { label: "Telehealth visit", category: "medical", rate: 60, rule: "copay" },
  URGENT_CARE: { label: "Urgent care visit", category: "medical", rate: 180, rule: "copay" },
  ER_VISIT: { label: "Emergency room visit", category: "medical", rate: 1400, rule: "copay", emergency: true },
  LAB_PANEL: { label: "Blood test panel", category: "medical", rate: 90, rule: "coinsurance" },
  MRI: { label: "MRI scan", category: "medical", rate: 1100, rule: "coinsurance", prior_auth: true },
  HOSPITAL_STAY_DAY: { label: "Inpatient hospital stay (per day)", category: "hospital", rate: 2800, rule: "coinsurance", prior_auth: true },
  SURGEON_FEE: { label: "Surgeon fee", category: "hospital", rate: 2400, rule: "coinsurance", prior_auth: true },
  PRIVATE_ROOM_UPGRADE: { label: "Private room upgrade (per night)", category: "hospital", rate: 0, rule: "not_covered" },
  GENERIC_DRUG_30DAY: { label: "Generic drug, 30-day supply", category: "pharmacy", rate: 25, rule: "copay" },
  BRAND_DRUG_30DAY: { label: "Preferred brand drug, 30-day supply", category: "pharmacy", rate: 320, rule: "copay" },
  CHIROPRACTIC_VISIT: { label: "Chiropractic visit", category: "chiropractic", rate: 60, rule: "copay", visit_limit: true },
  MENTAL_HEALTH_THERAPY: { label: "Outpatient therapy session", category: "medical", rate: 140, rule: "copay" },
  EYE_EXAM: { label: "Routine eye exam", category: "vision", rate: 0, rule: "vision_exam" },
  EYEGLASSES: { label: "Eyeglasses (frames and lenses)", category: "vision", rate: 0, rule: "vision_eyeglasses" },
  CONTACT_LENSES: { label: "Contact lenses (annual supply)", category: "vision", rate: 0, rule: "vision_contacts" },
  DENTAL_CLEANING: { label: "Dental cleaning and exam", category: "dental", rate: 150, rule: "dental", dental_class: "preventive" },
  DENTAL_FILLING: { label: "Dental filling", category: "dental", rate: 180, rule: "dental", dental_class: "basic" },
  DENTAL_CROWN: { label: "Dental crown", category: "dental", rate: 1100, rule: "dental", dental_class: "major" },
  DENTAL_IMPLANT: { label: "Dental implant", category: "dental", rate: 0, rule: "not_covered" },
  ORTHODONTICS: { label: "Orthodontic treatment (per period)", category: "dental", rate: 900, rule: "dental", dental_class: "ortho" },
  HEARING_AID: { label: "Hearing aid (per ear)", category: "hearing", rate: 0, rule: "hearing" },
};

// ── Members (fictitious). Fields marked 🔒 never leave the server ──
const MEMBERS = {
  SVH100245001: {
    member_id: "SVH100245001", date_of_birth: "1985-04-17",
    ssn: "[FICTITIOUS-NOT-REAL]", // 🔒
    bank_account: "[DEMO-ONLY]", // 🔒
    address: "[Fictitious address] Denver, CO", // 🔒
    email: "emily.carter@example-demo.com", // 🔒 (exposed masked)
    phone: "+1 555 010 0042", // 🔒 (exposed masked)
    plan: { ref: "PLN-GOLD-2022-88412", code: "GOLD_PPO", coverage: "family", effective_date: "2022-03-01", riders: ["dental", "vision"], monthly_premium: 1620, status: "active" },
    dependents: {
      D1: { first_name: "Emily", last_name: "CARTER", role: "subscriber", date_of_birth: "1985-04-17" },
      D2: { first_name: "James", last_name: "CARTER", role: "spouse", date_of_birth: "1983-11-02" },
      D3: { first_name: "Leo", last_name: "CARTER", role: "child", date_of_birth: "2014-06-21" },
    },
    accumulators: {
      family: { deductible_met: 1100, oop_met: 1750 },
      D1: { deductible_met: 650, oop_met: 1120, chiropractic_used: 12, dental_deductible_met: 50, dental_max_used: 1050, last_eyeglasses: "2025-09-12", last_contacts: null, last_hearing_aid: null, ortho_used: 0 },
      D2: { deductible_met: 300, oop_met: 410, chiropractic_used: 3, dental_deductible_met: 0, dental_max_used: 0, last_eyeglasses: "2023-01-10", last_contacts: null, last_hearing_aid: null, ortho_used: 0 },
      D3: { deductible_met: 150, oop_met: 220, chiropractic_used: 0, dental_deductible_met: 50, dental_max_used: 380, last_eyeglasses: "2026-02-01", last_contacts: null, last_hearing_aid: null, ortho_used: 1350 },
    },
  },
  SVH200871003: {
    member_id: "SVH200871003", date_of_birth: "1965-02-08",
    ssn: "[FICTITIOUS-NOT-REAL]", bank_account: "[DEMO-ONLY]",
    address: "[Fictitious address] Tampa, FL",
    email: "robert.miller@example-demo.com", phone: "+1 555 010 0017",
    plan: { ref: "PLN-SILVER-2018-20456", code: "SILVER_HMO", coverage: "employee_spouse", effective_date: "2018-01-01", riders: ["hearing"], monthly_premium: 1180, status: "active" },
    dependents: {
      D1: { first_name: "Robert", last_name: "MILLER", role: "subscriber", date_of_birth: "1965-02-08" },
      D2: { first_name: "Linda", last_name: "MILLER", role: "spouse", date_of_birth: "1967-09-30" },
    },
    accumulators: {
      family: { deductible_met: 3400, oop_met: 4100 },
      D1: { deductible_met: 3000, oop_met: 3650, chiropractic_used: 0, dental_deductible_met: 0, dental_max_used: 0, last_eyeglasses: null, last_contacts: null, last_hearing_aid: "2024-05-15", ortho_used: 0 },
      D2: { deductible_met: 400, oop_met: 450, chiropractic_used: 4, dental_deductible_met: 0, dental_max_used: 0, last_eyeglasses: null, last_contacts: null, last_hearing_aid: null, ortho_used: 0 },
    },
  },
  SVH300512005: {
    member_id: "SVH300512005", date_of_birth: "2002-01-15",
    ssn: "[FICTITIOUS-NOT-REAL]", bank_account: "[DEMO-ONLY]",
    address: "[Fictitious address] Austin, TX",
    email: "maya.lopez@example-demo.com", phone: "+1 555 010 0008",
    plan: { ref: "PLN-BRONZE-2026-71203", code: "BRONZE_HDHP", coverage: "individual", effective_date: "2026-06-01", riders: ["vision"], monthly_premium: 310, status: "active", hsa: true },
    dependents: {
      D1: { first_name: "Maya", last_name: "LOPEZ", role: "subscriber", date_of_birth: "2002-01-15" },
    },
    accumulators: {
      family: { deductible_met: 140, oop_met: 140 },
      D1: { deductible_met: 140, oop_met: 140, chiropractic_used: 0, dental_deductible_met: 0, dental_max_used: 0, last_eyeglasses: null, last_contacts: null, last_hearing_aid: null, ortho_used: 0 },
    },
  },
};

// ── Cases: claims, prior authorizations, pre-service estimates ──
const CASES = [
  {
    ref: "CLM-2026-04118", member: "SVH100245001", dependent: "D3", type: "claim",
    title: "Orthodontic treatment claim – current period", status: "pending_information", created: "2026-11-18",
    steps: [
      { date: "2026-11-18", step: "Claim received" },
      { date: "2026-11-19", step: "Document review" },
      { date: "2026-11-19", step: "Waiting for additional information" },
    ],
    missing_items: ["Itemized orthodontic invoice for the current period"],
    next_action: "Upload the itemized invoice from the Sunvale app or the member portal",
  },
  {
    ref: "EST-2026-03980", member: "SVH100245001", dependent: "D1", type: "pre_estimate",
    title: "Pre-service estimate for a dental crown", status: "completed", created: "2026-10-02",
    steps: [
      { date: "2026-10-02", step: "Quote received" },
      { date: "2026-10-03", step: "Estimate completed and posted to the member portal" },
    ],
    missing_items: [], next_action: "None",
  },
  {
    ref: "PA-2026-03771", member: "SVH200871003", dependent: "D1", type: "prior_authorization",
    title: "Prior authorization – knee arthroscopy", status: "approved", created: "2026-11-03",
    steps: [
      { date: "2026-11-03", step: "Prior authorization request received from the surgeon" },
      { date: "2026-11-04", step: "Approved and sent to the hospital" },
    ],
    missing_items: [], next_action: "None – the hospital will bill Sunvale Health directly",
  },
  {
    ref: "CLM-2026-03902", member: "SVH200871003", dependent: "D1", type: "claim",
    title: "Hospital claim – two-day inpatient stay", status: "in_review", created: "2026-11-24",
    steps: [
      { date: "2026-11-24", step: "Hospital claim received" },
      { date: "2026-11-26", step: "Clinical and billing review in progress" },
    ],
    missing_items: [], next_action: "Explanation of Benefits expected within 10 business days",
    estimated_member_cost: 1155,
  },
];

// ── Processed claims (Explanation of Benefits) ───────────────
const EOBS = [
  { member: "SVH100245001", dependent: "D3", date: "2026-11-27", service: "Primary care office visit", billed: 180, allowed: 120, plan_paid: 95, member_owes: 25 },
  { member: "SVH100245001", dependent: "D1", date: "2026-11-14", service: "Chiropractic visit", billed: 90, allowed: 60, plan_paid: 35, member_owes: 25 },
  { member: "SVH100245001", dependent: "D2", date: "2026-10-30", service: "Dental cleaning and exam", billed: 150, allowed: 150, plan_paid: 150, member_owes: 0 },
  { member: "SVH200871003", dependent: "D1", date: "2026-11-25", service: "Surgeon fee", billed: 3900, allowed: 2400, plan_paid: 1680, member_owes: 720 },
  { member: "SVH300512005", dependent: "D1", date: "2026-11-05", service: "Specialist office visit", billed: 210, allowed: 140, plan_paid: 0, member_owes: 140 },
];

// ── Uploaded documents (simulated OCR output, contains PII 🔒) ──
const DOCUMENTS = {
  "DEMO-EYEGLASSES-QUOTE-01": {
    member: "SVH100245001", received: "2026-12-01", channel: "Sunvale app",
    ocr: {
      raw_type: "QUOTE", provider: "Optical store (fictitious) – Denver", patient_name: "CARTER Emily",
      document_date: "2026-11-30",
      lines: [{ service_code: "EYEGLASSES", description: "Frames and progressive lenses", amount: 645 }],
      declared_total: 645,
    },
  },
  "DEMO-DENTAL-QUOTE-01": {
    member: "SVH100245001", received: "2026-12-02", channel: "member portal",
    ocr: {
      raw_type: "QUOTE", provider: "Dental office (fictitious) – Denver", patient_name: "CARTER Emily",
      document_date: "2026-12-01",
      lines: [
        { service_code: "DENTAL_CROWN", description: "Porcelain crown, lower left molar", amount: 1200 },
        { service_code: "DENTAL_IMPLANT", description: "Dental implant, lower left molar", amount: 2800 },
      ],
      declared_total: 4000,
    },
  },
  "DEMO-CHIRO-INVOICE-01": {
    member: "SVH100245001", received: "2026-11-29", channel: "text message link",
    ocr: {
      raw_type: "INVOICE", provider: "Chiropractic clinic (fictitious) – Denver", patient_name: "CARTER James",
      document_date: "2026-11-28",
      lines: [{ service_code: "CHIROPRACTIC_VISIT", description: "Chiropractic adjustment", amount: 90 }],
      declared_total: 90,
    },
  },
  "DEMO-INCONSISTENT-INVOICE-01": {
    member: "SVH100245001", received: "2026-12-03", channel: "Sunvale app",
    ocr: {
      raw_type: "INVOICE", provider: "Medical office (fictitious)", patient_name: "SMITH Paul",
      document_date: "2021-05-03",
      lines: [
        { service_code: "OFFICE_VISIT_SPECIALIST", description: "Specialist consultation", amount: 260 },
        { service_code: "LAB_PANEL", description: "Blood test panel", amount: 110 },
      ],
      declared_total: 450,
    },
  },
  "DEMO-HEARING-QUOTE-01": {
    member: "SVH200871003", received: "2026-12-02", channel: "Sunvale app",
    ocr: {
      raw_type: "QUOTE", provider: "Hearing center (fictitious) – Tampa", patient_name: "MILLER Robert",
      document_date: "2026-12-01",
      lines: [{ service_code: "HEARING_AID", description: "Hearing aid, right ear", amount: 1850 }],
      declared_total: 1850,
    },
  },
};

// ── Knowledge base (generic content written for the demo) ────
const KNOWLEDGE_BASE = [
  { id: "KB-001", category: "coverage", title: "Deductible, copay and coinsurance", tags: ["deductible", "copay", "coinsurance", "cost sharing"], content: "The deductible is the amount you pay each plan year for covered care before the plan starts sharing costs. A copay is a fixed amount you pay for a visit or a prescription. Coinsurance is the percentage of the allowed amount you pay after the deductible is met. Preventive care is covered at no cost in network." },
  { id: "KB-002", category: "coverage", title: "Out-of-pocket maximum", tags: ["out-of-pocket maximum", "oop", "limit", "cap"], content: "The out-of-pocket maximum is the most you pay in a plan year for covered in-network care. Deductibles, copays and coinsurance all count toward it. Once it is reached, the plan pays 100 percent of covered in-network services for the rest of the plan year. Premiums and non-covered services do not count." },
  { id: "KB-003", category: "coverage", title: "In-network and out-of-network care", tags: ["network", "in-network", "out-of-network", "balance billing", "ppo", "hmo"], content: "In-network providers have agreed to negotiated rates with Sunvale Health, so your costs are lower. With a PPO plan, out-of-network care is covered at a higher coinsurance and the provider may bill you the difference between their charge and the allowed amount. With an HMO plan, out-of-network care is not covered except for emergencies." },
  { id: "KB-004", category: "coverage", title: "Emergency care and surprise bills", tags: ["emergency", "er", "surprise bill", "no surprises act"], content: "Emergency care is covered at in-network cost sharing, even at an out-of-network hospital. Federal rules protect you from most surprise bills for emergency care and for certain services from out-of-network providers at in-network facilities. If you are facing a medical emergency, call 911." },
  { id: "KB-005", category: "coverage", title: "Preventive care at no cost", tags: ["preventive", "checkup", "screening", "vaccine", "wellness"], content: "Recommended preventive services, such as an annual checkup, many screenings and routine vaccines, are covered at no cost when you use an in-network provider. If a visit also addresses a new or existing health problem, part of the visit may be billed as diagnostic care with normal cost sharing." },
  { id: "KB-006", category: "procedures", title: "Prior authorization", tags: ["prior authorization", "pre-authorization", "approval", "mri", "surgery", "hospital"], content: "Some services, such as MRI scans, planned surgery and inpatient stays, require prior authorization. Your in-network provider usually submits the request. Without an approved authorization, the claim may be denied. A decision is typically made within a few business days, sooner for urgent requests." },
  { id: "KB-007", category: "procedures", title: "Understanding your Explanation of Benefits", tags: ["eob", "explanation of benefits", "statement", "claim"], content: "An Explanation of Benefits, or EOB, is sent after a claim is processed. It shows the amount billed, the allowed amount, what the plan paid and what you may owe. An EOB is not a bill. Compare it with the provider's bill before paying." },
  { id: "KB-008", category: "procedures", title: "Claim timelines and filing limits", tags: ["claim", "timeline", "filing", "how long", "reimbursement"], content: "In-network providers submit claims for you. Most claims are processed within 30 days. If you paid a provider directly, submit an itemized invoice from the Sunvale app or the member portal within 12 months of the date of service. Claims submitted after that may be denied." },
  { id: "KB-009", category: "services", title: "Member ID card", tags: ["id card", "member card", "insurance card", "digital card"], content: "Your member ID card shows your member ID, plan and pharmacy information. A digital card is always available in the Sunvale app and can be added to your phone wallet. A replacement physical card can be mailed to the address on file. A new card is issued when dependents or plan details change." },
  { id: "KB-010", category: "coverage", title: "Vision benefits", tags: ["vision", "glasses", "eyeglasses", "contacts", "frames", "eye exam"], content: "With the Sunvale Vision rider, a routine eye exam is covered with a small copay. An allowance applies to eyeglasses or contact lenses, once every 24 months for adults and every 12 months for children. The allowance applies to either eyeglasses or contacts in the same period, not both." },
  { id: "KB-011", category: "coverage", title: "Health savings account with an HDHP", tags: ["hsa", "health savings account", "hdhp", "high deductible"], content: "A high-deductible health plan can be paired with a health savings account. You can use pre-tax HSA funds to pay for qualified medical expenses, including costs applied to your deductible. Unused funds roll over from year to year and stay with you if you change plans." },
  { id: "KB-012", category: "procedures", title: "Appeals", tags: ["appeal", "denied", "denial", "dispute", "complaint"], content: "If a claim or authorization is denied, you can file an appeal within 180 days of the decision. You can submit it from the member portal or ask an advisor for help. You may also be entitled to an independent external review if the appeal is denied." },
  { id: "KB-013", category: "coverage", title: "Dental benefits", tags: ["dental", "cleaning", "crown", "implant", "orthodontics", "annual maximum"], content: "The Sunvale Dental rider covers cleanings and exams at 100 percent, basic care such as fillings at 80 percent and major care such as crowns at 50 percent after a small deductible. Benefits are limited by an annual maximum. Orthodontics for children is covered at 50 percent up to a lifetime maximum. Implants are not covered." },
];

// ── Runtime state (in memory) ────────────────────────────────
const SESSIONS = new Map();
const ATTEMPTS = new Map();
const ANALYSES = new Map();
const REQUESTS = [];
const AUDIT_LOG = [];

// ════════════════════════════════════════════════════════════
//  ISOLATION: sessions, masking, audit
// ════════════════════════════════════════════════════════════

function openSession(memberId) {
  const token = "sess_" + crypto.randomBytes(12).toString("hex");
  SESSIONS.set(token, { memberId, auth_level: "standard", expires_at: Date.now() + CONFIG.SESSION_TTL_MIN * 60000 });
  return token;
}

function resolveSession(token, requiredLevel = "standard") {
  const s = SESSIONS.get(token);
  if (!s) return { error: fail("SESSION_INVALID", "Unknown session. Verify the member first with verify_member.") };
  if (Date.now() > s.expires_at) {
    SESSIONS.delete(token);
    return { error: fail("SESSION_EXPIRED", "Session expired. Please verify the member again.") };
  }
  if (requiredLevel === "step_up" && s.auth_level !== "step_up") {
    return { error: fail("STEP_UP_REQUIRED", "This request requires a one-time passcode check (verify_otp).") };
  }
  s.expires_at = Date.now() + CONFIG.SESSION_TTL_MIN * 60000; // sliding expiry
  return { session: s, member: MEMBERS[s.memberId] };
}

function resolveDependent(member, ref) {
  const key = (ref || "D1").toUpperCase();
  const d = member.dependents[key];
  return d ? { key, d } : null;
}

const maskEmail = (e) => e.replace(/^(.).*(@).*(\..+)$/, "$1•••$2•••$3");
const maskPhone = (t) => "••• ••• " + t.replace(/\s/g, "").slice(-2);
const publicDependent = (key, d) => ({ dependent_ref: key, first_name: d.first_name, relationship: d.role, age: ageOn(d.date_of_birth) });

function audit(tool, token, exposed_fields, extra = {}) {
  const s = token ? SESSIONS.get(token) : null;
  AUDIT_LOG.push({
    timestamp: new Date().toISOString(), tool,
    session: token ? hash8(token) : null,
    member_pseudonym: s ? "PSEUDO-" + hash8(s.memberId) : null,
    exposed_fields, ...extra,
  });
  if (AUDIT_LOG.length > 500) AUDIT_LOG.shift();
}

// ════════════════════════════════════════════════════════════
//  COST ENGINE (runs on the protected side)
// ════════════════════════════════════════════════════════════

function visionEligibility(acc, age, field = "last_eyeglasses") {
  const last = acc.last_eyeglasses && acc.last_contacts
    ? (acc.last_eyeglasses > acc.last_contacts ? acc.last_eyeglasses : acc.last_contacts)
    : (acc.last_eyeglasses || acc.last_contacts);
  if (!last) return { eligible: true, next_date: null };
  const months = age < 18 ? RIDERS.vision.months_child : RIDERS.vision.months_adult;
  const next = addMonths(last, months);
  return { eligible: Date.now() >= next.getTime(), next_date: isoDate(next), months };
}

function hearingEligibility(acc) {
  if (!acc.last_hearing_aid) return { eligible: true, next_date: null };
  const next = addMonths(acc.last_hearing_aid, RIDERS.hearing.months);
  return { eligible: Date.now() >= next.getTime(), next_date: isoDate(next) };
}

function hasApprovedPriorAuth(memberId, depKey) {
  return CASES.some((c) => c.member === memberId && c.dependent === depKey && c.type === "prior_authorization" && c.status === "approved");
}

/**
 * Estimates each line sequentially so that the deductible and the
 * out-of-pocket maximum are consumed in order across lines.
 */
function estimateLines(member, depKey, lines) {
  const plan = PLANS[member.plan.code];
  const acc = member.accumulators[depKey];
  const dep = member.dependents[depKey];
  const age = ageOn(dep.date_of_birth);
  const riders = member.plan.riders;
  let dedLeft = Math.max(0, plan.deductible.individual - acc.deductible_met);
  let oopLeft = Math.max(0, plan.oop_max.individual - acc.oop_met);
  let chiroLeft = Math.max(0, plan.chiropractic_visits - acc.chiropractic_used);
  let dentalDedLeft = Math.max(0, RIDERS.dental.deductible - acc.dental_deductible_met);
  let dentalMaxLeft = Math.max(0, RIDERS.dental.annual_max - acc.dental_max_used);

  const detail = lines.map((line) => {
    const svc = SERVICES[line.service_code];
    if (!svc) return { service_code: line.service_code, error: "Unknown service code" };
    const qty = line.quantity || 1;
    const billed = r2(line.billed_amount);
    const network = line.network || "in_network";
    const alerts = [];
    let allowed = billed, planPays = 0, rule = "";

    const applyMedical = (allowedAmt, coins) => {
      // deductible first, then coinsurance, capped by the out-of-pocket maximum
      const toDed = Math.min(allowedAmt, dedLeft);
      dedLeft -= toDed;
      let member = toDed + coins * (allowedAmt - toDed);
      member = Math.min(member, oopLeft);
      oopLeft -= member;
      return r2(allowedAmt - member);
    };

    if (svc.rule === "not_covered") {
      allowed = 0; planPays = 0; rule = "Not covered by the plan";
      alerts.push(`${svc.label} is not a covered service.`);
    } else if (["copay", "coinsurance", "preventive"].includes(svc.rule)) {
      const oon = network === "out_of_network";
      if (oon && !plan.out_of_network_covered && !svc.emergency) {
        allowed = 0; planPays = 0; rule = `Out-of-network care is not covered by the ${plan.type} plan`;
        alerts.push("Your HMO plan does not cover out-of-network care except emergencies. Choosing an in-network provider avoids paying the full cost.");
      } else {
        allowed = Math.min(billed, svc.rate * qty);
        if (oon && !svc.emergency && billed > allowed) alerts.push(`The out-of-network provider may bill you the ${usd(billed - allowed)} difference above the allowed amount.`);
        if (svc.prior_auth && !hasApprovedPriorAuth(member.member_id, depKey)) alerts.push("This service requires prior authorization. Ask your provider to submit the request before the service.");
        if (svc.rule === "preventive" && !oon) {
          planPays = allowed; rule = "Preventive care covered at no cost in network";
        } else if (svc.rule === "copay" && !plan.hdhp && !oon) {
          if (svc.visit_limit && chiroLeft < qty) {
            const coveredVisits = Math.max(0, chiroLeft);
            const perVisit = allowed / qty;
            const copay = Math.min(plan.copays[line.service_code], perVisit);
            const memberCovered = Math.min(copay * coveredVisits, oopLeft);
            oopLeft -= memberCovered;
            planPays = r2(perVisit * coveredVisits - memberCovered);
            chiroLeft = 0;
            rule = `${usd(copay)} copay per visit, ${coveredVisits} covered visit(s) left this year`;
            alerts.push("The annual chiropractic visit limit has been reached; additional visits are not covered.");
          } else {
            if (svc.visit_limit) chiroLeft -= qty;
            const copay = Math.min(plan.copays[line.service_code] * qty, allowed);
            const memberPart = Math.min(copay, oopLeft);
            oopLeft -= memberPart;
            planPays = r2(allowed - memberPart);
            rule = `${usd(plan.copays[line.service_code])} copay${qty > 1 ? " per visit" : ""} (${plan.name})`;
          }
        } else {
          const coins = oon ? plan.coins_out : plan.coins_in;
          const dedBefore = dedLeft;
          planPays = applyMedical(allowed, svc.emergency ? plan.coins_in : coins);
          rule = `${Math.round((svc.emergency ? plan.coins_in : coins) * 100)}% coinsurance after the deductible${plan.hdhp ? " (HDHP: deductible applies first)" : ""}`;
          if (dedBefore > 0) alerts.push(`${usd(Math.min(dedBefore, allowed))} of this service applies to your deductible.`);
        }
      }
    } else if (svc.rule === "dental") {
      if (!riders.includes("dental")) {
        allowed = 0; planPays = 0; rule = "No dental coverage"; alerts.push("The plan does not include the Sunvale Dental rider.");
      } else {
        allowed = Math.min(billed, svc.rate * qty);
        const pct = RIDERS.dental[svc.dental_class];
        if (svc.dental_class === "ortho") {
          if (age >= RIDERS.dental.ortho_max_age) {
            planPays = 0; rule = "Orthodontics covered for children only";
            alerts.push("Orthodontic coverage applies to dependents under 18.");
          } else {
            const lifeLeft = Math.max(0, RIDERS.dental.ortho_lifetime_max - acc.ortho_used);
            planPays = Math.min(allowed * pct, lifeLeft);
            rule = `50% up to the ${usd(RIDERS.dental.ortho_lifetime_max)} lifetime maximum, ${usd(lifeLeft)} left`;
            if (lifeLeft < allowed * pct) alerts.push("The orthodontic lifetime maximum will be reached with this treatment.");
          }
        } else {
          const toDed = svc.dental_class === "preventive" ? 0 : Math.min(allowed, dentalDedLeft);
          dentalDedLeft -= toDed;
          const raw = (allowed - toDed) * pct;
          planPays = Math.min(raw, dentalMaxLeft);
          dentalMaxLeft -= planPays;
          rule = `${Math.round(pct * 100)}% (${svc.dental_class} care), annual maximum ${usd(RIDERS.dental.annual_max)}`;
          if (planPays < raw) alerts.push("Your dental annual maximum will be reached with this service.");
        }
      }
    } else if (svc.rule.startsWith("vision_")) {
      if (!riders.includes("vision")) {
        planPays = 0; rule = "No vision coverage"; alerts.push("The plan does not include the Sunvale Vision rider.");
      } else if (svc.rule === "vision_exam") {
        planPays = Math.max(0, billed - RIDERS.vision.exam_copay); rule = `${usd(RIDERS.vision.exam_copay)} eye exam copay`;
      } else {
        const el = visionEligibility(acc, age);
        const allowance = svc.rule === "vision_eyeglasses" ? RIDERS.vision.eyeglasses_allowance : RIDERS.vision.contacts_allowance;
        rule = `${usd(allowance)} allowance every ${age < 18 ? RIDERS.vision.months_child : RIDERS.vision.months_adult} months`;
        if (!el.eligible) {
          planPays = 0;
          alerts.push(`Not eligible for a new eyewear allowance until ${spokenDate(el.next_date)}.`);
        } else planPays = Math.min(allowance, billed);
        alerts.push("Tip: an in-network optical store usually offers lower prices for frames and lenses.");
      }
    } else if (svc.rule === "hearing") {
      if (!riders.includes("hearing")) {
        planPays = 0; rule = "No hearing coverage"; alerts.push("The plan does not include the Sunvale Hearing rider.");
      } else {
        const el = hearingEligibility(acc);
        rule = `${usd(RIDERS.hearing.allowance_per_ear)} allowance per ear every ${RIDERS.hearing.months} months`;
        if (!el.eligible) { planPays = 0; alerts.push(`A new hearing aid is covered once every 36 months: next eligibility on ${spokenDate(el.next_date)}.`); }
        else planPays = Math.min(RIDERS.hearing.allowance_per_ear * qty, billed);
      }
    }

    planPays = r2(planPays);
    // In network, the provider accepts the allowed amount: the member never owes more
    const writeOff = network === "in_network" && allowed > 0 && ["copay", "coinsurance", "preventive", "dental"].includes(svc.rule);
    const memberPays = writeOff ? allowed - planPays : billed - planPays;
    return {
      service_code: line.service_code, service: svc.label, quantity: qty, network,
      billed, allowed_amount: r2(allowed), plan_pays: planPays,
      member_pays: r2(Math.max(0, memberPays)),
      rule_applied: rule, alerts,
    };
  });

  const total = detail.reduce((a, d) => ({
    billed: a.billed + (d.billed || 0), plan_pays: a.plan_pays + (d.plan_pays || 0), member_pays: a.member_pays + (d.member_pays || 0),
  }), { billed: 0, plan_pays: 0, member_pays: 0 });
  return {
    detail,
    total: { billed: r2(total.billed), plan_pays: r2(total.plan_pays), member_pays: r2(total.member_pays) },
    remaining_after_estimate: { deductible: r2(dedLeft), out_of_pocket_max: r2(oopLeft) },
  };
}

// ── Document analysis (simulated OCR + protected LLM) ────────
const SERVICE_KEYWORDS = [
  [/chiropract/i, "CHIROPRACTIC_VISIT"], [/clean/i, "DENTAL_CLEANING"], [/filling/i, "DENTAL_FILLING"],
  [/implant/i, "DENTAL_IMPLANT"], [/crown/i, "DENTAL_CROWN"], [/orthodont|braces/i, "ORTHODONTICS"],
  [/glasses|frames|lenses/i, "EYEGLASSES"], [/contact/i, "CONTACT_LENSES"], [/hearing/i, "HEARING_AID"],
  [/mri/i, "MRI"], [/therap/i, "MENTAL_HEALTH_THERAPY"], [/specialist/i, "OFFICE_VISIT_SPECIALIST"],
  [/visit|consult/i, "OFFICE_VISIT_PCP"],
];

function parseRawText(text, patientName) {
  const raw_type = /quote|estimate/i.test(text) ? "QUOTE" : "INVOICE";
  const lines = [];
  for (const chunk of text.split(/\n|;/)) {
    const m = chunk.match(/\$?\s*(\d+(?:[.,]\d{1,2})?)\s*(?:dollars|usd|\$)?/i);
    const found = SERVICE_KEYWORDS.find(([re]) => re.test(chunk));
    if (m && found) lines.push({ service_code: found[1], description: chunk.trim().slice(0, 60), amount: Number(m[1].replace(",", ".")) });
  }
  const dm = text.match(/(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return {
    raw_type, provider: "Not identified (dictated text)", patient_name: patientName,
    document_date: dm ? `${dm[3]}-${dm[1].padStart(2, "0")}-${dm[2].padStart(2, "0")}` : isoDate(new Date()),
    lines, declared_total: r2(lines.reduce((a, l) => a + l.amount, 0)),
  };
}

function analyzeOcr(member, ocr, forcedDependent) {
  const cats = new Set(ocr.lines.map((l) => SERVICES[l.service_code]?.category));
  const domain = ["vision", "dental", "hearing", "hospital", "chiropractic"].find((c) => cats.has(c)) || "medical";
  const classification = {
    document_type: ocr.raw_type === "QUOTE" ? "quote" : "invoice",
    domain, confidence: ocr.lines.length ? 0.94 : 0.41,
  };

  // Patient matching happens server-side: the patient name never leaves
  let depKey = forcedDependent ? forcedDependent.toUpperCase() : null;
  if (!depKey) {
    const match = Object.entries(member.dependents).find(([, d]) =>
      ocr.patient_name && ocr.patient_name.toUpperCase().includes(d.last_name) && ocr.patient_name.toUpperCase().includes(d.first_name.toUpperCase()));
    depKey = match ? match[0] : null;
  }

  const checks = [];
  checks.push(depKey
    ? { check: "patient_matched", status: "ok", detail: `Patient matched to dependent ${depKey}` }
    : { check: "patient_matched", status: "blocking", detail: "The patient on the document is not covered under this plan." });
  const afterEffective = new Date(ocr.document_date) >= new Date(member.plan.effective_date);
  checks.push({ check: "after_effective_date", status: afterEffective ? "ok" : "blocking",
    detail: afterEffective ? "Service date is after the plan effective date" : `Document dated ${spokenDate(ocr.document_date)}, before the plan effective date` });
  const sum = r2(ocr.lines.reduce((a, l) => a + l.amount, 0));
  const consistent = Math.abs(sum - ocr.declared_total) < 0.01;
  checks.push({ check: "total_consistent", status: consistent ? "ok" : "warning",
    detail: consistent ? "Total matches the sum of the lines" : `Declared total ${usd(ocr.declared_total)} does not match the sum of the lines ${usd(sum)}` });
  if (classification.document_type === "invoice") {
    const inTime = yearsSince(ocr.document_date) <= 1;
    checks.push({ check: "timely_filing", status: inTime ? "ok" : "blocking",
      detail: inTime ? "Submitted within 12 months of the service" : "Service is more than 12 months old: past the filing limit" });
  }
  checks.push({ check: "lines_recognized", status: ocr.lines.length ? "ok" : "warning", detail: `${ocr.lines.length} service line(s) recognized` });

  let estimate = null;
  if (depKey && member.dependents[depKey]) {
    estimate = estimateLines(member, depKey, ocr.lines.map((l) => ({ service_code: l.service_code, billed_amount: l.amount })));
    estimate.detail.flatMap((d) => d.alerts || []).filter((a) => !a.startsWith("Tip"))
      .forEach((a) => checks.push({ check: "benefit_rule", status: "warning", detail: a }));
  }

  return {
    classification, depKey,
    extracted_fields: {
      document_date: ocr.document_date,
      provider_category: ocr.provider.split("(")[0].trim(),
      lines: ocr.lines.map((l) => ({ service_code: l.service_code, amount: l.amount })),
      declared_total: ocr.declared_total,
    },
    checks, estimate,
  };
}

// ── Protected plan assistant (simulated LLM, answers without exposing raw data) ──
function planAssistant(member, depKey, question) {
  const q = question.toLowerCase();
  const plan = PLANS[member.plan.code];
  const dep = member.dependents[depKey];
  const acc = member.accumulators[depKey];
  const age = ageOn(dep.date_of_birth);
  const sources = ["plan", "accumulators"];
  const dedLeft = Math.max(0, plan.deductible.individual - acc.deductible_met);
  let answer;

  if (/glasses|eyewear|frames|lenses|contacts|vision/.test(q)) {
    if (!member.plan.riders.includes("vision")) answer = `${dep.first_name}'s plan does not include vision coverage.`;
    else {
      const el = visionEligibility(acc, age);
      answer = `${dep.first_name} has the Sunvale Vision rider, with a ${usd(RIDERS.vision.eyeglasses_allowance)} allowance for eyeglasses or ${usd(RIDERS.vision.contacts_allowance)} for contact lenses. `
        + (el.eligible ? "A new pair can be covered right now." : `The next allowance will be available on ${spokenDate(el.next_date)}.`);
    }
  } else if (/dent|crown|implant|filling|cleaning|orthodont|braces/.test(q)) {
    if (!member.plan.riders.includes("dental")) answer = `${dep.first_name}'s plan does not include dental coverage.`;
    else answer = `For ${dep.first_name}, cleanings are covered at 100 percent, fillings at 80 percent and crowns at 50 percent after a ${usd(RIDERS.dental.deductible)} deductible. ${usd(Math.max(0, RIDERS.dental.annual_max - acc.dental_max_used))} remains on the ${usd(RIDERS.dental.annual_max)} annual maximum this year. Implants are not covered.`;
  } else if (/hospital|surgery|operation|room|inpatient/.test(q)) {
    answer = `Inpatient care is covered at ${Math.round(plan.coins_in * 100)} percent coinsurance after the deductible, and ${dedLeft > 0 ? `${dep.first_name} has ${usd(dedLeft)} left on the deductible` : `${dep.first_name} has already met the deductible this year`}. Planned surgery and hospital stays need prior authorization. A private room upgrade is not covered unless it is medically necessary.`;
  } else if (/chiro|therap|mental|counsel/.test(q)) {
    const left = Math.max(0, plan.chiropractic_visits - acc.chiropractic_used);
    answer = plan.hdhp
      ? `On the ${plan.name}, chiropractic and therapy visits apply to the deductible first, then ${Math.round(plan.coins_in * 100)} percent coinsurance. ${dep.first_name} has ${usd(dedLeft)} left on the deductible.`
      : `${dep.first_name} has ${left} of ${plan.chiropractic_visits} chiropractic visits left this year, with a ${usd(plan.copays.CHIROPRACTIC_VISIT)} copay. Therapy sessions have a ${usd(plan.copays.MENTAL_HEALTH_THERAPY)} copay.`;
  } else if (/hearing|ear/.test(q)) {
    if (!member.plan.riders.includes("hearing")) answer = `${dep.first_name}'s plan does not include hearing coverage.`;
    else {
      const el = hearingEligibility(acc);
      answer = `The Sunvale Hearing rider covers up to ${usd(RIDERS.hearing.allowance_per_ear)} per ear every 36 months. ` + (el.eligible ? "A new hearing aid can be covered right now." : `The next hearing aid will be covered from ${spokenDate(el.next_date)}.`);
    }
  } else if (/deductible|out-of-pocket|out of pocket|maximum|spent/.test(q)) {
    answer = `${dep.first_name} has met ${usd(acc.deductible_met)} of the ${usd(plan.deductible.individual)} deductible, so ${usd(dedLeft)} is left. ${usd(Math.max(0, plan.oop_max.individual - acc.oop_met))} remains before reaching the ${usd(plan.oop_max.individual)} out-of-pocket maximum.`;
  } else {
    sources.pop();
    answer = `${dep.first_name} is covered by the ${plan.name}, active since ${spokenDate(member.plan.effective_date)}. I can explain the deductible, doctor visits, hospital care, prescriptions, or the dental, vision and hearing benefits.`;
  }
  return { answer, sources };
}

// ════════════════════════════════════════════════════════════
//  MCP SERVER (12 tools)
// ════════════════════════════════════════════════════════════

const sessionParam = z.string().describe("Opaque session token returned by verify_member");
const dependentParam = z.string().optional().describe("Dependent reference (D1 = subscriber, D2, D3…). Defaults to D1");

const MEMBER_DOCS = {
  id_card: { label: "Member ID card", spoken: "member ID card", channels: ["member_portal", "email", "mail"], delay: "Immediate (digital) / 7 days (mail)" },
  proof_of_coverage: { label: "Proof of coverage letter", spoken: "proof of coverage letter", channels: ["member_portal", "email", "mail"], delay: "Immediate" },
  form_1095: { label: "Tax form 1095 (health coverage)", spoken: "tax form 1095", channels: ["member_portal", "mail"], delay: "Immediate (portal) / 7 days (mail)" },
  prior_authorization: { label: "Prior authorization request", channels: ["provider"], delay: "2 business days" },
};

function buildMcpServer() {
  const server = new McpServer({
    name: "sunvale-health-demo",
    version: "1.0.0",
    description: "Sunvale Health demo MCP server – member verification, benefits and costs, claims and documents, member services, knowledge base",
  });

  // ── 1. verify_member ───────────────────────────────────────
  server.tool(
    "verify_member",
    "Verifies a member with their member ID and date of birth and opens an isolated session. Call before any personalized tool. Returns an opaque session token, the first name and the pseudonymized list of dependents (reference, first name, relationship).",
    {
      member_id: z.string().describe("Member ID: 3 letters followed by 9 digits, no spaces (example: SVH100245001)"),
      date_of_birth: z.string().describe("Member's date of birth, format YYYY-MM-DD"),
    },
    async ({ member_id, date_of_birth }) => {
      const id = member_id.toUpperCase().replace(/[\s.\-_]/g, "");
      log(C.green, "AUTH", `verify_member(${hash8(id)})`);
      if (!/^[A-Z]{3}\d{9}$/.test(id)) return fail("INVALID_MEMBER_ID_FORMAT", "The member ID must be 3 letters followed by 9 digits.");
      let a = ATTEMPTS.get(id) || { failures: 0, locked_until: 0 };
      if (a.locked_until && Date.now() >= a.locked_until) { ATTEMPTS.delete(id); a = { failures: 0, locked_until: 0 }; }
      if (a.locked_until) {
        audit("verify_member", null, [], { result: "locked" });
        return fail("ACCOUNT_LOCKED", "Too many attempts. Transfer the call to an advisor.");
      }
      const member = MEMBERS[id];
      if (!member || member.date_of_birth !== date_of_birth) {
        a.failures += 1;
        if (a.failures >= CONFIG.MAX_VERIFY_ATTEMPTS) {
          a.locked_until = Date.now() + CONFIG.LOCK_MINUTES * 60000;
          log(C.red, "SECURITY", `Member ID ${hash8(id)} locked for ${CONFIG.LOCK_MINUTES} min`);
        }
        ATTEMPTS.set(id, a);
        audit("verify_member", null, [], { result: "failed" });
        return fail("VERIFICATION_FAILED", "The information provided does not match a member.");
      }
      ATTEMPTS.delete(id);
      const token = openSession(id);
      const d1 = member.dependents.D1;
      audit("verify_member", token, ["first_name", "dependents_first_names_relationships"]);
      return ok({
        session_token: token, first_name: d1.first_name, auth_level: "standard",
        dependents: Object.entries(member.dependents).map(([k, d]) => `${k} ${d.first_name} (${d.role})`).join(", "),
        expires_in_minutes: CONFIG.SESSION_TTL_MIN,
      }, `Thank you, ${d1.first_name}. Your identity is confirmed.`);
    }
  );

  // ── 2. verify_otp ──────────────────────────────────────────
  server.tool(
    "verify_otp",
    "Steps up the session by checking the one-time passcode sent by text message to the phone number on file. Required before request_member_document.",
    { session_token: sessionParam, otp_code: z.string().describe("6-digit code read by the member") },
    async ({ session_token, otp_code }) => {
      log(C.green, "AUTH", `verify_otp(${hash8(session_token)})`);
      const { session, member, error } = resolveSession(session_token);
      if (error) return error;
      if (otp_code.replace(/\s/g, "") !== CONFIG.OTP_DEMO_CODE) {
        audit("verify_otp", session_token, [], { result: "failed" });
        return fail("OTP_INVALID", "The code is not valid.");
      }
      session.auth_level = "step_up";
      audit("verify_otp", session_token, ["masked_phone"]);
      return ok({ auth_level: "step_up", code_sent_to: maskPhone(member.phone) }, "Code verified, thank you.");
    }
  );

  // ── 3. end_session ─────────────────────────────────────────
  server.tool(
    "end_session",
    "Ends the member session at the end of the call (immediate token revocation).",
    { session_token: sessionParam },
    async ({ session_token }) => {
      log(C.green, "AUTH", `end_session(${hash8(session_token)})`);
      audit("end_session", session_token, []);
      SESSIONS.delete(session_token);
      return ok({ session_closed: true }, "Thank you for calling Sunvale Health. Goodbye.");
    }
  );

  // ── 4. get_benefits ────────────────────────────────────────
  server.tool(
    "get_benefits",
    "Returns the member's plan benefits: plan name and type, deductible, out-of-pocket maximum, copays, coinsurance, riders and dependents. With section = balances, returns a dependent's year-to-date deductible, out-of-pocket spending, visit limits, dental maximum and vision or hearing eligibility dates.",
    {
      session_token: sessionParam,
      section: z.enum(["summary", "medical", "pharmacy", "dental", "vision", "hearing", "balances"]).optional().default("summary").describe("Part of the plan to return"),
      dependent_ref: dependentParam,
    },
    async ({ session_token, section, dependent_ref }) => {
      log(C.magenta, "TOOL", `get_benefits(${section})`);
      const { member, error } = resolveSession(session_token);
      if (error) return error;
      const plan = PLANS[member.plan.code];
      const base = {
        plan_name: plan.name, plan_type: plan.type, coverage: member.plan.coverage, status: member.plan.status,
        effective_date: member.plan.effective_date, riders: member.plan.riders.map((r) => RIDERS[r].name),
        hsa_eligible: plan.hdhp,
        dependents: Object.entries(member.dependents).map(([k, d]) => publicDependent(k, d)),
      };
      if (section === "balances") {
        const dep = resolveDependent(member, dependent_ref);
        if (!dep) return fail("DEPENDENT_NOT_FOUND", "This person is not covered under the plan.");
        const acc = member.accumulators[dep.key];
        const age = ageOn(dep.d.date_of_birth);
        const ve = visionEligibility(acc, age), he = hearingEligibility(acc);
        const data = {
          dependent: publicDependent(dep.key, dep.d), plan_year: new Date().getUTCFullYear(),
          deductible: { amount: plan.deductible.individual, met: acc.deductible_met, remaining: Math.max(0, plan.deductible.individual - acc.deductible_met) },
          out_of_pocket: { maximum: plan.oop_max.individual, spent: acc.oop_met, remaining: Math.max(0, plan.oop_max.individual - acc.oop_met) },
          family: { deductible_met: member.accumulators.family.deductible_met, deductible_amount: plan.deductible.family, out_of_pocket_spent: member.accumulators.family.oop_met },
          chiropractic_visits: { allowed: plan.chiropractic_visits, used: acc.chiropractic_used, remaining: Math.max(0, plan.chiropractic_visits - acc.chiropractic_used) },
        };
        if (member.plan.riders.includes("dental")) data.dental = { annual_maximum: RIDERS.dental.annual_max, used: acc.dental_max_used, remaining: Math.max(0, RIDERS.dental.annual_max - acc.dental_max_used) };
        if (member.plan.riders.includes("vision")) data.vision = { last_eyewear: acc.last_eyeglasses || acc.last_contacts, eligible_now: ve.eligible, next_eligibility: ve.next_date };
        if (member.plan.riders.includes("hearing")) data.hearing = { last_hearing_aid: acc.last_hearing_aid, eligible_now: he.eligible, next_eligibility: he.next_date };
        if (age < 18 && member.plan.riders.includes("dental")) data.orthodontics = { lifetime_maximum: RIDERS.dental.ortho_lifetime_max, used: acc.ortho_used };
        audit("get_benefits", session_token, ["year_to_date_balances", "eligibility_dates"]);
        return ok(data, `${dep.d.first_name} has ${usd(data.deductible.remaining)} left on the deductible and ${usd(data.out_of_pocket.remaining)} before reaching the out-of-pocket maximum.`);
      }
      const details = {
        medical: {
          deductible: plan.deductible, out_of_pocket_maximum: plan.oop_max,
          coinsurance_in_network: `${Math.round(plan.coins_in * 100)}%`,
          out_of_network: plan.out_of_network_covered ? `${Math.round(plan.coins_out * 100)}% coinsurance, balance billing may apply` : "Not covered except emergencies",
          copays: plan.hdhp ? "None: deductible applies first, then coinsurance" : {
            primary_care: plan.copays.OFFICE_VISIT_PCP, specialist: plan.copays.OFFICE_VISIT_SPECIALIST, urgent_care: plan.copays.URGENT_CARE,
            emergency_room: plan.copays.ER_VISIT, telehealth: plan.copays.TELEHEALTH, chiropractic: plan.copays.CHIROPRACTIC_VISIT, therapy: plan.copays.MENTAL_HEALTH_THERAPY,
          },
          preventive_care: "Covered at no cost in network",
          prior_authorization_required: ["MRI", "planned surgery", "inpatient stays"],
          chiropractic_visit_limit: plan.chiropractic_visits,
        },
        pharmacy: plan.hdhp ? { generic: "Deductible, then coinsurance", preferred_brand: "Deductible, then coinsurance" } : { generic: plan.copays.GENERIC_DRUG_30DAY, preferred_brand: plan.copays.BRAND_DRUG_30DAY },
        dental: member.plan.riders.includes("dental") ? { deductible: RIDERS.dental.deductible, annual_maximum: RIDERS.dental.annual_max, preventive: "100%", basic: "80%", major: "50%", orthodontics: `50% for children, lifetime maximum ${RIDERS.dental.ortho_lifetime_max}`, implants: "Not covered" } : "Not included",
        vision: member.plan.riders.includes("vision") ? { exam_copay: RIDERS.vision.exam_copay, eyeglasses_allowance: RIDERS.vision.eyeglasses_allowance, contacts_allowance: RIDERS.vision.contacts_allowance, frequency: "Every 24 months (12 months for children)" } : "Not included",
        hearing: member.plan.riders.includes("hearing") ? { allowance_per_ear: RIDERS.hearing.allowance_per_ear, frequency: "Every 36 months" } : "Not included",
      };
      audit("get_benefits", session_token, ["plan_benefits", "dependents_first_names"]);
      return ok(section === "summary" ? base : { ...base, detail: details[section] },
        `You are covered by the ${plan.name}, with a ${usd(plan.deductible.individual)} individual deductible and a ${usd(plan.oop_max.individual)} out-of-pocket maximum.`);
    }
  );

  // ── 5. estimate_cost ───────────────────────────────────────
  // Flat parameters only (no array of objects): some agent platforms
  // flatten nested arrays and send plain strings.
  const amountParam = z.union([z.number(), z.string()]);
  const toNumber = (v) => (v === undefined || v === null || v === "" ? null : Number(String(v).replace(/[$,\s]/g, "")));

  server.tool(
    "estimate_cost",
    "Estimates what Sunvale Health would pay and what the member would owe for a service, using the member's plan, deductible and out-of-pocket balances, visit limits, riders and eligibility rules. Indicative only, creates nothing. Give one service with service_code and billed_amount; for a quote with several services, add the others in additional_services. Service codes: PREVENTIVE_VISIT, OFFICE_VISIT_PCP, OFFICE_VISIT_SPECIALIST, TELEHEALTH, URGENT_CARE, ER_VISIT, LAB_PANEL, MRI, HOSPITAL_STAY_DAY, SURGEON_FEE, PRIVATE_ROOM_UPGRADE, GENERIC_DRUG_30DAY, BRAND_DRUG_30DAY, CHIROPRACTIC_VISIT, MENTAL_HEALTH_THERAPY, EYE_EXAM, EYEGLASSES, CONTACT_LENSES, DENTAL_CLEANING, DENTAL_FILLING, DENTAL_CROWN, DENTAL_IMPLANT, ORTHODONTICS, HEARING_AID.",
    {
      session_token: sessionParam,
      dependent_ref: dependentParam,
      service_code: z.string().optional().describe("Required. Code of the service to estimate, from the list in the tool description (example: EYEGLASSES)"),
      billed_amount: amountParam.optional().describe("Required. Total amount quoted or billed for this service, in US dollars (example: 645)"),
      quantity: amountParam.optional().describe("Number of visits, days, nights or ears (default 1)"),
      network: z.enum(["in_network", "out_of_network"]).optional().describe("Provider network status (default in_network)"),
      additional_services: z.string().optional().describe("Other services of the same quote, as CODE:amount separated by semicolons (example: DENTAL_CROWN:1200; DENTAL_IMPLANT:2800). Optional quantity as CODE:amount:quantity"),
    },
    async ({ session_token, dependent_ref, service_code, billed_amount, quantity, network, additional_services }) => {
      const { member, error } = resolveSession(session_token);
      if (error) return error;
      const dep = resolveDependent(member, dependent_ref);
      if (!dep) return fail("DEPENDENT_NOT_FOUND", "This person is not covered under the plan.");
      if (!service_code) return fail("MISSING_PARAMETER", "Provide service_code (one code, as text) and billed_amount (a number) as separate flat parameters, not as a list.");
      const lines = [{ service_code, billed_amount: toNumber(billed_amount), quantity: toNumber(quantity) || undefined, network }];
      for (const chunk of (additional_services || "").split(/[;,\n]/).map((c) => c.trim()).filter(Boolean)) {
        const [code, amount, qty] = chunk.split(":").map((x) => x.trim());
        lines.push({ service_code: code, billed_amount: toNumber(amount), quantity: toNumber(qty) || undefined, network });
      }
      for (const l of lines) {
        l.service_code = String(l.service_code || "").toUpperCase().replace(/[\s-]/g, "_");
        if (!SERVICES[l.service_code]) return fail("UNKNOWN_SERVICE_CODE", `Unknown service code "${l.service_code}". Use one of the codes listed in the tool description.`);
        if (l.billed_amount === null || Number.isNaN(l.billed_amount) || l.billed_amount < 0)
          return fail("MISSING_AMOUNT", `Ask the member for the quoted or billed amount for ${SERVICES[l.service_code].label.toLowerCase()}.`);
      }
      log(C.blue, "TOOL", `estimate_cost(${lines.length} line(s))`);
      const est = estimateLines(member, dep.key, lines);
      audit("estimate_cost", session_token, ["estimated_amounts", "rules_applied"]);
      return ok({
        dependent: publicDependent(dep.key, dep.d), ...est,
        disclaimer: "Indicative estimate based on demo plan rules. Final amounts depend on the processed claim.",
      }, `For a billed amount of ${usd(est.total.billed)}, Sunvale Health would pay about ${usd(est.total.plan_pays)}, and your cost would be about ${usd(est.total.member_pays)}.`);
    }
  );

  // ── 6. ask_plan_assistant ──────────────────────────────────
  server.tool(
    "ask_plan_assistant",
    "Sends a free-form question about the plan, benefits or eligibility of a dependent to Sunvale Health's protected AI assistant. The model reasons over confidential data on the insurer's side and returns only a written answer, never raw data.",
    { session_token: sessionParam, dependent_ref: dependentParam, question: z.string().describe("The member's question, rephrased as one neutral sentence") },
    async ({ session_token, dependent_ref, question }) => {
      log(C.cyan, "PROTECTED-LLM", `ask_plan_assistant("${question.slice(0, 50)}")`);
      const { member, error } = resolveSession(session_token);
      if (error) return error;
      const dep = resolveDependent(member, dependent_ref);
      if (!dep) return fail("DEPENDENT_NOT_FOUND", "This person is not covered under the plan.");
      const t0 = Date.now();
      await new Promise((r) => setTimeout(r, 150 + Math.random() * 250));
      const { answer, sources } = planAssistant(member, dep.key, question);
      audit("ask_plan_assistant", session_token, ["written_answer"], { internal_sources: sources });
      return ok({
        answer, internal_sources_used: sources, raw_data_exposed: false,
        model: "Sunvale protected LLM (simulated)", hosting: "Insurer-controlled environment (simulated)",
        latency_ms: Date.now() - t0,
      }, answer);
    }
  );

  // ── 7. search_knowledge ────────────────────────────────────
  server.tool(
    "search_knowledge",
    "Semantic search in Sunvale Health's protected knowledge base (coverage rules, procedures, services). Generic, non-personal content: no session required. For a personalized answer, use get_benefits or ask_plan_assistant.",
    {
      question: z.string().describe("Question or topic to search for"),
      category: z.enum(["all", "coverage", "procedures", "services"]).optional().default("all"),
      top_k: z.number().min(1).max(5).optional().default(2),
    },
    async ({ question, category, top_k }) => {
      log(C.magenta, "RAG", `search_knowledge("${question}", ${category}, k=${top_k})`);
      const words = question.toLowerCase().split(/\W+/).filter((w) => w.length > 2);
      const results = KNOWLEDGE_BASE.filter((d) => category === "all" || d.category === category)
        .map((d) => {
          const text = (d.title + " " + d.content).toLowerCase(), tags = d.tags.join(" ").toLowerCase();
          let score = 0;
          for (const w of words) { if (tags.includes(w)) score += 3; if (text.includes(w)) score += w.length > 5 ? 2 : 1; }
          return { ...d, score };
        })
        .filter((d) => d.score > 0).sort((a, b) => b.score - a.score).slice(0, top_k)
        .map(({ id, title, category, content, score }) => ({ article_id: id, title, category, relevance_score: score, content }));
      audit("search_knowledge", null, ["public_articles"]);
      return ok({ question, results },
        results.length ? results[0].content.split(". ").slice(0, 2).join(". ") + "." : "I couldn't find information on this topic in our knowledge base.");
    }
  );

  // ── 8. list_claims ─────────────────────────────────────────
  server.tool(
    "list_claims",
    "Lists the member's cases (claims, prior authorizations, pre-service estimates) with their status, and the most recent processed claims (Explanation of Benefits: billed, allowed, plan paid, member owes). Bank details are never returned.",
    {
      session_token: sessionParam,
      status: z.enum(["open", "closed", "all"]).optional().default("open"),
      dependent_ref: z.string().optional().describe("Optional filter on one dependent (D1, D2…)"),
      eob_limit: z.number().min(0).max(10).optional().default(3).describe("Number of recent processed claims to include"),
    },
    async ({ session_token, status, dependent_ref, eob_limit }) => {
      log(C.blue, "TOOL", `list_claims(${status})`);
      const { session, member, error } = resolveSession(session_token);
      if (error) return error;
      const dep = dependent_ref ? dependent_ref.toUpperCase() : null;
      const closed = ["completed", "approved", "paid", "denied"];
      const cases = CASES.filter((c) => c.member === session.memberId && (!dep || c.dependent === dep))
        .filter((c) => status === "all" || (status === "closed" ? closed.includes(c.status) : !closed.includes(c.status)))
        .map((c) => ({ case_ref: c.ref, type: c.type, title: c.title, dependent_first_name: member.dependents[c.dependent].first_name, status: c.status, created: c.created }));
      const eobs = EOBS.filter((e) => e.member === session.memberId && (!dep || e.dependent === dep))
        .sort((a, b) => b.date.localeCompare(a.date)).slice(0, eob_limit)
        .map(({ member: _m, dependent, ...rest }) => ({ ...rest, dependent_first_name: member.dependents[dependent].first_name }));
      audit("list_claims", session_token, ["case_references_and_statuses", "processed_claims"]);
      const last = cases[cases.length - 1];
      return ok({ cases, recent_processed_claims: eobs },
        cases.length ? `You have ${cases.length} ${status === "closed" ? "closed " : status === "all" ? "" : "open "}${cases.length > 1 ? "cases" : "case"}. The most recent is the ${last.title.split("–")[0].trim().toLowerCase()} for ${last.dependent_first_name}, status ${label(last.status)}.`
          : eobs.length ? `You have no ${status} case. Your latest processed claim is ${eobs[0].service.toLowerCase()} on ${spokenDate(eobs[0].date)}: you owe ${usd(eobs[0].member_owes)}.`
            : "You have no case matching this request.");
    }
  );

  // ── 9. get_claim_status ────────────────────────────────────
  server.tool(
    "get_claim_status",
    "Returns the detailed progress of a case: dated steps, missing items, next action and estimated member cost when available.",
    { session_token: sessionParam, case_ref: z.string().describe("Full case reference or its last 5 digits (example: 04118)") },
    async ({ session_token, case_ref }) => {
      log(C.blue, "TOOL", `get_claim_status(${case_ref})`);
      const { session, member, error } = resolveSession(session_token);
      if (error) return error;
      const digits = case_ref.replace(/\D/g, "").slice(-5).padStart(5, "0");
      const c = CASES.find((x) => x.member === session.memberId && (x.ref === case_ref.toUpperCase() || x.ref.endsWith(digits)));
      if (!c) return fail("CLAIM_NOT_FOUND", "No case found with this reference for this member.");
      audit("get_claim_status", session_token, ["case_steps", "missing_items"]);
      return ok({
        case_ref: c.ref, type: c.type, title: c.title, dependent_first_name: member.dependents[c.dependent].first_name,
        status: c.status, steps: c.steps, missing_items: c.missing_items, next_action: c.next_action,
        estimated_member_cost: c.estimated_member_cost ?? null,
      }, c.missing_items.length
        ? `Your ${label(c.type)} is on hold: we are missing the ${c.missing_items.join(", ").toLowerCase()}.`
        : `Your ${label(c.type)}, ${c.title.split("–").pop().trim().toLowerCase()}, is ${label(c.status)}. ${c.next_action}.`);
    }
  );

  // ── 10. analyze_document ───────────────────────────────────
  server.tool(
    "analyze_document",
    "Without document_ref or raw_text: lists the healthcare documents the member recently uploaded (app, text message link, member portal). With document_ref: analyzes a quote or an invoice on the protected side (OCR and AI extraction, classification, patient matching, consistency checks, cost estimate). Patient identity data on the document is never returned. raw_text is an alternative for a dictated document.",
    {
      session_token: sessionParam,
      document_ref: z.string().optional().describe("Reference returned by a previous call without parameters"),
      raw_text: z.string().optional().describe("Alternative: text of the document as dictated by the member"),
      dependent_ref: dependentParam,
    },
    async ({ session_token, document_ref, raw_text, dependent_ref }) => {
      const { session, member, error } = resolveSession(session_token);
      if (error) return error;
      if (!document_ref && !raw_text) {
        log(C.yellow, "DOC", "analyze_document(list)");
        const docs = Object.entries(DOCUMENTS).filter(([, d]) => d.member === session.memberId)
          .map(([ref, d]) => ({ document_ref: ref, likely_type: d.ocr.raw_type.toLowerCase(), received: d.received, upload_channel: d.channel }));
        audit("analyze_document", session_token, ["document_references"]);
        return ok({ documents: docs }, docs.length ? `I found ${docs.length} recently uploaded document(s).` : "I don't see any recently uploaded document.");
      }
      log(C.yellow, "DOC", `analyze_document(${document_ref || "raw_text"})`);
      let ocr;
      if (document_ref) {
        const d = DOCUMENTS[document_ref.toUpperCase()];
        if (!d || d.member !== session.memberId) return fail("DOCUMENT_NOT_FOUND", "No document found with this reference for this member.");
        ocr = d.ocr;
      } else {
        const dep = resolveDependent(member, dependent_ref);
        if (!dep) return fail("DEPENDENT_NOT_FOUND", "This person is not covered under the plan.");
        ocr = parseRawText(raw_text, `${dep.d.last_name} ${dep.d.first_name}`);
      }
      const a = analyzeOcr(member, ocr, document_ref ? dependent_ref : (dependent_ref || "D1"));
      const analysis_id = "ANA-" + crypto.randomBytes(4).toString("hex").toUpperCase();
      ANALYSES.set(analysis_id, { memberId: session.memberId, ...a });
      const blocking = a.checks.filter((c) => c.status === "blocking");
      const warnings = a.checks.filter((c) => c.status === "warning");
      audit("analyze_document", session_token, ["classification", "amounts", "checks"], { masked_pii: ["patient_identity", "address", "provider_identifiers"] });
      const dep = a.depKey ? member.dependents[a.depKey] : null;
      return ok({
        analysis_id, classification: a.classification,
        dependent: dep ? publicDependent(a.depKey, dep) : null,
        extracted_fields: a.extracted_fields, checks: a.checks,
        estimate: a.estimate ? a.estimate.total : null,
        acceptable: blocking.length === 0,
        masked_data: ["patient_identity", "address", "provider_identifiers"],
      }, blocking.length
        ? `I can't process this document: ${blocking[0].detail.charAt(0).toLowerCase() + blocking[0].detail.slice(1).replace(/\.$/, "")}.`
        : `I've reviewed your ${label(a.classification.domain)} ${label(a.classification.document_type)}${a.estimate ? `. Your estimated cost is ${usd(a.estimate.total.member_pays)}` : ""}${warnings.length ? `. Please note: ${warnings[0].detail.charAt(0).toLowerCase() + warnings[0].detail.slice(1)}` : ""}`.replace(/\.?$/, "."));
    }
  );

  // ── 11. submit_document ────────────────────────────────────
  server.tool(
    "submit_document",
    "Turns an acceptable document analysis into a claim (invoice) or an official pre-service estimate (quote) and creates the corresponding case. Call only after the member has explicitly confirmed.",
    {
      session_token: sessionParam,
      analysis_id: z.string().describe("Identifier returned by analyze_document"),
      request_type: z.enum(["claim", "pre_estimate"]).describe("claim for an invoice, pre_estimate for a quote"),
    },
    async ({ session_token, analysis_id, request_type }) => {
      log(C.yellow, "DOC", `submit_document(${analysis_id}, ${request_type})`);
      const { session, error } = resolveSession(session_token);
      if (error) return error;
      const a = ANALYSES.get(analysis_id);
      if (!a || a.memberId !== session.memberId) return fail("ANALYSIS_NOT_FOUND", "No analysis found for this member.");
      const blocking = a.checks.find((c) => c.status === "blocking");
      if (blocking) return fail("BLOCKING_CHECK", blocking.detail);
      if (request_type === "claim" && a.classification.document_type === "quote")
        return fail("REQUEST_TYPE_MISMATCH", "A quote can only become a pre-service estimate. A claim requires an invoice.");
      const prefix = request_type === "claim" ? "CLM" : "EST";
      const ref = `${prefix}-${new Date().getUTCFullYear()}-${String(4200 + CASES.length).padStart(5, "0")}`;
      const today = isoDate(new Date());
      CASES.push({
        ref, member: session.memberId, dependent: a.depKey, type: request_type,
        title: `${request_type === "claim" ? "Claim" : "Pre-service estimate"} – ${label(a.classification.domain)}`,
        status: "received", created: today, steps: [{ date: today, step: "Received through the virtual agent" }],
        missing_items: [], next_action: request_type === "claim" ? "Processing within 10 business days" : "Estimate posted to the member portal within 2 business days",
        estimated_member_cost: a.estimate?.total.member_pays ?? null,
      });
      audit("submit_document", session_token, ["case_reference"]);
      return ok({ case_ref: ref, status: "received", expected_timeline: request_type === "claim" ? "10 business days" : "2 business days" },
        `Done. Your case reference ends in ${ref.slice(-5).split("").join(" ")}.`);
    }
  );

  // ── 12. request_member_document ────────────────────────────
  server.tool(
    "request_member_document",
    "Issues a member document for a dependent and sends it ONLY to the contact details on file (never to a dictated address), or submits a prior authorization request to a provider. Requires a stepped-up session (verify_otp). Document types: id_card, proof_of_coverage, form_1095, prior_authorization.",
    {
      session_token: sessionParam,
      document_type: z.enum(["id_card", "proof_of_coverage", "form_1095", "prior_authorization"]),
      dependent_ref: dependentParam,
      channel: z.enum(["member_portal", "email", "mail", "provider"]).optional().default("member_portal"),
      provider_name: z.string().optional().describe("Provider or facility name (prior_authorization only)"),
      service_date: z.string().optional().describe("Planned service date YYYY-MM-DD (prior_authorization only)"),
      service: z.string().optional().describe("Planned service, in plain words (prior_authorization only)"),
    },
    async ({ session_token, document_type, dependent_ref, channel, provider_name, service_date, service }) => {
      log(C.green, "SERVICES", `request_member_document(${document_type}, ${channel})`);
      const { session, member, error } = resolveSession(session_token, "step_up");
      if (error) return error;
      const dep = resolveDependent(member, dependent_ref);
      if (!dep) return fail("DEPENDENT_NOT_FOUND", "This person is not covered under the plan.");
      const def = MEMBER_DOCS[document_type];
      if (document_type === "prior_authorization") {
        if (!provider_name || !service_date || !service) return fail("MISSING_PARAMETER", "Provide the provider name, the service and the planned service date.");
        channel = "provider";
      }
      if (!def.channels.includes(channel)) return fail("CHANNEL_NOT_ALLOWED", `This document is not available through that channel. Available: ${def.channels.join(", ")}.`);
      const destination = { member_portal: "Member portal and Sunvale app", email: maskEmail(member.email), mail: "Mailing address on file", provider: provider_name }[channel];
      const ref = `REQ-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
      REQUESTS.push({ ref, memberId: session.memberId, document_type, dependent: dep.key, channel, timestamp: new Date().toISOString() });
      if (document_type === "prior_authorization") {
        CASES.push({
          ref: `PA-${new Date().getUTCFullYear()}-${String(4200 + CASES.length).padStart(5, "0")}`, member: session.memberId, dependent: dep.key,
          type: "prior_authorization", title: `Prior authorization – ${service}`, status: "in_review", created: isoDate(new Date()),
          steps: [{ date: isoDate(new Date()), step: "Request received through the virtual agent" }],
          missing_items: [], next_action: "Decision within 2 business days",
        });
      }
      audit("request_member_document", session_token, ["request_reference", "masked_destination"], { document_type });
      const where = { email: "to your email address on file", mail: "by mail to your address on file", member_portal: "to your member portal", provider: `to ${provider_name}` }[channel];
      return ok({ request_ref: ref, document_type, label: def.label, dependent: publicDependent(dep.key, dep.d), destination, timeline: def.delay },
        document_type === "prior_authorization"
          ? `The prior authorization request for ${dep.d.first_name} has been submitted. A decision is expected within 2 business days.`
          : `Done. The ${def.spoken} for ${dep.d.first_name} has been sent ${where}.`);
    }
  );

  return server;
}

// ════════════════════════════════════════════════════════════
//  HTTP SERVER (SSE + STREAMABLE HTTP)
// ════════════════════════════════════════════════════════════

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

// ── Optional API key (Bearer or x-api-key) ───────────────────
const requireApiKey = (req, res, next) => {
  if (!CONFIG.MCP_API_KEY) return next();
  const h = req.headers.authorization || "";
  const key = h.startsWith("Bearer ") ? h.slice(7) : req.headers["x-api-key"];
  if (key === CONFIG.MCP_API_KEY) return next();
  log(C.red, "SECURITY", `Access denied from ${req.ip}`);
  res.status(401).json({ error: "Missing or invalid API key" });
};

const TOOL_NAMES = [
  "verify_member", "verify_otp", "end_session",
  "get_benefits", "estimate_cost", "ask_plan_assistant", "search_knowledge",
  "list_claims", "get_claim_status", "analyze_document", "submit_document",
  "request_member_document",
];

app.get("/", (req, res) => {
  res.json({
    name: "Sunvale Health – demo MCP server", version: "1.0.0",
    transports: ["SSE (GET /sse)", "Streamable HTTP (POST /mcp)"],
    auth: CONFIG.MCP_API_KEY ? "API key required" : "None (local demo)",
    tools: TOOL_NAMES, audit: "GET /audit", demo_reset: "POST /demo/reset",
    notice: "100% fictitious data – demonstration only",
  });
});

// Pseudonymized audit log (shown during the demo to prove isolation)
app.get("/audit", requireApiKey, (req, res) => res.json({ entries: AUDIT_LOG.slice(-50).reverse() }));

// Demo reset: unlocks member IDs and revokes sessions
app.post("/demo/reset", requireApiKey, (req, res) => {
  const locks = ATTEMPTS.size, sessions = SESSIONS.size;
  ATTEMPTS.clear(); SESSIONS.clear();
  log(C.yellow, "DEMO", `Reset: ${locks} lock(s) and ${sessions} session(s) cleared`);
  res.json({ ok: true, locks_cleared: locks, sessions_revoked: sessions });
});

// ── SSE transport ─────────────────────────────────────────────
const sseTransports = {};
app.get("/sse", requireApiKey, async (req, res) => {
  log(C.cyan, "SSE", `New connection from ${req.ip}`);
  const transport = new SSEServerTransport("/messages", res);
  sseTransports[transport.sessionId] = transport;
  res.on("close", () => {
    log(C.cyan, "SSE", `Connection closed (session ${transport.sessionId})`);
    delete sseTransports[transport.sessionId];
  });
  await buildMcpServer().connect(transport);
});
app.post("/messages", requireApiKey, async (req, res) => {
  const transport = sseTransports[req.query.sessionId];
  if (!transport) return res.status(404).json({ error: "SSE session not found" });
  await transport.handlePostMessage(req, res, req.body);
});

// ── Streamable HTTP transport (stateless) ─────────────────────
app.post("/mcp", requireApiKey, async (req, res) => {
  log(C.blue, "MCP", `Streamable HTTP request from ${req.ip}`);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => transport.close());
  await buildMcpServer().connect(transport);
  await transport.handleRequest(req, res, req.body);
});
app.get("/mcp", (req, res) => res.status(405).json({ error: "Stateless mode: use POST /mcp" }));
app.delete("/mcp", (req, res) => res.status(405).json({ error: "Stateless mode: no MCP session to close" }));

// ── Start ─────────────────────────────────────────────────────
app.listen(CONFIG.PORT, () => {
  console.log(`\n${C.bold}${C.cyan}╔═══════════════════════════════════════════════╗${C.reset}`);
  console.log(`${C.bold}${C.cyan}║   Sunvale Health – demo MCP server  –  v1.0.0  ║${C.reset}`);
  console.log(`${C.bold}${C.cyan}╚═══════════════════════════════════════════════╝${C.reset}\n`);
  console.log(`${C.green}✓ Listening on port ${CONFIG.PORT}${C.reset}`);
  console.log(`  API key: ${CONFIG.MCP_API_KEY ? "enabled" : "disabled (local demo)"}`);
  console.log(`\n${C.bold}Tools (${TOOL_NAMES.length}):${C.reset}`);
  console.log(`  ${C.green}Verification  ${C.reset}verify_member, verify_otp, end_session`);
  console.log(`  ${C.magenta}Benefits      ${C.reset}get_benefits, estimate_cost, ask_plan_assistant, search_knowledge`);
  console.log(`  ${C.blue}Claims        ${C.reset}list_claims, get_claim_status, analyze_document, submit_document`);
  console.log(`  ${C.yellow}Services      ${C.reset}request_member_document`);
  console.log(`\n  SSE             : ${C.cyan}http://<your-host>:${CONFIG.PORT}/sse${C.reset}`);
  console.log(`  Streamable HTTP : ${C.cyan}http://<your-host>:${CONFIG.PORT}/mcp${C.reset}`);
  console.log(`  Audit log       : ${C.cyan}http://localhost:${CONFIG.PORT}/audit${C.reset}`);
  console.log(`  Demo reset      : ${C.cyan}curl -X POST http://localhost:${CONFIG.PORT}/demo/reset${C.reset}  (auto-unlock after ${CONFIG.LOCK_MINUTES} min)`);
  console.log(`\n${C.yellow}Demo members: SVH100245001 (1985-04-17) · SVH200871003 (1965-02-08) · SVH300512005 (2002-01-15) · OTP ${CONFIG.OTP_DEMO_CODE}${C.reset}\n`);
});
