import rateLimit from "express-rate-limit";

// Guards the public verification endpoint against credential-ID enumeration,
// per the brief's explicit anti-enumeration requirement (§7.4).
export const verificationRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many verification attempts. Please try again shortly." },
});

// Password guessing and code emails. Keyed per account (or per login attempt)
// as well as per IP, so users behind one shared proxy IP don't exhaust each
// other's allowance.
export const loginRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `${req.ip}:${String(req.body?.email ?? req.body?.challengeToken ?? "").toLowerCase()}`,
  message: { error: "Too many sign-in attempts. Please try again in a few minutes." },
});

// Per IP, for unauthenticated account creation and token redemption, and for
// code sending (which costs money per SMS/email). A fresh limiter per route
// so one flow doesn't use up another's allowance.
export const sensitiveRateLimit = () =>
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Please try again in a few minutes." },
  });
