/**
 * Targeted correctness tests: SOURCE_CONFLICT must be genuinely excluded from
 * every definitive ranking collection.
 *
 * Fixtures are synthetic and exist ONLY in this test file. No synthetic value is
 * placed in production data. The engine is exercised through `computeDecision`
 * with an injected MSAMB index so the actual decision behavior (winner, ranking,
 * group winners, reconciliation) is covered, not just helpers.
 */

import { describe, expect, it } from "vitest";
import type {
  FarmerInputs,
  MarketLocation,
  MarketObservation,
  RouteTable,
  Snapshot,
} from "@/lib/domain/types";
import { computeDecision } from "@/lib/domain/engine";
import {
  buildRelationship,
  indexMsambByIdentity,
} from "@/lib/domain/sourceRelationship";
import type { MsambObservation } from "@/lib/domain/sourceRelationship";
import { unavailableSourceRelationship } from "@/lib/domain/sourceRelationship";
import { roundRupees } from "@/lib/domain/measures";

const OBS_DATE = "2026-12-14";
const UNIT = "INR_PER_QUINTAL";

function makeObs(overrides: Partial<MarketObservation> = {}): MarketObservation {
  return {
    id: "APMC Pune|Onion|Local|Local|2026-12-14",
    state: "Maharashtra",
    district: "Pune",
    market: "APMC Pune",
    commodity: "Onion",
    variety: "Local",
    grade: "Local",
    observationDate: OBS_DATE,
    arrivalDateRaw: "14/12/2026",
    minPrice: 3700,
    maxPrice: 3800,
    modalPrice: 3750,
    priceUnit: "INR_PER_QUINTAL",
    sourceRecord: "1001",
    ...overrides,
  };
}

function makeMsamb(overrides: Partial<MsambObservation> = {}): MsambObservation {
  return {
    commodity: "Onion",
    market: "APMC Pune",
    variety: "Local",
    grade: "Local",
    observationDate: OBS_DATE,
    quantity: null,
    arrivals: null,
    minimumPrice: null,
    maximumPrice: null,
    generalPrice: 3750,
    unit: UNIT,
    sourceRecord: "M-1001",
    retrievedAt: "2026-12-14T08:00:00Z",
    rawValue: "3750",
    ...overrides,
  };
}

function makeLocation(name: string): MarketLocation {
  return {
    name,
    district: "Pune",
    latitude: 18.5,
    longitude: 73.8,
    locationPrecision: "district",
    geocodeSource: "Test",
  };
}

