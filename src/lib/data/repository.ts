/**
 * Read access to the verified data snapshot.
 *
 * The snapshot is produced by scripts/build_snapshot.py from the official
 * government download plus OpenStreetMap coordinates. It is read only at runtime:
 * the application never invents a record to fill a gap.
 */

import rawSnapshot from "@/data/mandi-snapshot.json";
import type { CommodityCoverage, Snapshot } from "@/lib/domain/types";

const snapshot = rawSnapshot as unknown as Snapshot;

export function getSnapshot(): Snapshot {
  return snapshot;
}

export function listCommodities(): CommodityCoverage[] {
  return Object.values(snapshot.commodities).sort((a, b) =>
    a.commodity.localeCompare(b.commodity),
  );
}

export function findCommodity(name: string): CommodityCoverage | null {
  const target = name.trim().toLowerCase();
  return (
    Object.values(snapshot.commodities).find(
      (c) => c.commodity.trim().toLowerCase() === target,
    ) ?? null
  );
}

export interface Origin {
  label: string;
  latitude: number;
  longitude: number;
  precision: "locality" | "district";
  matchedAs: "district" | "market";
  displayName?: string;
}

function normalise(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

/**
 * Resolve a place name the farmer typed to coordinates we actually hold.
 * Returns null rather than guessing a location.
 */
export function resolveOrigin(query: string): Origin | null {
  const target = normalise(query);
  if (!target) return null;

  // The structured farmer form is explicitly a district selector. Prefer an
  // exact district match before trying market names so "Mumbai" means the
  // Mumbai district centre, while an explicit "APMC Mumbai" still resolves
  // to the market.
  for (const district of Object.values(snapshot.districts)) {
    if (normalise(district.name) === target) {
      return {
        label: district.name,
        latitude: district.latitude,
        longitude: district.longitude,
        precision: "district",
        matchedAs: "district",
        displayName: district.locationDisplayName,
      };
    }
  }

  for (const market of Object.values(snapshot.markets)) {
    const name = normalise(market.name);
    const bare = name.replace(/^apmc\s+/, "").replace(/\s*\(.*?\)\s*/g, "").trim();
    if (name === target || bare === target) {
      return {
        label: market.name.trim(),
        latitude: market.latitude,
        longitude: market.longitude,
        precision: market.locationPrecision,
        matchedAs: "market",
        displayName: market.locationDisplayName,
      };
    }
  }

  // Allow "Nashik district" and similar phrasing.
  const stripped = target.replace(/\s+district$/, "");
  if (stripped !== target) return resolveOrigin(stripped);

  return null;
}

export function listOrigins(): Origin[] {
  const fromDistricts = Object.values(snapshot.districts).map((district) => ({
    label: district.name,
    latitude: district.latitude,
    longitude: district.longitude,
    precision: "district" as const,
    matchedAs: "district" as const,
    displayName: district.locationDisplayName,
  }));
  return fromDistricts.sort((a, b) => a.label.localeCompare(b.label));
}

export function snapshotMeta() {
  return {
    observationDates: snapshot.observationDates,
    retrievedAt: snapshot.retrieval.retrievedAt,
    generatedAt: snapshot.generatedAt,
    accepted: snapshot.retrieval.accepted,
    rejected: snapshot.retrieval.rejected,
    rejectionReasons: snapshot.retrieval.rejectionReasons,
    source: snapshot.source,
    geoSource: snapshot.geoSource,
    marketCount: Object.keys(snapshot.markets).length,
    districtCount: Object.keys(snapshot.districts).length,
    commodityCount: Object.keys(snapshot.commodities).length,
  };
}
