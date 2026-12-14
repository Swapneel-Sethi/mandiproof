/**
 * OSRM routing provider.
 *
 * Uses the public OSRM demo server's table service, which returns driving distances
 * from one origin to many destinations in a single request. That keeps the load on a
 * free public service low: one request per farmer decision, not one per market.
 *
 * If the service fails, every route is reported unavailable. A straight line
 * distance is never substituted, because that would silently understate transport
 * cost and change the winning market.
 */

import type { MarketLocation, RouteResult, RouteTable } from "@/lib/domain/types";
import { type RouteProvider, type RouteRequest, unavailableRoute } from "./provider";

const OSRM_BASE =
  process.env.OSRM_BASE_URL ?? "https://router.project-osrm.org";
const REQUEST_TIMEOUT_MS = 12_000;

/** Coordinates are rounded for cache keys so the same decision is served from memory. */
const cache = new Map<string, RouteResult>();

function cacheKey(lat: number, lon: number, market: string): string {
  return `${lat.toFixed(4)},${lon.toFixed(4)}->${market}`;
}

interface OsrmTableResponse {
  code?: string;
  distances?: Array<Array<number | null>>;
}

export class OsrmRouteProvider implements RouteProvider {
  readonly name = "OSRM over OpenStreetMap";

  async routeMany({ origin, markets }: RouteRequest): Promise<RouteTable> {
    const table: RouteTable = {};

    const pending = markets.filter((market) => {
      const key = cacheKey(origin.latitude, origin.longitude, market.name);
      const hit = cache.get(key);
      if (hit) table[market.name] = hit;
      return !hit;
    });

    if (pending.length === 0) return table;

    const coordinates = [
      `${origin.longitude},${origin.latitude}`,
      ...pending.map((market) => `${market.longitude},${market.latitude}`),
    ].join(";");

    const url = `${OSRM_BASE}/table/v1/driving/${coordinates}?sources=0&annotations=distance`;

    let payload: OsrmTableResponse | null = null;
    let failure: string | null = null;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        failure = `Routing service returned HTTP ${response.status}`;
      } else {
        payload = (await response.json()) as OsrmTableResponse;
        if (payload.code !== "Ok") {
          failure = `Routing service returned ${payload.code ?? "an unknown error"}`;
        }
      }
    } catch (error) {
      failure =
        error instanceof Error && error.name === "AbortError"
          ? "Routing service timed out"
          : "Routing service could not be reached";
    } finally {
      clearTimeout(timer);
    }

    console.info(
      JSON.stringify({
        event: "routing.request",
        provider: this.name,
        origin: origin.label,
        markets: pending.length,
        ok: failure === null,
        failure,
      }),
    );

    if (failure || !payload?.distances?.[0]) {
      for (const market of pending) {
        table[market.name] = unavailableRoute(
          market.name,
          `${failure ?? "Routing service returned no distances"}. Distance is shown as unavailable rather than approximated.`,
        );
      }
      return table;
    }

    const distances = payload.distances[0];
    pending.forEach((market, index) => {
      const metres = distances[index + 1];
      let result: RouteResult;
      if (metres === null || metres === undefined) {
        result = unavailableRoute(
          market.name,
          "No drivable route exists between the origin and this market on the OpenStreetMap network.",
        );
      } else {
        const distanceKm = Math.round((metres / 1000) * 10) / 10;
        result = {
          market: market.name,
          distanceKm,
          provenance: {
            dataClass: "DERIVED",
            sourceName: "OpenStreetMap road network via OSRM",
            sourceOrganization: "OpenStreetMap contributors, routing by OSRM",
            sourceUrl: "https://project-osrm.org/",
            dataset: "OSRM table service, driving profile",
            observationDate: new Date().toISOString().slice(0, 10),
            retrievedAt: new Date().toISOString(),
            originalValue: `${metres} metres`,
            unit: "KM",
            transformation: "Driving distance divided by 1000 and rounded to 0.1 km",
            calculation: `Road distance ${origin.label} to ${market.name.trim()}`,
            confidence: market.locationPrecision === "locality" ? "high" : "medium",
            notes:
              market.locationPrecision === "locality"
                ? `Market coordinates resolved to ${market.locationDisplayName ?? market.name}.`
                : `Market coordinates resolved only to district centre (${market.district}), so this distance is approximate.`,
          },
        };
        cache.set(cacheKey(origin.latitude, origin.longitude, market.name), result);
      }
      table[market.name] = result;
    });

    return table;
  }
}

export function createRouteProvider(): RouteProvider {
  return new OsrmRouteProvider();
}