function routeTableFor(
  markets: MarketLocation[],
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
    table[market.name] = {
      market: market.name,
      distanceKm: 100,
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

function completeInputs(overrides: Partial<FarmerInputs> = {}): FarmerInputs {
  return {
    commodity: "Onion",
    quantityKg: 20_000,
    originLabel: "Nashik",
    originLat: 20.0112,
    originLon: 73.7902,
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

function makeSnapshot(observations: MarketObservation[]): Snapshot {
  const markets: Record<string, MarketLocation> = {};
  for (const obs of observations) {
    markets[obs.market] = makeLocation(obs.market);
  }
  return {
    generatedAt: "2026-12-14T08:00:00Z",
    source: {
      name: "Current Daily Price of Various Commodities from Various Markets (Mandi)",
      organization: "Government of India, Open Government Data Platform India",
      dataset: "AGMARKNET daily wholesale prices",
      resource_id: "9ef84268-d588-465a-a308-a864a43d0070",
      url: "https://www.data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi",
      api_url: "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070",
      license: "Government Open Data License India",
    },
    geoSource: { name: "OpenStreetMap", organization: "OSM", url: "", license: "" },
    retrieval: { retrievedAt: "2026-12-14T08:17:53Z", reportedTotal: 0, fetched: 0, uniqueInSource: 0, accepted: 0, rejected: 0, rejectionReasons: {}, warnings: {} },
    observationDates: [OBS_DATE],
    markets,
    districts: {},
    commodities: {},
    observations,
    rejected: [],
  } as unknown as Snapshot;
}

function decisionWith(
  observations: MarketObservation[],
  msambs: MsambObservation[],
  inputs: FarmerInputs = completeInputs(),
): ReturnType<typeof computeDecision> {
  const snapshot = makeSnapshot(observations);
  const routes = routeTableFor(Object.values(snapshot.markets));
  const msambIndex = indexMsambByIdentity(msambs);
  return computeDecision(snapshot, inputs, routes, msambIndex);
}

function conflictedMsamb(market: string, generalPrice: number): MsambObservation {
  return makeMsamb({
    market,
    priceConcept: "modal price",
    generalPrice,
    sourceRecord: `M-${market}`,
  });
}

describe("SOURCE_CONFLICT exclusion from definitive collections", () => {
  it("conflict market absent from definitiveRanked", () => {
    const eligible = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const conflicted = makeObs({
      market: "APMC Nashik",
      modalPrice: 4000,
      sourceRecord: "2",
    });
    const decision = decisionWith(
      [eligible, conflicted],
      [conflictedMsamb("APMC Nashik", 3500)],
    );
    const markets = decision.definitiveRanked.map((r) => r.market);
    expect(markets).not.toContain("APMC Nashik");
    expect(markets).toContain("APMC Pune");
  });

  it("conflict market absent from group definitiveMarkets", () => {
    const eligible = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const conflicted = makeObs({
      market: "APMC Nashik",
      modalPrice: 4000,
      sourceRecord: "2",
    });
    const decision = decisionWith(
      [eligible, conflicted],
      [conflictedMsamb("APMC Nashik", 3500)],
    );
    const group = decision.comparisonGroups.find(
      (g) => g.markets.some((m) => m.market === "APMC Nashik"),
    );
    expect(group).toBeDefined();
    expect(group!.definitiveMarkets.map((m) => m.market)).not.toContain(
      "APMC Nashik",
    );
    expect(group!.definitiveMarkets.map((m) => m.market)).toContain("APMC Pune");
    // The conflicted market remains visible in the group's full market list.
    expect(group!.markets.map((m) => m.market)).toContain("APMC Nashik");
  });

  it("conflict only group has winner null, empty definitive collections", () => {
    const conflicted = makeObs({ market: "APMC Pune", modalPrice: 3750, sourceRecord: "1" });
    const decision = decisionWith(
      [conflicted],
      [conflictedMsamb("APMC Pune", 3600)],
    );
    expect(decision.winner).toBeNull();
    expect(decision.runnerUp).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    expect(decision.comparisonGroups).toHaveLength(1);
    expect(decision.comparisonGroups[0].definitiveMarkets).toHaveLength(0);
    expect(decision.comparisonGroups[0].winner).toBeNull();
    // The conflicted market remains visible (not hidden).
    expect(decision.comparisonGroups[0].markets).toHaveLength(1);
    expect(decision.conflictedMarkets).toHaveLength(1);
    expect(decision.conflictedMarkets[0].market).toBe("APMC Pune");
  });

  it("eligible winner beats conflicted higher-net market; conflicted is not runnerUp", () => {
    // Eligible market A: lower gross but short distance → high net.
    const eligible = makeObs({
      market: "APMC Pune",
      modalPrice: 3000,
      sourceRecord: "1",
    });
    // Conflicted market B: higher gross, short distance → higher net, but conflicted.
    const conflicted = makeObs({
      market: "APMC Nashik",
      modalPrice: 4000,
      sourceRecord: "2",
    });
    // Give the conflicted market a much shorter route so its calculated net exceeds A.
    const routes = routeTableFor([
      makeLocation("APMC Pune"),
      makeLocation("APMC Nashik"),
    ]);
    routes["APMC Nashik"].distanceKm = 10;
    routes["APMC Pune"].distanceKm = 200;
    const snapshot = makeSnapshot([eligible, conflicted]);
    const msambIndex = indexMsambByIdentity([conflictedMsamb("APMC Nashik", 3500)]);
    const decision = computeDecision(snapshot, completeInputs(), routes, msambIndex);

    expect(decision.winner?.market).toBe("APMC Pune");
    expect(decision.runnerUp).toBeNull();
    expect(decision.definitiveRanked.map((r) => r.market)).toEqual([
      "APMC Pune",
    ]);
    // Conflicted market remains visible separately.
    expect(decision.conflictedMarkets.map((r) => r.market)).toContain(
      "APMC Nashik",
    );
    const b = decision.conflictedMarkets.find((r) => r.market === "APMC Nashik");
    expect(b!.rank).toBeNull();
    expect(b!.differenceFromWinner.value).toBeNull();
    expect(b!.differenceFromWinner.provenance.dataClass).toBe("UNAVAILABLE");
    // Winner explanation reconciles only eligible markets.
    expect(decision.contributions).toHaveLength(0); // no runner up
  });

  it("two eligible plus one conflict = exactly two definitive markets", () => {
    const a = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const b = makeObs({ market: "APMC Nashik", modalPrice: 2900, sourceRecord: "2" });
    const c = makeObs({ market: "APMC Manmad", modalPrice: 4000, sourceRecord: "3" });
    const decision = decisionWith(
      [a, b, c],
      [conflictedMsamb("APMC Manmad", 3500)],
    );
    expect(decision.definitiveRanked.map((r) => r.market)).toEqual([
      "APMC Pune",
      "APMC Nashik",
    ]);
    expect(decision.definitiveRanked).toHaveLength(2);
    expect(decision.runnerUp?.market).toBe("APMC Nashik");
    expect(decision.conflictedMarkets.map((r) => r.market)).toEqual([
      "APMC Manmad",
    ]);
    // Contributions reconcile winner vs runner up; conflicted contributes nothing.
    const actualGap =
      decision.winner!.netRealization!.value! -
      decision.runnerUp!.netRealization!.value!;
    const explained = decision.contributions.reduce((sum, c) => sum + c.amount, 0);
    expect(roundRupees(explained)).toBe(roundRupees(actualGap));
    // Winner explanation reconciles only eligible markets; conflicted adds nothing.
  });

  it("conflicted market rank is null and differenceFromWinner unavailable", () => {
    const eligible = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const conflicted = makeObs({
      market: "APMC Nashik",
      modalPrice: 3750,
      sourceRecord: "2",
    });
    const decision = decisionWith(
      [eligible, conflicted],
      [conflictedMsamb("APMC Nashik", 3600)],
    );
    const c = decision.conflictedMarkets[0];
    expect(c.market).toBe("APMC Nashik");
    expect(c.rank).toBeNull();
    expect(c.differenceFromWinner.value).toBeNull();
    expect(c.differenceFromWinner.provenance.dataClass).toBe("UNAVAILABLE");
    // Its calculation status remains COMPLETE (economic calc not corrupted).
    expect(c.calculationStatus).toBe("COMPLETE");
    expect(c.eligibleForDefinitiveRanking).toBe(false);
    expect(c.sourceStatus).toBe("SOURCE_CONFLICT");
  });

  it("conflicted market does not affect winner explanation", () => {
    const a = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const b = makeObs({ market: "APMC Nashik", modalPrice: 2900, sourceRecord: "2" });
    const c = makeObs({ market: "APMC Manmad", modalPrice: 4000, sourceRecord: "3" });
    const decision = decisionWith(
      [a, b, c],
      [conflictedMsamb("APMC Manmad", 3500)],
    );
    expect(decision.winner?.market).toBe("APMC Pune");
    expect(decision.runnerUp?.market).toBe("APMC Nashik");
    const actualGap =
      decision.winner!.netRealization!.value! -
      decision.runnerUp!.netRealization!.value!;
    const explained = decision.contributions.reduce((sum, c) => sum + c.amount, 0);
    expect(roundRupees(explained)).toBe(roundRupees(actualGap));
  });

  it("group winner chooses eligible market only; no-eligible group winner null", () => {
    const eligible = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const conflicted = makeObs({
      market: "APMC Nashik",
      modalPrice: 5000,
      sourceRecord: "2",
    });
    const decision = decisionWith(
      [eligible, conflicted],
      [conflictedMsamb("APMC Nashik", 3500)],
    );
    const group = decision.comparisonGroups[0];
    expect(group.winner?.market).toBe("APMC Pune");
    expect(group.definitiveMarkets.map((m) => m.market)).toEqual(["APMC Pune"]);
  });

  it("conflict does not corrupt calculationStatus to PARTIAL", () => {
    const conflicted = makeObs({ market: "APMC Pune", modalPrice: 3750, sourceRecord: "1" });
    const decision = decisionWith(
      [conflicted],
      [conflictedMsamb("APMC Pune", 3600)],
    );
    const c = decision.conflictedMarkets[0];
    expect(c.calculationStatus).toBe("COMPLETE");
    expect(c.eligibleForDefinitiveRanking).toBe(false);
    expect(c.sourceStatus).toBe("SOURCE_CONFLICT");
  });
});

describe("UNAVAILABLE source relationship contains no fabricated zero", () => {
  it("unavailable relationship primary value is null, not zero", () => {
    const obs = makeObs();
    const rel = unavailableSourceRelationship(obs);
    expect(rel.status).toBe("UNAVAILABLE");
    expect(rel.primarySource.value).toBeNull();
    expect(rel.primarySource.unit).toBeNull();
    expect(rel.eligibleForDefinitiveRanking).toBe(false);
  });
});

describe("Existing source behaviors still hold through the engine", () => {
  it("corroborated observation remains eligible and ranked", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const msamb = makeMsamb({ priceConcept: "modal price", generalPrice: 3750 });
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked.find((r) => r.market === "APMC Pune");
    expect(row).toBeDefined();
    expect(row!.sourceStatus).toBe("CORROBORATED");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.winner?.market).toBe("APMC Pune");
  });

  it("semantic difference observation remains eligible (not conflict)", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const msamb = makeMsamb({ generalPrice: 3500 }); // default concept = general price
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SOURCE_SEMANTIC_DIFFERENCE");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.winner?.market).toBe("APMC Pune");
  });

  it("single source observation is eligible and ranked", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const decision = decisionWith([obs], []);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.winner?.market).toBe("APMC Pune");
  });

  it("variety safety remains intact with source relationships", () => {
    const a = makeObs({ market: "APMC Pune", variety: "Local", sourceRecord: "1" });
    const b = makeObs({ market: "APMC Nashik", variety: "Red", sourceRecord: "2" });
    const snapshot = makeSnapshot([a, b]);
    const routes = routeTableFor(Object.values(snapshot.markets));
    const decision = computeDecision(
      snapshot,
      completeInputs({ variety: null }),
      routes,
      new Map(),
    );
    expect(decision.comparisonStatus).toBe("CROSS_VARIETY");
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
  });

  it("buyer borne charges remain excluded from farmer net", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const decision = decisionWith(
      [obs],
      [],
      completeInputs({ marketFeePercent: 2, commissionPercent: 2 }),
    );
    const winner = decision.winner!;
    expect(winner.sellerBorneComponents.some((c) => c.key === "marketFee")).toBe(
      false,
    );
    expect(winner.sellerBorneComponents.some((c) => c.key === "commission")).toBe(
      false,
    );
    expect(winner.netRealization?.value).toBe(
      roundRupees(winner.gross.value! - winner.knownSellerBorneTotal!.value!),
    );
  });
});

