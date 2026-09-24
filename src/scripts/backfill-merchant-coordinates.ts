/**
 * Resolves real coordinates for existing merchant locations that predate
 * resolveLocationCoordinates (see merchantController.ts) — anything still
 * sitting at the schema's [0, 0] placeholder. Safe to re-run: a location
 * that resolves to real coordinates is skipped on future runs, and one that
 * still can't be resolved (e.g. a text-search link with no business match)
 * is left at [0, 0] to retry later.
 *
 * Usage: npm run backfill:merchant-coordinates
 */
import { connectDB } from "../config/db.js";
import { Merchant } from "../models/Merchant.js";
import { resolveMapsUrlCoordinates } from "../utils/mapsUrl.js";
import mongoose from "mongoose";

async function backfill() {
  await connectDB();

  const merchants = await Merchant.find({
    "locations.mapsUrl": { $exists: true },
    "locations.coordinates.coordinates": [0, 0],
  });

  let resolved = 0;
  let unresolved = 0;

  for (const merchant of merchants) {
    for (const location of merchant.locations) {
      if (!location.mapsUrl || !location.coordinates) continue;
      if (location.coordinates.coordinates[0] !== 0 || location.coordinates.coordinates[1] !== 0) continue;

      const coords = await resolveMapsUrlCoordinates(location.mapsUrl);
      if (!coords) {
        unresolved += 1;
        continue;
      }

      location.coordinates.coordinates = [coords.lng, coords.lat];
      resolved += 1;
    }
    if (merchant.isModified()) await merchant.save();
  }

  console.log(`[backfill:merchant-coordinates] done — ${resolved} resolved, ${unresolved} still unresolved.`);
  await mongoose.disconnect();
}

backfill().catch((err) => {
  console.error("[backfill:merchant-coordinates] failed:", err);
  process.exit(1);
});
