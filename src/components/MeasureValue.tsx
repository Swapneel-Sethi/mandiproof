import type { Measure } from "@/lib/domain/types";
import { DATA_CLASS_LABEL } from "@/lib/domain/types";
import { formatDate, formatMeasure, formatTimestamp } from "@/lib/domain/measures";

const CHIP_CLASS: Record<string, string> = {
  OBSERVED: "chip-observed",
  DERIVED: "chip-derived",
  USER_PROVIDED: "chip-user",
  ESTIMATED: "chip-estimated",
  UNAVAILABLE: "chip-unavailable",
};

export function DataClassChip({ measure }: { measure: Measure }) {
  const dataClass = measure.provenance.dataClass;
  return (
    <span className={CHIP_CLASS[dataClass] ?? "chip-unavailable"}>
      {DATA_CLASS_LABEL[dataClass]}
    </span>
  );
}

/**
 * The single primitive that puts a source under a number.
 * Nothing in this app renders a figure without going through here.
 */
export function MeasureValue({
  measure,
  size = "md",
  showCalculation = false,
  showChip = true,
}: {
  measure: Measure;
  size?: "lg" | "md" | "sm";
  showCalculation?: boolean;
  showChip?: boolean;
}) {
  const unavailable = measure.value === null;
  const valueClass =
    size === "lg"
      ? "text-display-md"
      : size === "sm"
        ? "text-body-md"
        : "text-title-md";

  return (
    <div>
      <div className={`${valueClass} tnum ${unavailable ? "text-muted" : "text-ink"}`}>
        {formatMeasure(measure)}
      </div>
      {showChip && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <DataClassChip measure={measure} />
          {measure.provenance.confidence === "low" && (
            <span className="text-micro uppercase tracking-wider text-warning">
              Partial
            </span>
          )}
        </div>
      )}
      <SourceLine measure={measure} showCalculation={showCalculation} />
    </div>
  );
}

export function SourceLine({
  measure,
  showCalculation = false,
}: {
  measure: Measure;
  showCalculation?: boolean;
}) {
  const p = measure.provenance;
  const parts: string[] = [];

  if (p.dataClass === "UNAVAILABLE") {
    return <p className="source-line">{p.notes ?? "No verified source available."}</p>;
  }

  parts.push(`Source: ${p.sourceName}`);
  if (p.observationDate) parts.push(`Observed ${formatDate(p.observationDate)}`);
  if (p.retrievedAt && p.dataClass === "OBSERVED") {
    parts.push(`Retrieved ${formatTimestamp(p.retrievedAt)}`);
  }
  if (showCalculation && p.calculation) parts.push(p.calculation);
  else if (showCalculation && p.transformation) parts.push(p.transformation);

  return (
    <p className="source-line">
      {parts.join(" · ")}
      {p.sourceUrl && (
        <>
          {" "}
          <a
            href={p.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
            className="underline decoration-hairline-strong underline-offset-2 hover:text-ink"
          >
            View source
          </a>
        </>
      )}
    </p>
  );
}