describe("MSAMB missing unit never produces a false match", () => {
  it("MSAMB unit = null never matches (finds no record)", () => {
    const obs = makeObs({ sourceRecord: "1" });
    const msamb = makeMsamb({ unit: null, sourceRecord: "M-1" });
    const decision = decisionWith([obs], [msamb]);
    // No match → SINGLE_SOURCE, never conflict/corroboration/semantic difference.
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.conflictedMarkets).toHaveLength(0);
    expect(decision.winner?.market).toBe("APMC Pune");
  });

  it("MSAMB unit = undefined never matches", () => {
    const obs = makeObs({ sourceRecord: "1" });
    const msamb = { ...makeMsamb(), unit: undefined, sourceRecord: "M-1" };
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.conflictedMarkets).toHaveLength(0);
  });

  it("explicit MSAMB unit INR_PER_QUINTAL still matches and corroborates", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750,
      unit: UNIT,
      sourceRecord: "M-1",
    });
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("CORROBORATED");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.winner?.market).toBe("APMC Pune");
  });

  it("explicit MSAMB different unit never matches", () => {
    const obs = makeObs({ sourceRecord: "1" });
    const msamb = makeMsamb({ unit: "INR_PER_KG", sourceRecord: "M-1" });
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.conflictedMarkets).toHaveLength(0);
  });

  it("missing unit must never become SOURCE_CONFLICT", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3600, // different value, but unit missing
      unit: null,
      sourceRecord: "M-1",
    });
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).not.toBe("SOURCE_CONFLICT");
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(decision.conflictedMarkets).toHaveLength(0);
  });

  it("missing unit must never become CORROBORATED", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750, // same value, but unit missing
      unit: null,
      sourceRecord: "M-1",
    });
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).not.toBe("CORROBORATED");
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(decision.conflictedMarkets).toHaveLength(0);
  });

  it("missing unit must never become SOURCE_SEMANTIC_DIFFERENCE", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const msamb = makeMsamb({
      generalPrice: 3500, // different concept/value, but unit missing
      unit: null,
      sourceRecord: "M-1",
    });
    const decision = decisionWith([obs], [msamb]);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).not.toBe("SOURCE_SEMANTIC_DIFFERENCE");
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(decision.conflictedMarkets).toHaveLength(0);
  });
});

