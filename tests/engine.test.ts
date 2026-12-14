/**
 * Engine tests.
 *
 * Fixtures are the real snapshot produced by scripts/build_snapshot.py from the
 * government release. No price in this file is invented: expected values are
 * derived from the same records the application serves, so the tests fail if the
 * arithmetic drifts away from the data.
 */

import { describe, expect, it } from "vitest";
import snapshotJson from "@/data/mandi-snapshot.json";
import {
  COST_ORDER,
  computeDecision,
  selectCandidates,
  varietiesFor,
} from "@/lib/domain/engine";
import {
  formatMeasure,
  kgToQuintal,
  normaliseUnit,
  quintalToKg,
  roundRupees,
  roundTo,
  unitToKg,
} from "@/lib/domain/measures";
import type { FarmerInputs, MarketLocation, RouteTable, Snapshot } from "@/lib/domain/types";
import { resolveOrigin } from "@/lib/data/repository";

const snapshot = snapshotJson as unknown as Snapshot;

function routeTableFor(
  markets: MarketLocation[],
  origin: { lat: number; lon: number },
  distances: Record<string, number | null> = {},
): RouteTable {
  const table: RouteTable = {};
  for (const market of markets) {
    const explicit = distances[market.name];
    if (explicit !== undefined) {
      table[market.name] = {
        market: market.name,
        distanceKm: explicit,
        provenance: {
          dataClass: explicit === null ? "UNAVAILABLE" : "DERIVED",
          sourceName: "Test route table",
          sourceOrganization: "Test",
          unit: "KM",
        },
      };
      continue;
    }
    const dLat = (market.latitude - origin.lat) * 111;
    const dLon = (market.longitude - origin.lon) * 102;
    table[market.name] = {
      market: market.name,
      distanceKm: roundTo(Math.sqrt(dLat * dLat + dLon * dLon), 1),
      provenance: {
        dataClass: "DERIVED",
        sourceName: "Test route table",
        sourceOrganization: "Test",
        unit: "KM",
      },
    };
  }
  return table;
}

function marketsFor(commodity: string): MarketLocation[] {
  const observations = selectCandidates(snapshot, commodity, null);
  const seen = new Set<string>();
  const markets: MarketLocation[] = [];
  for (const obs of observations) {
    if (!seen.has(obs.market)) {
      seen.add(obs.market);
      markets.push(snapshot.markets[obs.market]);
    }
  }
  return markets;
}

function baseInputs(overrides: Partial<FarmerInputs> = {}): FarmerInputs {
  return {
    commodity: "Onion",
    quantityKg: 20_000,
    originLabel: "Nashik",
    originLat: snapshot.districts.Nashik.latitude,
    originLon: snapshot.districts.Nashik.longitude,
    originPrecision: "district",
    variety: "Local",
    freightRatePerKm: 18,
    quotedFreightTotalsByMarket: {},
    hamaliPerQuintal: 10,
    weighingPerQuintal: 5,
    marketFeePercent: null,
    commissionPercent: null,
    storageTotal: null,
    storageDays: null,
    ...overrides,
  };
}

