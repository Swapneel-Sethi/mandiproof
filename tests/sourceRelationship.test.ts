/**
 * Source relationship tests: MSAMB corroboration, semantic matching and conflict
 * handling.
 *
 * Fixtures are synthetic and exist ONLY in this test file. No synthetic value is
 * placed in production data (`src/data/`). The engine is tested through
 * `computeDecision` with an injected MSAMB index so the actual decision behavior
 * (winner eligibility, ranking, reconciliation) is covered, not just helpers.
 */

import { describe, expect, it } from "vitest";
import type { FarmerInputs, MarketLocation, MarketObservation, RouteTable, Snapshot } from "@/lib/domain/types";
import { computeDecision } from "@/lib/domain/engine";
import {
  buildRelationship,
  classifyRelationship,
  findMsambMatch,
  identitiesMatch,
  indexMsambByIdentity,
  observationIdentityKey,
  singleSourceRelationship,
  unavailableSourceRelationship,
} from "@/lib/domain/sourceRelationship";
import type { MsambObservation } from "@/lib/domain/sourceRelationship";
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

function makeRoutes(markets: MarketLocation[]): RouteTable {
  const table: RouteTable = {};
  for (const market of markets) {
    table[market.name] = {
      market: market.name,
      distanceKm: 50,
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

function baseInputs(overrides: Partial<FarmerInputs> = {}): FarmerInputs {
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
    markets[obs.market] = {
      name: obs.market,
      district: obs.district,
      latitude: 19.0,
      longitude: 73.0,
      locationPrecision: "district",
      geocodeSource: "Test",
    };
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
  obs: MarketObservation,
  msamb: MsambObservation | null,
  inputs: FarmerInputs = baseInputs(),
): ReturnType<typeof computeDecision> {
  const snapshot = makeSnapshot([obs]);
  const routes = makeRoutes(Object.values(snapshot.markets));
  const msambIndex = msamb ? indexMsambByIdentity([msamb]) : new Map();
  return computeDecision(snapshot, inputs, routes, msambIndex);
}

describe("source relationship classification", () => {
  it("1. exact semantic match with same value -> CORROBORATED", () => {
    const { status } = classifyRelationship({
      primaryConcept: "modal price",
      primaryValue: 3750,
      secondaryConcept: "modal price",
      secondaryValue: 3750,
    });
    expect(status).toBe("CORROBORATED");
  });

  it("2. exact semantic match with different value -> SOURCE_CONFLICT", () => {
    const { status } = classifyRelationship({
      primaryConcept: "modal price",
      primaryValue: 3750,
      secondaryConcept: "modal price",
      secondaryValue: 3600,
    });
    expect(status).toBe("SOURCE_CONFLICT");
  });

  it("3. modal versus general -> SOURCE_SEMANTIC_DIFFERENCE", () => {
    const { status } = classifyRelationship({
      primaryConcept: "modal price",
      primaryValue: 3750,
      secondaryConcept: "general price",
      secondaryValue: 3500,
    });
    expect(status).toBe("SOURCE_SEMANTIC_DIFFERENCE");
  });

  it("4. different variety -> no match", () => {
    const obs = makeObs({ variety: "Local" });
    const msamb = makeMsamb({ variety: "Red" });
    expect(identitiesMatch(obs, msamb)).toBe(false);
    expect(findMsambMatch(obs, indexMsambByIdentity([msamb]))).toBeNull();
  });

  it("5. different grade -> no match", () => {
    const obs = makeObs({ grade: "Local" });
    const msamb = makeMsamb({ grade: "FAQ" });
    expect(identitiesMatch(obs, msamb)).toBe(false);
    expect(findMsambMatch(obs, indexMsambByIdentity([msamb]))).toBeNull();
  });

  it("6. different observation date -> no match", () => {
    const obs = makeObs({ observationDate: "2026-12-14" });
    const msamb = makeMsamb({ observationDate: "2026-12-13" });
    expect(identitiesMatch(obs, msamb)).toBe(false);
    expect(findMsambMatch(obs, indexMsambByIdentity([msamb]))).toBeNull();
  });

  it("7. different market -> no match", () => {
    const obs = makeObs({ market: "APMC Pune" });
    const msamb = makeMsamb({ market: "APMC Mumbai" });
    expect(identitiesMatch(obs, msamb)).toBe(false);
    expect(findMsambMatch(obs, indexMsambByIdentity([msamb]))).toBeNull();
  });

  it("8. different unit -> no match", () => {
    const obs = makeObs();
    const msamb = makeMsamb({ unit: "INR_PER_KG" as const });
    // unit is part of the identity key; a differing unit must not match.
    const keyObs = observationIdentityKey({
      commodity: obs.commodity,
      market: obs.market,
      variety: obs.variety,
      grade: obs.grade,
      observationDate: obs.observationDate,
      unit: UNIT,
    });
    const keyMsamb = observationIdentityKey({
      commodity: msamb.commodity,
      market: msamb.market,
      variety: msamb.variety,
      grade: msamb.grade,
      observationDate: msamb.observationDate,
      unit: msamb.unit ?? UNIT,
    });
    expect(keyObs).not.toBe(keyMsamb);
  });

  it("9. only OGD -> SINGLE_SOURCE", () => {
    const obs = makeObs();
    const rel = singleSourceRelationship(obs, obs.modalPrice);
    expect(rel.status).toBe("SINGLE_SOURCE");
    expect(rel.eligibleForDefinitiveRanking).toBe(true);
    expect(rel.corroboratingSource).toBeUndefined();
    expect(rel.conflictingSource).toBeUndefined();
  });

  it("10. no source -> UNAVAILABLE", () => {
    const obs = makeObs();
    const rel = unavailableSourceRelationship(obs);
    expect(rel.status).toBe("UNAVAILABLE");
    expect(rel.eligibleForDefinitiveRanking).toBe(false);
  });
});

describe("source relationship in the decision", () => {
  it("11. CORROBORATED observation remains eligible for definitive winner", () => {
    const obs = makeObs({ modalPrice: 3750 });
    const msamb = makeMsamb({ priceConcept: "modal price", generalPrice: 3750 });
    const decision = decisionWith(obs, msamb);
    const row = decision.definitiveRanked.find((r) => r.market === "APMC Pune");
    expect(row).toBeDefined();
    expect(row!.sourceStatus).toBe("CORROBORATED");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(decision.winner?.market).toBe("APMC Pune");
    // Corroboration does not switch the decision price away from OGD modal.
    expect(row!.observation.modalPrice).toBe(3750);
    expect(row!.pricePerQuintal.value).toBe(3750);
  });

  it("12. SOURCE_CONFLICT observation excluded from definitive winner and ranking", () => {
    const obs = makeObs({ modalPrice: 3750 });
    const msamb = makeMsamb({ priceConcept: "modal price", generalPrice: 3600 });
    const decision = decisionWith(obs, msamb);
    // Only market, conflicted → no definitive winner, not ranked.
    expect(decision.winner).toBeNull();
    expect(decision.runnerUp).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    // Conflicted market preserved separately, not in definitive collections.
    expect(decision.conflictedMarkets).toHaveLength(1);
    const row = decision.conflictedMarkets[0];
    expect(row.market).toBe("APMC Pune");
    expect(row.sourceStatus).toBe("SOURCE_CONFLICT");
    expect(row.eligibleForDefinitiveRanking).toBe(false);
    expect(row.rank).toBeNull();
    expect(row.differenceFromWinner.value).toBeNull();
    expect(row.differenceFromWinner.provenance.dataClass).toBe("UNAVAILABLE");
    // Economic calculation status remains COMPLETE (source trust not mixed in).
    expect(row.calculationStatus).toBe("COMPLETE");
  });

  it("13. SOURCE_CONFLICT preserves both observations", () => {
    const obs = makeObs({ modalPrice: 3750 });
    const msamb = makeMsamb({ priceConcept: "modal price", generalPrice: 3600 });
    const decision = decisionWith(obs, msamb);
    expect(decision.definitiveRanked).toHaveLength(0);
    const row = decision.conflictedMarkets[0];
    // Primary OGD observation survives.
    expect(row.observation.modalPrice).toBe(3750);
    expect(row.pricePerQuintal.value).toBe(3750);
    // Conflicting MSAMB observation is preserved in provenance.
    const cs = row.pricePerQuintal.provenance.conflictingSource;
    expect(cs).toBeDefined();
    expect(cs!.sourceOrganization).toBe("Maharashtra State Agricultural Marketing Board (MSAMB)");
    expect(cs!.value).toBe(3600);
    expect(cs!.unit).toBe("INR_PER_QUINTAL");
    // Relationship detail preserves both.
    expect(row.sourceRelationship?.conflictingSource?.value).toBe(3600);
    expect(row.sourceRelationship?.primarySource.value).toBe(3750);
  });

  it("14. SOURCE_SEMANTIC_DIFFERENCE does not become a conflict", () => {
    const obs = makeObs({ modalPrice: 3750 });
    const msamb = makeMsamb({ generalPrice: 3500 }); // default concept = general price
    const decision = decisionWith(obs, msamb);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SOURCE_SEMANTIC_DIFFERENCE");
    expect(row!.sourceStatus).not.toBe("SOURCE_CONFLICT");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(row!.sourceRelationship?.semanticDifference).toBeDefined();
    expect(row!.sourceRelationship?.semanticDifference!.primaryConcept).toBe("modal price");
    expect(row!.sourceRelationship?.semanticDifference!.secondaryConcept).toBe("general price");
  });

  it("15. Primary OGD modal remains the decision price when MSAMB general price is semantically different", () => {
    const obs = makeObs({ modalPrice: 3750 });
    const msamb = makeMsamb({ generalPrice: 3500 });
    const decision = decisionWith(obs, msamb);
    const row = decision.winner!;
    // Net realization derives from OGD modal (3750), not MSAMB general (3500).
    expect(row.pricePerQuintal.value).toBe(3750);
    expect(row.observation.modalPrice).toBe(3750);
    expect(row.sourceRelationship?.semanticDifference?.secondaryValue).toBe(3500);
  });

  it("16. Winner explanation reconciles exactly after conflict exclusion", () => {
    const winnerObs = makeObs({ market: "APMC Pune", modalPrice: 3800, sourceRecord: "1001" });
    const loserObs = makeObs({
      id: "APMC Nashik|Onion|Local|Local|2026-12-14",
      market: "APMC Nashik",
      modalPrice: 3600,
      sourceRecord: "1002",
    });
    // Loser is source-conflicted → excluded from definitive ranking.
    const loserMsamb = makeMsamb({
      market: "APMC Nashik",
      priceConcept: "modal price",
      generalPrice: 3500,
      sourceRecord: "M-1002",
    });
    const snapshot = makeSnapshot([winnerObs, loserObs]);
    const routes = makeRoutes(Object.values(snapshot.markets));
    const msambIndex = indexMsambByIdentity([loserMsamb]);
    const decision = computeDecision(snapshot, baseInputs({ variety: "Local" }), routes, msambIndex);
    expect(decision.winner?.market).toBe("APMC Pune");
    expect(decision.runnerUp).toBeNull();
    // Only the eligible market is definitive ranked.
    expect(decision.definitiveRanked.map((r) => r.market)).toEqual(["APMC Pune"]);
    // Conflicted loser preserved separately, not in definitive ranking.
    expect(decision.conflictedMarkets.map((r) => r.market)).toContain("APMC Nashik");
    const loserRow = decision.conflictedMarkets.find((r) => r.market === "APMC Nashik");
    expect(loserRow!.sourceStatus).toBe("SOURCE_CONFLICT");
    expect(loserRow!.eligibleForDefinitiveRanking).toBe(false);
    // Winner explanation reconciles only eligible markets (no runner up → none).
    expect(decision.contributions).toHaveLength(0);
  });

  it("17. Cross variety safety remains intact", () => {
    const obsA = makeObs({ market: "APMC Pune", variety: "Local", sourceRecord: "1" });
    const obsB = makeObs({ market: "APMC Nashik", variety: "Red", sourceRecord: "2" });
    const snapshot = makeSnapshot([obsA, obsB]);
    const routes = makeRoutes(Object.values(snapshot.markets));
    const decision = computeDecision(snapshot, baseInputs({ variety: null }), routes);
    expect(decision.comparisonStatus).toBe("CROSS_VARIETY");
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    // All eligible markets remain visible via comparison groups.
    const allGroupMarkets = decision.comparisonGroups.flatMap((g) =>
      g.markets.map((m) => m.market),
    );
    expect(allGroupMarkets).toContain("APMC Pune");
    expect(allGroupMarkets).toContain("APMC Nashik");
  });

  it("18. Cross grade safety remains intact", () => {
    const obsA = makeObs({ market: "APMC Pune", grade: "FAQ", sourceRecord: "1" });
    const obsB = makeObs({ market: "APMC Nashik", grade: "Non-FAQ", sourceRecord: "2" });
    const snapshot = makeSnapshot([obsA, obsB]);
    const routes = makeRoutes(Object.values(snapshot.markets));
    const decision = computeDecision(snapshot, baseInputs({ variety: "Local" }), routes);
    expect(decision.comparisonStatus).toBe("CROSS_GRADE");
    expect(decision.winner).toBeNull();
    expect(decision.definitiveRanked).toHaveLength(0);
    // All eligible markets remain visible via comparison groups.
    const allGroupMarkets = decision.comparisonGroups.flatMap((g) =>
      g.markets.map((m) => m.market),
    );
    expect(allGroupMarkets).toContain("APMC Pune");
    expect(allGroupMarkets).toContain("APMC Nashik");
  });

  it("19. Buyer borne charges remain excluded from farmer net", () => {
    const obs = makeObs();
    const decision = decisionWith(obs, null, baseInputs({ marketFeePercent: 2, commissionPercent: 2 }));
    const winner = decision.winner!;
    const fee = winner.components.find((c) => c.key === "marketFee")!;
    const comm = winner.components.find((c) => c.key === "commission")!;
    expect(fee.payer).toBe("BUYER");
    expect(comm.payer).toBe("BUYER");
    expect(winner.sellerBorneComponents.some((c) => c.key === "marketFee")).toBe(false);
    expect(winner.sellerBorneComponents.some((c) => c.key === "commission")).toBe(false);
    expect(winner.netRealization?.value).toBe(roundRupees(winner.gross.value! - winner.knownSellerBorneTotal!.value!));
  });

  it("20. a normal market with no MSAMB record is SINGLE_SOURCE and eligible", () => {
    const obs = makeObs();
    const decision = decisionWith(obs, null);
    const row = decision.definitiveRanked[0];
    expect(row!.sourceStatus).toBe("SINGLE_SOURCE");
    expect(row!.eligibleForDefinitiveRanking).toBe(true);
    expect(row!.sourceRelationship?.corroboratingSource).toBeUndefined();
    expect(row!.sourceRelationship?.conflictingSource).toBeUndefined();
  });
});
