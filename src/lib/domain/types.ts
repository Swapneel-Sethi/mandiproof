/**
 * Domain types for MandiProof.
 *
 * The central rule of this codebase: a number only exists inside a `Measure`,
 * and a `Measure` always carries how it was obtained. There is no code path that
 * produces a bare number for display. That is what makes the provenance audit
 * graph structural rather than decorative.
 */

export type DataClass =
  | "OBSERVED"
  | "DERIVED"
  | "ESTIMATED"
  | "USER_PROVIDED"
  | "UNAVAILABLE";

export const DATA_CLASS_LABEL: Record<DataClass, string> = {
  OBSERVED: "Observed",
  DERIVED: "Derived",
  ESTIMATED: "Estimated",
  USER_PROVIDED: "User provided",
  UNAVAILABLE: "Unavailable",
};

/**
 * Who economically bears a cost. This determines whether the amount is deducted
 * from the farmer's net realization. Buyer borne charges are shown for
 * transparency but never subtracted from farmer proceeds by default.
 */
export type CostPayer = "FARMER" | "BUYER" | "SHARED" | "CONDITIONAL" | "UNKNOWN";

export const PAYER_LABEL: Record<CostPayer, string> = {
  FARMER: "Farmer borne",
  BUYER: "Buyer borne",
  SHARED: "Shared",
  CONDITIONAL: "Conditional",
  UNKNOWN: "Not established",
};

/**
 * Whether a cost component has an established value, is missing, or does not
 * apply to this scenario (for example storage when the farmer sells immediately).
 * NOT_APPLICABLE is distinct from UNAVAILABLE and from ₹0.
 */
export type CostAvailability = "KNOWN" | "MISSING" | "NOT_APPLICABLE";

export const AVAILABILITY_LABEL: Record<CostAvailability, string> = {
  KNOWN: "Established",
  MISSING: "Not established",
  NOT_APPLICABLE: "Not applicable",
};

/**
 * Whether a definitive farmer net realization can be determined.
 * PARTIAL markets are compared provisionally but are never presented as the
 * definitive net winner.
 */
export type CalculationStatus = "COMPLETE" | "PARTIAL" | "INSUFFICIENT_DATA";

export const STATUS_LABEL: Record<CalculationStatus, string> = {
  COMPLETE: "Complete",
  PARTIAL: "Partial",
  INSUFFICIENT_DATA: "Insufficient data",
};

/**
 * Source relationship status for a value that may have multiple official sources.
 * CORROBORATED: independent sources agree on the same semantic value.
 * SOURCE_CONFLICT: same semantic observation, different values; both preserved.
 * SOURCE_SEMANTIC_DIFFERENCE: sources refer to different price concepts
 *   (e.g. modal vs general price); not a conflict, not corroboration.
 * SINGLE_SOURCE: only one usable source exists.
 * UNAVAILABLE: no source.
 */
export type SourceStatus =
  | "CORROBORATED"
  | "SOURCE_CONFLICT"
  | "SOURCE_SEMANTIC_DIFFERENCE"
  | "SINGLE_SOURCE"
  | "UNAVAILABLE";

export const SOURCE_STATUS_LABEL: Record<SourceStatus, string> = {
  CORROBORATED: "Corroborated",
  SOURCE_CONFLICT: "Source conflict",
  SOURCE_SEMANTIC_DIFFERENCE: "Source difference",
  SINGLE_SOURCE: "Single source",
  UNAVAILABLE: "Unavailable",
};

/**
 * Evidence mode for a market's cost calculation. Describes whether the
 * farmer-borne cost components are observed/user-provided (verified),
 * estimated from benchmark evidence, or a mix.
 */