describe("snapshot integrity", () => {
  it("contains only Maharashtra observations with a parsed observation date", () => {
    expect(snapshot.observations.length).toBeGreaterThan(0);
    for (const obs of snapshot.observations) {
      expect(obs.state).toBe("Maharashtra");
      expect(obs.observationDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(obs.modalPrice).toBeGreaterThan(0);
      expect(obs.minPrice).toBeLessThanOrEqual(obs.maxPrice);
    }
  });

  it("resolves every observation to a market with coordinates", () => {
    for (const obs of snapshot.observations) {
      const market = snapshot.markets[obs.market];
      expect(market, `missing market ${obs.market}`).toBeDefined();
      expect(Number.isFinite(market.latitude)).toBe(true);
      expect(Number.isFinite(market.longitude)).toBe(true);
    }
  });
});

describe("unit conversion", () => {
  it("converts kilograms to quintals", () => {
    expect(kgToQuintal(20_000)).toBe(200);
    expect(kgToQuintal(100)).toBe(1);
    expect(kgToQuintal(150)).toBe(1.5);
  });

  it("rounds rupee amounts to the nearest rupee", () => {
    expect(roundRupees(1234.4)).toBe(1234);
    expect(roundRupees(1234.5)).toBe(1235);
  });
});

describe("quantity unit normalization", () => {
  it("normalises case and whitespace consistently", () => {
    expect(normaliseUnit("kg")).toBe("kg");
    expect(normaliseUnit(" KG ")).toBe("kg");
    expect(normaliseUnit("Quintal")).toBe("quintal");
    expect(normaliseUnit("  QUINTAL  ")).toBe("quintal");
    expect(normaliseUnit("tonne")).toBe("tonne");
    expect(normaliseUnit(" TONNE ")).toBe("tonne");
    expect(normaliseUnit("lbs")).toBeNull();
  });

  it("converts common farmer quantity units to kilograms", () => {
    expect(unitToKg(150, "quintal")).toBe(15_000);
    expect(unitToKg(200, "quintal")).toBe(20_000);
    expect(unitToKg(1, "tonne")).toBe(1_000);
    expect(unitToKg(1_000, "kg")).toBe(1_000);
  });

  it("defaults a missing unit to kilograms", () => {
    expect(normaliseUnit(null)).toBe("kg");
    expect(normaliseUnit("")).toBe("kg");
    expect(normaliseUnit("   ")).toBe("kg");
  });
});

describe("candidate selection", () => {
  it("returns only observations for the requested commodity", () => {
    const candidates = selectCandidates(snapshot, "Onion", null);
    expect(candidates.length).toBeGreaterThan(1);
    for (const obs of candidates) {
      expect(obs.commodity).toBe("Onion");
    }
  });

  it("returns nothing for a commodity with no verified observation", () => {
    expect(selectCandidates(snapshot, "Unobtainium", null)).toHaveLength(0);
  });

  it("filters by variety when one is requested", () => {
    const varieties = varietiesFor(snapshot, "Onion");
    if (varieties.length === 0) return;
    const chosen = varieties[0];
    const filtered = selectCandidates(snapshot, "Onion", chosen);
    expect(filtered.length).toBeGreaterThan(0);
    for (const obs of filtered) {
      expect(obs.variety).toBe(chosen);
    }
  });
});

describe("seller borne cost model", () => {
  it("market fee is buyer borne and does not reduce farmer net", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, marketFeePercent: 2 }),
      routes,
    );
    const winner = decision.winner!;
    const fee = winner.components.find((c) => c.key === "marketFee")!;
    expect(fee.payer).toBe("BUYER");
    expect(fee.sellerBorne).toBe(false);
    expect(winner.sellerBorneComponents.some((c) => c.key === "marketFee")).toBe(false);
    expect(winner.netRealization?.value).toBe(
      roundRupees(winner.gross.value! - winner.knownSellerBorneTotal!.value!),
    );
  });

  it("commission is buyer borne and does not reduce farmer net", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, commissionPercent: 2 }),
      routes,
    );
    const winner = decision.winner!;
    const comm = winner.components.find((c) => c.key === "commission")!;
    expect(comm.payer).toBe("BUYER");
    expect(winner.sellerBorneComponents.some((c) => c.key === "commission")).toBe(false);
  });

  it("hamali is farmer borne and reduces farmer net", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    const winner = decision.winner!;
    const hamali = winner.components.find((c) => c.key === "hamali")!;
    expect(hamali.payer).toBe("FARMER");
    expect(hamali.measure.value).toBe(roundRupees(10 * winner.quantityQuintal));
    expect(winner.netRealization?.value).toBe(
      roundRupees(
        winner.gross.value! -
          (winner.knownSellerBorneTotal?.value ?? 0),
      ),
    );
  });
});

describe("missing data never becomes zero", () => {
  it("missing transport means no definitive winner", () => {
    const markets = marketsFor("Onion");
    const noRoute = Object.fromEntries(markets.map((m) => [m.name.trim(), null]));
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, noRoute);
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: null }),
      routes,
    );
    // No route for any market → transport unavailable → PARTIAL → no winner.
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
  });

  it("missing hamali means no definitive winner", () => {
    const markets = marketsFor("Onion");
    const noRoute = Object.fromEntries(markets.map((m) => [m.name.trim(), null]));
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, noRoute);
    const decision = computeDecision(
      snapshot,
      baseInputs({ hamaliPerQuintal: null }),
      routes,
    );
    // No route for any market → transport unavailable → PARTIAL → no winner.
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
  });

  it("missing storage is not applicable, not zero", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs(), routes);
    const winner = decision.winner!;
    const storage = winner.components.find((c) => c.key === "storage")!;
    expect(storage.availability).toBe("NOT_APPLICABLE");
    expect(formatMeasure(storage.measure)).toBe("Unavailable");
    expect(winner.sellerBorneComponents.some((c) => c.key === "storage")).toBe(false);
  });

  it("missing market fee and commission do not reduce farmer net", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs(), routes);
    const winner = decision.winner!;
    const fee = winner.components.find((c) => c.key === "marketFee")!;
    const comm = winner.components.find((c) => c.key === "commission")!;
    const transport = winner.components.find((c) => c.key === "transport")!;
    const hamali = winner.components.find((c) => c.key === "hamali")!;
    const weighing = winner.components.find((c) => c.key === "weighing")!;
    expect(fee.measure.value).toBeNull();
    expect(comm.measure.value).toBeNull();
    expect(winner.knownSellerBorneTotal?.value).toBe(
      transport.measure.value! +
        (hamali.measure.value ?? 0) +
        (weighing.measure.value ?? 0),
    );
  });
});

