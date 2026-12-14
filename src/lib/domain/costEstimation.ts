/**
 * Cost estimation layer for MandiProof.
 *
 * Produces evidence-backed ESTIMATED values for seller-borne cost components
 * (transport, hamali/handling, weighing/measurement) when the farmer has not
 * supplied a user-provided value. Every estimate carries full provenance:
 * source, organization, URL, dataset, retrieval date, calculation, inputs,
 * confidence, estimate basis, and uncertainty range where defensible.
 *
 * No arbitrary magic numbers. Every rate comes from a cited benchmark:
 *   - DPIIT Assessment of Logistics Cost in India (September 2025) for road
 *     freight per tonne per km by distance class.
 *   - Maharashtra APMC market committee tariff sheets (e.g. Lasalgaon, Nashik)
 *     for hamali and weighing charges.
 *
 * Estimates are deterministic: same origin, destination, quantity, commodity
 * → same estimate.
 *
 * No unsupported uncertainty ranges are invented. No nationwide fallback rates
 * are used. Market-specific tariffs apply only to their own market and
 * commodity; nothing is propagated to other markets or commodities.
 */

import type {
  CostEstimate,
  CostEstimateProfile,
  EvidenceMode,
  Measure,
  Provenance,
  Unit,
} from "./types";
import {
  derived,
  estimated,
  unavailable,
  userProvided,
  KG_PER_QUINTAL,
} from "./measures";

import freightBenchmarkJson from "@/lib/data/freight-benchmarks.json";
import apmcCostBenchmarkJson from "@/lib/data/apmc-cost-benchmarks.json";

const RETRIEVED_AT = "2026-12-14";

/** Load class determined from shipment quantity. */
interface LoadClass {
  label: string;
  minTons: number;
  maxTons: number | null;
  vehicleType: string;
}

/** Vehicle class selection based on shipment quantity (tonnes). Used only to
 * document which vehicle type would be appropriate; the rate itself comes from
 * the DPIIT distance-class PTPK table, not from a per-vehicle PTPK table. */
const LOAD_CLASSES: LoadClass[] = [
  { label: "Small load", minTons: 0, maxTons: 1, vehicleType: "LCV" },
  { label: "Medium load", minTons: 1, maxTons: 9, vehicleType: "Medium Truck" },
  { label: "Large load", minTons: 9, maxTons: 18, vehicleType: "Heavy Truck" },
  { label: "Full truckload", minTons: 18, maxTons: null, vehicleType: "Multi-axle Truck" },
];

type DistanceClassRecord = {
  class: string;
  ptpk: number;
};

type FreightBenchmarkJson = {
  source: string;
  sourceOrganization: string;
  sourceUrl: string;
  studyAuthor: string;
  retrievedAt: string;
  observedAt: string;
  method: string;
  distanceClasses: DistanceClassRecord[];
};

type ApmcMarketRecord = {
  market: string;
  district: string;
  commodity: string;
  hamaliPerQuintal: number;
  weighingPerQuintal: number;
  marketFeePercent: number;
  commissionPercent: number;
  sourceUrl: string;
  retrievedAt: string;
  observationDate: string | null;
  confidence: string;
  sourceTier: string;
  notes: string;
};

type ApmcCostBenchmarkJson = {
  id: string;
  source: string;
  sourceOrganization: string;
  sourceUrl: string;
  legalBasis: string;
  retrievedAt: string;
  method: string;
  payerRules: Record<string, string>;
  markets: ApmcMarketRecord[];
};

const FB = freightBenchmarkJson as FreightBenchmarkJson;
const APMC = apmcCostBenchmarkJson as ApmcCostBenchmarkJson;

/** Determine load class from quantity in tons. */
function loadClassFor(quantityTons: number): LoadClass {
  for (const lc of LOAD_CLASSES) {
    if (quantityTons >= lc.minTons && (lc.maxTons === null || quantityTons <= lc.maxTons)) {
      return lc;
    }
  }
  return LOAD_CLASSES[LOAD_CLASSES.length - 1];
}

/** Determine distance class from road distance in km. */
function distanceClassFor(distanceKm: number): DistanceClassRecord {
  for (const dc of FB.distanceClasses) {
    const parts = dc.class.split("-");
    const low = Number(parts[0]);
    const high = parts[1] ? Number(parts[1]) : Infinity;
    if (distanceKm >= low && distanceKm <= high) {
      return dc;
    }
  }
  return FB.distanceClasses[FB.distanceClasses.length - 1];
}

