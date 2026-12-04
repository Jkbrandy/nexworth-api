import type { NextFunction, Request, Response } from "express";
import { corsOrigins } from "../config/env.js";

/**
 * CSRF guard. The session cookie is SameSite=None, so another site can make a
 * signed-in browser send requests here; CORS only stops it reading the reply.
 * Browsers always attach Origin to cross-site writes, so reject unknown ones.
 * Requests without Origin (the Paystack webhook, server tools) aren't browser
 * cross-site requests and pass through.
 */
export function originCheck(req: Request, res: Response, next: NextFunction) {
  const origin = req.get("origin");
  if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && origin && !corsOrigins.includes(origin)) {
    return res.status(403).json({ error: "Request origin not allowed" });
  }
  next();
}
