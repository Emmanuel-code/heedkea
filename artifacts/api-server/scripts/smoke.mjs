// Minimal server smoke tests (no test runner in this package).
// Usage: pnpm run build && node scripts/smoke.mjs
// Spawns the BUILT server with stubbed Supabase/Arkesel/Resend (fetch-stub)
// and no TRUST_PROXY / AI keys / service-role key, then asserts the audit
// fixes: OTP 404, unauth notify 401, XFF cannot bypass rate limits,
// parallel dispatch, >10 contacts partial, caregiver binding, degraded
// healthz, CORS DELETE, HEIC accepted / bad mime 415, honest partial
// deletion, body-size limits. Exits non-zero on any failure.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
if (!existsSync(path.join(root, "dist/index.mjs"))) {
  console.error("dist/index.mjs missing — run the build first.");
  process.exit(2);
}
const port = 18787 + Math.floor(Math.random() * 500);
const base = `http://127.0.0.1:${port}`;
const stubLog = path.join(mkdtempSync(path.join(tmpdir(), "heedkea-smoke-")), "stub.log");

// Deliberately unset: TRUST_PROXY (must default to 0), GROQ_API_KEY,
// GEMINI_API_KEY, SUPABASE_SERVICE_ROLE_KEY.
const childEnv = {
  ...process.env,
  PORT: String(port),
  NODE_ENV: "production",
  LOG_LEVEL: "silent",
  SUPABASE_URL: "https://stub.supabase.co",
  SUPABASE_ANON_KEY: "stub-anon",
  ARKESEL_API_KEY: "stub",
  ARKESEL_SENDER_ID: "HEEDKEA",
  RESEND_API_KEY: "stub",
  SMOKE_STUB_LOG: stubLog,
};
delete childEnv.TRUST_PROXY;
delete childEnv.GROQ_API_KEY;
delete childEnv.GEMINI_API_KEY;
delete childEnv.SUPABASE_SERVICE_ROLE_KEY;

