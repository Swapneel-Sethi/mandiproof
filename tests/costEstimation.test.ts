/**
 * Cost estimation tests.
 *
 * Tests the deterministic estimation layer for transport, hamali, and weighing
 * costs. All fixtures use real published benchmark data (DPIIT 2025, MSAMB
 * market committee tariffs) with correct precision and provenance.
 *
 * No synthetic production data is placed in src/data/. All test data is
 * synthetic and exists only in this test file.
 */

import { describe, expect, it } from "vitest";
import {
  estimateTransport,
  estimateTransportForQuantity,
  estimateHamaliAndWeighing,
  buildCostEstimateProfile,
} from "@/lib/domain/costEstimation";
import type { EvidenceMode, FarmerInputs } from "@/lib/domain/types";

const RETRIEVED_AT = "2026-12-14";

describe("estimateTransport - DPIIT distance-class PTPK", () => {
  it("uses distance class PTPK directly without vehicle multiplier", () => {
    // 201-500 km distance class: ₹3.31/t-km
    // 0.20 tonnes × 202.8 km × ₹3.31/t-km = ₹134.07 → ₹134
    const result = estimateTransport({
      distanceKm: 202.8,
      quantityKg: 200,
      commodity: "Onion",
    });
    expect(result).not.toBeNull();
    expect(result!.value).toBe(Math.round(202.8 * 0.2 * 3.31));
    expect(result!.sourceName).toBe("DPIIT Assessment of Logistics Cost in India, September 2025");
    expect(result!.sourceOrganization).toBe("Department for Promotion of Industry and Internal Trade (DPIIT), Government of India");
    expect(result!.confidence).toBe("medium");
    expect(result!.estimateBasis).toContain("DPIIT road freight per-tonne-per-km benchmark by distance class");
  });

  it("does not multiply vehicle PTPK by distance class PTPK", () => {
    // If vehicle PTPK were multiplied, 0.2t × 202.8km × 11.03 × 3.31/3.78 would be very different
    // from just 0.2t × 202.8km × 3.31. The test verifies distance-class-only pricing.
    const result = estimateTransport({
      distanceKm: 202.8,
      quantityKg: 200,
      commodity: "Onion",
    });
    expect(result).not.toBeNull();
    // With distance-class-only: 202.8 × 0.2 × 3.31 = 134.07 → ₹134
    expect(result!.value).toBe(Math.round(202.8 * 0.2 * 3.31));
    // NOT vehicle×distance: 202.8 × 0.2 × 11.03 × 3.31/3.78 ≈ 396
    expect(result!.value).not.toBe(Math.round(202.8 * 0.2 * 11.03 * (3.31 / 3.78)));
  });

  it("short distance uses higher per-tonne rate", () => {
    const short = estimateTransport({ distanceKm: 50, quantityKg: 200, commodity: "Onion" });
    const long = estimateTransport({ distanceKm: 3000, quantityKg: 200, commodity: "Onion" });
    // Short distance has higher per-km rate (7.14 vs 2.71)
    expect(short!.originalValue).toContain("7.14");
    expect(long!.originalValue).toContain("2.71");
  });

  it("returns null for invalid inputs", () => {
    expect(estimateTransport({ distanceKm: 0, quantityKg: 200, commodity: "Onion" })).toBeNull();
    expect(estimateTransport({ distanceKm: 100, quantityKg: 0, commodity: "Onion" })).toBeNull();
    expect(estimateTransport({ distanceKm: -1, quantityKg: 200, commodity: "Onion" })).toBeNull();
  });
});

describe("estimateTransportForQuantity - quintal input", () => {
  it("converts quintals to kilograms before estimation", () => {
    // 2 quintals = 200 kg, 202.8 km distance class 201-500: ₹3.31/t-km
    // 0.2 tonnes × 202.8 km × ₹3.31/t-km = ₹134.07 → ₹134
    const result = estimateTransportForQuantity({
      distanceKm: 202.8,
      quantityQuintal: 2,
      commodity: "Onion",
    });
    expect(result).not.toBeNull();
    expect(result!.value).toBe(Math.round(202.8 * 0.2 * 3.31));
  });

  it("returns null for zero or negative quintals", () => {
    expect(estimateTransportForQuantity({ distanceKm: 100, quantityQuintal: 0, commodity: "Onion" })).toBeNull();
    expect(estimateTransportForQuantity({ distanceKm: 100, quantityQuintal: -5, commodity: "Onion" })).toBeNull();
  });
});

