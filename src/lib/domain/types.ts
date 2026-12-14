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
  /** Farmer's actual quoted total freight, which outranks any per km rate. */
  quotedFreightTotal: number | null;
  marketFeePercent: number | null;
  commissionPercent: number | null;
  handlingPerQuintal: number | null;
  storageTotal: number | null;
}

export interface RouteResult {
  market: string;
  distanceKm: number | null;
  provenance: Provenance;
}

export type RouteTable = Record<string, RouteResult>;

export type CostComponentKey =
  | "transport"
  | "marketFee"
  | "commission"
  | "handling"
  | "storage";

export interface CostComponent {
  key: CostComponentKey;
  label: string;
  measure: Measure;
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
  components: CostComponent[];
  totalCost: Measure;
  net: Measure;
  netPerKg: Measure;
  netPerQuintal: Measure;
  /** True when at least one real cost component could not be established. */
  incomplete: boolean;
  missingComponents: CostComponentKey[];
  eligible: boolean;
  eligibilityReason?: string;
  varietyComparable: boolean;
  rank: number | null;
  differenceFromWinner: Measure;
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
  ranked: MarketComparison[];
  excluded: MarketComparison[];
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
