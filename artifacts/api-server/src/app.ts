import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { pinoHttp } from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";
import { rateLimit } from "./lib/security.js";

const app: Express = express();
app.disable("x-powered-by");

// Behind Render/Railway/a load balancer, req.ip must come from the proxy
// chain — but only as many hops as we actually trust, otherwise clients can
// spoof x-forwarded-for and dodge rate limits. Default: trust 1 hop (the
// PaaS edge). Set TRUST_PROXY=0 when the server is directly exposed, or to
// the real hop count behind additional proxies.
const trustProxyRaw = process.env.TRUST_PROXY;
const trustProxy =
  trustProxyRaw === undefined ? 1 : trustProxyRaw === "true" ? true : trustProxyRaw === "false" ? false : Number(trustProxyRaw);
app.set("trust proxy", Number.isNaN(trustProxy as number) ? 1 : trustProxy);

// CORS: exact origins only. No wildcard *.replit.app / *.supabase.co (anyone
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
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin) ||
        (!isProduction && /^exp:\/\//.test(origin)); // Expo Go, dev only
      if (allowed) {
        callback(null, true);
      } else {
        const err = new Error("Origin not allowed") as Error & { status?: number };
        err.status = 403;
        callback(err);
      }
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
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

// JSON bodies carry base64 meal/lab images for the AI vision proxy, so the
// cap must fit a phone photo; per-route rate limits bound the abuse cost.
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || "8mb" }));
app.use(express.urlencoded({ extended: false, limit: "100kb" }));

// Global ceiling on top of the stricter per-route limits.
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    maxAuthed: 600,
    maxAnonymous: 300,
    message: "Too many requests. Please wait and try again.",
  }),
);

app.get("/privacy", (_req, res) => {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>HEEDKEA — Privacy Policy</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; max-width: 760px; margin: 40px auto; padding: 0 20px; color: #1e293b; line-height: 1.6; }
    h1 { color: #4f46e5; } h2 { margin-top: 28px; font-size: 1.15rem; }
    .meta { color: #64748b; font-size: 0.9rem; margin-bottom: 24px; }
  </style>
</head>
<body>
  <h1>HEEDKEA Privacy Policy</h1>
  <p class="meta">Last updated: November 2026 · Contact: <a href="mailto:heedkea@gmail.com">heedkea@gmail.com</a></p>
  <h2>1. Data We Collect</h2>
  <p>HEEDKEA stores the health metrics you choose to log (glucose, blood pressure, heart rate, meals, medications, and caregiver contacts). You may use the app in private local-only mode on your device or enable optional cloud sync via Supabase.</p>
  <h2>2. How We Use Your Data</h2>
  <p>Your data is used solely to display trends, power optional AI wellness insights you request, and send emergency alerts to caregivers you explicitly designate. We never sell your health data or share it with advertisers or data brokers.</p>
  <h2>3. Security & Encryption</h2>
  <p>All data is encrypted in transit (TLS) and at rest. Sensitive local credentials (such as your app PIN) are stored in hardware-backed secure storage.</p>
  <h2>4. Your Rights & Data Deletion</h2>
  <p>You can export or permanently delete your account and all cloud/local data at any time from Settings → Delete Account, or by emailing <a href="mailto:heedkea@gmail.com">heedkea@gmail.com</a>.</p>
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
        ? "Request body too large."
        : status === 400
          ? "Request body is not valid JSON."
          : status === 403
            ? "Origin not allowed."
            : "Something went wrong on the server.",
  });
});

export default app;
