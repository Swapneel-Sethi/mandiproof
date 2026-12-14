/**
 * Deterministic source relationship matching between the primary OGD / AGMARKNET
 * observation and an independent MSAMB observation.
 *
 * Price concepts are never collapsed: AGMARKNET "modal price" and MSAMB "general
 * price" are different concepts unless verified equivalent. A difference in value
 * between different concepts is SOURCE_SEMANTIC_DIFFERENCE, not a conflict.
 *
 * All functions here are pure and tested with synthetic fixtures only. Production
 * data never contains invented MSAMB records.
 */

import type {
  ConflictingSource,
  MarketObservation,
  SemanticDifference,
  SourceRelationship,
  SourceRef,
  SourceStatus,
} from "./types";

const OGD_SOURCE_META: {
  sourceName: string;
  sourceOrganization: string;
  sourceUrl: string;
  priceConcept: string;
} = {
  sourceName: "Current Daily Price of Various Commodities from Various Markets (Mandi)",
  sourceOrganization:
    "Government of India, Open Government Data Platform India (AGMARKNET)",
  sourceUrl:
    "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070",
  priceConcept: "modal price",
};

const MSAMB_SOURCE_META: {
  sourceName: string;
  sourceOrganization: string;
  sourceUrl: string;
  priceConcept: string;
} = {
  sourceName: "Daily APMC Market Prices",
  sourceOrganization: "Maharashtra State Agricultural Marketing Board (MSAMB)",
  sourceUrl: "https://www.msamb.com/ApmcDetail/APMCPriceInformation",
  priceConcept: "general price",
};

export const UNIT = "INR_PER_QUINTAL";

/**
 * Normalise a label for identity comparison: trim, collapse whitespace, lowercase.
 * Harmless formatting differences only; never removes semantic content.
 */
