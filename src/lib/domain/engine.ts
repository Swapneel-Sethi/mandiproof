/**
 * The deterministic decision engine.
 *
 * This module is the economic authority of the product. No language model output
 * reaches it: the only inputs are government observations, OpenStreetMap routes and
 * values the farmer typed. Everything it emits is either derived from those inputs
 * or explicitly marked unavailable.
 *
 * Cost model (seller-side net realization):
 *   Market fee and commission / ADT are BUYER borne under the Maharashtra APMC
 *   framework. They are shown for transparency but are NEVER deducted from the
 *   farmer's net realization.
 *   Transport, hamali / handling, weighing / measurement and storage are FARMER
 *   borne. Storage is NOT_APPLICABLE when the farmer sells immediately.
 *   A missing farmer-borne cost is never treated as zero.
 */

import {
  derived,
  estimated,
  formatDate,
  kgToQuintal,
  observed,
  quintalToKg,
  roundRupees,
  roundTo,
  unavailable,
  userProvided,
} from "./measures";
import {
  buildCostEstimateProfile,
} from "./costEstimation";
import {
  buildRelationship,
  findMsambMatch,
  singleSourceRelationship,
} from "./sourceRelationship";
import type { MsambObservation } from "./sourceRelationship";
import type {
  CalculationStatus,
  ComparisonGroup,
  ComparisonStatus,
  Contribution,
  CostComponent,
  CostComponentKey,
  CostPayer,
  CostEstimateProfile,
  CostSpectrumEntry,
  Decision,
  EvidenceMode,
  FarmerInputs,
  MarketComparison,
  MarketObservation,
  Measure,
  RouteTable,
  Snapshot,
  SourceStatus,
} from "./types";

export const COST_LABELS: Record<CostComponentKey, string> = {
  transport: "Transport",
  hamali: "Hamali / handling / loading",
  weighing: "Weighing / measurement",
  storage: "Storage",
  marketFee: "Market fee",
  commission: "Commission / ADT",
};

export const SELLER_BORNE_KEYS: CostComponentKey[] = [
  "transport",
  "hamali",
  "weighing",
  "storage",
];

export const BUYER_BORNE_KEYS: CostComponentKey[] = [
  "marketFee",
  "commission",
];

export const COST_ORDER: CostComponentKey[] = [
  "transport",
  "hamali",
  "weighing",
  "storage",
  "marketFee",
  "commission",
];

