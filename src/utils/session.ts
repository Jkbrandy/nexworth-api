import crypto from "node:crypto";
import type { CookieOptions, Request, Response } from "express";
import { env } from "../config/env.js";
import { decodeTokenExpiry, signToken, SESSION_IDLE_MS } from "./jwt.js";

// The client (Vercel) and API live on different domains, which browsers
// treat as cross-site — SameSite=Lax cookies are never attached to
// cross-site fetch/XHR requests (only to top-level navigations), so the
// session cookie from login would silently never reach the API on the very
// next request. SameSite=None is required for that, which in turn requires
// Secure (browsers reject None without it) — Chromium-family browsers treat
// http://localhost as a trustworthy origin, so this still works for local
// dev against http://localhost.
export const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "none",
};

/**
 * What a session is tied to: the browser's user-agent and the caller's IP.
 * Behind a reverse proxy, req.ip is only the real client when
 * TRUST_PROXY_HOPS is set (see app.ts).
 */
export function clientFingerprint(req: Request) {
  return crypto
    .createHmac("sha256", env.JWT_SECRET)
    .update(JSON.stringify([req.get("user-agent") ?? "", req.ip ?? ""]))
    .digest("hex");
}

/** Issues (or renews) the session cookie, valid for one idle window. Returns its expiry. */
export function startSession(req: Request, res: Response, user: { sub: string; role: "user" | "admin" | "merchant" }) {
  const token = signToken({ ...user, fp: clientFingerprint(req) });
  res.cookie(env.COOKIE_NAME, token, { ...cookieOptions, maxAge: SESSION_IDLE_MS });
  return decodeTokenExpiry(token);
}