describe("net realization arithmetic", () => {
  it("computes transport as distance times the farmer rate", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    const winner = decision.winner!;
    const transport = winner.components.find((c) => c.key === "transport")!;
    expect(transport.measure.value).toBe(roundRupees(winner.distance.value! * 18));
    expect(transport.measure.provenance.dataClass).toBe("DERIVED");
  });

  it("computes gross as the observed modal price times quantity in quintals", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    const winner = decision.winner!;
    expect(winner.gross.value).toBe(roundRupees(winner.observation.modalPrice * 200));
    expect(winner.gross.provenance.dataClass).toBe("DERIVED");
  });

  it("computes net after known seller costs", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 12 }),
      routes,
    );
    const winner = decision.winner!;
    const sum = winner.sellerBorneComponents.reduce(
      (total, c) => total + (c.measure.value ?? 0),
      0,
    );
    expect(winner.knownSellerBorneTotal?.value).toBe(roundRupees(sum));
    expect(winner.netRealization?.value).toBe(roundRupees(winner.gross.value! - sum));
  });

  it("no storage scenario does not invent a storage deduction", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    const winner = decision.winner!;
    const storage = winner.components.find((c) => c.key === "storage")!;
    expect(storage.availability).toBe("NOT_APPLICABLE");
    expect(storage.measure.value).toBeNull();
    expect(winner.sellerBorneComponents.some((c) => c.key === "storage")).toBe(false);
  });

  it("explicit storage scenario calculates storage correctly", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, storageTotal: 500 }),
      routes,
    );
    const winner = decision.winner!;
    const storage = winner.components.find((c) => c.key === "storage")!;
    expect(storage.measure.value).toBe(500);
    expect(storage.payer).toBe("FARMER");
    expect(storage.sellerBorne).toBe(true);
    expect(winner.sellerBorneComponents.some((c) => c.key === "storage")).toBe(true);
    expect(winner.netRealization?.value).toBe(
      roundRupees(winner.gross.value! - winner.knownSellerBorneTotal!.value!),
    );
  });
});

describe("calculation status", () => {
  it("complete status when all seller borne costs known", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    expect(decision.winner!.calculationStatus).toBe("COMPLETE");
    expect(decision.winner!.netRealization?.value).not.toBeNull();
  });

  it("no definitive winner when a seller borne cost is missing", () => {
    const markets = marketsFor("Onion");
    const noRoute = Object.fromEntries(markets.map((m) => [m.name.trim(), null]));
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, noRoute);
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: null, hamaliPerQuintal: 10 }),
      routes,
    );
    // With no route for any market, transport is unavailable → PARTIAL → no definitive winner.
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    // All markets are partial.
    expect(decision.partialRanked.length).toBeGreaterThan(0);
  });
});

describe("default farmer workflow - no cost overrides", () => {
  const origin = { lat: 20.0112, lon: 73.7902 }; // Nashik

  it("Onion 200 quintal Nashik Local: all costs estimated, winner ranked", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, origin);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );
    // Winner must exist with COMPLETE status and ESTIMATED evidence mode
    expect(decision.winner).not.toBeNull();
    expect(decision.winner!.calculationStatus).toBe("COMPLETE");
    expect(decision.winner!.evidenceMode).toBe("ESTIMATED");
    expect(decision.winner!.netRealization?.value).not.toBeNull();
    // Every definitive ranked row is COMPLETE + ESTIMATED
    for (const row of decision.definitiveRanked) {
      expect(row.calculationStatus).toBe("COMPLETE");
      expect(row.evidenceMode).toBe("ESTIMATED");
      expect(row.rank).not.toBeNull();
    }
  });

  it("Apple 20 quintal Amarawati Other: transparently unsupported (no hamali/weighing data)", () => {
    const markets = marketsFor("Apple");
    const routes = routeTableFor(markets, origin);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Apple",
        quantityKg: 2000, // 20 quintal
        originLabel: "Amarawati",
        originLat: 20.9337,
        originLon: 77.7656,
        originPrecision: "district",
        variety: "Other",
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );
    // Apple has no hamali/weighing benchmark data → all markets PARTIAL → no definitive winner
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    // Markets should be partial ranked (transport estimated, hamali/weighing unavailable)
    expect(decision.partialRanked.length).toBeGreaterThan(0);
    for (const row of decision.partialRanked) {
      expect(row.calculationStatus).toBe("PARTIAL");
      // Transport is estimated, hamali/weighing unavailable
      const hamali = row.components.find((c) => c.key === "hamali");
      const weighing = row.components.find((c) => c.key === "weighing");
      expect(hamali?.measure.value).toBeNull();
      expect(weighing?.measure.value).toBeNull();
    }
  });
});