function normalise(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Candidate observations for a commodity. One row per market and variety, because
 * the same market can report two varieties at genuinely different prices and
 * collapsing them would hide a real difference from the farmer.
 */
export function selectCandidates(
  snapshot: Snapshot,
  commodity: string,
  variety: string | null,
): MarketObservation[] {
  const target = normalise(commodity);
  return snapshot.observations.filter((obs) => {
    if (normalise(obs.commodity) !== target) return false;
    if (variety && normalise(obs.variety) !== normalise(variety)) return false;
    return true;
  });
}

export function comparisonGroupKey(obs: MarketObservation): string {
  return `${normalise(obs.commodity)}|${normalise(obs.variety || "")}|${
    normalise(obs.grade || "")
  }`;
}

export function varietiesFor(snapshot: Snapshot, commodity: string): string[] {
  const target = normalise(commodity);
  const seen = new Set<string>();
  for (const obs of snapshot.observations) {
    if (normalise(obs.commodity) === target && obs.variety) seen.add(obs.variety);
  }
  return [...seen].sort();
}

function priceMeasure(obs: MarketObservation, snapshot: Snapshot): Measure {
  return observed({
    label: "Modal price",
    value: obs.modalPrice,
    unit: "INR_PER_QUINTAL",
    sourceName: snapshot.source.organization,
    sourceOrganization: snapshot.source.organization,
    sourceUrl: snapshot.source.url,
    dataset: `${snapshot.source.dataset} (resource ${snapshot.source.resource_id})`,
    recordIdentifier: obs.sourceRecord,
    observationDate: obs.observationDate,
    retrievedAt: snapshot.retrieval.retrievedAt,
    originalValue: `min ${obs.minPrice}, max ${obs.maxPrice}, modal ${obs.modalPrice} INR per quintal`,
    notes: `${obs.market}, ${obs.district}. Variety ${obs.variety || "not stated"}, grade ${obs.grade || "not stated"}.`,
    id: `price:${obs.id}`,
  });
}

function distanceMeasure(
  obs: MarketObservation,
  routes: RouteTable,
  originLabel: string,
): Measure {
  const route = routes[obs.market];
  if (!route || route.distanceKm === null) {
    return unavailable(
      "Road distance",
      "KM",
      `No road route could be computed from ${originLabel} to ${obs.market.trim()}. Transport cost stays unavailable rather than being approximated.`,
      `distance:${obs.id}`,
    );
  }
  return derived({
    label: "Road distance",
    value: roundTo(route.distanceKm, 1),
    unit: "KM",
    calculation: `Driving route from ${originLabel} to ${obs.market.trim()} computed on the OpenStreetMap road network`,
    sourceName: "OpenStreetMap road network via OSRM",
    sourceOrganization: "OpenStreetMap contributors, routing by OSRM",
    sourceUrl: "https://project-osrm.org/",
    inputs: [`origin:${originLabel}`, `market:${obs.market}`],
    confidence: "high",
    notes: `Market coordinates: ${route.provenance.notes ?? ""}`,
    id: `distance:${obs.id}`,
  });
}

interface BuildArgs {
  obs: MarketObservation;
  snapshot: Snapshot;
  inputs: FarmerInputs;
  routes: RouteTable;
  quantityQuintal: number;
  gross: Measure;
  distance: Measure;
  /** Pre-computed cost estimate profile for this market (may be null if no
   * distance is available). */
  estimateProfile: CostEstimateProfile | null;
}

function costComponent(
  key: CostComponentKey,
  label: string,
  payer: CostPayer,
  measure: Measure,
): CostComponent {
  return {
    key,
    label,
    payer,
    availability: measure.value === null ? "MISSING" : "KNOWN",
    measure,
    sellerBorne: payer === "FARMER" && measure.value !== null,
  };
}

function buildComponents({
  obs,
  inputs,
  routes,
  quantityQuintal,
  gross,
  distance,
  estimateProfile,
}: BuildArgs): {
  components: CostComponent[];
  sellerBorneComponents: CostComponent[];
  buyerBorneComponents: CostComponent[];
  knownSellerBorneTotal: Measure | null;
  netAfterKnownSellerCosts: Measure;
  calculationStatus: CalculationStatus;
  missingSellerCosts: string[];
} {
  const components: CostComponent[] = [];

  // --- Transport: FARMER borne. Always applicable when a route exists.
  let transport: Measure;
  const marketQuote =
    inputs.quotedFreightTotalsByMarket != null
      ? inputs.quotedFreightTotalsByMarket[obs.market.trim()]
      : undefined;

  if (inputs.freightRatePerKm !== null && distance.value !== null) {
    // Farmer-supplied freight rate takes precedence over any estimate.
    const rate = userProvided({
      label: "Freight rate",
      value: inputs.freightRatePerKm,
      unit: "INR_PER_KM",
      notes: "Rate entered by the farmer for this calculation.",
      id: `rate:${obs.id}`,
    });

    let transportValue: number;
    let transportCalc: string;
    if (marketQuote !== undefined && marketQuote !== null) {
      transportValue = roundRupees(marketQuote);
      transportCalc = `Farmer quoted total: ₹${marketQuote} for ${obs.market.trim()}`;
    } else {
      transportValue = roundRupees(distance.value * inputs.freightRatePerKm);
      transportCalc = `${roundTo(distance.value, 1)} km x ₹${inputs.freightRatePerKm} per km`;
    }
    transport = derived({
      label: "Transport",
      value: transportValue,
      unit: "INR",
      calculation: transportCalc,
      inputs: [distance.id, rate.id],
      sourceName: "OpenStreetMap route x farmer freight rate",
      sourceOrganization: "OSRM routing over OpenStreetMap, rate from farmer input",
      notes: `Route to ${obs.market.trim()}.`,
      id: `transport:${obs.id}`,
    });
  } else if (estimateProfile?.transport) {
    // No farmer rate: use the evidence-backed freight estimate.
    transport = estimated({
      label: "Transport",
      value: estimateProfile.transport.value,
      unit: "INR",
      sourceName: estimateProfile.transport.sourceName,
      sourceOrganization: estimateProfile.transport.sourceOrganization,
      sourceUrl: estimateProfile.transport.sourceUrl,
      dataset: estimateProfile.transport.dataset,
      observationDate: estimateProfile.transport.observationDate,
      retrievedAt: estimateProfile.transport.retrievedAt,
      originalValue: estimateProfile.transport.originalValue,
      transformation: estimateProfile.transport.calculation,
      calculation: estimateProfile.transport.calculation,
      inputs: estimateProfile.transport.inputs,
      confidence: estimateProfile.transport.confidence,
      estimateBasis: estimateProfile.transport.estimateBasis,
      uncertaintyRange: estimateProfile.transport.uncertaintyRange,
      notes: estimateProfile.transport.notes,
      id: `transport:${obs.id}`,
    });
  } else if (distance.value === null) {
    transport = unavailable(
      "Transport",
      "INR",
      "No freight rate or quoted total was entered and no road route is available to estimate transport. Transport is never assumed.",
      `transport:${obs.id}`,
    );
  } else {
    // Distance is available but no estimate could be produced (should not
    // happen with current benchmark coverage, but handled defensively).
    transport = unavailable(
      "Transport",
      "INR",
      "No freight rate or quoted total was entered and no freight estimate could be produced. Transport is never assumed.",
      `transport:${obs.id}`,
    );
  }
  components.push(costComponent("transport", COST_LABELS.transport, "FARMER", transport));

  // --- Hamali / handling / loading: FARMER borne (Maharashtra APMC practice).
  let hamali: Measure;
  if (inputs.hamaliPerQuintal !== null) {
    hamali = derived({
      label: "Hamali / handling / loading",
      value: roundRupees(inputs.hamaliPerQuintal * quantityQuintal),
      unit: "INR",
      calculation: `₹${inputs.hamaliPerQuintal} per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
      inputs: [],
      sourceName: "Farmer input",
      sourceOrganization: "Entered in this session",
      notes: "Hamali/handling charge per quintal borne by the farmer.",
      id: `hamali:${obs.id}`,
    });
  } else if (estimateProfile?.hamali) {
    // No farmer rate: use the evidence-backed APMC hamali estimate.
    // estimateProfile.hamali.value is already the final rupee total
    // (per-quintal rate × quantity computed in the estimation layer).
    hamali = estimated({
      label: "Hamali / handling / loading",
      value: roundRupees(estimateProfile.hamali.value),
      unit: "INR",
      sourceName: estimateProfile.hamali.sourceName,
      sourceOrganization: estimateProfile.hamali.sourceOrganization,
      sourceUrl: estimateProfile.hamali.sourceUrl,
      dataset: estimateProfile.hamali.dataset,
      observationDate: estimateProfile.hamali.observationDate,
      retrievedAt: estimateProfile.hamali.retrievedAt,
      originalValue: estimateProfile.hamali.originalValue,
      transformation: estimateProfile.hamali.calculation,
      calculation: estimateProfile.hamali.calculation,
      inputs: estimateProfile.hamali.inputs,
      confidence: estimateProfile.hamali.confidence,
      estimateBasis: estimateProfile.hamali.estimateBasis,
      evidenceAgeClass: estimateProfile.hamali.evidenceAgeClass,
      uncertaintyRange: estimateProfile.hamali.uncertaintyRange,
      notes: estimateProfile.hamali.notes,
      id: `hamali:${obs.id}`,
    });
  } else {
    hamali = unavailable(
      "Hamali / handling / loading",
      "INR",
      "No verified hamali rate is integrated and none was entered by the farmer.",
      `hamali:${obs.id}`,
    );
  }
  components.push(costComponent("hamali", COST_LABELS.hamali, "FARMER", hamali));

  // --- Weighing / measurement: FARMER borne (Maharashtra APMC practice).
  let weighing: Measure;
  if (inputs.weighingPerQuintal !== null) {
    weighing = derived({
      label: "Weighing / measurement",
      value: roundRupees(inputs.weighingPerQuintal * quantityQuintal),
      unit: "INR",
      calculation: `₹${inputs.weighingPerQuintal} per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
      inputs: [],
      sourceName: "Farmer input",
      sourceOrganization: "Entered in this session",
      notes: "Weighing/measurement charge per quintal borne by the farmer.",
      id: `weighing:${obs.id}`,
    });
  } else if (estimateProfile?.weighing) {
    // No farmer rate: use the evidence-backed APMC weighing estimate.
    // estimateProfile.weighing.value is already the final rupee total
    // (per-quintal rate × quantity computed in the estimation layer).
    weighing = estimated({
      label: "Weighing / measurement",
      value: roundRupees(estimateProfile.weighing.value),
      unit: "INR",
      sourceName: estimateProfile.weighing.sourceName,
      sourceOrganization: estimateProfile.weighing.sourceOrganization,
      sourceUrl: estimateProfile.weighing.sourceUrl,
      dataset: estimateProfile.weighing.dataset,
      observationDate: estimateProfile.weighing.observationDate,
      retrievedAt: estimateProfile.weighing.retrievedAt,
      originalValue: estimateProfile.weighing.originalValue,
      transformation: estimateProfile.weighing.calculation,
      calculation: estimateProfile.weighing.calculation,
      inputs: estimateProfile.weighing.inputs,
      confidence: estimateProfile.weighing.confidence,
      estimateBasis: estimateProfile.weighing.estimateBasis,
      evidenceAgeClass: estimateProfile.weighing.evidenceAgeClass,
      uncertaintyRange: estimateProfile.weighing.uncertaintyRange,
      notes: estimateProfile.weighing.notes,
      id: `weighing:${obs.id}`,
    });
  } else {
    weighing = unavailable(
      "Weighing / measurement",
      "INR",
      "No verified weighing/measurement rate is integrated and none was entered by the farmer.",
      `weighing:${obs.id}`,
    );
  }
  components.push(costComponent("weighing", COST_LABELS.weighing, "FARMER", weighing));

  // --- Storage: FARMER borne, NOT_APPLICABLE when the farmer sells immediately.
  let storage: Measure;
  if (inputs.storageTotal === null) {
    storage = unavailable(
      "Storage",
      "INR",
      "The farmer did not elect to store. Storage is not applicable to an immediate sale.",
      `storage:${obs.id}`,
    );
  } else {
    storage = userProvided({
      label: "Storage",
      value: inputs.storageTotal,
      unit: "INR",
      notes: "Total storage cost entered by the farmer.",
      id: `storage:${obs.id}`,
    });
  }
  // Override availability: NOT_APPLICABLE when no storage elected.
  const storageAvailability: "KNOWN" | "NOT_APPLICABLE" =
    inputs.storageTotal === null ? "NOT_APPLICABLE" : "KNOWN";
  components.push({
    key: "storage",
    label: COST_LABELS.storage,
    payer: "FARMER",
    availability: storageAvailability,
    measure: storage,
    sellerBorne: storageAvailability === "KNOWN",
  });

  // --- Market fee: BUYER borne. NOT deducted from farmer net.
  let marketFee: Measure;
  if (inputs.marketFeePercent === null) {
    marketFee = unavailable(
      "Market fee",
      "INR",
      "No market fee rate entered. Market fee is buyer borne under the APMC Act and is not deducted from farmer net.",
      `marketFee:${obs.id}`,
    );
  } else {
    marketFee = derived({
      label: "Market fee",
      value: roundRupees((gross.value! * inputs.marketFeePercent) / 100),
      unit: "INR",
      calculation: `${inputs.marketFeePercent}% of gross sale value`,
      inputs: [gross.id],
      notes: "Buyer borne under the APMC Act. Not deducted from farmer net realization.",
      id: `marketFee:${obs.id}`,
    });
  }
  components.push(costComponent("marketFee", COST_LABELS.marketFee, "BUYER", marketFee));

  // --- Commission / ADT: BUYER borne. Cannot be collected from the farmer.
  let commission: Measure;
  if (inputs.commissionPercent === null) {
    commission = unavailable(
      "Commission / ADT",
      "INR",
      "No commission rate entered. Commission/ADT is buyer borne and cannot be collected from the farmer.",
      `commission:${obs.id}`,
    );
  } else {
    commission = derived({
      label: "Commission / ADT",
      value: roundRupees((gross.value! * inputs.commissionPercent) / 100),
      unit: "INR",
      calculation: `${inputs.commissionPercent}% of gross sale value`,
      inputs: [gross.id],
      notes: "Buyer borne. Cannot be collected from the farmer under Maharashtra APMC rules.",
      id: `commission:${obs.id}`,
    });
  }
  components.push(costComponent("commission", COST_LABELS.commission, "BUYER", commission));

  const sellerBorneComponents = components.filter((c) => c.sellerBorne);
  const buyerBorneComponents = components.filter((c) => c.payer === "BUYER");

  const sellerBorneTotalValue = roundRupees(
    sellerBorneComponents.reduce((sum, c) => sum + (c.measure.value ?? 0), 0),
  );
  const knownSellerBorneTotal =
    sellerBorneComponents.length === 0
      ? null
      : derived({
          label: "Known seller-borne cost",
          value: sellerBorneTotalValue,
          unit: "INR",
          calculation: `Sum of established farmer-borne costs: ${sellerBorneComponents
            .map((c) => c.label)
            .join(", ")}`,
          inputs: sellerBorneComponents.map((c) => c.measure.id),
          confidence: sellerBorneComponents.every((c) => c.measure.value !== null)
            ? "high"
            : "low",
          id: `knownSellerBorneTotal:${obs.id}`,
        });

  const netAfterKnownValue = gross.value! - sellerBorneTotalValue;

  // A seller-borne component is "applicable" when it must be established for a
  // definitive farmer net. Transport, hamali and weighing are always applicable.
  // Storage is applicable only when the farmer elected to store.
  const applicableSeller = components.filter(
    (c) =>
      c.payer === "FARMER" &&
      (c.key !== "storage" || c.availability !== "NOT_APPLICABLE"),
  );
  const missingApplicable = applicableSeller.filter((c) => c.availability === "MISSING");

  let calculationStatus: CalculationStatus;
  if (gross.value === null) {
    calculationStatus = "INSUFFICIENT_DATA";
  } else if (missingApplicable.length > 0) {
    calculationStatus = "PARTIAL";
  } else {
    calculationStatus = "COMPLETE";
  }

  const netAfterKnown = derived({
    label: "Net after known seller costs",
    value: roundRupees(netAfterKnownValue),
    unit: "INR",
    calculation: `Gross sale value ${roundRupees(gross.value!)} - known seller-borne costs ${roundRupees(
      sellerBorneTotalValue,
    )}`,
    inputs: [gross.id].concat(knownSellerBorneTotal ? [knownSellerBorneTotal.id] : []),
    confidence: missingSellerCosts(components).length > 0 ? "low" : "high",
    notes:
      calculationStatus === "COMPLETE"
        ? "All applicable seller-borne costs are established. Definitive net realization."
        : "Provisional. Definitive net requires all seller-borne costs to be established.",
    id: `netAfterKnown:${obs.id}`,
  });

  const netRealization =
    calculationStatus === "COMPLETE" ? netAfterKnown : null;

  return {
    components,
    sellerBorneComponents,
    buyerBorneComponents,
    knownSellerBorneTotal,
    netAfterKnownSellerCosts: netAfterKnown,
    calculationStatus,
    missingSellerCosts: missingApplicable.map((c) => c.label),
  };
}

function missingSellerCosts(components: CostComponent[]): string[] {
  return components
    .filter(
      (c) =>
        c.payer === "FARMER" &&
        (c.key !== "storage" || c.availability !== "NOT_APPLICABLE") &&
        c.availability === "MISSING",
    )
    .map((c) => c.label);
}

export function computeDecision(
  snapshot: Snapshot,
  inputs: FarmerInputs,
  routes: RouteTable,
  /** Optional index of MSAMB observations keyed by commodity|market|variety|grade|date|unit.
   * When absent, every market is SINGLE_SOURCE (OGD only). */
  msambIndex: Map<string, MsambObservation> = new Map(),
): Decision {
  const quantityQuintal = kgToQuintal(inputs.quantityKg);
  const candidates = selectCandidates(snapshot, inputs.commodity, inputs.variety);
  const completePool: MarketComparison[] = [];
  const partialPool: MarketComparison[] = [];
  const excluded: MarketComparison[] = [];

  for (const obs of candidates) {
    const location = snapshot.markets[obs.market];
    const price = priceMeasure(obs, snapshot);

    const msambMatch = findMsambMatch(obs, msambIndex);
    let relationship =
      msambMatch ? buildRelationship(obs, obs.modalPrice, msambMatch) : null;
    if (!relationship) {
      relationship = singleSourceRelationship(obs, obs.modalPrice);
    }
    price.provenance.sourceStatus = relationship.status;
    if (relationship.conflictingSource) {
      price.provenance.conflictingSource = relationship.conflictingSource;
    }

    if (!location) {
      excluded.push(
        emptyComparison(obs, snapshot, inputs, routes, "Market coordinates are not resolved."),
      );
      continue;
    }

    const gross = derived({
      label: "Gross sale value",
      value: roundRupees(price.value! * quantityQuintal),
      unit: "INR",
      calculation: `${obs.modalPrice} INR per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
      inputs: [price.id],
      notes: "Observed modal price multiplied by the quantity the farmer entered.",
      id: `gross:${obs.id}`,
    });

    const distance = distanceMeasure(obs, routes, inputs.originLabel);
    const estimateProfile = distance.value != null
      ? buildCostEstimateProfile({
          distanceKm: distance.value,
          quantityKg: inputs.quantityKg,
          quantityQuintal,
          commodity: obs.commodity,
          market: obs.market,
          district: obs.district,
          marketLocations: snapshot.markets,
          userProvided: {
            transport: inputs.freightRatePerKm,
            hamali: inputs.hamaliPerQuintal,
            weighing: inputs.weighingPerQuintal,
          },
        })
      : null;
    const {
      components,
      sellerBorneComponents,
      buyerBorneComponents,
      knownSellerBorneTotal,
      netAfterKnownSellerCosts,
      calculationStatus,
      missingSellerCosts: missing,
    } = buildComponents({
      obs,
      snapshot,
      inputs,
      routes,
      quantityQuintal,
      gross,
      distance,
      estimateProfile,
    });

    const netRealization =
      calculationStatus === "COMPLETE" ? netAfterKnownSellerCosts : null;

    const comparison: MarketComparison = {
      market: obs.market.trim(),
      district: obs.district,
      observation: obs,
      location,
      distance,
      pricePerQuintal: price,
      quantityQuintal,
      comparisonGroupKey: comparisonGroupKey(obs),
      gross,
      components,
      sellerBorneComponents,
      buyerBorneComponents,
      knownSellerBorneTotal,
      netAfterKnownSellerCosts,
      netRealization,
      netPerKg:
        netRealization !== null && netRealization.value !== null
          ? derived({
              label: "Net per kg",
              value: roundTo(netRealization.value / inputs.quantityKg, 2),
              unit: "INR_PER_KG",
              calculation: `${roundRupees(netRealization.value)} / ${inputs.quantityKg} kg`,
              inputs: [netRealization.id],
              confidence: calculationStatus === "COMPLETE" ? "high" : "low",
              id: `netPerKg:${obs.id}`,
            })
          : unavailable(
              "Net per kg",
              "INR_PER_KG",
              "Net realization not determinable.",
              `netPerKg:${obs.id}`,
            ),
      netPerQuintal:
        netRealization !== null && netRealization.value !== null
          ? derived({
              label: "Net per quintal",
              value: roundTo(netRealization.value / quantityQuintal, 2),
              unit: "INR_PER_QUINTAL",
              calculation: `${roundRupees(netRealization.value)} / ${roundTo(
                quantityQuintal,
                2,
              )} quintal`,
              inputs: [netRealization.id],
              confidence: calculationStatus === "COMPLETE" ? "high" : "low",
              id: `netPerQuintal:${obs.id}`,
            })
          : unavailable(
              "Net per quintal",
              "INR_PER_QUINTAL",
              "Net realization not determinable.",
              `netPerQuintal:${obs.id}`,
            ),
      calculationStatus,
      missingSellerCosts: missing,
      eligible: true,
      varietyComparable: inputs.variety === null || normalise(obs.variety) === normalise(inputs.variety),
      rank: null,
      differenceFromWinner: unavailable("Difference from winner", "INR", "Ranking not yet applied."),
      sourceStatus: relationship.status,
      eligibleForDefinitiveRanking: relationship.eligibleForDefinitiveRanking,
      sourceRelationship: relationship,
      evidenceMode: estimateProfile?.evidenceMode ?? "USER_PROVIDED",
      estimateProfile: estimateProfile ?? undefined,
    };

    if (calculationStatus === "COMPLETE") {
      completePool.push(comparison);
    } else {
      partialPool.push(comparison);
    }
  }

  // completePool = every market whose seller-side calculation is complete.
  // eligibleComplete = complete AND source-integrity permits definitive ranking.
  // A COMPLETE market in SOURCE_CONFLICT is economically complete but is not
  // eligible for definitive ranking. It is preserved and shown, but it is never
  // ranked, never the winner and never a runner up.
  completePool.sort((a, b) => {
    const netDiff = (b.netRealization!.value ?? 0) - (a.netRealization!.value ?? 0);
    if (netDiff !== 0) return netDiff;
    const aDist = a.distance.value ?? Number.POSITIVE_INFINITY;
    const bDist = b.distance.value ?? Number.POSITIVE_INFINITY;
    if (aDist !== bDist) return aDist - bDist;
    return a.market.localeCompare(b.market);
  });

  const eligibleComplete = completePool.filter((r) => r.eligibleForDefinitiveRanking);
  // `conflictedMarkets` contains only SOURCE_CONFLICT markets. Other ineligible
  // source states (for example UNAVAILABLE) remain visible through the general
  // comparison structures (`comparisonGroups[*].markets`) but are never silently
  // mixed into the conflict collection.
  const conflictedComplete = completePool.filter(
    (r) => r.sourceStatus === "SOURCE_CONFLICT",
  );

  // Cross-comparison-group comparisons must not produce a single definitive winner.
  const comparisonGroupMap = new Map<string, MarketComparison[]>();
  for (const row of [...completePool, ...partialPool]) {
    const group = comparisonGroupMap.get(row.comparisonGroupKey) ?? [];
    group.push(row);
    comparisonGroupMap.set(row.comparisonGroupKey, group);
  }
  const singleGroup = comparisonGroupMap.size === 1;

  // Only eligible complete markets may be winner / runner up / ranked.
  const winner = singleGroup ? (eligibleComplete[0] ?? null) : null;
  const runnerUp = singleGroup ? (eligibleComplete[1] ?? null) : null;

  function differenceFromWinner(row: MarketComparison, winnerRow: MarketComparison): Measure {
    return derived({
      label: "Difference from winner",
      value: roundRupees((row.netRealization!.value ?? 0) - (winnerRow.netRealization!.value ?? 0)),
      unit: "INR",
      calculation: `${row.market} net ${roundRupees(row.netRealization!.value ?? 0)} - ${winnerRow.market} net ${roundRupees(
        winnerRow.netRealization!.value ?? 0,
      )}`,
      inputs: [row.netRealization!.id, winnerRow.netRealization!.id],
      id: `difference:${row.observation.id}`,
    });
  }

  // Assign ranks and difference-from-winner only to eligible complete markets, only
  // within a single comparison group. Conflicted and partial markets carry no rank
  // and no difference from winner.
  if (singleGroup && winner) {
    eligibleComplete.forEach((row, index) => {
      row.rank = index + 1;
      row.differenceFromWinner = differenceFromWinner(row, winner);
    });
  }
  for (const row of conflictedComplete) {
    row.rank = null;
    row.differenceFromWinner = unavailable(
      "Difference from winner",
      "INR",
      "Source conflict: market is not eligible for definitive ranking.",
      `difference:${row.observation.id}`,
    );
  }
  for (const row of partialPool) {
    row.rank = null;
    row.differenceFromWinner = unavailable(
      "Difference from winner",
      "INR",
      "Partial market: not eligible for definitive ranking.",
      `difference:${row.observation.id}`,
    );
  }

  // Partial markets are provisionally ordered by net after known seller costs so the
  // farmer can see the direction, but they carry no definitive rank.
  partialPool.sort((a, b) => {
    const netDiff =
      (b.netAfterKnownSellerCosts.value ?? 0) - (a.netAfterKnownSellerCosts.value ?? 0);
    if (netDiff !== 0) return netDiff;
    return a.market.localeCompare(b.market);
  });

  const contributions = winner && runnerUp ? buildContributions(winner, runnerUp) : [];
  const costSpectrum = buildCostSpectrum([...completePool, ...partialPool]);
  const grossSpread = buildGrossSpread([...completePool, ...partialPool]);

  const comparisonGroups: ComparisonGroup[] = [];
  for (const [key, markets] of comparisonGroupMap) {
    const def = markets
      .filter((m) => m.calculationStatus === "COMPLETE")
      .filter((m) => m.eligibleForDefinitiveRanking)
      .sort((a, b) => (b.netRealization!.value ?? 0) - (a.netRealization!.value ?? 0));
    const part = markets.filter((m) => m.calculationStatus !== "COMPLETE");
    const parts = key.split("|");
    comparisonGroups.push({
      commodity: parts[0],
      variety: parts[1] ?? undefined,
      grade: parts[2] ?? undefined,
      key,
      markets,
      definitiveMarkets: def,
      partialMarkets: part,
      winner: def[0] ?? null,
      completeCount: markets.filter((m) => m.calculationStatus === "COMPLETE").length,
      partialCount: markets.filter((m) => m.calculationStatus !== "COMPLETE").length,
      conflictCount: markets.filter((m) => m.sourceStatus === "SOURCE_CONFLICT").length,
    });
  }

  const allComplete = completePool.length > 0 && partialPool.length === 0;
  const numGroups = comparisonGroupMap.size;
  const distinctVarieties = new Set(
    comparisonGroups.map((g) => g.variety)
  ).size;
  let comparisonStatus: ComparisonStatus = "COMPLETE";
  if (completePool.length === 0 && partialPool.length === 0) {
    comparisonStatus = "INSUFFICIENT_DATA";
  } else if (numGroups > 1 && distinctVarieties > 1) {
    comparisonStatus = "CROSS_VARIETY";
  } else if (numGroups > 1 && distinctVarieties === 1) {
    comparisonStatus = "CROSS_GRADE";
  } else if (!allComplete) {
    comparisonStatus = "PARTIAL";
  } else {
    comparisonStatus = "COMPLETE";
  }

  return {
    inputs,
    winner,
    runnerUp,
    definitiveRanked:
      comparisonStatus === "CROSS_VARIETY" || comparisonStatus === "CROSS_GRADE"
        ? []
        : eligibleComplete,
    partialRanked: partialPool,
    conflictedMarkets: conflictedComplete,
    excluded,
    comparisonGroups,
    comparisonStatus,
    contributions,
    costSpectrum,
    grossSpread,
    rankingBasis:
      "Markets are ranked by definitive farmer net realization: observed gross sale value minus every established seller-borne cost (transport, hamali, weighing and storage when applicable). Market fee and commission / ADT are buyer borne and are not deducted. Only markets with complete seller-side cost data can be ranked, and a definitive winner is only declared when compared markets are of a single variety. Ties break on the shorter road distance, then on market name. No weight is applied and no result is overridden.",
    caveats: [
      ...buildCaveats(snapshot, inputs, completePool, partialPool, excluded),
      ...(conflictedComplete.length > 0
        ? [
            "One or more complete markets were excluded from definitive ranking because their price source conflicts with an independent source.",
          ]
        : []),
    ],
    snapshot: {
      observationDates: snapshot.observationDates,
      retrievedAt: snapshot.retrieval.retrievedAt,
      generatedAt: snapshot.generatedAt,
      sourceName: snapshot.source.name,
      sourceOrganization: snapshot.source.organization,
      sourceUrl: snapshot.source.url,
    },
  };
}

function emptyComparison(
  obs: MarketObservation,
  snapshot: Snapshot,
  inputs: FarmerInputs,
  routes: RouteTable,
  reason: string,
): MarketComparison {
  const quantityQuintal = kgToQuintal(inputs.quantityKg);
  const price = priceMeasure(obs, snapshot);
  const gross = derived({
    label: "Gross sale value",
    value: roundRupees(price.value! * quantityQuintal),
    unit: "INR",
    calculation: `${obs.modalPrice} INR per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
    inputs: [price.id],
    id: `gross:${obs.id}`,
  });
  const distance = distanceMeasure(obs, routes, inputs.originLabel);
  const netRealization = unavailable(
    "Net realization",
    "INR",
    reason,
    `net:${obs.id}`,
  );
  const netAfterKnown = unavailable(
    "Net after known seller costs",
    "INR",
    reason,
    `netAfterKnown:${obs.id}`,
  );
  const knownSellerBorneTotal = null;

  return {
    market: obs.market.trim(),
    district: obs.district,
    observation: obs,
    location: {
      name: obs.market,
      district: obs.district,
      latitude: Number.NaN,
      longitude: Number.NaN,
      locationPrecision: "district",
      geocodeSource: "Not resolved",
    },
    distance,
    pricePerQuintal: price,
    quantityQuintal,
    comparisonGroupKey: comparisonGroupKey(obs),
    gross,
    components: [],
    sellerBorneComponents: [],
    buyerBorneComponents: [],
    knownSellerBorneTotal,
    netAfterKnownSellerCosts: netAfterKnown,
    netRealization: null,
    netPerKg: unavailable("Net per kg", "INR_PER_KG", reason, `netPerKg:${obs.id}`),
    netPerQuintal: unavailable("Net per quintal", "INR_PER_QUINTAL", reason, `netPerQuintal:${obs.id}`),
    calculationStatus: "INSUFFICIENT_DATA",
    missingSellerCosts: SELLER_BORNE_KEYS.map((k) => COST_LABELS[k]),
    eligible: false,
    eligibilityReason: reason,
    varietyComparable: true,
    rank: null,
    differenceFromWinner: unavailable("Difference from winner", "INR", reason),
    sourceStatus: "SINGLE_SOURCE",
    eligibleForDefinitiveRanking: true,
    sourceRelationship: undefined,
    evidenceMode: "USER_PROVIDED",
    estimateProfile: undefined,
  };
}

function buildContributions(winner: MarketComparison, other: MarketComparison): Contribution[] {
  const contributions: Contribution[] = [];
  const qty = winner.quantityQuintal;

  const priceAdvantage = roundRupees(
    (winner.pricePerQuintal.value! - other.pricePerQuintal.value!) * qty,
  );
  contributions.push({
    key: "price",
    label: "Observed price advantage",
    amount: priceAdvantage,
    explanation: `Modal price ${roundRupees(winner.pricePerQuintal.value!)} against ${roundRupees(
      other.pricePerQuintal.value!,
    )} INR per quintal on ${roundTo(qty, 2)} quintal.`,
  });

  // Cost difference only reconciles seller-borne costs. Buyer borne charges are
  // excluded because they do not affect farmer net.
  for (const key of SELLER_BORNE_KEYS) {
    const a = winner.sellerBorneComponents.find((c) => c.key === key);
    const b = other.sellerBorneComponents.find((c) => c.key === key);
    if (!a || !b) continue;
    if (a.measure.value === null || b.measure.value === null) {
      contributions.push({
        key,
        label: COST_LABELS[key],
        amount: 0,
        explanation: "Not comparable because at least one side has no verified value.",
      });
      continue;
    }
    const advantage = roundRupees(b.measure.value - a.measure.value);
    contributions.push({
      key,
      label: COST_LABELS[key],
      amount: advantage,
      explanation: `${winner.market} ${roundRupees(a.measure.value)} against ${other.market} ${roundRupees(
        b.measure.value,
      )} INR.`,
    });
  }

  return contributions;
}

function buildCostSpectrum(rows: MarketComparison[]): CostSpectrumEntry[] {
  const entries: CostSpectrumEntry[] = [];

  const consider = (
    key: CostComponentKey,
    label: string,
    payer: CostPayer,
    get: (r: MarketComparison) => number | null,
    applicable: (r: MarketComparison) => boolean,
  ) => {
    const available = rows
      .filter(applicable)
      .map((row) => ({ market: row.market, value: get(row) }))
      .filter((x): x is { market: string; value: number } => x.value !== null);
    if (available.length === 0) {
      entries.push({
        key,
        label,
        min: null,
        max: null,
        minMarket: null,
        maxMarket: null,
        spread: null,
        availableInMarkets: 0,
      });
      return;
    }
    const sorted = [...available].sort((a, b) => a.value - b.value);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    entries.push({
      key,
      label,
      min: min.value,
      max: max.value,
      minMarket: min.market,
      maxMarket: max.market,
      spread: max.value - min.value,
      availableInMarkets: available.length,
    });
  };

  // Seller-borne components: spectrum over markets where the cost is applicable.
  consider("transport", COST_LABELS.transport, "FARMER", (r) => {
    const c = r.components.find((c) => c.key === "transport");
    return c?.measure.value ?? null;
  }, (r) => true);
  consider("hamali", COST_LABELS.hamali, "FARMER", (r) => {
    const c = r.components.find((c) => c.key === "hamali");
    return c?.measure.value ?? null;
  }, (r) => true);
  consider("weighing", COST_LABELS.weighing, "FARMER", (r) => {
    const c = r.components.find((c) => c.key === "weighing");
    return c?.measure.value ?? null;
  }, (r) => true);
  consider("storage", COST_LABELS.storage, "FARMER", (r) => {
    const c = r.components.find((c) => c.key === "storage");
    return c?.measure.value ?? null;
  }, (r) => r.components.find((c) => c.key === "storage")?.availability === "KNOWN");

  // Buyer borne components are NOT part of farmer net cost; omit from cost spectrum.
  return entries;
}

function buildGrossSpread(rows: MarketComparison[]) {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => (a.gross.value ?? 0) - (b.gross.value ?? 0));
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  return {
    min: min.gross.value!,
    max: max.gross.value!,
    minMarket: min.market,
    maxMarket: max.market,
  };
}

function buildCaveats(
  snapshot: Snapshot,
  inputs: FarmerInputs,
  complete: MarketComparison[],
  partial: MarketComparison[],
  excluded: MarketComparison[],
): string[] {
  const caveats: string[] = [];

  // Inspect actual transport measure provenance, not input fields.
  const transportMeasures = [...complete, ...partial].map((r) => {
    const c = r.components.find((c) => c.key === "transport");
    return c ? c.measure : null;
  }).filter((m): m is Measure => m != null);

  const transportEstimatedCount = transportMeasures.filter(
    (m) => m.provenance.dataClass === "ESTIMATED",
  ).length;
  const transportUnavailableCount = transportMeasures.filter(
    (m) => m.provenance.dataClass === "UNAVAILABLE",
  ).length;
  const transportUserProvidedCount = transportMeasures.filter(
    (m) => m.provenance.dataClass === "USER_PROVIDED",
  ).length;

  if (transportUnavailableCount > 0) {
    if (transportUnavailableCount === transportMeasures.length && transportMeasures.length > 0) {
      caveats.push(
        "Transport is unavailable for every compared market because no usable road route or freight estimate could be established. Transport is never assumed.",
      );
    } else {
      caveats.push(
        `${transportUnavailableCount} compared market${transportUnavailableCount === 1 ? "" : "s"} have no usable transport estimate and therefore remain incomplete for definitive ranking.`,
      );
    }
  }

  if (transportEstimatedCount > 0 && transportUserProvidedCount === 0) {
    caveats.push(
      "Transport cost is estimated from the DPIIT road freight benchmark (distance × quantity × per-tonne-per-km rate). Actual freight may vary.",
    );
  } else if (transportEstimatedCount > 0 && transportUserProvidedCount > 0) {
    caveats.push(
      "Transport uses a mix of evidence-backed benchmark estimates and farmer-entered transport values. Actual freight may vary.",
    );
  }

  if (partial.length > 0) {
    caveats.push(
      `${partial.length} market${partial.length === 1 ? "" : "s"} have incomplete seller-side cost data. Their net realization is provisional and they cannot be the definitive winner. Missing: ${[
        ...new Set(partial.flatMap((r) => r.missingSellerCosts)),
      ].join(", ")}.`,
    );
  }

  if (complete.length === 0 && partial.length > 0) {
    caveats.push(
      "No market has complete seller-side cost data, so no definitive net winner can be shown. The highest observed price is shown separately and is not a net recommendation.",
    );
  }

  if (excluded.length > 0) {
    caveats.push(
      `${excluded.length} market${excluded.length === 1 ? "" : "s"} could not be compared and ${excluded.length === 1 ? "is" : "are"} listed separately with the reason.`,
    );
  }

  if (snapshot.observationDates.length === 1) {
    caveats.push(
      `The government resource currently exposes a single observation date (${formatDate(
        snapshot.observationDates[0],
      )}). No price history is available from this source, so no trend or sale window recommendation is shown.`,
    );
  }

  const districtPrecision = complete
    .concat(partial)
    .filter((r) => r.location.locationPrecision === "district");
  if (districtPrecision.length > 0) {
    caveats.push(
      `${districtPrecision.length} market location${districtPrecision.length === 1 ? " is" : "s are"} resolved only to district precision, so the road distance to ${districtPrecision
        .slice(0, 3)
        .map((r) => r.market)
        .join(", ")} is approximate.`,
    );
  }

  const varieties = new Set(
    [...complete, ...partial].map((r) => r.observation.variety).filter(Boolean),
  );
  if (varieties.size > 1 && inputs.variety === null) {
    caveats.push(
      `Markets reported more than one variety (${[...varieties].join(", ")}). Price differences between varieties are real quality differences, not market advantage. Select a variety to compare like with like.`,
    );
  }

  return caveats;
}