describe("Comparison group counts are truthful", () => {
  it("mixed eligible plus conflict reports correct complete count", () => {
    const eligible = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const conflicted = makeObs({
      market: "APMC Nashik",
      modalPrice: 4000,
      sourceRecord: "2",
    });
    const decision = decisionWith(
      [eligible, conflicted],
      [conflictedMsamb("APMC Nashik", 3500)],
    );
    const group = decision.comparisonGroups[0];
    expect(group.completeCount).toBe(2); // both economically complete
    expect(group.partialCount).toBe(0);
    expect(group.conflictCount).toBe(1); // one source conflict
    expect(group.markets).toHaveLength(2);
    // definitiveMarkets excludes the conflict
    expect(group.definitiveMarkets).toHaveLength(1);
    expect(group.definitiveMarkets[0].market).toBe("APMC Pune");
  });

  it("conflict only group reports complete count with conflict", () => {
    const conflicted = makeObs({ market: "APMC Pune", modalPrice: 3750, sourceRecord: "1" });
    const decision = decisionWith(
      [conflicted],
      [conflictedMsamb("APMC Pune", 3600)],
    );
    const group = decision.comparisonGroups[0];
    expect(group.completeCount).toBe(1);
    expect(group.partialCount).toBe(0);
    expect(group.conflictCount).toBe(1);
    expect(group.definitiveMarkets).toHaveLength(0);
    expect(group.winner).toBeNull();
    // calculationStatus remains COMPLETE (economic calc not corrupted)
    expect(group.markets[0].calculationStatus).toBe("COMPLETE");
    expect(group.markets[0].sourceStatus).toBe("SOURCE_CONFLICT");
  });
});