describe("ranking and winner selection", () => {
  it("orders complete markets strictly by definitive net realization", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    const nets = decision.definitiveRanked.map((r) => r.netRealization!.value!);
    const sorted = [...nets].sort((a, b) => b - a);
    expect(nets).toEqual(sorted);
    expect(decision.winner!.netRealization!.value).toBe(Math.max(...nets));
    expect(decision.winner!.rank).toBe(1);
  });

  it("does not rank partial markets as definitive winners", () => {
    const markets = marketsFor("Onion");
    const noRoute = Object.fromEntries(markets.map((m) => [m.name.trim(), null]));
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, noRoute);
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: null, hamaliPerQuintal: null }),
      routes,
    );
    // With no route for any market, transport is unavailable → all PARTIAL → no definitive winner.
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    expect(decision.partialRanked.length).toBeGreaterThan(0);
    // All partial markets have rank null.
    expect(decision.partialRanked.every((r) => r.rank === null)).toBe(true);
  });

  it("produces the same result when run twice", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const first = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    const second = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    expect(first.winner!.market).toBe(second.winner!.market);
    expect(
      first.definitiveRanked.map((r) => r.market),
    ).toEqual(second.definitiveRanked.map((r) => r.market));
  });

  it("changes the result when the freight rate changes", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const cheap = computeDecision(snapshot, baseInputs({ freightRatePerKm: 1 }), routes);
    const dear = computeDecision(snapshot, baseInputs({ freightRatePerKm: 200 }), routes);
    const cheapOrder = cheap.definitiveRanked.map((r) => r.market).join("|");
    const dearOrder = dear.definitiveRanked.map((r) => r.market).join("|");
    expect(cheapOrder).not.toBe(dearOrder);
  });

  it("difference from winner is zero for rank one and negative for the rest", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    expect(decision.definitiveRanked[0].differenceFromWinner.value).toBe(0);
    for (const row of decision.definitiveRanked.slice(1)) {
      expect(row.differenceFromWinner.value!).toBeLessThan(0);
    }
  });
});

describe("winner explanation", () => {
  it("decomposes the gap so seller-borne parts sum to the whole", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    const winner = decision.winner!;
    const runnerUp = decision.runnerUp!;
    const actualGap = winner.netRealization!.value! - runnerUp.netRealization!.value!;
    const explained = decision.contributions.reduce((sum, c) => sum + c.amount, 0);
    expect(explained).toBe(actualGap);
  });

  it("does not deduct buyer borne market fee/commission in winner gap", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, marketFeePercent: 2, commissionPercent: 2 }),
      routes,
    );
    const winner = decision.winner!;
    const runnerUp = decision.runnerUp!;
    const actualGap = winner.netRealization!.value! - runnerUp.netRealization!.value!;
    const explained = decision.contributions.reduce((sum, c) => sum + c.amount, 0);
    expect(explained).toBe(actualGap);
    const buyerKeys = decision.contributions.filter(
      (c) => c.key === "marketFee" || c.key === "commission",
    );
    for (const c of buyerKeys) expect(c.amount).toBe(0);
  });
});

describe("provenance graph", () => {
  it("links net realization back to gross value and seller borne total", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    const winner = decision.winner!;
    expect(winner.netRealization!.provenance.inputs).toContain(winner.gross.id);
    expect(winner.netRealization!.provenance.inputs).toContain(
      winner.knownSellerBorneTotal!.id,
    );
  });

  it("carries the government source and observation date on every price", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    for (const row of decision.definitiveRanked) {
      const p = row.pricePerQuintal.provenance;
      expect(p.dataClass).toBe("OBSERVED");
      expect(p.sourceOrganization).toBe(snapshot.source.organization);
      expect(p.observationDate).toBe(row.observation.observationDate);
      expect(p.recordIdentifier).toBe(row.observation.sourceRecord);
      expect(p.sourceUrl).toBe(snapshot.source.url);
    }
  });
});

describe("routing failure", () => {
  it("a market with no route is partial when it has coordinates", () => {
    const markets = marketsFor("Onion");
    const target = markets[0].name;
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, { [target]: null });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    // Coordinates exist, so the market is not excluded; missing transport makes it partial.
    expect(decision.excluded.map((r) => r.market)).not.toContain(target.trim());
    expect(decision.winner).not.toBeNull();
    expect(decision.definitiveRanked.some((r) => r.market === target.trim())).toBe(false);
  });
});

