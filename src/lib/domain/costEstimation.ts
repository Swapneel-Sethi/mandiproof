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
 *     freight per tonne per km by vehicle type and distance class.
 *   - Maharashtra APMC market committee tariff sheets (e.g. Lasalgaon, Nashik)
 *     for hamali and weighing charges.
 *
 * Estimates are deterministic: same origin, destination, quantity, commodity
 * → same estimate.
 */

import type { Measure, Provenance, Unit } from "./types";
import {
  derived,
  estimated,
  unavailable,
  userProvided,
  KG_PER_QUINTAL,
} from "./measures";

import freightBenchmarkJson from "@/lib/data/freight-benchmarks.json";
import apmcCostBenchmarkJson from "@/lib/data/apmc-cost-benchmarks.json";

/** Evidence mode for a market's cost calculation. */
export type EvidenceMode =
  | "VERIFIED" // all farmer-borne costs observed or user-provided
  | "ESTIMATED" // all farmer-borne costs estimated
  | "MIXED" // some observed/user, some estimated
  | "USER_PROVIDED"; // all farmer-borne costs user-provided

export const EVIDENCE_MODE_LABEL: Record<EvidenceMode, string> = {
  VERIFIED: "Verified costs",
  ESTIMATED: "Estimated costs",
  MIXED: "Mixed (observed + estimated)",
  USER_PROVIDED: "Your costs",
};

/** A single estimated cost component with full provenance. */
export interface CostEstimate {
  key: "transport" | "hamali" | "weighing";
  label: string;
  value: number; // rupees, never null for an estimate
  unit: Unit;
  dataClass: "ESTIMATED";
  sourceName: string;
  sourceOrganization: string;
  sourceUrl: string;
  dataset: string;
  observationDate?: string;
  retrievedAt: string;
  originalValue: string;
  transformation: string;
  calculation: string;
  inputs: string[];
  confidence: "high" | "medium" | "low";
  estimateBasis: string;
  uncertaintyRange?: { low: number; high: number };
  notes: string;
}

/** The complete estimate profile for one market. */
export interface CostEstimateProfile {
  transport: CostEstimate | null;
  hamali: CostEstimate | null;
  weighing: CostEstimate | null;
  evidenceMode: EvidenceMode;
  /** All estimated components (non-null entries above). */
  estimatedComponents: CostEstimate[];
  /** All verified/user-provided components (measure.dataClass !== ESTIMATED). */
  verifiedComponents: string[];
}

/** Load class determined from shipment quantity. */
interface LoadClass {
  label: string;
  minTons: number;
  maxTons: number | null;
  capacityTons: number;
  vehicleType: string;
  basePtpk: number;
  confidence: "high" | "medium" | "low";
}

const LOAD_CLASSES: LoadClass[] = [
  {
    label: "Small load",
    minTons: 0,
    maxTons: 1,
    capacityTons: 6,
    vehicleType: "LCV",
    basePtpk: 11.03,
    confidence: "medium",
  },
  {
    label: "Medium load",
    minTons: 1,
    maxTons: 9,
    capacityTons: 9,
    vehicleType: "Medium Truck",
    basePtpk: 3.61,
    confidence: "high",
  },
  {
    label: "Large load",
    minTons: 9,
    maxTons: 18,
    capacityTons: 18,
    vehicleType: "Heavy Truck",
    basePtpk: 2.32,
    confidence: "high",
  },
  {
    label: "Full truckload",
    minTons: 18,
    maxTons: null,
    capacityTons: 35,
    vehicleType: "Multi-axle Truck",
    basePtpk: 2.14,
    confidence: "high",
  },
];

type VehicleTypeRecord = {
  type: string;
  label: string;
  capacityTons: number;
  ptpk: number;
  confidence: string;
  notes?: string;
};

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
  nationalAveragePtpk: number;
  costStructure: Record<string, number>;
  vehicleTypes: VehicleTypeRecord[];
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
  confidence: string;
  notes: string;
};

type ApmcRegionalEstimate = {
  hamaliPerQuintal: number;
  weighingPerQuintal: number;
  marketFeePercent: number;
  commissionPercent: number;
  basis: string;
  confidence: string;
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
  regionalEstimate: ApmcRegionalEstimate;
};

const FB = freightBenchmarkJson as FreightBenchmarkJson;
const APMC = apmcCostBenchmarkJson as ApmcCostBenchmarkJson;

