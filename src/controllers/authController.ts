import crypto from "node:crypto";
import type { Request, Response } from "express";
import { z } from "zod";
import { User, type UserDoc } from "../models/User.js";
import { Merchant } from "../models/Merchant.js";
import { hashPassword, comparePassword } from "../utils/password.js";
import { startSession, cookieOptions } from "../utils/session.js";
import { getOnboardingStep } from "../utils/onboarding.js";
import { zodErrorMessage } from "../utils/zodError.js";
import { hashResetToken } from "../utils/resetToken.js";
import { sendWelcomeEmail, sendLoginCodeEmail } from "../utils/email.js";
import { generateOtp, hashOtp } from "../utils/otp.js";
import { env } from "../config/env.js";
import type { AuthedRequest } from "../middleware/auth.js";

const MAX_CODE_ATTEMPTS = 5;
const MAX_CODE_SENDS = 4; // the first email plus three resends
const RESEND_COOLDOWN_MS = 60 * 1000;

async function serializeUser(user: UserDoc) {
  // Merchant-only fields: contact verification (this login) and application
  // status (the Merchant record it manages) gate different things — see
  // requireMerchantContactVerified and merchantOfferController.createMyOffer.
  const merchant = user.merchantId ? await Merchant.findById(user.merchantId).select("status") : null;

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone: user.phone,
    dob: user.dob,
    photoUrl: user.photoUrl,
    status: user.status,
    rejectionReason: user.rejectionReason,
    role: user.role,
    country: user.country,
    onboardingStep: getOnboardingStep(user),
    notificationPreferences: user.notificationPreferences,
    merchantId: user.merchantId ? String(user.merchantId) : undefined,
    merchantContactVerified: user.merchantId ? Boolean(user.contactVerifiedAt) : undefined,
    merchantStatus: merchant?.status,
  };
}

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(8),
  phone: z.string().min(6),
});

export async function register(req: Request, res: Response) {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: zodErrorMessage(parsed.error) });
  }

  const { name, email, password, phone } = parsed.data;

  const existing = await User.findOne({ email });
  if (existing) {
    return res.status(409).json({ error: "An account with this email already exists" });
  }

  const passwordHash = await hashPassword(password);
  const user = await User.create({
    name,
    email,
    passwordHash,
    phone,
    status: "pending",
  });

  const expiresAt = startSession(req, res, { sub: user.id, role: "user" });

  // Best-effort — a delivery hiccup shouldn't fail a signup that already succeeded.
  sendWelcomeEmail(user.email, user.name).catch((err) => console.error("sendWelcomeEmail failed", err));

  return res.status(201).json({ user: await serializeUser(user), expiresAt });
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function login(req: Request, res: Response) {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: zodErrorMessage(parsed.error) });
  }

  const { email, password } = parsed.data;
  const user = await User.findOne({ email }).select("+passwordHash");
  if (!user) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  const valid = await comparePassword(password, user.passwordHash);
  if (!valid) {
    return res.status(401).json({ error: "Invalid email or password" });
  }

  // The password alone doesn't sign anyone in — email a code first.
  const challengeToken = crypto.randomBytes(32).toString("hex");
  const { code, codeHash, expiresAt } = generateOtp();

  try {
    await sendLoginCodeEmail(user.email, user.name, code);
  } catch (err) {
    console.error("sendLoginCodeEmail failed", err);
    return res.status(502).json({ error: "We couldn't email your sign-in code. Please try again shortly." });
  }

  await User.updateOne(
    { _id: user._id },
    {
      loginChallengeHash: hashOtp(challengeToken),
      loginCodeHash: codeHash,
      loginCodeExpiresAt: expiresAt,
      loginCodeSentAt: new Date(),
      loginCodeSends: 1,
      loginCodeAttempts: 0,
    },
  );

  return res.json({ challengeToken, maskedEmail: maskEmail(user.email) });
}

function maskEmail(email: string) {
  const [local = "", domain = ""] = email.split("@");
  return `${local.slice(0, 2)}•••@${domain}`;
}

const verifyLoginSchema = z.object({
  challengeToken: z.string().min(1),
  code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code"),
});