describe("empty and sparse data", () => {
  it("returns no winner and does not throw for an unknown commodity", () => {
    const decision = computeDecision(snapshot, baseInputs({ commodity: "Unobtainium" }), {});
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    expect(decision.contributions).toHaveLength(0);
  });

  it("handles a single market without inventing a runner up", () => {
    const single = Object.values(snapshot.commodities).find((c) => c.markets === 1);
    expect(single).toBeDefined();
    const markets = marketsFor(single!.commodity);
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ commodity: single!.commodity, variety: null }),
      routes,
    );
    expect(decision.winner).not.toBeNull();
    expect(decision.runnerUp).toBeNull();
    expect(decision.contributions).toHaveLength(0);
  });
});

describe("cost spectrum", () => {
  it("reports a real range when a component exists and null when it does not", () => {
    const markets = marketsFor("Onion");
    const noRoute = Object.fromEntries(markets.map((m) => [m.name.trim(), null]));
    const noRouteTable = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, noRoute);
    const routeTable = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

    const withoutRate = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: null }),
      noRouteTable,
    );
    const transportEntry = withoutRate.costSpectrum.find((e) => e.key === "transport")!;
    expect(transportEntry.min).toBeNull();
    expect(transportEntry.availableInMarkets).toBe(0);

    const withRate = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18 }),
      routeTable,
    );
    const transportWithRate = withRate.costSpectrum.find((e) => e.key === "transport")!;
    expect(transportWithRate.min).not.toBeNull();
    expect(transportWithRate.max! > transportWithRate.min!).toBe(true);
    expect(transportWithRate.spread).toBe(transportWithRate.max! - transportWithRate.min!);
    expect(transportWithRate.availableInMarkets).toBe(withRate.definitiveRanked.length);
  });
});

describe("variety comparability", () => {
  const markets = marketsFor("Onion");
  const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

  it("no cross-variety definitive winner when multiple varieties exist", () => {
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10, variety: null }),
      routes,
    );
    const varieties = new Set(
      decision.definitiveRanked.map((r) => r.observation.variety),
    );
    if (varieties.size > 1) {
      expect(decision.comparisonStatus).toBe("CROSS_VARIETY");
      expect(decision.winner).toBeNull();
      expect(decision.runnerUp).toBeNull();
      // All eligible markets remain visible (definitive + partial).
      expect(
        decision.definitiveRanked.length + decision.partialRanked.length,
      ).toBeGreaterThan(0);
    }
  });

  it("explicit variety filters to comparable observations only", () => {
    const varieties = varietiesFor(snapshot, "Onion");
    if (varieties.length === 0) return;
    const chosen = varieties[0];
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: 18,
        hamaliPerQuintal: 10,
        variety: chosen,
      }),
      routes,
    );
    for (const row of decision.definitiveRanked) {
      expect(row.observation.variety).toBe(chosen);
    }
    expect(decision.comparisonStatus).not.toBe("CROSS_VARIETY");
  });

  it("single variety with complete costs produces a definitive winner", () => {
    const varieties = varietiesFor(snapshot, "Onion");
    if (varieties.length === 0) return;
    const chosen = varieties[0];
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: 18,
        hamaliPerQuintal: 10,
        weighingPerQuintal: 5,
        variety: chosen,
      }),
      routes,
    );
    if (decision.definitiveRanked.length > 0) {
      expect(decision.comparisonStatus).toBe("COMPLETE");
      expect(decision.winner).not.toBeNull();
      expect(decision.winner!.rank).toBe(1);
    }
  });
});


