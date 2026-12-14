/**
 * Measure constructors and unit conversion.
 *
 * Every value the product shows is built through one of these helpers, so the data
 * class and the source travel with the number by construction.
 */

import type { DataClass, Measure, Provenance, Unit } from "./types";

export const KG_PER_QUINTAL = 100;
export const QUINTALS_PER_TONNE = 10;

export function kgToQuintal(kg: number): number {
  return kg / KG_PER_QUINTAL;
}

export function quintalToKg(quintal: number): number {
  return quintal * KG_PER_QUINTAL;
}

export function kgToTonne(kg: number): number {
  return kg / (KG_PER_QUINTAL * QUINTALS_PER_TONNE);
}

export type QuantityUnit = "kg" | "quintal" | "tonne";

export function normaliseUnit(input: string | null | undefined): QuantityUnit | null {
  const value = input?.trim().toLowerCase() ?? "";
  if (value === "") return "kg";
  if (value === "kg" || value === "quintal" || value === "tonne") return value;
  return null;
}

export function unitToKg(value: number, unit: QuantityUnit): number {
  switch (unit) {
    case "kg":
      return value;
    case "quintal":
      return quintalToKg(value);
    case "tonne":
      return value * KG_PER_QUINTAL * QUINTALS_PER_TONNE;
  }
}

export function roundRupees(value: number): number {
  return Math.round(value);
}

export function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

let measureCounter = 0;

function nextId(prefix: string): string {
  measureCounter += 1;
  return `${prefix}:${measureCounter}`;
}

export function measure(
  label: string,
  value: number | null,
  unit: Unit,
  provenance: Provenance,
  id?: string,
): Measure {
  return { id: id ?? nextId(label.toLowerCase().replace(/[^a-z0-9]+/g, "-")), label, value, unit, provenance };
}

export interface ObservedArgs {
  label: string;
  value: number;
  unit: Unit;
  sourceName: string;
  sourceOrganization: string;
  sourceUrl?: string;
  dataset?: string;
  recordIdentifier?: string;
  observationDate?: string;
  retrievedAt?: string;
  originalValue?: string;
  notes?: string;
  confidence?: Provenance["confidence"];
  id?: string;
}

export function observed(args: ObservedArgs): Measure {
  return measure(
    args.label,
    args.value,
    args.unit,
    {
      dataClass: "OBSERVED",
      sourceName: args.sourceName,
      sourceOrganization: args.sourceOrganization,
      sourceUrl: args.sourceUrl,
      dataset: args.dataset,
      recordIdentifier: args.recordIdentifier,
      observationDate: args.observationDate,
      retrievedAt: args.retrievedAt,
      originalValue: args.originalValue,
      unit: args.unit,
      notes: args.notes,
      confidence: args.confidence ?? "high",
    },
    args.id,
  );
}

export interface UserArgs {
  label: string;
  value: number;
  unit: Unit;
  notes?: string;
  id?: string;
}

export function userProvided(args: UserArgs): Measure {
  return measure(
    args.label,
    args.value,
    args.unit,
    {
      dataClass: "USER_PROVIDED",
      sourceName: "Farmer input",
      sourceOrganization: "Entered in this session",
      unit: args.unit,
      transformation: "Entered directly by the farmer",
      notes: args.notes,
      confidence: "high",
    },
    args.id,
  );
}

export interface EstimatedArgs {
  label: string;
  value: number;
  unit: Unit;
  sourceName: string;
  sourceOrganization: string;
  sourceUrl: string;
  dataset: string;
  observationDate?: string;
  retrievedAt: string;
  originalValue?: string;
  transformation: string;
  calculation: string;
  inputs?: string[];
  confidence?: Provenance["confidence"];
  estimateBasis?: string;
  evidenceAgeClass?: "CURRENT" | "HISTORICAL" | "UNKNOWN";
  uncertaintyRange?: { low: number; high: number };
  notes?: string;
  id?: string;
}

