import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env.js";

/**
 * Rejects requests without a valid Cloudflare Turnstile token. Does nothing
 * until TURNSTILE_SECRET_KEY is set.
 */
export async function requireTurnstile(req: Request, res: Response, next: NextFunction) {
  if (!env.TURNSTILE_SECRET_KEY) return next();

  const token = req.body?.turnstileToken;
  if (typeof token !== "string" || !token) {
    return res.status(400).json({ error: "Please complete the security check" });
  }

  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token }),
      signal: AbortSignal.timeout(10_000),
    });
    const result = (await response.json()) as { success?: boolean };
    if (!result.success) {
      return res.status(400).json({ error: "Security check failed. Please try again." });
    }
  } catch (err) {
    console.error("Turnstile verification failed", err);
    return res.status(502).json({ error: "We couldn't run the security check. Please try again shortly." });
  }

  next();
}