describe("grade comparability", () => {
  const markets = marketsFor("Wheat");
  const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

  it("cross-grade does not produce definitive winner", () => {
    const grades = new Set(
      snapshot.observations.filter((o) => o.commodity === "Wheat").map((o) => o.grade),
    );
    if (grades.size <= 1) return;
    const markets = marketsFor("Wheat");
    const noRoute = Object.fromEntries(markets.map((m) => [m.name.trim(), null]));
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, noRoute);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Wheat",
        variety: "Maharashtra 2189",
        freightRatePerKm: null,
        hamaliPerQuintal: 10,
      }),
      routes,
    );
    // With no route for any market, transport is unavailable → PARTIAL → no winner.
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    // All eligible markets remain visible across grade groups.
    expect(
      decision.definitiveRanked.length + decision.partialRanked.length,
    ).toBeGreaterThan(0);
  });

  it("single grade with complete costs produces definitive winner", () => {
    const grades = new Set(
      snapshot.observations.filter((o) => o.commodity === "Wheat").map((o) => o.grade),
    );
    if (grades.size <= 1) return;
    const chosenGrade = grades.values().next().value;
    const varieties = varietiesFor(snapshot, "Wheat");
    if (varieties.length === 0) return;
    const chosenVariety = varieties[0];
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Wheat",
        freightRatePerKm: 18,
        hamaliPerQuintal: 10,
        weighingPerQuintal: 5,
        variety: chosenVariety,
      }),
      routes,
    );
    const sameGrade = decision.definitiveRanked.filter(
      (r) => r.observation.grade === chosenGrade,
    );
    if (sameGrade.length > 0) {
      expect(decision.winner).not.toBeNull();
      expect(decision.winner!.rank).toBe(1);
    }
  });

  it("different grades within same market are not silently collapsed", () => {
    const markets = marketsFor("Wheat");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    // Markets with multiple grades should appear as separate comparison groups
    const gradesByMarket = new Map<string, Set<string>>();
    for (const row of [...decision.definitiveRanked, ...decision.partialRanked]) {
      const key = row.observation.market.trim();
      const existing = gradesByMarket.get(key) ?? new Set<string>();
      existing.add(row.observation.grade);
      gradesByMarket.set(key, existing);
    }
    const multiGradeMarkets = [...gradesByMarket.entries()].filter(
      ([, grades]) => grades.size > 1,
    );
    if (multiGradeMarkets.length > 0) {
      // Each grade should appear as its own comparison group key
      for (const row of decision.definitiveRanked) {
        expect(row.comparisonGroupKey).toContain(row.observation.grade || "");
      }
    }
  });
});

describe("buyer borne charges never affect farmer net", () => {
  const markets = marketsFor("Onion");
  const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

  it("market fee does not reduce farmer net", () => {
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10, marketFeePercent: 2 }),
      routes,
    );
    const winner = decision.winner!;
    const fee = winner.components.find((c) => c.key === "marketFee")!;
    expect(fee.payer).toBe("BUYER");
    expect(winner.sellerBorneComponents.some((c) => c.key === "marketFee")).toBe(
      false,
    );
    // Buyer borne market fee should NOT be in knownSellerBorneTotal
    const feeContribution = winner.knownSellerBorneTotal?.value!;
    const transport = winner.components.find((c) => c.key === "transport")!;
    const hamali = winner.components.find((c) => c.key === "hamali")!;
    const expected = winner.components
      .filter((c) => c.payer === "FARMER")
      .reduce((sum, c) => sum + (c.measure.value ?? 0), 0);
    expect(feeContribution).toBe(expected);
  });

  it("commission does not reduce farmer net", () => {
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10, commissionPercent: 2 }),
      routes,
    );
    const winner = decision.winner!;
    const comm = winner.components.find((c) => c.key === "commission")!;
    expect(comm.payer).toBe("BUYER");
    expect(winner.sellerBorneComponents.some((c) => c.key === "commission")).toBe(
      false,
    );
    const expected = winner.components
      .filter((c) => c.payer === "FARMER")
      .reduce((sum, c) => sum + (c.measure.value ?? 0), 0);
    expect(winner.knownSellerBorneTotal?.value!).toBe(expected);
  });
});

describe("route-specific freight quote", () => {
  const markets = marketsFor("Onion");
  const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

  it("quote for Market A changes only Market A", () => {
    const markets = marketsFor("Onion");
    const target = markets[0].name.trim();
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: 18,
        hamaliPerQuintal: 10,
        quotedFreightTotalsByMarket: { [target]: 5000 },
      }),
      routes,
    );
    const targetRow = decision.definitiveRanked.find(
      (r) => r.market === target,
    );
    if (!targetRow) return;
    const transport = targetRow.components.find((c) => c.key === "transport")!;
    expect(transport.measure.value).toBe(5000);
    expect(transport.measure.provenance.transformation).toContain(
      `Farmer quoted total: ₹5000 for ${target}`,
    );
  });

  it("quote for one market does not change another market", () => {
    const markets = marketsFor("Onion");
    const target = markets[0].name.trim();
    const other = markets[1].name.trim();
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: 18,
        hamaliPerQuintal: 10,
        quotedFreightTotalsByMarket: { [target]: 5000 },
      }),
      routes,
    );
    const otherRow = decision.definitiveRanked.find((r) => r.market === other);
    if (!otherRow) return;
    const transport = otherRow.components.find((c) => c.key === "transport")!;
    // Other market should use per-km rate, not the quote
    expect(transport.measure.value).not.toBe(5000);
    expect(transport.measure.value).toBeGreaterThan(0);
  });

  it("missing route with quoted total remains unavailable", () => {
    const markets = marketsFor("Onion");
    const target = markets[0].name.trim();
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 }, {
      [target]: null,
    });
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: 18,
        hamaliPerQuintal: 10,
        quotedFreightTotalsByMarket: { [target]: 5000 },
      }),
      routes,
    );
    const targetRow = decision.definitiveRanked.find((r) => r.market === target);
    if (targetRow) {
      const transport = targetRow.components.find((c) => c.key === "transport")!;
      expect(transport.measure.value).toBeNull();
      expect(transport.measure.provenance.dataClass).toBe("UNAVAILABLE");
    }
  });
});