const RETRIEVED_AT = "2026-12-14";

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
 * Model: distance_km × quantity_tonnes × adjusted_ptpk
 *   adjusted_ptpk = vehicle_base_ptpk × (distance_class_ptpk / national_average_ptpk)
 *
 * Vehicle type chosen by shipment quantity (load class).
 * Distance class adjustment captures short-haul premium and long-haul
 * economies of scale from DPIIT Figure 4.13.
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

  // Distance-class adjustment relative to national average (3.78 PTPK).
  const distanceFactor = dc.ptpk / FB.nationalAveragePtpk;
  const adjustedPtpk = lc.basePtpk * distanceFactor;

  const value = Math.round(distanceKm * quantityTons * adjustedPtpk);

  const inputs = [
    `distance:${distanceKm.toFixed(1)}km`,
    `quantity:${quantityKg}kg (${quantityTons.toFixed(2)}t)`,
    `vehicle:${lc.vehicleType} (${lc.basePtpk} ₹/t-km)`,
    `distanceClass:${dc.class} (${dc.ptpk} ₹/t-km)`,
  ];

  const calculation = `${distanceKm.toFixed(1)} km × ${quantityTons.toFixed(2)} tonnes × ₹${adjustedPtpk.toFixed(2)} per tonne-km`;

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
    originalValue: `${lc.basePtpk} ₹/t-km (${lc.vehicleType}) × ${dc.ptpk} ₹/t-km (${dc.class})`,
    transformation: calculation,
    calculation,
    inputs,
    confidence: lc.confidence,
    estimateBasis:
      "DPIIT road freight per-tonne-per-km benchmark by vehicle type and distance class",
    uncertaintyRange: {
      low: Math.round(value * 0.8),
      high: Math.round(value * 1.2),
    },
    notes: `Estimated from DPIIT logistics cost assessment. Vehicle: ${lc.label} (${lc.capacityTons}t, ₹${lc.basePtpk}/t-km). Distance class: ${dc.class} (${dc.ptpk}/t-km). Distance: ${distanceKm.toFixed(1)} km. Load: ${quantityTons.toFixed(2)} t. Actual freight may vary with route, return-load availability, and market conditions.`,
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
 * Prefers a market-specific tariff. Falls back to a regional estimate when no
 * market-specific tariff is available. Never fabricates a statewide rate.
 */
export function estimateHamaliAndWeighing({
  market,
  district,
  commodity,
}: {
  market: string;
  district: string;
  commodity: string;
}): {
  hamali: CostEstimate | null;
  weighing: CostEstimate | null;
} {
  const marketRecord = APMC.markets.find(
    (m) =>
      m.market.toLowerCase() === market.toLowerCase() &&
      m.district.toLowerCase() === district.toLowerCase() &&
      (m.commodity.toLowerCase() === commodity.toLowerCase() ||
        m.commodity.toLowerCase() === "onion" ||
        commodity.toLowerCase() === "onion"),
  );

  const regional = APMC.regionalEstimate;

  const hamali =
    marketRecord?.hamaliPerQuintal != null
      ? buildHamaliWeighingEstimate(
          "hamali",
          "Hamali / handling / loading",
          marketRecord.hamaliPerQuintal,
          marketRecord,
          market,
          commodity,
        )
      : buildHamaliWeighingEstimate(
          "hamali",
          "Hamali / handling / loading",
          regional.hamaliPerQuintal,
          regional,
          market,
          commodity,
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
        )
      : buildHamaliWeighingEstimate(
          "weighing",
          "Weighing / measurement",
          regional.weighingPerQuintal,
          regional,
          market,
          commodity,
        );

  return { hamali, weighing };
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
): CostEstimate | null {
  if (perQuintal == null) return null;

  const value = Math.round(perQuintal); // per quintal, quantity handled at call site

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
    originalValue: `₹${perQuintal} per quintal`,
    transformation: `₹${perQuintal} per quintal`,
    calculation: `₹${perQuintal} per quintal × quantity in quintals`,
    inputs: [`rate:${perQuintal} ₹/quintal`, `market:${market}`, `commodity:${commodity}`],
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
  if (estimatedComponents.length === 0 && verifiedComponents.length === 0) {
    evidenceMode = "USER_PROVIDED";
  } else if (estimatedComponents.length > 0 && verifiedComponents.length === 0) {
    evidenceMode = "ESTIMATED";
  } else if (estimatedComponents.length === 0 && verifiedComponents.length > 0) {
    evidenceMode = "VERIFIED";
  } else {
    evidenceMode = "MIXED";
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