describe("estimateHamaliAndWeighing - market-specific tariffs only", () => {
  it("uses market-specific tariff for Lasalgaon onion", () => {
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result.hamali).not.toBeNull();
    expect(result.hamali!.value).toBe(680); // ₹3.40 × 200 quintals = ₹680
    expect(result!.hamali!.unit).toBe("INR");
    expect(result!.hamali!.originalValue).toContain("₹3.40 per quintal");
    expect(result!.hamali!.sourceName).toContain("Maharashtra APMC market committee bylaws");
    expect(result!.hamali!.estimateBasis).toContain("APMC market committee tariff / bye-law rate");

    expect(result.weighing).not.toBeNull();
    expect(result.weighing!.value).toBe(540); // ₹2.70 × 200 quintals = ₹540
    expect(result.weighing!.unit).toBe("INR");
    expect(result!.weighing!.originalValue).toContain("₹2.70 per quintal");
  });

  it("market-specific tariff does not apply to different commodity", () => {
    // Lasalgaon onion tariff should not apply to Apple
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Apple",
      quantityQuintal: 200,
    });
    expect(result.hamali).toBeNull();
    expect(result.weighing).toBeNull();
  });

  it("market-specific tariff does not apply to different market", () => {
    // Nagpur onion has no exact market record; gets regional estimate from
    // comparable markets (not Lasalgaon's ₹3.40/q copied statewide)
    const result = estimateHamaliAndWeighing({
      market: "Nagpur",
      district: "Nagpur",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    // Regional estimate exists (not null, not fabricated)
    expect(result.hamali).not.toBeNull();
    expect(result.weighing).not.toBeNull();
    // The regional median is NOT Lasalgaon's ₹3.40/q
    expect(result.hamali!.originalValue).not.toContain("₹3.40 per quintal");
    expect(result.hamali!.notes).toContain("comparable");
    // Pune market has its own CCI record (exact match), not Lasalgaon's rate
    const pune = estimateHamaliAndWeighing({
      market: "Pune",
      district: "Pune",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(pune.hamali!.value).toBe(720); // ₹3.60 × 200 = ₹720 (Pune's own CCI rate)
    expect(pune.hamali!.originalValue).toBe("₹3.60 per quintal");
  });

  it("per-quintal rate is not rounded before multiplication", () => {
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    // ₹3.40 × 200 quintals = ₹680 final cost, not Math.round(3.40)=3 × 200 = 600
    expect(result.hamali!.value).toBe(680);
    expect(result.weighing!.value).toBe(540);
  });
});

describe("buildCostEstimateProfile - evidence mode", () => {
  const baseInputs = (overrides: Partial<FarmerInputs> = {}): FarmerInputs => ({
    commodity: "Onion",
    quantityKg: 200,
    originLabel: "Nashik",
    originLat: 20.0112,
    originLon: 73.7902,
    originPrecision: "district",
    variety: "Local",
    freightRatePerKm: null,
    quotedFreightTotalsByMarket: {},
    hamaliPerQuintal: null,
    weighingPerQuintal: null,
    marketFeePercent: null,
    commissionPercent: null,
    storageTotal: null,
    storageDays: null,
    ...overrides,
  });

  it("all estimated → ESTIMATED evidence mode", () => {
    const inputs = baseInputs({ freightRatePerKm: null, hamaliPerQuintal: null, weighingPerQuintal: null });
    // We need a route with distance to test this properly, but for now just check
    // the profile builder logic with distance available
    const profile = buildCostEstimateProfile({
      distanceKm: 202.8,
      quantityKg: 200,
      quantityQuintal: 2,
      commodity: "Onion",
      market: "Lasalgaon",
      district: "Nashik",
      userProvided: { transport: null, hamali: null, weighing: null },
    });
    expect(profile.evidenceMode).toBe("ESTIMATED");
    expect(profile.transport).not.toBeNull();
    expect(profile.hamali).not.toBeNull();
    expect(profile.weighing).not.toBeNull();
    expect(profile.verifiedComponents).toHaveLength(0);
  });

  it("user-provided transport overrides estimate → MIXED mode", () => {
    const profile = buildCostEstimateProfile({
      distanceKm: 202.8,
      quantityKg: 200,
      quantityQuintal: 2,
      commodity: "Onion",
      market: "Lasalgaon",
      district: "Nashik",
      userProvided: { transport: 500, hamali: null, weighing: null },
    });
    expect(profile.evidenceMode).toBe("MIXED");
    expect(profile.transport).toBeNull(); // user provided, no estimate
    expect(profile.hamali).not.toBeNull(); // estimated
    expect(profile.verifiedComponents).toContain("transport");
    expect(profile.estimatedComponents.some((e) => e.key === "hamali")).toBe(true);
  });

  it("all user-provided → USER_PROVIDED evidence mode", () => {
    const profile = buildCostEstimateProfile({
      distanceKm: 202.8,
      quantityKg: 200,
      quantityQuintal: 2,
      commodity: "Onion",
      market: "Lasalgaon",
      district: "Nashik",
      userProvided: { transport: 500, hamali: 10, weighing: 5 },
    });
    expect(profile.evidenceMode).toBe("USER_PROVIDED");
    expect(profile.transport).toBeNull();
    expect(profile.hamali).toBeNull();
    expect(profile.weighing).toBeNull();
    expect(profile.verifiedComponents).toHaveLength(3);
  });
});

describe("CostEstimate unit semantics", () => {
  it("hamali estimate uses INR_PER_QUINTAL unit for rate", () => {
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result.hamali!.unit).toBe("INR"); // Final measure is in INR (total)
    // But the provenance originalValue should state per-quintal rate
    expect(result.hamali!.originalValue).toBe("₹3.40 per quintal");
    expect(result.hamali!.value).toBe(680); // ₹3.40 × 200 quintals
    expect(result.hamali!.calculation).toContain("per quintal × 200 quintals");
  });

  it("weighing estimate uses INR_PER_QUINTAL rate concept", () => {
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result.weighing!.originalValue).toBe("₹2.70 per quintal");
    expect(result.weighing!.value).toBe(540); // ₹2.70 × 200 quintals
    expect(result.weighing!.calculation).toContain("per quintal × 200 quintals");
  });
});