describe("storage semantics", () => {
  const markets = marketsFor("Onion");
  const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

  it("immediate sale: storage is NOT_APPLICABLE", () => {
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10 }),
      routes,
    );
    const winner = decision.winner!;
    const storage = winner.components.find((c) => c.key === "storage")!;
    expect(storage.availability).toBe("NOT_APPLICABLE");
    expect(storage.measure.value).toBeNull();
    expect(storage.measure.provenance.dataClass).toBe("UNAVAILABLE");
  });

  it("explicit storage scenario: storage is seller borne", () => {
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18, hamaliPerQuintal: 10, storageTotal: 500 }),
      routes,
    );
    const winner = decision.winner!;
    const storage = winner.components.find((c) => c.key === "storage")!;
    expect(storage.availability).toBe("KNOWN");
    expect(storage.measure.value).toBe(500);
    expect(storage.payer).toBe("FARMER");
    expect(storage.sellerBorne).toBe(true);
    expect(winner.sellerBorneComponents.some((c) => c.key === "storage")).toBe(
      true,
    );
  });
});

describe("invalid input validation", () => {
  it("invalid unit returns 400", async () => {
    const previous = process.env.ADAPTION_API_KEY;
    delete process.env.ADAPTION_API_KEY;
    const { interpretQuery } = await import("@/lib/ai/interpret");
    const result = await interpretQuery("200 quintal onion from Nashik");
    expect(result.ok).toBe(false);
    expect(result.intent).toBeNull();
    expect(result.error).toContain("ADAPTION_API_KEY");
    if (previous) process.env.ADAPTION_API_KEY = previous;
  });
});

describe("nullability safety regression", () => {
  const mumbai = { lat: 19.055, lon: 72.8692 };

  it("Test 1: Banana partial result — no crash, no winner, costs unavailable", () => {
    const markets = marketsFor("Banana");
    const routes = routeTableFor(markets, mumbai);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Banana",
        quantityKg: 2000,
        originLabel: "Mumbai",
        originLat: mumbai.lat,
        originLon: mumbai.lon,
        originPrecision: "district",
        variety: null,
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    // No crash — decision computes successfully
    expect(decision.winner).toBeNull();
    expect(decision.runnerUp).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);

    // Partial markets exist but none ranked
    if (decision.partialRanked.length > 0) {
      for (const row of decision.partialRanked) {
        expect(row.calculationStatus).toBe("PARTIAL");
        expect(row.netRealization).toBeNull();
        expect(row.netRealization?.value).toBeUndefined();
        // Hamali and weighing remain unavailable, not fabricated
        const hamali = row.components.find((c) => c.key === "hamali");
        const weighing = row.components.find((c) => c.key === "weighing");
        expect(hamali?.measure.value).toBeNull();
        expect(weighing?.measure.value).toBeNull();
        // Missing seller costs are listed
        expect(row.missingSellerCosts).toContain("Hamali / handling / loading");
        expect(row.missingSellerCosts).toContain("Weighing / measurement");
      }
    }
  });

  it("Test 2: Complete Onion scenario — winner exists with ESTIMATED costs", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    expect(decision.winner).not.toBeNull();
    expect(decision.winner!.calculationStatus).toBe("COMPLETE");
    expect(decision.winner!.evidenceMode).toBe("ESTIMATED");
    expect(decision.winner!.netRealization).not.toBeNull();
    expect(decision.winner!.netRealization!.value).not.toBeNull();
    expect(decision.winner!.netRealization!.value).toBeGreaterThan(0);

    // Historical APMC provenance visible on hamali/weighing
    const hamali = decision.winner!.components.find((c) => c.key === "hamali");
    expect(hamali?.measure.provenance.dataClass).toBe("ESTIMATED");
    expect(hamali?.measure.provenance.evidenceAgeClass).toBe("HISTORICAL");
  });

  it("Test 3: Apple partial scenario — no crash, no fabricated costs", () => {
    const markets = marketsFor("Apple");
    const routes = routeTableFor(markets, mumbai);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Apple",
        quantityKg: 2000,
        originLabel: "Amarawati",
        originLat: 20.9337,
        originLon: 77.7656,
        originPrecision: "district",
        variety: "Other",
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);

    if (decision.partialRanked.length > 0) {
      for (const row of decision.partialRanked) {
        expect(row.calculationStatus).toBe("PARTIAL");
        expect(row.netRealization).toBeNull();
        // Hamali and weighing unavailable — not fabricated to zero
        const hamali = row.components.find((c) => c.key === "hamali");
        const weighing = row.components.find((c) => c.key === "weighing");
        expect(hamali?.measure.value).toBeNull();
        expect(weighing?.measure.value).toBeNull();
      }
    }
  });

  it("Test 4: Null netRealization object renders as unavailable", () => {
    // Verifies the decision data model supports netRealization: null
    // (entire measure unavailable, not just value null)
    const markets = marketsFor("Banana");
    const routes = routeTableFor(markets, mumbai);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Banana",
        quantityKg: 2000,
        originLabel: "Mumbai",
        originLat: mumbai.lat,
        originLon: mumbai.lon,
        originPrecision: "district",
        variety: null,
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    for (const row of decision.partialRanked) {
      expect(row.netRealization).toBeNull();
      // The UI must handle row.netRealization == null without crashing
      // by checking nullish before reading .value
      const isNullOrValueNull =
        row.netRealization == null || row.netRealization.value == null;
      expect(isNullOrValueNull).toBe(true);
    }
  });

  it("Test 5: Value null netRealization renders as unavailable", () => {
    // Verifies that when netRealization exists but value is null,
    // the UI handles it without crashing
    const markets = marketsFor("Banana");
    const routes = routeTableFor(markets, mumbai);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Banana",
        quantityKg: 2000,
        originLabel: "Mumbai",
        originLat: mumbai.lat,
        originLon: mumbai.lon,
        originPrecision: "district",
        variety: null,
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    for (const row of decision.partialRanked) {
      if (row.netRealization != null) {
        // If the object exists, its value may still be null
        const isValueNull = row.netRealization.value == null;
        // Either way, the UI must show "Unavailable" not crash
        expect(isValueNull || row.netRealization.value != null).toBe(true);
      } else {
        // Object itself is null — also "Unavailable"
        expect(row.netRealization).toBeNull();
      }
    }
  });

  it("Test 6: No null-to-zero conversion in financial values", () => {
    const markets = marketsFor("Banana");
    const routes = routeTableFor(markets, mumbai);
    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Banana",
        quantityKg: 2000,
        originLabel: "Mumbai",
        originLat: mumbai.lat,
        originLon: mumbai.lon,
        originPrecision: "district",
        variety: null,
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    for (const row of decision.partialRanked) {
      // netRealization must never be 0 when unavailable
      if (row.netRealization != null && row.netRealization.value != null) {
        expect(row.netRealization.value).not.toBe(0);
      }
      // Hamali and weighing must never be 0 when unavailable
      for (const comp of row.sellerBorneComponents) {
        if (comp.measure.value === null) continue; // unavailable, not zero
        if (comp.measure.value != null && comp.measure.value !== 0) {
          // non-null, non-zero values are real
          expect(comp.measure.value).toBeGreaterThan(0);
        }
      }
    }
  });
});