const child = spawn(
  process.execPath,
  ["--import", path.join(here, "fetch-stub.mjs"), path.join(root, "dist/index.mjs")],
  {
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let childErr = "";
child.stderr.on("data", (d) => (childErr += d));

let failures = 0;
function check(name, cond, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
  if (!cond) failures += 1;
}
const auth = { Authorization: "Bearer test-token", "Content-Type": "application/json" };
async function call(method, p, { headers = {}, body } = {}) {
  const res = await fetch(base + p, {
    method,
    headers,
    body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  const text = await res.text();
  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* html */ }
  return { status: res.status, headers: res.headers, body: parsed, text };
}

try {
  // Wait for boot.
  let up = false;
  for (let i = 0; i < 50 && !up; i++) {
    try { up = (await call("GET", "/api/healthz")).status === 200; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  check("server boots", up, childErr.slice(0, 200));

  const health = await call("GET", "/api/healthz");
  check("healthz degraded (not ok) when integrations unconfigured",
    health.body?.status === "degraded" && health.body?.degradedReasons?.includes("groq_not_configured")
    && health.body?.degradedReasons?.includes("supabase_service_role_not_configured"),
    JSON.stringify(health.body?.degradedReasons));

  for (const p of ["/api/auth/otp/request", "/api/auth/otp/verify"]) {
    const r = await call("POST", p, { headers: { "Content-Type": "application/json" }, body: { phone: "0244000001", code: "123456" } });
    check(`OTP route deleted: POST ${p} -> 404`, r.status === 404, `got ${r.status}`);
  }

  for (const p of ["/api/notify/caregiver", "/api/notify/emergency", "/api/caregivers/invite"]) {
    const r = await call("POST", p, { headers: { "Content-Type": "application/json" }, body: {} });
    check(`unauthenticated ${p} -> 401`, r.status === 401, `got ${r.status}`);
  }

  const preflight = await call("OPTIONS", "/api/auth/account", {
    headers: { Origin: "http://localhost:8081", "Access-Control-Request-Method": "DELETE" },
  });
  check("CORS preflight allows DELETE",
    (preflight.headers.get("access-control-allow-methods") ?? "").includes("DELETE"),
    preflight.headers.get("access-control-allow-methods") ?? "none");
  const evil = await call("GET", "/api/healthz", { headers: { Origin: "https://evil.example.com" } });
  check("CORS evil origin -> 403", evil.status === 403, `got ${evil.status}`);

  const privacy = await call("GET", "/privacy");
  check("privacy names Expo push + Resend + RevenueCat + WhatsApp, no Twilio, no stale at-rest claim",
    privacy.text.includes("Expo") && privacy.text.includes("Resend") && privacy.text.includes("RevenueCat")
    && privacy.text.includes("WhatsApp") && !privacy.text.includes("Twilio")
    && !privacy.text.includes("encrypted at rest"));

  // HEIC passes mime validation (503 = only the missing Gemini key stops it);
  // gif gets a clear 415.
  const heic = await call("POST", "/api/ai/vision", {
    headers: { "Content-Type": "application/json" },
    body: { kind: "food", mimeType: "image/heic", base64Data: "aGVsbG8=" },
  });
  check("HEIC scan accepted past validation (503 ai_not_configured)", heic.status === 503, `got ${heic.status}`);
  const gif = await call("POST", "/api/ai/vision", {
    headers: { "Content-Type": "application/json" },
    body: { kind: "food", mimeType: "image/gif", base64Data: "aGVsbG8=" },
  });
  check("unsupported mime -> 415 with clear message", gif.status === 415 && /JPEG/.test(gif.body?.message ?? ""), `got ${gif.status}`);

  // Caregiver binding: arbitrary recipient refused, stored one (local format) sent.
  const unbound = await call("POST", "/api/notify/caregiver", {
    headers: auth,
    body: { caregiverName: "Stranger", caregiverPhone: "+233999999999", patientName: "P", message: "hi", level: "alert" },
  });
  check("unbound recipient -> 403", unbound.status === 403, `got ${unbound.status} ${JSON.stringify(unbound.body?.failures)}`);
  const bound = await call("POST", "/api/notify/caregiver", {
    headers: auth,
    body: { caregiverName: "Mum", caregiverPhone: "0244000001", patientName: "P", message: "hi", level: "alert" },
  });
  check("stored caregiver (Ghana local format) -> sent", bound.status === 200 && bound.body?.ok === true, `got ${bound.status}`);

  // Parallel dispatch: 6 contacts x 700ms stub delay. Sequential = 4.2s+.
  const contacts6 = Array.from({ length: 6 }, (_, i) => ({
    name: `C${i + 1}`,
    phone: `+2332440000${String(i + 1).padStart(2, "0")}`,
  }));
  const t0 = Date.now();
  const emergency = await call("POST", "/api/notify/emergency", {
    headers: auth,
    body: { patientName: "P", message: "help", readingValue: "40 mg/dL", contacts: [...contacts6, { name: "Bad", phone: "123" }] },
  });
  const elapsed = Date.now() - t0;
  check("emergency 6 valid + 1 invalid + accepted link: partial, 7 notified, invalid fails alone",
    emergency.status === 200 && emergency.body?.contactsNotified === 7 && emergency.body?.partial === true
    && emergency.body?.results?.length === 8,
    `got ${emergency.status} notified=${emergency.body?.contactsNotified}`);
  check("dispatch is parallel (6x700ms stubs finish well under sequential 4.2s)",
    elapsed < 2500, `${elapsed}ms`);

  // >10 contacts: first 10 dispatch, 11th reported skipped, no whole 400.
  const contacts11 = Array.from({ length: 11 }, (_, i) => ({
    name: `C${i + 1}`,
    phone: `+2332440000${String((i % 10) + 1).padStart(2, "0")}`,
  }));
  contacts11[10] = { name: "Extra", phone: "+233244000099" };
  const over = await call("POST", "/api/notify/emergency", {
    headers: auth,
    body: { patientName: "P", message: "help", contacts: contacts11 },
  });
  // Accepted link merges into dispatch and counts toward the 10 cap.
  check("11 contacts + accepted link: cap enforced, extras skipped/failed, partial (never 400)",
    over.status === 200 && over.body?.contactsNotified === 9 && over.body?.partial === true
    && over.body?.results?.some((r) => r.status === "skipped"),
    `got ${over.status} notified=${over.body?.contactsNotified}`);

  // Per-account cap (20/hour): earlier dispatches incl. merged accepted
  // link consumed most of it; this dispatch is capped part-way.
  const capped = await call("POST", "/api/notify/emergency", {
    headers: auth,
    body: { patientName: "P", message: "help", contacts: contacts6 },
  });
  check("per-account hourly cap enforced inside dispatch (partial, cap failures named)",
    capped.status === 200 && capped.body?.contactsNotified === 1
    && capped.body?.failures?.includes("account_hourly_cap"),
    `notified=${capped.body?.contactsNotified} failures=${JSON.stringify(capped.body?.failures)}`);


  // Account deletion without service role: honest partial, shops included.
  const del = await call("DELETE", "/api/auth/account", { headers: auth });
  check("deletion without service role -> honest partial remaining=[auth_user]",
    del.status === 200 && del.body?.ok === false && del.body?.partial === true
    && JSON.stringify(del.body?.remaining) === '["auth_user"]',
    JSON.stringify(del.body));
  const logLines = existsSync(stubLog) ? readFileSync(stubLog, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : [];
  const deletedTables = logLines.filter((l) => l.type === "delete").map((l) => l.table);
  check("deletion removed shop_inventory + shops + health + profile rows",
    ["shop_inventory", "shops", "glucose_readings", "user_profiles"].every((t) => deletedTables.includes(t)),
    deletedTables.join(","));
  const smsTos = logLines.filter((l) => l.type === "sms_start").flatMap((l) => l.to ?? []);
  check("SMS recipients normalized to 233…", smsTos.length > 0 && smsTos.every((n) => /^233\d{9}$/.test(n)), smsTos.slice(0, 3).join(","));

  // Body limits: AI 12MB, other routes 1MB.
  const bigAi = await call("POST", "/api/ai/vision", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ kind: "food", mimeType: "image/jpeg", base64Data: "A".repeat(12_600_000) }),
  });
  check("AI body >12MB -> 413 honest", bigAi.status === 413 && /12 MB/.test(bigAi.body?.message ?? ""), `got ${bigAi.status}`);
  const bigOther = await call("POST", "/api/notify/caregiver", {
    headers: auth,
    body: JSON.stringify({ message: "x".repeat(1_100_000) }),
  });
  check("non-AI body >1MB -> 413", bigOther.status === 413, `got ${bigOther.status}`);

  // TRUST_PROXY default 0: rotating x-forwarded-for must NOT bypass the
  // anonymous vision cap (24/hr; 2 already used above).
  let limited = null;
  for (let i = 0; i < 40 && !limited; i++) {
    const r = await call("POST", "/api/ai/vision", {
      headers: { "Content-Type": "application/json", "X-Forwarded-For": `203.0.113.${i}` },
      body: { kind: "food", mimeType: "image/jpeg", base64Data: "aGVsbG8=" },
    });
    if (r.status === 429) limited = r;
  }
  check("XFF spoof does not bypass anon rate limit (429 with honest body)",
    Boolean(limited) && limited.body?.error === "too_many_requests" && limited.body?.retryAfterSeconds > 0,
    limited ? `scope=${limited.body?.scope}` : "never limited");
  // ...but a device id segments the bucket (CGNAT fairness).
  const device = await call("POST", "/api/ai/vision", {
    headers: { "Content-Type": "application/json", "X-Device-Id": "smoke-device-1" },
    body: { kind: "food", mimeType: "image/jpeg", base64Data: "aGVsbG8=" },
  });
  check("x-device-id gets its own bucket under the IP ceiling", device.status === 503, `got ${device.status}`);
} finally {
  child.kill("SIGTERM");
}

// Phase 2: fully configured server (service role + AI keys) — healthz "ok"
// and deletion complete including the auth user.
const port2 = port + 1;
const child2 = spawn(
  process.execPath,
  ["--import", path.join(here, "fetch-stub.mjs"), path.join(root, "dist/index.mjs")],
  {
    env: {
      ...childEnv,
      PORT: String(port2),
      GROQ_API_KEY: "stub",
      GEMINI_API_KEY: "stub",
      SUPABASE_SERVICE_ROLE_KEY: "stub-service",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
try {
  let health2 = null;
  for (let i = 0; i < 50 && !health2; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port2}/api/healthz`);
      if (r.ok) health2 = await r.json();
    } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  check("healthz ok when everything configured", health2?.status === "ok", JSON.stringify(health2));

  // Email caregiver (fully configured): email sends, push honestly
  // no_app because no accepted caregiver link exists in the stub.
  const emailCg = await fetch(`http://127.0.0.1:${port2}/api/notify/caregiver`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ caregiverName: "Mum", caregiverEmail: "mum@example.com", patientName: "P", message: "hi", level: "critical" }),
  });
  const emailCgBody = await emailCg.json().catch(() => null);
  check("email caregiver -> email sent + push no_app channelStatus",
    emailCg.status === 200 && emailCgBody?.results?.[0]?.channelStatus?.email === "sent"
    && emailCgBody?.results?.[0]?.channelStatus?.push === "no_app",
    `got ${emailCg.status} ${JSON.stringify(emailCgBody?.results?.[0]?.channelStatus)}`);

  // Caregiver invite by email: inviting the already-saved caregiver
  // creates a pending link + sends the invite email.
  const invite = await fetch(`http://127.0.0.1:${port2}/api/caregivers/invite`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ email: "mum@example.com", name: "Mum", patientName: "P" }),
  });
  const inviteBody = await invite.json().catch(() => null);
  check("caregiver invite -> pending + emailSent",
    invite.status === 200 && inviteBody?.ok === true && inviteBody?.status === "pending" && inviteBody?.emailSent === true,
    `got ${invite.status} ${JSON.stringify(inviteBody)}`);

  // Free-plan gate: a brand-new second caregiver needs PRO (stub profile
  // already has a primary caregiver and is not PRO).
  const invite2 = await fetch(`http://127.0.0.1:${port2}/api/caregivers/invite`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ email: "uncle@example.com", name: "Uncle", patientName: "P" }),
  });
  const invite2Body = await invite2.json().catch(() => null);
  check("second caregiver invite on free plan -> 403 pro_required",
    invite2.status === 403 && invite2Body?.error === "pro_required",
    `got ${invite2.status} ${JSON.stringify(invite2Body)}`);
  // SOS with NO saved contacts still alerts the accepted in-app
  // caregiver (server merges accepted links into dispatch).
  const sos = await fetch(`http://127.0.0.1:${port2}/api/notify/emergency`, {
    method: "POST", headers: auth,
    body: JSON.stringify({ patientName: "P", contacts: [], message: "SOS", readingValue: "Glucose 21.8" }),
  });
  const sosBody = await sos.json().catch(() => null);
  check("emergency with only accepted link -> dispatched to linked caregiver",
    sos.status === 200 && sosBody?.contactsNotified === 1
    && sosBody?.results?.[0]?.channelStatus?.email === "sent",
    `got ${sos.status} ${JSON.stringify(sosBody?.results)}`);

  const del2 = await fetch(`http://127.0.0.1:${port2}/api/auth/account`, { method: "DELETE", headers: auth });
  const del2Body = await del2.json().catch(() => null);
  check("deletion with service role -> complete (auth user removed)",
    del2.status === 200 && del2Body?.ok === true && del2Body?.authUserDeleted === true
    && JSON.stringify(del2Body?.remaining) === "[]",
    JSON.stringify(del2Body));
} finally {
  child2.kill("SIGTERM");
}
console.log(failures === 0 ? "\nSMOKE OK" : `\nSMOKE FAILED: ${failures} check(s)`);
process.exit(failures === 0 ? 0 : 1);