export async function verifyLogin(req: Request, res: Response) {
  const parsed = verifyLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: zodErrorMessage(parsed.error) });
  }
  const loginChallengeHash = hashOtp(parsed.data.challengeToken);

  // Count the attempt atomically before comparing, so parallel requests can't
  // get more than MAX_CODE_ATTEMPTS guesses.
  const pending = await User.findOneAndUpdate(
    { loginChallengeHash, loginCodeExpiresAt: { $gt: new Date() }, loginCodeAttempts: { $lt: MAX_CODE_ATTEMPTS } },
    { $inc: { loginCodeAttempts: 1 } },
    { new: true },
  ).select("+loginCodeHash");
  if (!pending) {
    return res.status(410).json({ error: "This code has expired or had too many attempts. Please sign in again." });
  }
  if (hashOtp(parsed.data.code) !== pending.loginCodeHash) {
    return res.status(400).json({ error: "Incorrect code" });
  }

  // Single use: only the request that clears the challenge gets a session.
  const user = await User.findOneAndUpdate(
    { _id: pending._id, loginChallengeHash },
    {
      $unset: {
        loginChallengeHash: 1,
        loginCodeHash: 1,
        loginCodeExpiresAt: 1,
        loginCodeSentAt: 1,
        loginCodeSends: 1,
        loginCodeAttempts: 1,
      },
    },
    { new: true },
  );
  if (!user) {
    return res.status(410).json({ error: "This code was already used. Please sign in again." });
  }

  const expiresAt = startSession(req, res, { sub: user.id, role: user.role as "user" | "admin" | "merchant" });

  return res.json({ user: await serializeUser(user), expiresAt });
}

const resendLoginSchema = z.object({ challengeToken: z.string().min(1) });

export async function resendLoginCode(req: Request, res: Response) {
  const parsed = resendLoginSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: zodErrorMessage(parsed.error) });
  }

  // Attempts are deliberately not reset — a resend doesn't buy more guesses.
  const { code, codeHash, expiresAt } = generateOtp();
  const user = await User.findOneAndUpdate(
    {
      loginChallengeHash: hashOtp(parsed.data.challengeToken),
      loginCodeSentAt: { $lte: new Date(Date.now() - RESEND_COOLDOWN_MS) },
      loginCodeSends: { $lt: MAX_CODE_SENDS },
    },
    { loginCodeHash: codeHash, loginCodeExpiresAt: expiresAt, loginCodeSentAt: new Date(), $inc: { loginCodeSends: 1 } },
    { new: true },
  );
  if (!user) {
    return res.status(429).json({ error: "Wait a minute before asking for another code, or sign in again." });
  }

  try {
    await sendLoginCodeEmail(user.email, user.name, code);
  } catch (err) {
    console.error("sendLoginCodeEmail failed", err);
    return res.status(502).json({ error: "We couldn't email your sign-in code. Please try again shortly." });
  }

  return res.status(204).send();
}

const setPasswordSchema = z.object({
  token: z.string().min(1),
  password: z.string().min(8),
});

export async function setPassword(req: Request, res: Response) {
  const parsed = setPasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: zodErrorMessage(parsed.error) });
  }

  const tokenHash = hashResetToken(parsed.data.token);
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetTokenExpiresAt: { $gt: new Date() },
  }).select("+passwordResetTokenHash +passwordResetTokenExpiresAt");

  if (!user) {
    return res.status(400).json({ error: "This link is invalid or has expired" });
  }

  user.passwordHash = await hashPassword(parsed.data.password);
  user.passwordResetTokenHash = undefined;
  user.passwordResetTokenExpiresAt = undefined;
  await user.save();

  const expiresAt = startSession(req, res, { sub: user.id, role: user.role as "user" | "admin" | "merchant" });

  return res.json({ user: await serializeUser(user), expiresAt });
}

export async function logout(_req: Request, res: Response) {
  res.clearCookie(env.COOKIE_NAME, cookieOptions);
  return res.status(204).send();
}

export async function me(req: AuthedRequest, res: Response) {
  const user = await User.findById(req.userId);
  if (!user) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  return res.json({ user: await serializeUser(user), expiresAt: req.tokenExpiresAt });
}

/** Re-issues a fresh token/cookie for the current session — used by the "Stay logged in" prompt. */
export async function refreshSession(req: AuthedRequest, res: Response) {
  const expiresAt = startSession(req, res, { sub: req.userId!, role: req.userRole! });
  return res.json({ expiresAt });
}