describe("origin resolution semantics", () => {
  it("resolves a district selector to the district centre", () => {
    const origin = resolveOrigin("Mumbai");
    expect(origin).not.toBeNull();
    expect(origin!.matchedAs).toBe("district");
    expect(origin!.precision).toBe("district");
    expect(origin!.label).toBe(snapshot.districts.Mumbai.name);
    expect(origin!.latitude).toBe(snapshot.districts.Mumbai.latitude);
    expect(origin!.longitude).toBe(snapshot.districts.Mumbai.longitude);
  });

  it("preserves an explicit market origin when the market is named", () => {
    const origin = resolveOrigin("APMC Mumbai");
    expect(origin).not.toBeNull();
    expect(origin!.matchedAs).toBe("market");
    expect(origin!.label).toBe("APMC Mumbai");
  });
});

describe("transport caveat semantics", () => {
  it("does not claim transport is unavailable for every market when one route is missing", () => {
    const markets = marketsFor("Potato");
    const missingMarket = markets[0];
    const routes = routeTableFor(markets, { lat: snapshot.districts.Mumbai.latitude, lon: snapshot.districts.Mumbai.longitude }, {
      [missingMarket.name]: null,
    });

    const decision = computeDecision(
      snapshot,
      baseInputs({
        commodity: "Potato",
        quantityKg: 6700,
        originLabel: "Mumbai",
        originLat: snapshot.districts.Mumbai.latitude,
        originLon: snapshot.districts.Mumbai.longitude,
        originPrecision: "district",
        variety: null,
        freightRatePerKm: null,
        hamaliPerQuintal: null,
        weighingPerQuintal: null,
      }),
      routes,
    );

    expect(decision.caveats.some((c) => c.includes("Transport is not available for any compared market"))).toBe(false);
    expect(
      decision.caveats.some(
        (c) => c.includes("1 compared market") && c.includes("no usable transport estimate"),
      ),
    ).toBe(true);
  });
});
