// Smoke-test fetch stub, loaded into the server child via `node --import`.
// Intercepts Supabase / Arkesel / Resend so smoke.mjs needs no network or
// real credentials. Provider sends are delayed 700ms so parallel vs
// sequential dispatch is measurable. NOT used in production.
import { appendFileSync } from "node:fs";

const logFile = process.env.SMOKE_STUB_LOG;
function log(entry) {
  if (logFile) appendFileSync(logFile, JSON.stringify(entry) + "\n");
}
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// Ten stored caregivers: 233244000001 .. 233244000010 (first in local format).
const caregivers = Array.from({ length: 9 }, (_, i) => ({
  name: `Caregiver ${i + 2}`,
  phone: `+2332440000${String(i + 2).padStart(2, "0")}`,
}));

globalThis.fetch = async (input, init = {}) => {
  const url = String(input?.url ?? input);
  const method = (init.method ?? input?.method ?? "GET").toUpperCase();

  if (url.includes("sms.arkesel.com")) {
    const body = JSON.parse(init.body ?? "{}");
    log({ type: "sms_start", to: body.recipients, at: Date.now() });
    await delay(700);
    log({ type: "sms_end", to: body.recipients, at: Date.now() });
    return json({ status: "success", data: [{ recipient: body.recipients?.[0], id: "stub-sms" }] });
  }
  if (url.includes("api.resend.com")) {
    log({ type: "email_start", at: Date.now() });
    await delay(700);
    return json({ id: "stub-email" });
  }
  if (url.includes("/auth/v1/health")) return json({ status: "ok" });
  if (url.includes("/auth/v1/admin/users/") && method === "DELETE") {
    log({ type: "delete_auth_user" });
    return json({});
  }
  if (url.includes("/auth/v1/user")) {
    return json({ id: "11111111-1111-4111-8111-111111111111", aud: "authenticated", role: "authenticated", email: "patient@example.com" });
  }
  if (url.includes("/rest/v1/user_profiles") && method === "GET") {
    return json({ caregiver_phone: "0244000001", caregiver_email: "mum@example.com", caregivers });
  }
  if (url.includes("exp.host")) {
    log({ type: "push", at: Date.now() });
    const body = JSON.parse(init.body ?? "[]");
    return json({ data: (Array.isArray(body) ? body : [body]).map(() => ({ status: "ok", id: "stub-ticket" })) });
  }
  if (url.includes("/rest/v1/caregiver_links") && method === "GET") {
    // Accepted-link merge/binding: auntie accepted but was never saved as
    // a contact. Invite existence lookup (caregiver_email=eq.) stays empty.
    if (url.includes("caregiver_email=eq.")) return json([]);
    if (url.includes("status=eq.accepted") || url.includes("status=in.")) {
      return json([{ id: "link-auntie", caregiver_email: "auntie@example.com", caregiver_name: "Auntie", caregiver_user_id: null, status: "accepted" }]);
    }
    return json([]);
  }
  if (url.includes("/rest/v1/caregiver_links") && method === "POST") {
    log({ type: "caregiver_link_insert", at: Date.now() });
    return json({ id: "link-1" }, 201);
  }
  if (url.includes("/rest/v1/alert_deliveries") && method === "POST") {
    log({ type: "alert_deliveries", at: Date.now() });
    return json({}, 201);
  }
  if (url.includes("/rest/v1/shops") && method === "GET") {
    return json([{ id: "shop-1" }]);
  }
  if (url.includes("/rest/v1/") && method === "DELETE") {
    log({ type: "delete", table: url.split("/rest/v1/")[1]?.split("?")[0] });
    return new Response(null, { status: 204 });
  }
  log({ type: "unmatched", url, method });
  return json({ error: "stub_unmatched" }, 404);
};
