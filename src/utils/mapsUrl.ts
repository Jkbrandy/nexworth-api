import http from "node:http";
import https from "node:https";

export interface Coordinates {
  lat: number;
  lng: number;
}

const SHORT_LINK_HOSTS = new Set(["maps.app.goo.gl", "goo.gl"]);
const MAX_REDIRECT_HOPS = 5;
const REQUEST_TIMEOUT_MS = 5000;

function isShortLink(url: string): boolean {
  try {
    return SHORT_LINK_HOSTS.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * A Maps share link can embed coordinates several ways depending on how it
 * was generated. `!3d..!4d..` (the pin overlay itself) is preferred when
 * present since `@lat,lng` is just the viewport center, which can drift from
 * the actual pin once the link has been panned/zoomed before sharing.
 */
function extractCoordinates(url: string): Coordinates | null {
  const pin = url.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
  if (pin) return { lat: Number(pin[1]), lng: Number(pin[2]) };

  const patterns = [/@(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&]q=(-?\d+\.\d+),(-?\d+\.\d+)/, /[?&]ll=(-?\d+\.\d+),(-?\d+\.\d+)/];
  for (const pattern of patterns) {
    const match = url.match(pattern);
    if (match) return { lat: Number(match[1]), lng: Number(match[2]) };
  }
  return null;
}

/** One redirect hop — reads just the `Location` header, then drains and discards the body without buffering it. */
function fetchLocationHeader(url: string): Promise<string | null> {
  return new Promise((resolve, reject) => {
    const client = url.startsWith("https:") ? https : http;
    const req = client.get(url, (res) => {
      res.resume();
      resolve(res.headers.location ?? null);
    });
    req.on("error", reject);
    req.setTimeout(REQUEST_TIMEOUT_MS, () => req.destroy(new Error("Timed out resolving Maps link")));
  });
}

async function resolveShortLink(url: string, hops = 0): Promise<string | null> {
  if (hops >= MAX_REDIRECT_HOPS) return null;
  const location = await fetchLocationHeader(url);
  if (!location) return null;

  const next = new URL(location, url).toString();
  return isShortLink(next) ? resolveShortLink(next, hops + 1) : next;
}

/**
 * Best-effort extraction of a lat/lng pair from a Google Maps share link.
 * Long-form URLs (google.com/maps/@lat,lng,zoom, a place link's !3d!4d pin,
 * or ?q=/?ll=lat,lng) embed coordinates directly, parsed with no network
 * call. Short links (maps.app.goo.gl/…, goo.gl/maps/…) redirect to a
 * long-form URL that does — this follows that redirect chain first.
 *
 * A text-search link (.../maps/search/?api=1&query=some+business+name) has
 * no embeddable coordinates and won't resolve — callers should treat a null
 * result as "unknown location", not an error.
 */
export async function resolveMapsUrlCoordinates(mapsUrl: string): Promise<Coordinates | null> {
  const direct = extractCoordinates(mapsUrl);
  if (direct) return direct;

  if (!isShortLink(mapsUrl)) return null;

  try {
    const resolved = await resolveShortLink(mapsUrl);
    return resolved ? extractCoordinates(resolved) : null;
  } catch {
    return null;
  }
}
