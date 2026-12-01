import express, { type Express } from "express";
import cors from "cors";
import { pinoHttp } from "pino-http";
import router from "./routes/index.js";
import { logger } from "./lib/logger.js";

const app: Express = express();

// ISSUE-026: Restrict CORS to known origins only
const ALLOWED_ORIGINS = [
  /^https?:\/\/localhost(:\d+)?$/,           // local dev
  /^exp:\/\//,                                // Expo Go
  /^https:\/\/.*\.supabase\.co$/,            // Supabase
  /^https:\/\/.*\.replit\.app$/,             // Replit deployment
  process.env.CORS_ALLOWED_ORIGIN,           // custom production domain via env
].filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (mobile apps, curl, Postman)
      if (!origin) return callback(null, true);
      const allowed = ALLOWED_ORIGINS.some((pattern) =>
        pattern instanceof RegExp ? pattern.test(origin) : origin === pattern,
      );
      if (allowed) {
        callback(null, true);
      } else {
        callback(new Error(`CORS: Origin '${origin}' not allowed`));
      }
    },
    methods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "x-heedkea-key"],
    credentials: true,
  }),
);

// Basic security headers for API & portal responses
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  next();
});

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req: any) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res: any) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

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
  <p>Your data is used solely to display trends, power optional AI wellness insights (de-identified before processing), and send emergency alerts to caregivers you explicitly designate. We never sell your health data or share it with advertisers or data brokers.</p>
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

export default app;
