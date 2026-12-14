/**
 * UI nullability rendering regression tests.
 *
 * Exercises the actual React rendering path (server-side renderToString)
 * for nullable measure states that previously crashed the production
 * /decision route with "Cannot read properties of null (reading 'value')".
 *
 * No new dependencies: uses react-dom/server, already a transitive
 * dependency of the React installation.
 */

import { describe, expect, it } from "vitest";
import React from "react";
import { renderToString } from "react-dom/server";
import {
  ComparisonTable,
  ComparisonGroups,
  WinnerCard,
  WinnerEvidence,
  ContributionTable,
  AssumptionPanel,
} from "@/components/DecisionSections";
import type {
  Measure,
  MarketComparison,
  Decision,
  FarmerInputs,
  CalculationStatus,
  SourceStatus,
  EvidenceMode,
  Snapshot,
} from "@/lib/domain/types";
import { computeDecision, selectCandidates } from "@/lib/domain/engine";
import snapshotJson from "@/data/mandi-snapshot.json";

const snapshot = snapshotJson as unknown as Snapshot;

function marketsFor(commodity: string) {
  const observations = selectCandidates(snapshot, commodity, null);
  const seen = new Set<string>();
  const markets: Array<{ name: string; district: string; latitude: number; longitude: number; locationPrecision: "locality" | "district" }> = [];
  for (const obs of observations) {
    if (!seen.has(obs.market)) {
      seen.add(obs.market);
      const m = snapshot.markets[obs.market];
      markets.push({ name: m.name, district: m.district, latitude: m.latitude, longitude: m.longitude, locationPrecision: m.locationPrecision });
    }
  }
  return markets;
}

function routeTableFor(
  markets: Array<{ name: string; latitude: number; longitude: number }>,
  origin: { lat: number; lon: number },
) {
  const table: Record<string, { market: string; distanceKm: number | null; provenance: any }> = {};
  for (const m of markets) {
    table[m.name] = {
      market: m.name,
      distanceKm: 100,
      provenance: { dataClass: "DERIVED" as const, sourceName: "test", sourceOrganization: "test", unit: "KM" },
    };
  }
  return table;
}

function baseInputs(overrides: Partial<FarmerInputs> = {}): FarmerInputs {
  return {
    commodity: "Onion",
    quantityKg: 2000,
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
  } as FarmerInputs;
}

function measure(value: number | null): Measure {
  return {
    id: "m",
    label: "Test",
    value,
    unit: "INR",
    provenance: {
      dataClass: "DERIVED",
      sourceName: "Test",
      sourceOrganization: "Test",
      calculation: "test",
    },
  } as Measure;
}

function partialRow(netRealization: Measure | null, knownSellerBorneTotal: Measure | null): MarketComparison {
  return {
    market: "Test Market",
    district: "Test District",
    rank: null,
    calculationStatus: "PARTIAL" as CalculationStatus,
    sourceStatus: "SINGLE_SOURCE" as SourceStatus,
    observation: {
      market: "Test Market",
      modalPrice: 1000,
      variety: "Local",
      grade: "Local",
      commodity: "Onion",
      state: "MH",
      district: "Test District",
      arrivalDateRaw: "14/12/2026",
      priceUnit: "INR_PER_QUINTAL",
      sourceRecord: "x",
      observationDate: "2026-12-14",
    },
    location: { name: "Test Market", district: "Test District", latitude: 20, longitude: 75, locationPrecision: "district", geocodeSource: "test" },
    distance: measure(100),
    pricePerQuintal: measure(1000),
    quantityQuintal: 20,
    gross: measure(20000),
    components: [],
    sellerBorneComponents: [],
    buyerBorneComponents: [],
    knownSellerBorneTotal,
    netAfterKnownSellerCosts: measure(0),
    netRealization,
    netPerKg: measure(0),
    netPerQuintal: measure(0),
    missingSellerCosts: [],
    eligible: true,
    varietyComparable: true,
    comparisonGroupKey: "onion|local|local",
    differenceFromWinner: measure(0),
    eligibleForDefinitiveRanking: true,
    evidenceMode: "ESTIMATED" as EvidenceMode,
  } as unknown as MarketComparison;
}