export type EvidenceMode =
  | "VERIFIED"
  | "ESTIMATED"
  | "MIXED"
  | "USER_PROVIDED";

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
  value: number;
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
  /** Age classification of the underlying evidence. */
  evidenceAgeClass?: "CURRENT" | "HISTORICAL" | "UNKNOWN";
  /** For regional estimates: every contributing source record, machine readable. */
  contributingSources?: Array<{
    market: string;
    district: string;
    rate: number;
    sourceUrl: string;
    sourceOrganization: string;
    sourceTier: string;
    observationDate: string | null;
    retrievedAt: string;
    confidence: string;
  }>;
}

/** The complete estimate profile for one market. */
export interface CostEstimateProfile {
  transport: CostEstimate | null;
  hamali: CostEstimate | null;
  weighing: CostEstimate | null;
  evidenceMode: EvidenceMode;
  estimatedComponents: CostEstimate[];
  verifiedComponents: string[];
}

/**
 * A conflicting source value preserved alongside the primary observation.
 */
export interface ConflictingSource {
  sourceName: string;
  sourceOrganization: string;
  sourceUrl?: string;
  /** Null when the conflicting source could not be read. Never fabricate zero. */
  value: number | null;
  unit: string | null;
  observationDate?: string;
  notes?: string;
}

export interface Provenance {
  dataClass: DataClass;
  sourceName: string;
  sourceOrganization: string;
  sourceUrl?: string;
  dataset?: string;
  recordIdentifier?: string;
  /** ISO date of the underlying real world observation, when one exists. */
  observationDate?: string;
  /** ISO timestamp of when we retrieved it. */
  retrievedAt?: string;
  originalValue?: string;
  unit?: string;
  /** How a derived value was produced, in human readable form. */
  transformation?: string;
  calculation?: string;
  /** IDs of the measures this value was computed from. */
  inputs?: string[];
  confidence?: "high" | "medium" | "low";
  notes?: string;
  /** Relationship of this source to other independent sources for the same value. */
  sourceStatus?: SourceStatus;
  /** Conflicting source value preserved alongside the primary observation. */
  conflictingSource?: ConflictingSource;
  /** Age classification of the underlying evidence. CURRENT = recent observation,
   * HISTORICAL = older observation (e.g. CCI 2012 table), UNKNOWN = no observation date. */
  evidenceAgeClass?: "CURRENT" | "HISTORICAL" | "UNKNOWN";
}

/** A number that cannot exist without its provenance. */
export interface Measure {
  id: string;
  label: string;
  /** Null means unavailable. Never substituted with a plausible value. */
  value: number | null;
  unit: Unit;
  provenance: Provenance;
}

export type Unit =
  | "INR"
  | "INR_PER_QUINTAL"
  | "INR_PER_KG"
  | "INR_PER_KM"
  | "KG"
  | "QUINTAL"
  | "KM"
  | "PERCENT"
  | "DAYS";

export type QuantityUnit = "kg" | "quintal" | "tonne";

export interface MarketObservation {
  id: string;
  state: string;
  district: string;
  market: string;
  commodity: string;
  variety: string;
  grade: string;
  observationDate: string;
  arrivalDateRaw: string;
  minPrice: number;
  maxPrice: number;
  modalPrice: number;
  priceUnit: "INR_PER_QUINTAL";
  sourceRecord: string;
}

export interface MarketLocation {
  name: string;
  district: string;
  latitude: number;
  longitude: number;
  locationPrecision: "locality" | "district";
  locationDisplayName?: string;
  geocodeSource: string;
  geocodeUrl?: string;
  geocodeRetrievedAt?: string;
}

export interface CommodityCoverage {
  commodity: string;
  records: number;
  markets: number;
  districts: number;
  varieties: string[];
  latestObservation: string;
}

export interface SnapshotSource {
  name: string;
  organization: string;
  dataset: string;
  resource_id: string;
  url: string;
  api_url: string;
  license: string;
}

