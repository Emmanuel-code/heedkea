import app from "./app.js";
import { logger } from "./lib/logger.js";
import { supabaseConfigured } from "./lib/supabase.js";

const rawPort = process.env["PORT"] ?? "3000";
const port = Number(rawPort);

if (!Number.isInteger(port) || port <= 0 || port > 65535) {
  logger.error({ rawPort }, "Invalid PORT value — exiting");
  process.exit(1);
}

// Missing optional config is reported, not fatal: the process stays up so
// /api/healthz can say exactly what is missing instead of crash-looping.
const missing: string[] = [];
if (!supabaseConfigured) missing.push("SUPABASE_URL/SUPABASE_ANON_KEY (server alerts disabled)");
if (!process.env.GROQ_API_KEY) missing.push("GROQ_API_KEY (AI chat/voice disabled)");
if (!process.env.GEMINI_API_KEY) missing.push("GEMINI_API_KEY (meal/lab scans disabled)");
if (!process.env.RESEND_API_KEY) missing.push("RESEND_API_KEY (caregiver invite/alert email disabled)");
if (!process.env.SUPABASE_SERVICE_ROLE_KEY) missing.push("SUPABASE_SERVICE_ROLE_KEY (in-app caregiver push disabled; email still works)");
// SMS is optional (Arkesel later): absence is not incomplete config.
if (missing.length > 0) {
  logger.warn({ missing }, "Server starting with incomplete configuration");
}

const server = app.listen(port, () => {
  logger.info({ port }, "Server listening");
});
server.on("error", (err) => {
  logger.error({ err }, "Error listening on port");
  process.exit(1);
});

// Graceful shutdown: stop accepting, let in-flight requests finish, then exit.
let shuttingDown = false;
function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down");
  server.close(() => process.exit(0));
  setTimeout(() => {
    logger.warn("Forcing shutdown after timeout");
    process.exit(1);
  }, 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
