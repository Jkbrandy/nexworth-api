import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.string().default("4000"),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  MONGODB_URI: z.string().min(1, "MONGODB_URI is required"),
  JWT_SECRET: z.string().min(1, "JWT_SECRET is required"),
  // Number of reverse proxies in front of the API (0 when directly exposed).
  // Sessions are bound to the client IP, which is only visible with this set.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(0),
  // Reserved for a future refresh-token increment — not used by the current
  // single-access-token auth flow.
  JWT_REFRESH_SECRET: z.string().optional(),
  JWT_REFRESH_EXPIRE: z.string().optional(),
  COOKIE_NAME: z.string().default("nxw_session"),
  CLOUDINARY_CLOUD_NAME: z.string().min(1, "CLOUDINARY_CLOUD_NAME is required"),
  CLOUDINARY_API_KEY: z.string().min(1, "CLOUDINARY_API_KEY is required"),
  CLOUDINARY_API_SECRET: z.string().min(1, "CLOUDINARY_API_SECRET is required"),
  PAYSTACK_SECRET_KEY: z.string().min(1, "PAYSTACK_SECRET_KEY is required"),
  PAYSTACK_PUBLIC_KEY: z.string().min(1, "PAYSTACK_PUBLIC_KEY is required"),
  RESEND_API_KEY: z.string().min(1, "RESEND_API_KEY is required"),
  RESEND_FROM_EMAIL: z.string().min(1, "RESEND_FROM_EMAIL is required"),
  // Optional until the FlockText account/credentials exist — SMS sending
  // degrades to a clear per-recipient failure until both are set.
  FLOCKTEXT_API_KEY: z.string().optional(),
  FLOCKTEXT_SENDER_ID: z.string().optional(),
  // The SMS sent to a member when their KYC is approved (see
  // adminController.approveUser) — configurable so it can be edited (e.g.
  // shortened for cost, translated) without a code deploy.
  SMS_KYC_APPROVED_MESSAGE: z
    .string()
    .default("You're verified! Complete payment to activate your digital discount card."),
  // Cloudflare Turnstile. Optional — the bot check is skipped while unset.
  TURNSTILE_SECRET_KEY: z.string().optional(),
  // Starting annual card fee per market. Used only to create a market's price
  // the first time; after that, admin settings are authoritative.
  PRICE_GH_AMOUNT: z.coerce.number().positive().default(99), // GHS
  PRICE_UK_AMOUNT: z.coerce.number().positive().default(12), // USD
  CLIENT_URL: z.string().default("http://localhost:3000"),
  // Comma-separated extra origins allowed to call the API (e.g. a Vercel
  // preview/production URL) beyond CLIENT_URL, which stays the one used for
  // building links in emails.
  CORS_ORIGINS: z.string().optional(),
});

export const env = envSchema.parse(process.env);

export const corsOrigins = [env.CLIENT_URL, ...(env.CORS_ORIGINS?.split(",") ?? [])].map((origin) =>
  origin.trim().replace(/\/+$/, ""),
);
