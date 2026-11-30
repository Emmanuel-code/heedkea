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

app.use("/api", router);

export default app;
