import { env } from "../config/env.js";
import { PricingConfig } from "../models/PricingConfig.js";
import type { MARKETS } from "../models/User.js";

// Default pricing if an admin hasn't edited /admin/settings yet. UK is billed in
// USD because Paystack doesn't support GBP.
export const DEFAULT_PRICING: Record<"GH" | "UK", { amount: number; currency: "GHS" | "USD" }> = {
  GH: { amount: env.PRICE_GH_AMOUNT, currency: "GHS" },
  UK: { amount: env.PRICE_UK_AMOUNT, currency: "USD" },
};

export async function getOrCreatePricing(market: (typeof MARKETS)[number]) {
  const existing = await PricingConfig.findOne({ market });
  if (existing) return existing;
  return PricingConfig.create({ market, ...DEFAULT_PRICING[market] });
}