function decisionWithRows(rows: MarketComparison[]): Decision {
  return {
    inputs: { commodity: "Onion", quantityKg: 2000, originLabel: "Nashik" } as FarmerInputs,
    winner: null,
    runnerUp: null,
    definitiveRanked: [],
    partialRanked: rows,
    conflictedMarkets: [],
    excluded: [],
    comparisonGroups: [],
    comparisonStatus: "PARTIAL" as CalculationStatus,
    contributions: [],
    costSpectrum: [],
    grossSpread: null,
    rankingBasis: "test",
    caveats: [],
    snapshot: { observationDates: [], retrievedAt: "2026-12-14", generatedAt: "2026-12-14", sourceName: "test", sourceOrganization: "test", sourceUrl: "test" },
  } as Decision;
}

describe("UI nullability rendering - null netRealization object", () => {
  it("Test A: entire netRealization object is null renders Unavailable, no crash", () => {
    const rows = [partialRow(null, null)];
    const html = renderToString(<ComparisonTable decision={decisionWithRows(rows)} />);
    expect(html).toContain("Unavailable");
  });
});

describe("UI nullability rendering - netRealization value null", () => {
  it("Test B: netRealization object exists but value is null renders Unavailable, no crash", () => {
    const rows = [partialRow(measure(null), null)];
    const html = renderToString(<ComparisonTable decision={decisionWithRows(rows)} />);
    expect(html).toContain("Unavailable");
  });
});

describe("UI nullability rendering - real numerical value", () => {
  it("Test C: netRealization value 12345 renders formatted ₹12,345, no over-fix", () => {
    const rows = [partialRow(measure(12345), null)];
    const html = renderToString(<ComparisonTable decision={decisionWithRows(rows)} />);
    expect(html).toContain("₹12,345");
  });
});

describe("UI nullability rendering - null knownSellerBorneTotal", () => {
  it("Test D: null knownSellerBorneTotal renders Not established, no crash", () => {
    const winner = {
      market: "Test Market",
      district: "Test District",
      rank: 1,
      calculationStatus: "COMPLETE" as CalculationStatus,
      sourceStatus: "SINGLE_SOURCE" as SourceStatus,
      observation: {
        market: "Test Market", modalPrice: 1000, variety: "Local", grade: "Local",
        commodity: "Onion", state: "MH", district: "Test District",
        arrivalDateRaw: "14/12/2026", priceUnit: "INR_PER_QUINTAL", sourceRecord: "x", observationDate: "2026-12-14",
      },
      location: { name: "Test Market", district: "Test District", latitude: 20, longitude: 75, locationPrecision: "district", geocodeSource: "test" },
      distance: measure(100),
      pricePerQuintal: measure(1000),
      quantityQuintal: 20,
      gross: measure(20000),
      components: [],
      sellerBorneComponents: [],
      buyerBorneComponents: [],
      knownSellerBorneTotal: null,
      netAfterKnownSellerCosts: measure(0),
      netRealization: measure(5000),
      netPerKg: measure(250),
      netPerQuintal: measure(250),
      missingSellerCosts: [],
      eligible: true,
      varietyComparable: true,
      comparisonGroupKey: "onion|local|local",
      differenceFromWinner: measure(0),
      eligibleForDefinitiveRanking: true,
      evidenceMode: "ESTIMATED" as EvidenceMode,
    } as unknown as MarketComparison;
    const html = renderToString(<WinnerEvidence winner={winner} />);
    expect(html).toContain("Not established");
  });
});

describe("UI nullability rendering - null winner and runnerUp", () => {
  it("Test E: winner null and runnerUp null renders no content, no crash", () => {
    const html = renderToString(<ContributionTable contributions={[]} winner={null} runnerUp={null} />);
    expect(html).toBe("");
  });
});

describe("UI nullability rendering - Banana production shape", () => {
  it("Test F: Banana decision from Mumbai renders successfully, no winner, costs unavailable", () => {
    const markets = marketsFor("Banana");
    const routes = routeTableFor(markets, { lat: 19.055, lon: 72.8692 });
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Banana",
        quantityKg: 2000,
        originLabel: "Mumbai",
        originLat: 19.055,
        originLon: 72.8692,
        originPrecision: "district",
        variety: null,
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);

    // Render the ComparisonTable path that previously crashed.
    const html = renderToString(<ComparisonTable decision={decision} />);
    // Should render without throwing.
    expect(html.length).toBeGreaterThan(0);
    // No definitive winner declared.
    expect(html).not.toContain("Winner");
    // Net realization shown as unavailable (partial markets).
    expect(html).toContain("Unavailable");
  });
});


