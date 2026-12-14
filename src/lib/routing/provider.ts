/**
 * Routing provider interface.
 *
 * The engine depends on this interface, not on a vendor. Swapping OSRM for another
 * router means implementing `RouteProvider` and changing one factory line.
 */

import type { MarketLocation, Provenance, RouteResult, RouteTable } from "@/lib/domain/types";

export interface RouteRequest {
  origin: { latitude: number; longitude: number; label: string };
  markets: MarketLocation[];
}

export interface RouteProvider {
  readonly name: string;
  routeMany(request: RouteRequest): Promise<RouteTable>;
}

export function unavailableRoute(market: string, reason: string): RouteResult {
  const provenance: Provenance = {
    dataClass: "UNAVAILABLE",
    sourceName: "OpenStreetMap road network via OSRM",
    sourceOrganization: "OpenStreetMap contributors, routing by OSRM",
    sourceUrl: "https://project-osrm.org/",
    transformation: reason,
    notes: reason,
    unit: "KM",
  };
  return { market, distanceKm: null, provenance };
}