/** Build provenance for an estimate. */
function estimateProvenance({
  sourceName,
  sourceOrganization,
  sourceUrl,
  dataset,
  calculation,
  inputs,
  confidence,
  estimateBasis,
  notes,
  unit,
}: {
  sourceName: string;
  sourceOrganization: string;
  sourceUrl: string;
  dataset: string;
  calculation: string;
  inputs: string[];
  confidence: "high" | "medium" | "low";
  estimateBasis: string;
  notes: string;
  unit: Unit;
}): Provenance {
  return {
    dataClass: "ESTIMATED",
    sourceName,
    sourceOrganization,
    sourceUrl,
    dataset,
    observationDate: undefined,
    retrievedAt: RETRIEVED_AT,
    originalValue: undefined,
    unit,
    transformation: calculation,
    calculation,
    inputs,
    confidence,
    notes: `${estimateBasis}. ${notes}`,
  };
}

/**
 * Estimate transport cost for a shipment from origin to a market.
 *
 * Model: distance_km × quantity_tonnes × distanceClassPtpk
 *
 * Uses the DPIIT distance-class PTPK table directly (per-tonne-per-km by
 * distance band). Vehicle/load class is documented separately as a capacity
 * selection aid only; it does not modify the rate. The DPIIT source does not
 * state that vehicle PTPK should be multiplied by distance-class PTPK.
 *
 * No uncertainty range is fabricated; if the source does not provide one,
 * uncertaintyRange is null.
 */
export function estimateTransport({
  distanceKm,
  quantityKg,
  commodity,
}: {
  distanceKm: number;
  quantityKg: number;
  commodity: string;
}): CostEstimate | null {
  if (distanceKm <= 0 || quantityKg <= 0) return null;

  const quantityTons = quantityKg / 1000;
  const lc = loadClassFor(quantityTons);
  const dc = distanceClassFor(distanceKm);

  const value = Math.round(distanceKm * quantityTons * dc.ptpk);

  const inputs = [
    `distance:${distanceKm.toFixed(1)}km`,
    `quantity:${quantityKg}kg (${quantityTons.toFixed(2)}t)`,
    `distanceClass:${dc.class} (${dc.ptpk} ₹/t-km)`,
    `vehicleClass:${lc.vehicleType}`,
  ];

  const calculation = `${distanceKm.toFixed(1)} km × ${quantityTons.toFixed(2)} tonnes × ₹${dc.ptpk} per tonne-km`;

  return {
    key: "transport",
    label: "Transport",
    value,
    unit: "INR",
    dataClass: "ESTIMATED",
    sourceName: FB.source,
    sourceOrganization: FB.sourceOrganization,
    sourceUrl: FB.sourceUrl,
    dataset: `${FB.source} (${FB.studyAuthor})`,
    observationDate: FB.observedAt,
    retrievedAt: RETRIEVED_AT,
    originalValue: `${dc.ptpk} ₹/t-km (${dc.class})`,
    transformation: calculation,
    calculation,
    inputs,
    confidence: "medium",
    estimateBasis:
      "DPIIT road freight per-tonne-per-km benchmark by distance class",
    uncertaintyRange: undefined,
    notes: `Estimated from DPIIT logistics cost assessment. Distance: ${distanceKm.toFixed(1)} km. Load: ${quantityTons.toFixed(2)} t (${lc.label}, ${lc.vehicleType}). Distance class: ${dc.class} (₹${dc.ptpk}/t-km). Actual freight may vary with route, return-load availability, and market conditions.`,
  };
}

/**
 * Estimate transport cost for a given quantity in quintals.
 * quantityQuintal is the shipment size; the per-quintal rate is applied.
 */
export function estimateTransportForQuantity({
  distanceKm,
  quantityQuintal,
  commodity,
}: {
  distanceKm: number;
  quantityQuintal: number;
  commodity: string;
}): CostEstimate | null {
  if (distanceKm <= 0 || quantityQuintal <= 0) return null;

  const quantityKg = quantityQuintal * KG_PER_QUINTAL;
  return estimateTransport({ distanceKm, quantityKg, commodity });
}

/**
 * Estimate hamali and weighing charges from APMC market committee tariff data.
 *
 * Evidence hierarchy (strongest first):
 *   1. Exact market record (official APMC tariff or verified source)
 *   2. Regional multi-market estimate (median of comparable same-commodity markets)
 *   3. Unavailable (no evidence at all)
 *
 * Never generalises one market's tariff to another market or commodity.
 * Never invents a statewide fallback rate.
 */