function normaliseLabel(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Deterministic identity key for matching an OGD observation to an MSAMB
 * observation. All six identity fields must match; matching on fewer fields is
 * never treated as a match.
 */
export function observationIdentityKey({
  commodity,
  market,
  variety,
  grade,
  observationDate,
  unit,
}: {
  commodity: string;
  market: string;
  variety: string;
  grade: string;
  observationDate: string;
  unit: string;
}): string {
  return [
    normaliseLabel(commodity),
    normaliseLabel(market),
    normaliseLabel(variety),
    normaliseLabel(grade),
    normaliseLabel(observationDate),
    normaliseLabel(unit),
  ].join("|");
}

/**
 * Build the identity key from a MarketObservation (OGD side). Unit is always
 * INR_PER_QUINTAL for government prices.
 */
export function ogdIdentityKey(obs: MarketObservation): string {
  return observationIdentityKey({
    commodity: obs.commodity,
    market: obs.market,
    variety: obs.variety,
    grade: obs.grade,
    observationDate: obs.observationDate,
    unit: UNIT,
  });
}

/**
 * Check whether two observations share every identity field required for a
 * comparison. Returns false if any field differs.
 */
export function identitiesMatch(
  a: { commodity: string; market: string; variety: string; grade: string; observationDate: string },
  b: { commodity: string; market: string; variety: string; grade: string; observationDate: string },
): boolean {
  return (
    normaliseLabel(a.commodity) === normaliseLabel(b.commodity) &&
    normaliseLabel(a.market) === normaliseLabel(b.market) &&
    normaliseLabel(a.variety) === normaliseLabel(b.variety) &&
    normaliseLabel(a.grade) === normaliseLabel(b.grade) &&
    normaliseLabel(a.observationDate) === normaliseLabel(b.observationDate)
  );
}

/**
 * Classify the relationship between a primary OGD price concept/value and a
 * secondary MSAMB price concept/value.
 *
 * A. Same semantic field + same value  -> CORROBORATED
 * B. Same semantic field + different value -> SOURCE_CONFLICT
 * C. Different price concepts -> SOURCE_SEMANTIC_DIFFERENCE (not a conflict)
 */
export function classifyRelationship({
  primaryConcept,
  primaryValue,
  secondaryConcept,
  secondaryValue,
}: {
  primaryConcept: string;
  primaryValue: number;
  secondaryConcept: string;
  secondaryValue: number;
}): {
  status: SourceStatus;
  explanation: string;
} {
  const sameConcept = normaliseLabel(primaryConcept) === normaliseLabel(secondaryConcept);
  const sameValue = primaryValue === secondaryValue;

  if (sameConcept && sameValue) {
    return {
      status: "CORROBORATED",
      explanation: `Both ${primaryConcept} report ₹${primaryValue} per quintal.`,
    };
  }
  if (sameConcept && !sameValue) {
    return {
      status: "SOURCE_CONFLICT",
      explanation: `Same ${primaryConcept} but sources disagree: ₹${primaryValue} vs ₹${secondaryValue} per quintal.`,
    };
  }
  return {
    status: "SOURCE_SEMANTIC_DIFFERENCE",
    explanation: `Different price concepts: ${primaryConcept} ₹${primaryValue} per quintal vs ${secondaryConcept} ₹${secondaryValue} per quintal.`,
  };
}

/**
 * Build a SourceRelationship for a single OGD observation against a matched
 * MSAMB observation. Returns null when no MSAMB record matches on all identity
 * fields (SINGLE_SOURCE handled by the caller).
 */
export function buildRelationship(
  obs: MarketObservation,
  ogdModalValue: number,
  msamb: MsambObservation,
): SourceRelationship | null {
  // A missing MSAMB unit cannot be part of a valid identity match. Reject the
  // record rather than inventing a default unit.
  if (msamb.unit === null || msamb.unit === undefined) return null;
  // A different unit (e.g. INR_PER_KG vs INR_PER_QUINTAL) is a real semantic
  // difference in the identity itself, not a price to be compared. Reject it
  // rather than treating two differently-priced quantities as comparable.
  if (msamb.unit !== UNIT) return null;
  if (!identitiesMatch(obs, msamb)) return null;
  if (msamb.generalPrice === null) return null;

  const secondaryConcept = msamb.priceConcept ?? MSAMB_SOURCE_META.priceConcept;
  const { status, explanation } = classifyRelationship({
    primaryConcept: OGD_SOURCE_META.priceConcept,
    primaryValue: ogdModalValue,
    secondaryConcept,
    secondaryValue: msamb.generalPrice,
  });

  const primarySource: SourceRef = {
    ...OGD_SOURCE_META,
    recordIdentifier: obs.sourceRecord,
    observationDate: obs.observationDate,
    value: ogdModalValue,
    unit: UNIT,
  };

  const secondarySource: SourceRef = {
    ...MSAMB_SOURCE_META,
    recordIdentifier: msamb.sourceRecord ?? undefined,
    observationDate: msamb.observationDate,
    value: msamb.generalPrice,
    unit: msamb.unit,
    priceConcept: secondaryConcept,
  };

  const relationship: SourceRelationship = {
    status,
    primarySource,
    primaryPriceConcept: OGD_SOURCE_META.priceConcept,
    matchingIdentity: {
      commodity: obs.commodity,
      market: obs.market,
      variety: obs.variety,
      grade: obs.grade,
      observationDate: obs.observationDate,
      unit: UNIT,
    },
    corroboratingSource: undefined,
    conflictingSource: undefined,
    semanticDifference: undefined,
    eligibleForDefinitiveRanking: status !== "SOURCE_CONFLICT",
    explanation,
  };

  if (status === "CORROBORATED") {
    relationship.corroboratingSource = secondarySource;
  } else if (status === "SOURCE_CONFLICT") {
    relationship.conflictingSource = {
      sourceName: secondarySource.sourceName,
      sourceOrganization: secondarySource.sourceOrganization,
      sourceUrl: secondarySource.sourceUrl,
      value: secondarySource.value,
      unit: secondarySource.unit,
      observationDate: secondarySource.observationDate,
      notes: `MSAMB ${secondaryConcept} disagrees with AGMARKNET modal price.`,
    };
    relationship.eligibleForDefinitiveRanking = false;
  } else {
    relationship.semanticDifference = {
      primaryConcept: OGD_SOURCE_META.priceConcept,
      primaryValue: ogdModalValue,
      secondaryConcept,
      secondaryValue: msamb.generalPrice,
      explanation,
    };
  }

  return relationship;
}

/**
 * Index MSAMB observations by their identity key for O(1) lookup.
 */
export function indexMsambByIdentity(records: MsambObservation[]): Map<string, MsambObservation> {
  const index = new Map<string, MsambObservation>();
  for (const record of records) {
    // A missing MSAMB unit cannot be part of a valid identity match. Do not
    // index the record so it can never be matched, and never invent a unit.
    if (record.unit === null || record.unit === undefined) continue;
    const key = observationIdentityKey({
      commodity: record.commodity,
      market: record.market,
      variety: record.variety,
      grade: record.grade,
      observationDate: record.observationDate,
      unit: record.unit,
    });
    index.set(key, record);
  }
  return index;
}

/**
 * Find the MSAMB observation matching an OGD observation on all identity
 * fields. Returns null when none matches.
 */
export function findMsambMatch(
  obs: MarketObservation,
  msambIndex: Map<string, MsambObservation>,
): MsambObservation | null {
  const key = ogdIdentityKey(obs);
  return msambIndex.get(key) ?? null;
}

/**
 * Default relationship when no MSAMB record exists for an observation.
 */
export function singleSourceRelationship(
  obs: MarketObservation,
  ogdModalValue: number,
): SourceRelationship {
  return {
    status: "SINGLE_SOURCE",
    primarySource: {
      ...OGD_SOURCE_META,
      recordIdentifier: obs.sourceRecord,
      observationDate: obs.observationDate,
      value: ogdModalValue,
      unit: UNIT,
    },
    primaryPriceConcept: OGD_SOURCE_META.priceConcept,
    matchingIdentity: {
      commodity: obs.commodity,
      market: obs.market,
      variety: obs.variety,
      grade: obs.grade,
      observationDate: obs.observationDate,
      unit: UNIT,
    },
    corroboratingSource: undefined,
    conflictingSource: undefined,
    semanticDifference: undefined,
    eligibleForDefinitiveRanking: true,
    explanation: "Only the AGMARKNET observation is available for this market.",
  };
}

/**
 * Default relationship when no source can be read at all.
 */
export function unavailableSourceRelationship(
  obs: MarketObservation,
): SourceRelationship {
  return {
    status: "UNAVAILABLE",
    primarySource: {
      ...OGD_SOURCE_META,
      recordIdentifier: obs.sourceRecord,
      observationDate: obs.observationDate,
      value: null,
      unit: null,
    },
    primaryPriceConcept: OGD_SOURCE_META.priceConcept,
    matchingIdentity: {
      commodity: obs.commodity,
      market: obs.market,
      variety: obs.variety,
      grade: obs.grade,
      observationDate: obs.observationDate,
      unit: UNIT,
    },
    corroboratingSource: undefined,
    conflictingSource: undefined,
    semanticDifference: undefined,
    eligibleForDefinitiveRanking: false,
    explanation: "No price source could be read for this observation.",
  };
}

/** A single MSAMB daily price record, matching the published fields. */
export interface MsambObservation {
  commodity: string;
  market: string;
  variety: string;
  grade: string;
  observationDate: string;
  quantity?: number | null;
  arrivals?: number | null;
  minimumPrice: number | null;
  maximumPrice: number | null;
  generalPrice: number | null;
  unit?: string | null;
  sourceRecord?: string | null;
  retrievedAt?: string | null;
  rawValue: string | null;
  /** The price concept this MSAMB value represents. Defaults to "general price";
   * set to "modal price" only when MSAMB reports the same semantic concept. */
  priceConcept?: string;
}
