import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { pinoHttp } from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { rateLimit } from "./lib/security.js";

const app: Express = express();
app.disable("x-powered-by");

// TRUST_PROXY defaults to 0 (trust NO proxy): req.ip is the socket address
// and a spoofed x-forwarded-for cannot dodge IP rate limits. Opt in ONLY
// when deployed behind a known proxy chain, set to the exact hop count
// (e.g. TRUST_PROXY=1 behind exactly one PaaS edge such as Render/Railway).
// Setting it higher than the real chain re-opens XFF spoofing; leaving it 0
// behind a proxy keys anonymous limits on the proxy IP (shared bucket).
const trustProxyRaw = process.env.TRUST_PROXY;
// Safe default 0. "true" (trust every hop = XFF spoofable) is clamped to 1;
// only an explicit small hop count is honoured.
const trustProxyParsed =
  trustProxyRaw === undefined || trustProxyRaw === "false"
    ? 0
    : trustProxyRaw === "true"
      ? 1
      : Number(trustProxyRaw);
const trustProxy =
  Number.isFinite(trustProxyParsed) && trustProxyParsed > 0
    ? Math.min(Math.floor(trustProxyParsed), 5)
    : 0;
app.set("trust proxy", trustProxy);

// CORS: exact origins only. No wildcard *.supabase.co (anyone
// can register a subdomain there), and no credentials — auth is a Bearer
// token, cookies are never used. Native mobile requests send no Origin and
// are unaffected. Add web origins via CORS_ALLOWED_ORIGINS (comma-separated).
const configuredOrigins = (process.env.CORS_ALLOWED_ORIGINS || process.env.CORS_ALLOWED_ORIGIN || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const isProduction = process.env.NODE_ENV === "production";

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true); // native app / curl
      const allowed =
        configuredOrigins.includes(origin) ||
        // Localhost / Expo Go origins are development-only; in production a
        // browser origin must be explicitly configured.
        (!isProduction &&
          (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
            /^exp:\/\//.test(origin)));
      if (allowed) {
        callback(null, true);
      } else {
        const err = new Error("Origin not allowed") as Error & { status?: number };
        err.status = 403;
        callback(err);
      }
    },
    methods: ["GET", "POST", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-Device-Id"],
    credentials: false,
    maxAge: 600,
  }),
);

// Security headers (manual — no helmet dependency in this package).
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
  );
  if (isProduction) {
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  }
  next();
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req: { id: unknown; method: string; url?: string }) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res: { statusCode: number }) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

// Global ceiling FIRST, before body parsing, so floods are shed before we
// spend memory parsing multi-MB JSON. Auth has not run yet, so this keys
// by IP/device and is deliberately generous (Ghana CGNAT shares IPs); the
// strict per-account caps live on the routes, after requireAuth.
// /api/healthz is exempt so platform probes never trip it.
const globalLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  maxAuthed: 600,
  maxAnonymous: 600,
  message: "Too many requests. Please wait and try again.",
});
app.use("/api", (req, res, next) => {
  if (req.method === "GET" && req.path === "/healthz") return next();
  return globalLimit(req, res, next);
});

