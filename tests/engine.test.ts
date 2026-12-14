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
    variety: null,
    freightRatePerKm: 18,
    quotedFreightTotal: null,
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
    const transport = winner.components.find((c) => c.key === "transport")!;
    expect(fee.payer).toBe("BUYER");
    expect(fee.sellerBorne).toBe(false);
    expect(winner.sellerBorneComponents.some((c) => c.key === "marketFee")).toBe(false);
    expect(winner.netRealization?.value).toBe(
      roundRupees(winner.gross.value! - winner.sellerBorneTotal.value!),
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
    const transport = winner.components.find((c) => c.key === "transport")!;
    const weighing = winner.components.find((c) => c.key === "weighing")!;
    expect(hamali.payer).toBe("FARMER");
    expect(hamali.measure.value).toBe(roundRupees(10 * winner.quantityQuintal));
    expect(winner.netRealization?.value).toBe(
      roundRupees(
        winner.gross.value! -
          transport.measure.value! -
          hamali.measure.value! -
          weighing.measure.value!,
      ),
    );
  });
});

describe("missing data never becomes zero", () => {
  it("missing transport does not become zero", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: null }), routes);
    // No seller-borne costs are established, so there is no definitive winner.
    expect(decision.winner).toBeNull();
    expect(decision.ranked).toHaveLength(0);
  });

  it("missing hamali does not become zero", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ hamaliPerQuintal: null }),
      routes,
    );
    // Hamali is an applicable seller-borne cost, so without it the market is partial.
    expect(decision.winner).toBeNull();
    expect(decision.ranked).toHaveLength(0);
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
    expect(winner.sellerBorneTotal.value).toBe(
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
    expect(winner.sellerBorneTotal.value).toBe(roundRupees(sum));
    expect(winner.netRealization?.value).toBe(roundRupees(winner.gross.value! - sum));
  });

  it("no storage scenario does not invent a storage deduction", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: 18 }),
      routes,
    );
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
      roundRupees(winner.gross.value! - winner.sellerBorneTotal.value!),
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

  it("partial status when a seller borne cost is missing", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(
      snapshot,
      baseInputs({ hamaliPerQuintal: null }),
      routes,
    );
    expect(decision.winner).toBeNull();
    expect(decision.ranked).toHaveLength(0);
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
    const nets = decision.ranked.map((r) => r.netRealization!.value!);
    const sorted = [...nets].sort((a, b) => b - a);
    expect(nets).toEqual(sorted);
    expect(decision.winner!.netRealization!.value).toBe(Math.max(...nets));
    expect(decision.winner!.rank).toBe(1);
  });

  it("does not rank partial markets as definitive winners", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs(), routes);
    for (const row of decision.ranked) {
      expect(row.calculationStatus).toBe("COMPLETE");
    }
  });

  it("produces the same result when run twice", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const first = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    const second = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    expect(first.winner!.market).toBe(second.winner!.market);
    expect(first.ranked.map((r) => r.market)).toEqual(second.ranked.map((r) => r.market));
  });

  it("changes the result when the freight rate changes", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const cheap = computeDecision(snapshot, baseInputs({ freightRatePerKm: 1 }), routes);
    const dear = computeDecision(snapshot, baseInputs({ freightRatePerKm: 200 }), routes);
    const cheapOrder = cheap.ranked.map((r) => r.market).join("|");
    const dearOrder = dear.ranked.map((r) => r.market).join("|");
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
    expect(decision.ranked[0].differenceFromWinner.value).toBe(0);
    for (const row of decision.ranked.slice(1)) {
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
    // Market fee and commission contributions should be zero / absent from seller-borne reconciliation
    const buyerKeys = decision.contributions.filter((c) => c.key === "marketFee" || c.key === "commission");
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
    expect(winner.netRealization!.provenance.inputs).toContain(winner.sellerBorneTotal.id);
  });

  it("carries the government source and observation date on every price", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    for (const row of decision.ranked) {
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
    expect(decision.ranked.some((r) => r.market === target.trim())).toBe(false);
  });
});

describe("empty and sparse data", () => {
  it("returns no winner and does not throw for an unknown commodity", () => {
    const decision = computeDecision(snapshot, baseInputs({ commodity: "Unobtainium" }), {});
    expect(decision.winner).toBeNull();
    expect(decision.ranked).toHaveLength(0);
    expect(decision.contributions).toHaveLength(0);
  });

  it("handles a single market without inventing a runner up", () => {
    const single = Object.values(snapshot.commodities).find((c) => c.markets === 1);
    expect(single).toBeDefined();
    const markets = marketsFor(single!.commodity);
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });
    const decision = computeDecision(snapshot, baseInputs({ commodity: single!.commodity }), routes);
    expect(decision.winner).not.toBeNull();
    expect(decision.runnerUp).toBeNull();
    expect(decision.contributions).toHaveLength(0);
  });
});

describe("cost spectrum", () => {
  it("reports a real range when a component exists and null when it does not", () => {
    const markets = marketsFor("Onion");
    const routes = routeTableFor(markets, { lat: 20.0112, lon: 73.7902 });

    const withoutRate = computeDecision(
      snapshot,
      baseInputs({ freightRatePerKm: null }),
      routes,
    );
    const transportEntry = withoutRate.costSpectrum.find((e) => e.key === "transport")!;
    expect(transportEntry.min).toBeNull();
    expect(transportEntry.availableInMarkets).toBe(0);

    const withRate = computeDecision(snapshot, baseInputs({ freightRatePerKm: 18 }), routes);
    const transportWithRate = withRate.costSpectrum.find((e) => e.key === "transport")!;
    expect(transportWithRate.min).not.toBeNull();
    expect(transportWithRate.max! > transportWithRate.min!).toBe(true);
    expect(transportWithRate.spread).toBe(transportWithRate.max! - transportWithRate.min!);
    expect(transportWithRate.availableInMarkets).toBe(withRate.ranked.length);
  });
});

describe("AI layer degradation", () => {
  it("reports a clean failure when the Adaption key is absent instead of throwing", async () => {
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