export interface Snapshot {
  generatedAt: string;
  source: SnapshotSource;
  geoSource: {
    name: string;
    organization: string;
    url: string;
    license: string;
  };
  retrieval: {
    retrievedAt: string;
    reportedTotal: number;
    fetched: number;
    uniqueInSource: number;
    accepted: number;
    rejected: number;
    rejectionReasons: Record<string, number>;
    warnings: Record<string, number>;
  };
  observationDates: string[];
  markets: Record<string, MarketLocation>;
  districts: Record<string, { name: string; latitude: number; longitude: number; locationDisplayName?: string }>;
  commodities: Record<string, CommodityCoverage>;
  observations: MarketObservation[];
  rejected: Array<{ source_record: string; market: string; commodity: string; reason: string }>;
}

/**
 * Explicit MSAMB source snapshot, stored alongside the OGD snapshot. Every
 * record preserves full source provenance. Empty in production until MSAMB
 * ingestion is verified against a live endpoint.
 */
export interface MsambSnapshot {
  generatedAt: string | null;
  source: {
    name: string;
    organization: string;
    dataset: string;
    url: string;
    license: string;
    accessMethod: string;
    fields: string[];
    refreshFrequency: string;
    dataClassification: string;
  };
  retrieval: {
    retrievedAt: string | null;
    status: string;
    fetched: number;
    accepted: number;
    rejected: number;
    rejectionReasons: Record<string, number>;
    note: string;
  };
  observationDates: string[];
  records: MsambObservationRecord[];
  semantics: {
    ogdPriceConcept: string;
    msambPriceConcept: string;
    note: string;
  };
}

/**
 * A single MSAMB daily price record, matching the published fields.
 */
export interface MsambObservationRecord {
  commodity: string;
  market: string;
  variety: string;
  grade: string;
  observationDate: string;
  quantity: number | null;
  arrivals: number | null;
  minimumPrice: number | null;
  maximumPrice: number | null;
  generalPrice: number | null;
  unit: string | null;
  sourceRecord: string | null;
  retrievedAt: string | null;
  rawValue: string | null;
}

/** Farmer supplied assumptions. Every field is optional until the farmer sets it. */
export interface FarmerInputs {
  commodity: string;
  quantityKg: number;
  originLabel: string;
  originLat: number;
  originLon: number;
  originPrecision: "locality" | "district";
  variety: string | null;
  /** Farmer's own freight rate. Transport stays unavailable until this or a quote exists. */
  freightRatePerKm: number | null;
  /** Hamali / handling / loading charge per quintal, borne by the farmer. */
  hamaliPerQuintal: number | null;
  /** Weighing / measurement charge per quintal, borne by the farmer. */
  weighingPerQuintal: number | null;
  /** Market fee percent. Borne by the buyer under the APMC Act; not deducted from farmer net. */
  marketFeePercent: number | null;
  /** Commission / ADT percent. Borne by the buyer; cannot be collected from the farmer. */
  commissionPercent: number | null;
  /** Total storage cost. Storage only applies when the farmer explicitly stores. */
  storageTotal: number | null;
  /** Number of storage days. Storage is NOT_APPLICABLE when the farmer sells immediately. */
  storageDays: number | null;
  /**
   * Farmer-supplied quoted freight total, keyed by exact market name.
   * A quote belongs to one specific route/market and is never propagated to
   * other markets. Takes precedence over the per-km rate for that market.
   */
  quotedFreightTotalsByMarket: Record<string, number | null>;
}

export interface RouteResult {
  market: string;
  distanceKm: number | null;
  provenance: Provenance;
}

export type RouteTable = Record<string, RouteResult>;

export type CostComponentKey =
  | "transport"
  | "hamali"
  | "weighing"
  | "storage"
  | "marketFee"
  | "commission";

export interface CostComponent {
  key: CostComponentKey;
  label: string;
  /**
   * Who economically bears this cost. Determines whether it reduces farmer net.
   */
  payer: CostPayer;
  /**
   * KNOWN when a verified or user value exists. MISSING when no defensible value
   * exists. NOT_APPLICABLE when the component does not apply to this scenario.
   */
  availability: CostAvailability;
  measure: Measure;
  /** Derived at build time: true only when this is a known farmer-borne cost. */
  sellerBorne: boolean;
}