export function estimated(args: EstimatedArgs): Measure {
  return measure(
    args.label,
    args.value,
    args.unit,
    {
      dataClass: "ESTIMATED",
      sourceName: args.sourceName,
      sourceOrganization: args.sourceOrganization,
      sourceUrl: args.sourceUrl,
      dataset: args.dataset,
      observationDate: args.observationDate,
      retrievedAt: args.retrievedAt,
      originalValue: args.originalValue,
      unit: args.unit,
      transformation: args.calculation,
      calculation: args.calculation,
      inputs: args.inputs,
      confidence: args.confidence ?? "medium",
      evidenceAgeClass: args.evidenceAgeClass,
      notes: args.notes,
    },
    args.id,
  );
}

export interface DerivedArgs {
  label: string;
  value: number;
  unit: Unit;
  calculation: string;
  inputs?: string[];
  sourceName?: string;
  sourceOrganization?: string;
  sourceUrl?: string;
  confidence?: Provenance["confidence"];
  notes?: string;
  id?: string;
}

export function derived(args: DerivedArgs): Measure {
  return measure(
    args.label,
    args.value,
    args.unit,
    {
      dataClass: "DERIVED",
      sourceName: args.sourceName ?? "Deterministic calculation",
      sourceOrganization: args.sourceOrganization ?? "MandiProof calculation engine",
      sourceUrl: args.sourceUrl,
      calculation: args.calculation,
      inputs: args.inputs,
      unit: args.unit,
      transformation: args.calculation,
      confidence: args.confidence ?? "high",
      notes: args.notes,
    },
    args.id,
  );
}

export function unavailable(
  label: string,
  unit: Unit,
  reason: string,
  id?: string,
): Measure {
  return measure(
    label,
    null,
    unit,
    {
      dataClass: "UNAVAILABLE",
      sourceName: "No verified source",
      sourceOrganization: "Not available",
      transformation: reason,
      notes: reason,
      unit,
    },
    id,
  );
}

export function dataClassOf(value: Measure | null | undefined): DataClass {
  if (!value) return "UNAVAILABLE";
  return value.provenance.dataClass;
}

const INR = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

const INR_PRECISE = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const NUMBER = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function formatInr(value: number, precise = false): string {
  return precise ? INR_PRECISE.format(value) : INR.format(value);
}

export function formatNumber(value: number, decimals = 0): string {
  if (decimals === 0) return NUMBER.format(value);
  return value.toFixed(decimals);
}

const UNIT_SUFFIX: Record<Unit, string> = {
  INR: "",
  INR_PER_QUINTAL: "/ quintal",
  INR_PER_KG: "/ kg",
  INR_PER_KM: "/ km",
  KG: "kg",
  QUINTAL: "quintal",
  KM: "km",
  PERCENT: "%",
  DAYS: "days",
};

export function unitSuffix(unit: Unit): string {
  return UNIT_SUFFIX[unit];
}

/** Renders a Measure for display. Unavailable never becomes a zero. */
export function formatMeasure(m: Measure, opts?: { precise?: boolean }): string {
  if (m.value === null) return "Unavailable";
  const precise = opts?.precise ?? false;
  switch (m.unit) {
    case "INR":
      return formatInr(m.value, precise);
    case "INR_PER_QUINTAL":
    case "INR_PER_KG":
    case "INR_PER_KM":
      return `${formatInr(m.value, precise)} ${unitSuffix(m.unit)}`;
    case "KM":
      return `${formatNumber(m.value, m.value < 100 ? 1 : 0)} km`;
    case "KG":
      return `${formatNumber(m.value)} kg`;
    case "QUINTAL":
      return `${formatNumber(m.value, 2)} quintal`;
    case "PERCENT":
      return `${formatNumber(m.value, 2)}%`;
    case "DAYS":
      return `${formatNumber(m.value)} days`;
    default:
      return formatNumber(m.value);
  }
}

export function formatDate(iso: string | undefined): string {
  if (!iso) return "Not recorded";
  const date = new Date(iso.length <= 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

export function formatTimestamp(iso: string | undefined): string {
  if (!iso) return "Not recorded";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
    hour12: false,
  }).format(date)} IST`;
}
