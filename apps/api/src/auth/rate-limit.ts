import { rateLimit } from "express-rate-limit";

const FIFTEEN_MINUTES = 15 * 60 * 1000;

const shared = {
  windowMs: FIFTEEN_MINUTES,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many attempts, try again later" },
} as const;

export const authIpLimit = rateLimit({ ...shared, limit: 30 });

export const loginEmailLimit = rateLimit({
  ...shared,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.body?.email ?? "").trim().toLowerCase().slice(0, 254),
});