// AI routes carry base64 meal/lab images (client compresses/resizes first,
// client base64 cap 6M chars), so they get a 7 MB JSON cap; every other
// route stays at 1 MB. Env overrides may only LOWER these caps.
function cappedBodyLimit(envValue: string | undefined, maxMb: number): string {
  const m = envValue?.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)(kb|mb)$/);
  if (!m) return `${maxMb}mb`;
  const mb = m[2] === "kb" ? Number(m[1]) / 1024 : Number(m[1]);
  return `${Math.min(Math.max(mb, 0.05), maxMb)}mb`;
}
app.use("/api/ai", express.json({ limit: cappedBodyLimit(process.env.AI_JSON_BODY_LIMIT, 7) }));
app.use(express.json({ limit: cappedBodyLimit(process.env.JSON_BODY_LIMIT, 1) }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

app.get("/privacy", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  // Keep in sync with docs/privacy.html (the canonical policy). Processors
  // named here must match reality: email (Resend) + in-app push (Expo)
  // are the alert channels; SMS is optional Arkesel later, no Twilio.
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HEEDKEA \u2014 Privacy Policy</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; color: #1e293b; line-height: 1.6; }
    h1 { color: #4f46e5; } h2 { margin-top: 28px; font-size: 1.15rem; }
    .meta { color: #64748b; font-size: 0.9rem; margin-bottom: 24px; }
  </style>
</head>
<body>
  <h1>HEEDKEA Privacy Policy</h1>
  <p><strong>Your health data is private. We never sell your health data.</strong></p>
  <p class="meta">Last updated: December 2026 \u00b7 Contact: <a href="mailto:heedkea@gmail.com">heedkea@gmail.com</a></p>
  <h2>1. Information We Collect</h2>
  <p>HEEDKEA stores health data you enter or scan: glucose and blood pressure readings, medication schedules, symptoms, lab documents and photos you upload, voice recordings you make for voice logging, and profile details such as your name, age, condition, and caregiver contact details. If you use SOS, HEEDKEA accesses your device location at that moment to include it in the emergency message. HEEDKEA is for adults aged 18 and over.</p>
  <h2>2. Where Your Data Goes (Third Parties)</h2>
  <p>Core tracking works on your device with no account. When you use connected features, data is shared with the service providers that power them, only for that feature: <strong>Supabase</strong> (account sign-in, including phone sign-in codes, and optional cloud sync of your health records); <strong>Expo</strong> push notifications (in-app caregiver alerts to caregivers who accepted an invite); <strong>Resend</strong> (caregiver invite, alert and account emails); <strong>Arkesel</strong> (only if SMS alerts are enabled later); <strong>Groq</strong> (AI companion chat text, and voice-logging audio for transcription); <strong>Google Gemini</strong> (meal, glucometer, and lab-document images you submit for AI analysis); <strong>RevenueCat</strong> and the Apple App Store / Google Play (subscription purchases and entitlement checks); and <strong>WhatsApp</strong> or your SMS app (emergency messages you choose to send to caregivers \u2014 these open in that app for you to send). We do not sell your health data, and we do not share it with advertisers or data brokers.</p>
  <h2>3. Caregiver Alerts</h2>
  <p>If you add a caregiver, HEEDKEA may send them alert messages (by SMS, email, or a WhatsApp/SMS compose screen you confirm) that can include your name, the reading that triggered the alert, and \u2014 during SOS \u2014 your location. Only add caregivers who have agreed to receive these alerts. You can remove caregivers or change the contact method at any time in Settings.</p>
  <h2>4. Photos, Audio, and Location</h2>
  <p>Photos and documents are accessed only when you pick or scan them, and are sent to the AI provider named above to produce the analysis you asked for. Microphone audio is recorded only while you use voice logging and is sent for transcription. Location is accessed only during an SOS emergency. HEEDKEA does not track your location in the background.</p>
  <h2>5. Data Security</h2>
  <p>Your PIN is stored using platform secure storage (Apple Keychain on iOS, Android Keystore-backed storage on Android). Data sent to our providers travels over encrypted connections (TLS). Cloud sync uses Supabase with Row Level Security so each account can access only its own rows. No system is perfectly secure: health data stored on your device is protected by your device lock and, if you enable it, your HEEDKEA PIN. HEEDKEA is a personal tracking tool, not a HIPAA covered entity, and we do not claim HIPAA compliance.</p>
  <h2>6. Data Retention and Deletion</h2>
  <p>Local data stays on your device until you delete it in Settings or uninstall the app. If you have a cloud account, deleting your account in Settings deletes your cloud health records and local data; if any part of deletion fails, the app will tell you. You may also email us to request deletion of any remaining account data, and we will complete it within 30 days.</p>
  <h2>7. Medical Disclaimer</h2>
  <p>HEEDKEA is a personal health tracking tool. It does not diagnose, predict, or treat any condition, and its AI features can be wrong. It is NOT a substitute for professional medical advice. Always consult a qualified healthcare provider before making medical decisions. In an emergency in Ghana, call 112.</p>
  <h2>8. Age Requirement</h2>
  <p>HEEDKEA is intended only for people aged 18 or older. We do not knowingly collect data from anyone under 18.</p>
  <h2>9. Your Privacy Rights</h2>
  <p>Depending on your jurisdiction (including Ghana\u2019s Data Protection Act, 2012 (Act 843), the GDPR, and the CCPA), you may have the right to access, correct, export (CSV export of your own readings is free in History and Settings), or request deletion of your data. Contact heedkea@gmail.com or use Delete Account in Settings; we respond within 30 days.</p>
  <h2>10. Contact Us</h2>
  <p>For privacy-related questions or data deletion requests, contact us at heedkea@gmail.com.</p>
</body>
</html>`);
});

app.get("/terms", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HEEDKEA — Terms of Service</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; color: #1e293b; line-height: 1.6; }
    h1 { color: #4f46e5; } h2 { margin-top: 28px; font-size: 1.15rem; }
    .meta { color: #64748b; font-size: 0.9rem; margin-bottom: 24px; }
  </style>
</head>
<body>
  <h1>HEEDKEA Terms of Service</h1>
  <p class="meta">Last updated: November 2026 · Contact: <a href="mailto:heedkea@gmail.com">heedkea@gmail.com</a></p>
  <h2>1. Medical Disclaimer</h2>
  <p>HEEDKEA is a personal wellness and chronic-health tracking companion. It is not a medical device and does not provide medical diagnoses or replace professional healthcare advice. Always consult a qualified clinician for medical decisions or emergencies.</p>
  <h2>2. Subscriptions</h2>
  <p>HEEDKEA PRO subscriptions auto-renew unless cancelled at least 24 hours before the end of the current billing period via your Google Play or Apple ID account settings.</p>
  <h2>3. Contact</h2>
  <p>Questions? Email <a href="mailto:heedkea@gmail.com">heedkea@gmail.com</a>.</p>
</body>
</html>`);
});

app.use("/api", router);

app.use((_req: Request, res: Response) => {
  res.status(404).json({ ok: false, error: "not_found", message: "Not found." });
});

// Central error handler: bad JSON / oversized bodies / CORS rejections are
// client errors with clean JSON; anything else is a 500 with no stack leak.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
app.use((err: Error & { status?: number; type?: string }, req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) return;
  const status =
    err.type === "entity.too.large" ? 413 : err.type === "entity.parse.failed" ? 400 : err.status ?? 500;
  if (status >= 500) {
    req.log?.error({ err }, "Unhandled server error");
  }
  res.status(status).json({
    ok: false,
    error: status === 413 ? "payload_too_large" : status === 400 ? "invalid_json" : status === 403 ? "forbidden" : "server_error",
    message:
      status === 413
        ? "Request body too large. AI scans accept up to about 4.5 MB \u2014 try a smaller or compressed photo."
        : status === 400
          ? "Request body is not valid JSON."
          : status === 403
            ? "Origin not allowed."
            : "Something went wrong on the server.",
  });
});

export default app;