export function estimateHamaliAndWeighing({
  market,
  district,
  commodity,
  quantityQuintal,
}: {
  market: string;
  district: string;
  commodity: string;
  quantityQuintal: number;
}): {
  hamali: CostEstimate | null;
  weighing: CostEstimate | null;
} {
  const marketRecord = APMC.markets.find(
    (m) =>
      m.market.toLowerCase() === market.toLowerCase() &&
      m.district.toLowerCase() === district.toLowerCase() &&
      m.commodity.toLowerCase() === commodity.toLowerCase(),
  );

  const hamali =
    marketRecord?.hamaliPerQuintal != null
      ? buildHamaliWeighingEstimate(
          "hamali",
          "Hamali / handling / loading",
          marketRecord.hamaliPerQuintal,
          marketRecord,
          market,
          commodity,
          quantityQuintal,
        )
      : buildRegionalEstimate(
          "hamali",
          "Hamali / handling / loading",
          commodity,
          quantityQuintal,
          market,
          district,
        );

  const weighing =
    marketRecord?.weighingPerQuintal != null
      ? buildHamaliWeighingEstimate(
          "weighing",
          "Weighing / measurement",
          marketRecord.weighingPerQuintal,
          marketRecord,
          market,
          commodity,
          quantityQuintal,
        )
      : buildRegionalEstimate(
          "weighing",
          "Weighing / measurement",
          commodity,
          quantityQuintal,
          market,
          district,
        );

  return { hamali, weighing };
}

/**
 * Build a regional multi-market estimate when no exact market tariff exists.
 *
 * Uses the median of all comparable same-commodity market records as the
 * selected value. Preserves full provenance: sample markets, count, min, max,
 * median, selected value, geographic scope, commodity scope, observation dates,
 * source URLs.
 *
 * No statewide constant is ever used. If no comparable market records exist
 * for the commodity, the estimate is null (unavailable).
 */
function buildRegionalEstimate(
  key: "hamali" | "weighing",
  label: string,
  commodity: string,
  quantityQuintal: number,
  targetMarket: string,
  targetDistrict: string,
): CostEstimate | null {
  const rateField = key === "hamali" ? "hamaliPerQuintal" : "weighingPerQuintal";

  const comparables = APMC.markets.filter(
    (m) =>
      m.commodity.toLowerCase() === commodity.toLowerCase() &&
      m[rateField] != null &&
      // Exclude the target market itself (it has no exact record)
      !(m.market.toLowerCase() === targetMarket.toLowerCase() &&
        m.district.toLowerCase() === targetDistrict.toLowerCase()),
  );

  if (comparables.length === 0) return null;

  const rates = comparables
    .map((m) => m[rateField]!)
    .sort((a, b) => a - b);

  const count = rates.length;
  const min = rates[0];
  const max = rates[count - 1];
  const median =
    count % 2 === 1
      ? rates[Math.floor(count / 2)]
      : (rates[count / 2 - 1] + rates[count / 2]) / 2;

  const selectedValue = Math.round(median * quantityQuintal);

  const sampleMarkets = comparables.map((m) => ({
    market: m.market,
    district: m.district,
    rate: m[rateField],
    sourceUrl: m.sourceUrl,
    sourceTier: m.sourceTier,
    observationDate: m.observationDate,
  }));

  const confidence: "high" | "medium" | "low" =
    count >= 5 ? "medium" : count >= 3 ? "low" : "low";

  return {
    key,
    label,
    value: selectedValue,
    unit: "INR",
    dataClass: "ESTIMATED",
    sourceName: APMC.source,
    sourceOrganization: APMC.sourceOrganization,
    sourceUrl: APMC.sourceUrl,
    dataset: `${APMC.source} (${APMC.legalBasis})`,
    observationDate: undefined,
    retrievedAt: "2026-12-14",
    originalValue: `median ₹${median.toFixed(2)} per quintal from ${count} comparable APMC${count === 1 ? "" : "s"}`,
    transformation: `median ₹${median.toFixed(2)} per quintal × ${quantityQuintal} quintals = ₹${selectedValue}`,
    calculation: `median ₹${median.toFixed(2)} per quintal × ${quantityQuintal} quintals`,
    inputs: [
      `rate:median ₹${median.toFixed(2)} ₹/quintal`,
      `market:${targetMarket}`,
      `commodity:${commodity}`,
      `sampleCount:${count}`,
      `range:₹${min.toFixed(2)} to ₹${max.toFixed(2)}`,
    ],
    confidence,
    estimateBasis:
      "Regional multi-market estimate from comparable APMC tariff records",
    uncertaintyRange: { low: Math.round(min * quantityQuintal), high: Math.round(max * quantityQuintal) },
    notes: `Regional estimate derived from ${count} comparable Maharashtra APMC tariff record${count === 1 ? "" : "s"} for ${commodity}. Sample markets: ${sampleMarkets.map((s) => s.market).join(", ")}. Observed range: ₹${min.toFixed(2)} to ₹${max.toFixed(2)}/quintal. Selected: median ₹${median.toFixed(2)}/quintal. Confidence: ${confidence}. This is NOT a statewide rate — it is derived only from comparable markets with published tariffs for this commodity.`,
  };
}