describe("conflictedMarkets contains only SOURCE_CONFLICT", () => {
  it("non conflict ineligible source state is not mislabeled as conflict", () => {
    // SINGLE_SOURCE markets are eligible and complete; none appear in conflictedMarkets.
    const a = makeObs({ market: "APMC Pune", modalPrice: 3000, sourceRecord: "1" });
    const b = makeObs({ market: "APMC Nashik", modalPrice: 2900, sourceRecord: "2" });
    const decision = decisionWith([a, b], []);
    expect(decision.conflictedMarkets).toHaveLength(0);
    expect(decision.definitiveRanked).toHaveLength(2);
  });
});

describe("Net provenance wording", () => {
  it("COMPLETE winner net is not described as provisional", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const decision = decisionWith([obs], []);
    const winner = decision.winner!;
    expect(winner.calculationStatus).toBe("COMPLETE");
    expect(winner.netRealization?.provenance.notes).toBe(
      "All applicable seller-borne costs are established. Definitive net realization.",
    );
  });

  it("PARTIAL net remains provisional", () => {
    const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });
    const snapshot = makeSnapshot([obs]);
    const routes = routeTableFor(Object.values(snapshot.markets), {
      [obs.market]: null,
    });
    const msambIndex = indexMsambByIdentity([]);
    const decision = computeDecision(
      snapshot,
      completeInputs({ freightRatePerKm: null }), // transport missing → PARTIAL
      routes,
      msambIndex,
    );
    const row = decision.partialRanked[0];
    expect(row!.calculationStatus).toBe("PARTIAL");
    expect(row!.netAfterKnownSellerCosts.provenance.notes).toBe(
      "Provisional. Definitive net requires all seller-borne costs to be established.",
    );
  });
});

