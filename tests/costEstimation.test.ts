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
    expect(result!.hamali!.sourceName).toBe("Agricultural Produce Market Committee, Lasalgaon");
    expect(result!.hamali!.sourceOrganization).toBe("Agricultural Produce Market Committee, Lasalgaon");
    expect(result!.hamali!.sourceUrl).toBe("https://apmclasalgaon.com/eng/market-size.php");
    expect(result!.hamali!.observationDate).toBeUndefined();
    expect(result!.hamali!.retrievedAt).toBe("2026-12-14");
    expect(result!.hamali!.evidenceAgeClass).toBe("UNKNOWN");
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

describe("Issue 1 - Record level provenance", () => {
  it("1. Exact Pune Onion benchmark preserves CCI URL", () => {
    const result = estimateHamaliAndWeighing({
      market: "Pune",
      district: "Pune",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result.hamali).not.toBeNull();
    expect(result!.hamali!.sourceUrl).toBe("https://www.cci.gov.in/images/marketstudie/en/docs1652438188.pdf");
    expect(result!.hamali!.sourceOrganization).toBe("Competition Commission of India");
    expect(result!.hamali!.sourceName).toBe("Competition Commission of India");
  });

  it("2. Exact Pune Onion benchmark preserves observationDate 2012", () => {
    const result = estimateHamaliAndWeighing({
      market: "Pune",
      district: "Pune",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result!.hamali!.observationDate).toBe("2012");
  });

  it("3. Exact Lasalgaon benchmark preserves its own source metadata", () => {
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result!.hamali!.sourceUrl).toBe("https://apmclasalgaon.com/eng/market-size.php");
    expect(result!.hamali!.sourceOrganization).toBe("Agricultural Produce Market Committee, Lasalgaon");
    expect(result!.hamali!.observationDate).toBeUndefined();
    expect(result!.hamali!.retrievedAt).toBe("2026-12-14");
    expect(result!.hamali!.evidenceAgeClass).toBe("UNKNOWN");
    expect(result!.hamali!.confidence).toBe("high");
  });
});

describe("Issue 2 - Historical data classification", () => {
  it("4. A historical benchmark is visibly classified as historical", () => {
    const result = estimateHamaliAndWeighing({
      market: "Pune",
      district: "Pune",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result!.hamali!.evidenceAgeClass).toBe("HISTORICAL");
    expect(result!.hamali!.observationDate).toBe("2012");
  });

  it("4b. Lasalgaon with no observation date is classified UNKNOWN", () => {
    const result = estimateHamaliAndWeighing({
      market: "Lasalgaon",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
    });
    expect(result!.hamali!.evidenceAgeClass).toBe("UNKNOWN");
    expect(result!.hamali!.observationDate).toBeUndefined();
  });
});

describe("Issue 3 - Geographic comparability", () => {
  const nashikLocations = {
    Nashik: { latitude: 19.9975, longitude: 73.7898 },
    Kolhapur: { latitude: 16.7050, longitude: 74.2433 },
  };

  it("5. Regional estimation excludes distant markets outside geographic threshold", () => {
    // Nashik target has no exact "Nashik" market record.
    // Same-district Nashik markets: Lasalgaon, Pimpalgaon Baswant, Yeola, Washi.
    // Kolhapur (~380km from Nashik) is outside 150km threshold and must be excluded.
    const result = estimateHamaliAndWeighing({
      market: "Nashik",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
      marketLocations: nashikLocations,
    });
    expect(result.hamali).not.toBeNull();
    const sources = result!.hamali!.contributingSources!;
    const markets = sources.map((s) => s.market);
    expect(markets).not.toContain("Kolhapur");
    // Same-district markets should be present
    expect(markets).toContain("Lasalgaon");
    expect(markets).toContain("Pimpalgaon Baswant");
  });

  it("6. Regional estimate exposes every contributing source URL", () => {
    const result = estimateHamaliAndWeighing({
      market: "Nashik",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
      marketLocations: nashikLocations,
    });
    const sources = result!.hamali!.contributingSources!;
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) {
      expect(src.sourceUrl).toBeDefined();
      expect(src.sourceUrl.length).toBeGreaterThan(0);
      expect(src.market).toBeDefined();
      expect(src.district).toBeDefined();
      expect(src.rate).toBeDefined();
      expect(src.sourceOrganization).toBeDefined();
      expect(src.sourceTier).toBeDefined();
      expect(src.retrievedAt).toBeDefined();
      expect(src.confidence).toBeDefined();
    }
  });

  it("7. Regional estimate exposes every contributing observation date", () => {
    const result = estimateHamaliAndWeighing({
      market: "Nashik",
      district: "Nashik",
      commodity: "Onion",
      quantityQuintal: 200,
      marketLocations: nashikLocations,
    });
    const sources = result!.hamali!.contributingSources!;
    expect(sources.length).toBeGreaterThan(0);
    for (const src of sources) {
      expect(src.observationDate).toBeDefined();
      // CCI records have observationDate "2012"; Lasalgaon has null (no date recorded)
      expect(["2012", null]).toContain(src.observationDate);
    }
  });

  it("8. Target district affects comparator selection", () => {
    // Pune district target: Pune has exact match → no regional estimate needed
    // But for a market in Ahmednagar district without exact record:
    const ahmednagarLocations = {
      Ahmednagar: { latitude: 19.1000, longitude: 74.7500 },
      Kolhapur: { latitude: 16.7050, longitude: 74.2433 },
    };
    const result = estimateHamaliAndWeighing({
      market: "Shrirampur",
      district: "Ahmednagar",
      commodity: "Onion",
      quantityQuintal: 200,
      marketLocations: ahmednagarLocations,
    });
    expect(result.hamali).not.toBeNull();
    const sources = result!.hamali!.contributingSources!;
    const markets = sources.map((s) => s.market);
    // Same-district Ahmednagar markets: Ahmednagar, Sangamner
    expect(markets).toContain("Ahmednagar");
    expect(markets).toContain("Sangamner");
    // Kolhapur (~430km from Ahmednagar) is outside 150km → excluded
    expect(markets).not.toContain("Kolhapur");
  });

  it("9. Mixed historical/current regional evidence is explicitly labelled", () => {
    // Kolhapur has observationDate 2025-04-09 (CURRENT), others are 2012 (HISTORICAL).
    // For a target with no same-district and no nearby markets, historical fallback
    // includes all CCI records → classified HISTORICAL because any historical source
    // makes the estimate HISTORICAL.
    const farLocations = {
      Nagpur: { latitude: 21.1498, longitude: 79.0821 },
      Kolhapur: { latitude: 16.7050, longitude: 74.2433 },
    };
    const result = estimateHamaliAndWeighing({
      market: "Nagpur",
      district: "Nagpur",
      commodity: "Onion",
      quantityQuintal: 200,
      marketLocations: farLocations,
    });
    expect(result.hamali).not.toBeNull();
    // Nagpur has no same-district onion records, Kolhapur is ~550km away (excluded)
    // So historical fallback kicks in with all 2012 CCI records → HISTORICAL
    expect(result!.hamali!.evidenceAgeClass).toBe("HISTORICAL");
    expect(result!.hamali!.notes).toContain("historical");
  });
});