function buildHamaliWeighingEstimate(
  key: "hamali" | "weighing",
  label: string,
  perQuintal: number,
  source: {
    confidence: string;
    basis?: string;
    notes?: string;
  },
  market: string,
  commodity: string,
  quantityQuintal: number,
): CostEstimate | null {
  if (perQuintal == null) return null;

  // Per-quintal rate multiplied by quantity in quintals. No rounding of the
  // per-quintal rate before multiplication; round only the final rupee total.
  const value = Math.round(perQuintal * quantityQuintal);

  const confidenceMap: Record<string, "high" | "medium" | "low"> = {
    high: "high",
    medium: "medium",
    low: "low",
  };

  return {
    key,
    label,
    value,
    unit: "INR",
    dataClass: "ESTIMATED",
    sourceName: APMC.source,
    sourceOrganization: APMC.sourceOrganization,
    sourceUrl: APMC.sourceUrl,
    dataset: `${APMC.source} (${APMC.legalBasis})`,
    observationDate: APMC.retrievedAt,
    retrievedAt: RETRIEVED_AT,
    originalValue: `₹${perQuintal.toFixed(2)} per quintal`,
    transformation: `₹${perQuintal.toFixed(2)} per quintal`,
    calculation: `₹${perQuintal.toFixed(2)} per quintal × ${quantityQuintal} quintals`,
    inputs: [`rate:${perQuintal.toFixed(2)} ₹/quintal`, `market:${market}`, `commodity:${commodity}`],
    confidence: confidenceMap[source.confidence] ?? "low",
    estimateBasis: source.basis ?? "APMC market committee tariff / bye-law rate",
    notes: `Estimated from ${APMC.sourceOrganization} published tariff. Market: ${market}. Commodity: ${commodity}. ${source.notes ?? ""} Actual charges may vary by APMC committee and transaction type.`,
  };
}

/**
 * Build a complete CostEstimateProfile for a market.
 *
 * userProvided values take precedence over estimates. When a user value is
 * provided for a component, no estimate is produced for that component.
 */
export function buildCostEstimateProfile({
  distanceKm,
  quantityKg,
  quantityQuintal,
  commodity,
  market,
  district,
  userProvided,
}: {
  distanceKm: number | null;
  quantityKg: number;
  quantityQuintal: number;
  commodity: string;
  market: string;
  district: string;
  userProvided: {
    transport: number | null;
    hamali: number | null;
    weighing: number | null;
  };
}): CostEstimateProfile {
  const estimatedTransport =
    userProvided.transport != null
      ? null
      : distanceKm != null
      ? estimateTransportForQuantity({
          distanceKm,
          quantityQuintal,
          commodity,
        })
      : null;

  const { hamali, weighing } = estimateHamaliAndWeighing({
    market,
    district,
    commodity,
    quantityQuintal,
  });

  const estimatedHamali = userProvided.hamali != null ? null : hamali;
  const estimatedWeighing = userProvided.weighing != null ? null : weighing;

  const estimatedComponents: CostEstimate[] = [
    estimatedTransport,
    estimatedHamali,
    estimatedWeighing,
  ].filter((e): e is CostEstimate => e != null);

  const verifiedComponents: string[] = [];
  if (userProvided.transport != null) verifiedComponents.push("transport");
  if (userProvided.hamali != null) verifiedComponents.push("hamali");
  if (userProvided.weighing != null) verifiedComponents.push("weighing");

  let evidenceMode: EvidenceMode;
  if (estimatedComponents.length === 0 && verifiedComponents.length > 0) {
    // All components are user-provided overrides.
    evidenceMode = "USER_PROVIDED";
  } else if (estimatedComponents.length > 0 && verifiedComponents.length === 0) {
    // All components are estimated.
    evidenceMode = "ESTIMATED";
  } else if (estimatedComponents.length > 0 && verifiedComponents.length > 0) {
    // Mix of estimated and user-provided.
    evidenceMode = "MIXED";
  } else {
    // No components at all (should not happen in practice).
    evidenceMode = "USER_PROVIDED";
  }

  return {
    transport: estimatedTransport ?? null,
    hamali: estimatedHamali ?? null,
    weighing: estimatedWeighing ?? null,
    evidenceMode,
    estimatedComponents,
    verifiedComponents,
  };
}

export { LOAD_CLASSES };