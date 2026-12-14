import { NextResponse } from "next/server";
import { findCommodity, getSnapshot, resolveOrigin } from "@/lib/data/repository";
import { computeDecision, selectCandidates } from "@/lib/domain/engine";
import type { FarmerInputs, MarketLocation } from "@/lib/domain/types";
import { createRouteProvider } from "@/lib/routing/osrm";
import { normaliseUnit, unitToKg } from "@/lib/domain/measures";

export const runtime = "nodejs";

/**
 * Machine readable form of a decision, so a judge can verify a recommendation
 * without reading the interface. The response contains the full provenance graph.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const commodityQuery = url.searchParams.get("commodity") ?? "";
  const originQuery = url.searchParams.get("origin") ?? "";
  const qtyRaw = url.searchParams.get("qty");
  const unit = normaliseUnit(url.searchParams.get("unit"));

  const commodity = findCommodity(commodityQuery);
  const origin = resolveOrigin(originQuery);
  const quantity = qtyRaw === null ? null : Number(qtyRaw);

  if (!commodity || !origin || quantity === null || !Number.isFinite(quantity) || quantity <= 0) {
    return NextResponse.json(
      {
        ok: false,
        error:
          "commodity, origin and qty are required. commodity must exist in the snapshot and origin must resolve to a district or market.",
        supported: {
          commodities: Object.keys(getSnapshot().commodities).length,
          origins: Object.keys(getSnapshot().districts).length,
        },
      },
      { status: 400 },
    );
  }

  if (!unit) {
    return NextResponse.json(
      { ok: false, error: "unit must be kg, quintal or tonne" },
      { status: 400 },
    );
  }

  const quantityKg = unitToKg(quantity, unit);
  const snapshot = getSnapshot();
  const candidates = selectCandidates(snapshot, commodity.commodity, url.searchParams.get("variety"));

  const markets: MarketLocation[] = [];
  const seen = new Set<string>();
  for (const obs of candidates) {
    const market = snapshot.markets[obs.market];
    if (market && !seen.has(obs.market)) {
      seen.add(obs.market);
      markets.push(market);
    }
  }

  const numericParam = (name: string): number | null => {
    const raw = url.searchParams.get(name);
    if (raw === null || raw.trim() === "") return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };

  const inputs: FarmerInputs = {
    commodity: commodity.commodity,
    quantityKg,
    originLabel: origin.label,
    originLat: origin.latitude,
    originLon: origin.longitude,
    originPrecision: origin.precision,
    variety: url.searchParams.get("variety"),
    freightRatePerKm: numericParam("rate"),
    quotedFreightTotalsByMarket: {},
    hamaliPerQuintal: numericParam("hamali"),
    weighingPerQuintal: numericParam("weighing"),
    marketFeePercent: numericParam("fee"),
    commissionPercent: numericParam("comm"),
    storageTotal: numericParam("storage"),
    storageDays: null,
  };

  const routes = await createRouteProvider().routeMany({
    origin: { latitude: origin.latitude, longitude: origin.longitude, label: origin.label },
    markets,
  });

  const decision = computeDecision(snapshot, inputs, routes);

  return NextResponse.json({
    ok: true,
    inputs,
    winner: decision.winner,
    runnerUp: decision.runnerUp,
    definitiveRanked: decision.definitiveRanked,
    partialRanked: decision.partialRanked,
    comparisonGroups: decision.comparisonGroups,
    comparisonStatus: decision.comparisonStatus,
    excluded: decision.excluded,
    contributions: decision.contributions,
    costSpectrum: decision.costSpectrum,
    rankingBasis: decision.rankingBasis,
    caveats: decision.caveats,
    snapshot: decision.snapshot,
  });
}