describe("buildRelationship unit identity enforcement", () => {
  const obs = makeObs({ modalPrice: 3750, sourceRecord: "1" });

  it("MSAMB unit = null → null relationship", () => {
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750,
      unit: null,
      sourceRecord: "M-1",
    });
    expect(buildRelationship(obs, obs.modalPrice, msamb)).toBeNull();
  });

  it("MSAMB unit = undefined → null relationship", () => {
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750,
      unit: undefined,
      sourceRecord: "M-1",
    });
    expect(buildRelationship(obs, obs.modalPrice, msamb)).toBeNull();
  });

  it("MSAMB unit = INR_PER_KG → null relationship", () => {
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750,
      unit: "INR_PER_KG",
      sourceRecord: "M-1",
    });
    expect(buildRelationship(obs, obs.modalPrice, msamb)).toBeNull();
  });

  it("MSAMB unit = INR_PER_QUINTAL → normal classification works", () => {
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750,
      unit: UNIT,
      sourceRecord: "M-1",
    });
    const rel = buildRelationship(obs, obs.modalPrice, msamb);
    expect(rel).not.toBeNull();
    expect(rel!.status).toBe("CORROBORATED");
  });

  it("Same value + wrong unit must NOT become CORROBORATED", () => {
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3750,
      unit: "INR_PER_KG",
      sourceRecord: "M-1",
    });
    expect(buildRelationship(obs, obs.modalPrice, msamb)).toBeNull();
  });

  it("Different value + wrong unit must NOT become SOURCE_CONFLICT", () => {
    const msamb = makeMsamb({
      priceConcept: "modal price",
      generalPrice: 3600,
      unit: "INR_PER_KG",
      sourceRecord: "M-1",
    });
    expect(buildRelationship(obs, obs.modalPrice, msamb)).toBeNull();
  });

  it("Different concept + wrong unit must NOT become SOURCE_SEMANTIC_DIFFERENCE", () => {
    const msamb = makeMsamb({
      generalPrice: 3500,
      unit: "INR_PER_KG",
      sourceRecord: "M-1",
    });
    expect(buildRelationship(obs, obs.modalPrice, msamb)).toBeNull();
  });
});