describe("UI farmer transport input", () => {
  it("does not expose a freight rate input and explains automatic transport estimation", () => {
    const html = renderToString(
      <AssumptionPanel
        inputs={baseInputs({ freightRatePerKm: 7 })}
        commodityOptions={["Onion"]}
        originOptions={["Nashik"]}
        varietyOptions={["Local"]}
      />,
    );

    expect(html).not.toContain("Freight rate");
    expect(html).not.toContain("per km");
    expect(html).toContain("Transport is estimated automatically");
    expect(html).toContain("evidence-backed freight benchmarks");
  });
});


describe("UI assumption form integration", () => {
  it("keeps all recalculation fields inside the same form and preserves the current origin", () => {
    const html = renderToString(
      <AssumptionPanel
        inputs={baseInputs({
          commodity: "Potato",
          quantityKg: 6700,
          originLabel: "APMC Mumbai",
          hamaliPerQuintal: null,
          weighingPerQuintal: null,
          storageTotal: null,
          marketFeePercent: null,
          commissionPercent: null,
        })}
        originValue="Mumbai"
        commodityOptions={["Onion", "Potato"]}
        originOptions={["Ahilyanagar", "Mumbai", "Nashik"]}
        varietyOptions={["Local", "Other"]}
      />,
    );

    const formStart = html.indexOf("<form");
    const formEnd = html.indexOf("</form>");
    expect(formStart).toBeGreaterThanOrEqual(0);
    expect(formEnd).toBeGreaterThan(formStart);

    for (const field of ['name="commodity"', 'name="qty"', 'name="origin"', 'name="variety"',
      'name="hamali"', 'name="weighing"', 'name="storage"', 'name="fee"', 'name="comm"']) {
      const position = html.indexOf(field);
      expect(position).toBeGreaterThan(formStart);
      expect(position).toBeLessThan(formEnd);
    }

    expect(html).toContain('value="Mumbai" selected');
    expect(html).toContain("Recalculate");
    expect(html).not.toContain("Freight rate");
    expect(html).not.toContain("Leave blank to exclude transport");
  });
});


describe("UI partial decision usefulness", () => {
  it("shows a provisional best market instead of a dead-end when seller costs are incomplete", () => {
    const row = partialRow(null, measure(1729));
    row.market = "Pune(Moshi)";
    row.gross = measure(55000);
    row.netAfterKnownSellerCosts = measure(53271);
    row.missingSellerCosts = ["Hamali / handling / loading", "Weighing / measurement"];

    const decision = decisionWithRows([row]);
    decision.comparisonStatus = "PARTIAL";
    decision.partialRanked = [row];

    const html = renderToString(<WinnerCard decision={decision} />);

    expect(html).toContain("Best available provisional estimate");
    expect(html).toContain("Pune(Moshi)");
    expect(html).toContain("₹53,271");
    expect(html).toContain("Hamali / handling / loading");
    expect(html).toContain("Weighing / measurement");
    expect(html).toContain("Change assumptions");
    expect(html).not.toContain("No market could be ranked");
  });
});


describe("UI variant group provisional state", () => {
  it("shows a provisional best market inside a multi-variant group when costs are incomplete", () => {
    const row = partialRow(null, measure(1729));
    row.market = "APMC Pune";
    row.gross = measure(11000);
    row.netAfterKnownSellerCosts = measure(9289);
    row.missingSellerCosts = ["Hamali / handling / loading", "Weighing / measurement"];
    row.comparisonGroupKey = "apple|other|local";

    const decision = decisionWithRows([row]);
    decision.comparisonStatus = "CROSS_VARIETY";
    decision.comparisonGroups = [
      {
        commodity: "Apple",
        variety: "Other",
        grade: "Local",
        key: "apple|other|local",
        markets: [row],
        definitiveMarkets: [],
        partialMarkets: [row],
        winner: null,
        completeCount: 0,
        partialCount: 1,
        conflictCount: 0,
      },
      {
        commodity: "Apple",
        variety: "Local",
        grade: "Local",
        key: "apple|local|local",
        markets: [row],
        definitiveMarkets: [],
        partialMarkets: [row],
        winner: null,
        completeCount: 0,
        partialCount: 1,
        conflictCount: 0,
      },
    ] as any;

    const html = renderToString(
      <ComparisonGroups decision={decision} params={{ commodity: "Apple", qty: "47", unit: "quintal", origin: "Pune" }} />,
    );

    expect(html).toContain("Best available provisional");
    expect(html).toContain("APMC Pune");
    expect(html).toContain("₹9,289");
    expect(html).toContain("Hamali / handling / loading");
    expect(html).not.toContain("No definitive winner — seller costs incomplete");
  });
});