export interface MarketComparison {
  market: string;
  district: string;
  observation: MarketObservation;
  location: MarketLocation;
  distance: Measure;
  pricePerQuintal: Measure;
  quantityQuintal: number;
  gross: Measure;
  /** All cost components with their payer and availability. */
  components: CostComponent[];
  /** Farmer-borne components that are established. */
  sellerBorneComponents: CostComponent[];
  /** Buyer-borne components shown for transparency, never deducted from farmer net. */
  buyerBorneComponents: CostComponent[];
  /** Sum of established farmer-borne costs. Null means no seller-borne cost has been established at all. */
  knownSellerBorneTotal: Measure | null;
  /** Provisional net after known seller-borne costs: gross − sellerBorneTotal. */
  netAfterKnownSellerCosts: Measure;
  /** Definitive farmer net realization. Null unless calculationStatus is COMPLETE. */
  netRealization: Measure | null;
  netPerKg: Measure;
  netPerQuintal: Measure;
  /** Whether a definitive farmer net can be determined. */
  calculationStatus: CalculationStatus;
  /** Names of farmer-borne components that are missing but applicable. */
  missingSellerCosts: string[];
  eligible: boolean;
  eligibilityReason?: string;
  /**
   * Whether this observation's variety is comparable with the requested variety set.
   */
  varietyComparable: boolean;
  /**
   * Deterministic comparison group key: commodity|variety|grade.
   * Observations with different keys are different quality identities and must
   * not be ranked against each other.
   */
  comparisonGroupKey: string;
  rank: number | null;
  differenceFromWinner: Measure;
  /**
   * Relationship of this observation's price to independent sources.
   * SINGLE_SOURCE when only OGD is available, CORROBORATED when an independent
   * source agrees on the same semantic value, SOURCE_CONFLICT when the same
   * semantic value differs, SOURCE_SEMANTIC_DIFFERENCE when the sources refer
   * to different price concepts (e.g. modal vs general), UNAVAILABLE when no
   * source can be read.
   */
  sourceStatus: SourceStatus;
  /**
   * False when the market must not produce a definitive winner (for example a
   * SOURCE_CONFLICT). The observation is still preserved and shown.
   */
  eligibleForDefinitiveRanking: boolean;
  /**
   * Detailed source relationship, present when more than one source was
   * considered for this observation.
   */
  sourceRelationship?: SourceRelationship;
  /**
   * Evidence mode for the market's cost calculation. Describes whether the
   * farmer-borne costs are observed/user-provided (verified), estimated from
   * benchmark evidence, or a mix. A market can be COMPLETE + ESTIMATED and
   * still produce a best estimated net realization.
   */
  evidenceMode: EvidenceMode;
  /** Detailed per-component cost estimates, present when any farmer-borne
   * cost was estimated rather than observed or user-provided. */
  estimateProfile?: CostEstimateProfile;
}

/**
 * A reference to a single source observation used in corroboration.
 */
export interface SourceRef {
  sourceName: string;
  sourceOrganization: string;
  sourceUrl?: string;
  recordIdentifier?: string;
  observationDate?: string;
  /** Null when no price value exists (e.g. an unavailable relationship).
   * Never fabricate a zero to satisfy the type system. */
  value: number | null;
  unit: string | null;
  priceConcept: string; // e.g. "AGMARKNET modal price" or "MSAMB general price"
}

/**
 * Describes how the primary OGD observation relates to an independent MSAMB
 * observation for the same commodity / market / variety / grade / date / unit.
 */
export interface SourceRelationship {
  status: SourceStatus;
  primarySource: SourceRef;
  primaryPriceConcept: string;
  matchingIdentity: {
    commodity: string;
    market: string;
    variety: string;
    grade: string;
    observationDate: string;
    unit: string;
  };
  corroboratingSource?: SourceRef;
  conflictingSource?: ConflictingSource;
  semanticDifference?: SemanticDifference;
  eligibleForDefinitiveRanking: boolean;
  explanation: string;
}

/**
 * Recorded when two sources refer to genuinely different price concepts, so the
 * difference is shown transparently instead of being treated as a conflict.
 */
export interface SemanticDifference {
  primaryConcept: string;
  primaryValue: number;
  secondaryConcept: string;
  secondaryValue: number;
  explanation: string;
}

export interface Contribution {
  key: CostComponentKey | "price";
  label: string;
  /** Positive means it favours the winner. */
  amount: number;
  explanation: string;
}

export interface CostSpectrumEntry {
  key: CostComponentKey | "total";
  label: string;
  min: number | null;
  max: number | null;
  minMarket: string | null;
  maxMarket: string | null;
  spread: number | null;
  availableInMarkets: number;
}

export interface Decision {
  inputs: FarmerInputs;
  /** The winner is computed. There is no default, no fallback and no hardcoding. */
  winner: MarketComparison | null;
  runnerUp: MarketComparison | null;
  /** Markets with complete seller-side cost data, ranked by definitive net realization. */
  definitiveRanked: MarketComparison[];
  /** Eligible markets with partial seller-side cost data. Not ranked, not winners. */
  partialRanked: MarketComparison[];
  /** Complete markets whose price source conflicts with an independent source.
   * Preserved and shown, but never ranked and never the winner. */
  conflictedMarkets: MarketComparison[];
  excluded: MarketComparison[];
  /** Comparison groups keyed by commodity|variety|grade for like-for-like comparison. */
  comparisonGroups: ComparisonGroup[];
  /** Whether a definitive comparison can be declared. */
  comparisonStatus: ComparisonStatus;
  contributions: Contribution[];
  costSpectrum: CostSpectrumEntry[];
  grossSpread: { min: number; max: number; minMarket: string; maxMarket: string } | null;
  rankingBasis: string;
  caveats: string[];
  snapshot: {
    observationDates: string[];
    retrievedAt: string;
    generatedAt: string;
    sourceName: string;
    sourceOrganization: string;
    sourceUrl: string;
  };
}

/** A grouping of markets by variety for like-for-like comparison. */
export interface ComparisonGroup {
  commodity: string;
  variety: string | undefined;
  grade: string | undefined;
  /** Deterministic key: commodity|variety|grade */
  key: string;
  /** All eligible markets in this comparison group. */
  markets: MarketComparison[];
  /** Markets with complete seller-side cost data that are eligible for
   * definitive ranking (excludes source conflicts). */
  definitiveMarkets: MarketComparison[];
  /** Markets with partial seller-side cost data. */
  partialMarkets: MarketComparison[];
  /** Definitive winner within this variety group, or null if incomplete. */
  winner: MarketComparison | null;
  /** Count of markets with calculationStatus === COMPLETE (includes conflicts). */
  completeCount: number;
  /** Count of markets with calculationStatus !== COMPLETE. */
  partialCount: number;
  /** Count of markets with sourceStatus === SOURCE_CONFLICT. */
  conflictCount: number;
}

/** Whether a definitive cross-market comparison can be declared. */
export type ComparisonStatus =
  | "COMPLETE"
  | "PARTIAL"
  | "INSUFFICIENT_DATA"
  | "CROSS_VARIETY"
  | "CROSS_GRADE";

export const COMPARISON_STATUS_LABEL: Record<ComparisonStatus, string> = {
  COMPLETE: "Complete",
  PARTIAL: "Partial",
  INSUFFICIENT_DATA: "Insufficient data",
  CROSS_VARIETY: "Multiple varieties",
  CROSS_GRADE: "Multiple grades",
};
