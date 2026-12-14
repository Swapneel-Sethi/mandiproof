import Link from "next/link";
import type {
  CostSpectrumEntry,
  Contribution,
  Decision,
  FarmerInputs,
  MarketComparison,
  SourceStatus,
} from "@/lib/domain/types";
import { COST_LABELS } from "@/lib/domain/engine";
import { SOURCE_STATUS_LABEL } from "@/lib/domain/types";
import { formatInr, formatNumber, roundRupees } from "@/lib/domain/measures";
import { MeasureValue, SourceLine } from "./MeasureValue";

export function SectionHeading({
  children,
  hint,
}: {
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <div className="mb-4">
      <h2 className="section-title">{children}</h2>
      {hint && <p className="mt-1 max-w-prose text-body-md text-body">{hint}</p>}
    </div>
  );
}

export function WinnerCard({ decision }: { decision: Decision }) {
  const winner = decision.winner;
  if (!winner) {
    const conflictedComplete = decision.conflictedMarkets.filter(
      (r) => r.calculationStatus === "COMPLETE",
    );

    if (conflictedComplete.length > 0) {
      return (
        <section aria-labelledby="winner-heading" className="rounded-lg bg-surface-dark px-6 py-8 text-canvas">
          <p className="text-title-md">No definitive winner — source conflict</p>
          <p className="mt-2 max-w-prose text-body-md text-canvas/80">
            The seller-side cost calculation is complete for the compared
            markets, but the observed price conflicts with an independent source.
            MandiProof will not declare a winner until the discrepancy is resolved.
          </p>
        </section>
      );
    }

    if (decision.comparisonStatus === "CROSS_VARIETY") {
      return (
        <section aria-labelledby="winner-heading" className="rounded-lg bg-surface-dark px-6 py-8 text-canvas">
          <p className="text-title-md">Like for like comparison required</p>
          <p className="mt-2 max-w-prose text-body-md text-canvas/80">
            The verified data contains multiple varieties for this commodity.
            MandiProof will not declare a winner across different varieties.
            Select a variety to compare markets correctly.
          </p>
        </section>
      );
    }

    // The engine already computes partial markets in provisional order using
    // net-after-known-seller-costs. Show that useful information instead of
    // presenting an honest PARTIAL state as if the whole comparison were broken.
    if (decision.comparisonStatus === "PARTIAL" && decision.partialRanked.length > 0) {
      const best = decision.partialRanked[0];
      const provisionalValue = best.netAfterKnownSellerCosts?.value ?? null;
      const missingCosts = best.missingSellerCosts;

      return (
        <section aria-labelledby="provisional-heading" className="rounded-lg bg-surface-dark px-6 py-7 text-canvas sm:px-8">
          <p className="text-caption uppercase tracking-wider text-white/70">
            Best available provisional estimate
          </p>
          <h2 id="provisional-heading" className="mt-1 text-display-md text-white">
            {best.market}
          </h2>
          <p className="mt-1 text-body-md text-white/75">
            {best.district} district · this is not a definitive winner because some
            farmer-borne costs are still unavailable.
          </p>

          <div className="mt-6 grid gap-5 sm:grid-cols-3">
            <div>
              <p className="text-caption uppercase tracking-wider text-white/60">
                Net after known seller costs
              </p>
              <p className="tnum text-display-md text-white">
                {provisionalValue == null ? "Unavailable" : formatInr(provisionalValue)}
              </p>
              <p className="mt-1 text-caption text-white/70">
                Provisional only
              </p>
            </div>
            <div>
              <p className="text-caption uppercase tracking-wider text-white/60">
                Missing costs
              </p>
              <p className="text-body-md text-white">
                {missingCosts.length > 0 ? missingCosts.join(", ") : "None"}
              </p>
            </div>
            <div>
              <p className="text-caption uppercase tracking-wider text-white/60">
                Observed gross
              </p>
              <p className="tnum text-display-md text-white">
                {best.gross.value == null ? "Unavailable" : formatInr(best.gross.value)}
              </p>
              <p className="mt-1 text-caption text-white/70">
                {formatNumber(best.observation.modalPrice)} per quintal observed
              </p>
            </div>
          </div>

          <p className="mt-6 border-t border-white/20 pt-4 text-body-md text-white/85">
            Enter the actual hamali and weighing rates you know in{" "}
            <a
              href="#assumptions-heading"
              className="font-medium text-white underline underline-offset-2"
            >
              Change assumptions
            </a>{" "}
            below to obtain a definitive ranking. MandiProof will not invent these
            costs when no defensible tariff evidence exists.
          </p>
        </section>
      );
    }

    return (
      <div className="rounded-lg bg-surface-dark px-6 py-8 text-canvas">
        <p className="text-title-md">No market could be ranked</p>
        <p className="mt-2 max-w-prose text-body-md text-canvas/80">
          Every candidate market is missing something required for a comparison,
          or no candidate market has enough information to produce even a
          provisional comparison. MandiProof does not fill missing economic data
          with a guess.
        </p>
      </div>
    );
  }

  const rankedCount = decision.definitiveRanked.length;

  const evidenceLabel =
    winner.evidenceMode === "ESTIMATED"
      ? "Best estimated net realization"
      : winner.evidenceMode === "MIXED"
      ? "Estimated net realization"
      : "Best net realization";

  return (
    <section aria-labelledby="winner-heading" className="rounded-lg bg-forest px-6 py-7 text-white sm:px-8">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-caption uppercase tracking-wider text-white/70">
          {evidenceLabel}
        </p>
        <p className="text-caption text-white/70">
          Rank 1 of {rankedCount} compared {rankedCount === 1 ? "market" : "markets"}
        </p>
      </div>

      <h2 id="winner-heading" className="mt-1 text-display-md text-white">
        {winner.market}
      </h2>
      <p className="mt-0.5 text-body-md text-white/75">
        {winner.district} district · variety {winner.observation.variety || "not stated"} ·
        grade {winner.observation.grade || "not stated"}
      </p>

      <div className="mt-6 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="text-caption uppercase tracking-wider text-white/60">
            Net realization
          </p>
          <p className="tnum text-display-md text-white">
            {winner.netRealization?.value == null
              ? "Not determinable"
              : formatInr(winner.netRealization.value)}
          </p>
          <p className="mt-1 text-caption text-white/70">
            {winner.evidenceMode === "ESTIMATED"
              ? "Estimated from observed price and evidence-backed seller cost estimates"
              : winner.evidenceMode === "MIXED"
              ? "Estimated from observed price and mixed cost inputs"
              : winner.calculationStatus === "COMPLETE"
              ? "Derived from observed price and known seller costs"
              : winner.calculationStatus === "PARTIAL"
              ? "Partial — some seller costs are not established"
              : "Insufficient data"}
          </p>
        </div>
        <div>
          <p className="text-caption uppercase tracking-wider text-white/60">
            Gross sale value
          </p>
          <p className="tnum text-display-md text-white">
            {winner.gross.value === null ? "Unavailable" : formatInr(winner.gross.value)}
          </p>
          <p className="mt-1 text-caption text-white/70">
            {formatNumber(winner.observation.modalPrice)} per quintal observed
          </p>
        </div>
        <div>
          <p className="text-caption uppercase tracking-wider text-white/60">
            Total seller-borne cost
          </p>
          <p className="tnum text-display-md text-white">
            {winner.knownSellerBorneTotal?.value == null
              ? "Unavailable"
              : formatInr(winner.knownSellerBorneTotal.value)}
          </p>
          <p className="mt-1 text-caption text-white/70">
            {winner.calculationStatus === "COMPLETE"
              ? "All seller costs established"
              : `${winner.missingSellerCosts.length} seller cost${winner.missingSellerCosts.length === 1 ? "" : "s"} not established`}
          </p>
        </div>
        <div>
          <p className="text-caption uppercase tracking-wider text-white/60">
            Per quintal and per kg
          </p>
          <p className="tnum text-title-md text-white">
            {winner.netPerQuintal.value === null
              ? "Unavailable"
              : `${formatInr(winner.netPerQuintal.value)} / quintal`}
          </p>
          <p className="tnum mt-1 text-body-md text-white/80">
            {winner.netPerKg.value === null
              ? "Unavailable"
              : `${formatInr(winner.netPerKg.value, true)} / kg`}
          </p>
        </div>
      </div>

      {decision.runnerUp &&
        winner.netRealization?.value != null &&
        decision.runnerUp.netRealization?.value != null && (
          <p className="mt-6 border-t border-white/20 pt-4 text-body-md text-white/85">
            Beats {decision.runnerUp.market} by{" "}
            <strong className="font-medium text-white">
              {formatInr(
                roundRupees(
                  winner.netRealization.value -
                    decision.runnerUp.netRealization.value,
                ),
              )}
            </strong>{" "}
            on the same quantity and the same seller-borne cost assumptions.
          </p>
        )}
    </section>
  );
}
export function CaveatList({ caveats }: { caveats: string[] }) {
  if (caveats.length === 0) return null;
  return (
    <section aria-labelledby="caveats-heading" className="mt-6 rounded-lg border border-hairline bg-cream px-5 py-4">
      <h2 id="caveats-heading" className="text-label-md text-ink">
        What this comparison does not cover
      </h2>
      <ul className="mt-2 space-y-1.5">
        {caveats.map((caveat) => (
          <li key={caveat} className="text-body-md text-body">
            {caveat}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ContributionTable({
  contributions,
  winner,
  runnerUp,
}: {
  contributions: Contribution[];
  winner: MarketComparison | null;
  runnerUp: MarketComparison | null;
}) {
  if (!winner || !runnerUp) return null;
  const total = contributions.reduce((sum, c) => sum + c.amount, 0);

  return (
    <section aria-labelledby="why-heading" className="mt-10">
      <SectionHeading hint={`${winner.market} against ${runnerUp.market}, component by component. Every figure below is the difference between two computed values.`}>
        <span id="why-heading">Why this market wins</span>
      </SectionHeading>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[560px] text-left">
          <caption className="sr-only">
            Contribution of each factor to the difference in net realization between
            the winning market and the second ranked market
          </caption>
          <thead>
            <tr className="border-b border-hairline">
              <th scope="col" className="py-2 pr-4 text-caption uppercase tracking-wide text-muted">
                Factor
              </th>
              <th scope="col" className="py-2 pr-4 text-caption uppercase tracking-wide text-muted">
                Advantage to {winner.market}
              </th>
              <th scope="col" className="py-2 text-caption uppercase tracking-wide text-muted">
                Detail
              </th>
            </tr>
          </thead>
          <tbody>
            {contributions.map((item) => (
              <tr key={item.key} className="border-b border-hairline last:border-0">
                <th scope="row" className="py-2.5 pr-4 text-body-md font-normal text-ink">
                  {item.key === "price" ? item.label : COST_LABELS[item.key]}
                </th>
                <td
                  className={`tnum py-2.5 pr-4 text-body-md ${
                    item.amount === 0 ? "text-muted" : "text-ink"
                  }`}
                >
                  {item.amount === 0
                    ? "No effect"
                    : `${item.amount > 0 ? "+" : "−"}${formatInr(Math.abs(item.amount))}`}
                </td>
                <td className="py-2.5 text-body-md text-body">{item.explanation}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="py-3 pr-4 text-label-md text-ink">
                Total advantage
              </th>
              <td className="tnum py-3 pr-4 text-label-md text-ink">
                {total >= 0 ? "+" : "−"}
                {formatInr(Math.abs(total))}
              </td>
              <td className="py-3 text-body-md text-body">
                Equals the difference in net realization between the two markets.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ComparisonTable({ decision }: { decision: Decision }) {
  const { definitiveRanked, partialRanked } = decision;
  const ranked = [...definitiveRanked, ...partialRanked];
  if (ranked.length === 0) return null;

  // Never show one global ranking table across varieties.
  if (decision.comparisonStatus === "CROSS_VARIETY") return null;

  const completeOnly =
    decision.comparisonStatus === "COMPLETE" ||
    ranked.every((row) => row.calculationStatus === "COMPLETE");
  const netHeader = completeOnly
    ? "Farmer net realization"
    : "Net after known seller costs";

  return (
    <section aria-labelledby="comparison-heading" className="mt-10">
      <SectionHeading hint="Every eligible market, in rank order. Scroll sideways on a phone. The winner is rank 1 and is labelled as such, not marked by colour alone.">
        <span id="comparison-heading">Market comparison</span>
      </SectionHeading>

      <div className="overflow-x-auto rounded-lg border border-hairline">
        <table className="w-full min-w-[900px] text-left">
          <caption className="sr-only">
            Comparison of {ranked.length} Maharashtra markets by net realization for{" "}
            {decision.inputs.commodity}, {decision.inputs.quantityKg} kg from{" "}
            {decision.inputs.originLabel}
          </caption>
          <thead className="bg-surface-soft">
            <tr>
              <th scope="col" className="sticky left-0 z-10 bg-surface-soft px-3 py-2 text-caption uppercase tracking-wide text-muted">
                Market
              </th>
              <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                Source status
              </th>
              <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                Variety
              </th>
              <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                Price / quintal
              </th>
              <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                Road distance
              </th>
              <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                Gross
              </th>
              <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                Total seller-borne costs
              </th>
              <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                {netHeader}
              </th>
              <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                vs winner
              </th>
            </tr>
          </thead>
          <tbody>
            {ranked.map((row) => (
              <tr
                key={row.observation.id}
                className={`border-t border-hairline ${
                  row.rank === 1 ? "bg-forest-soft" : ""
                }`}
              >
                <th
                  scope="row"
                  className={`sticky left-0 z-10 px-3 py-2.5 text-body-md font-normal ${
                    row.rank === 1 ? "bg-forest-soft text-ink" : "bg-canvas text-ink"
                  }`}
                >
                  <span className="tnum mr-1.5 text-muted">{row.rank}.</span>
                  {row.market}
                  {row.rank === 1 && (
                    <span className="ml-2 chip border-forest/30 bg-white text-forest">
                      Winner
                    </span>
                  )}
                  {row.calculationStatus !== "COMPLETE" && (
                    <span className="ml-2 chip-unavailable">Partial</span>
                  )}
                  <span className="block text-micro text-muted">{row.district}</span>
                </th>
                <td className="px-3 py-2.5 text-body-md text-body">
                  <span
                    className={`chip border rounded-full text-micro ${
                      row.sourceStatus === "SOURCE_CONFLICT"
                        ? "bg-coral-soft text-coral border-coral/30"
                        : row.sourceStatus === "CORROBORATED"
                        ? "bg-forest-soft text-forest border-forest/30"
                        : row.sourceStatus === "SOURCE_SEMANTIC_DIFFERENCE"
                        ? "bg-yellow text-warning border-yellow/30"
                        : "bg-surface-soft text-muted border-hairline/30"
                    }`}
                  >
                    {row.sourceStatus === "SOURCE_CONFLICT"
                      ? "Source conflict"
                      : row.sourceStatus === "CORROBORATED"
                      ? "Corroborated (2 sources)"
                      : row.sourceStatus === "SOURCE_SEMANTIC_DIFFERENCE"
                      ? "Different price concepts"
                      : row.sourceStatus === "UNAVAILABLE"
                      ? "Source unavailable"
                      : "Single source"}
                    {row.sourceStatus === "SOURCE_CONFLICT" && (
                      <span className="ml-1 text-micro">— not ranked</span>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2.5 text-body-md text-body">
                  {row.observation.variety || "Not stated"}
                </td>
                <td className="tnum px-3 py-2.5 text-right text-body-md text-ink">
                  {formatInr(row.observation.modalPrice)}
                </td>
                <td className="tnum px-3 py-2.5 text-right text-body-md text-ink">
                  {row.distance.value === null
                    ? "Unavailable"
                    : `${formatNumber(row.distance.value, 1)} km`}
                </td>
                <td className="tnum px-3 py-2.5 text-right text-body-md text-ink">
                  {row.gross.value === null ? "Unavailable" : formatInr(row.gross.value)}
                </td>
                <td className="tnum px-3 py-2.5 text-right text-body-md text-ink">
                  {row.knownSellerBorneTotal?.value == null
                    ? "Not established"
                    : formatInr(row.knownSellerBorneTotal.value)}
                  {row.calculationStatus !== "COMPLETE" && (
                    <span className="block text-micro text-muted">partial</span>
                  )}
                  {row.calculationStatus === "COMPLETE" && row.evidenceMode === "ESTIMATED" && (
                    <span className="block text-micro text-coral">Estimated costs</span>
                  )}
                  {row.calculationStatus === "COMPLETE" && row.evidenceMode === "MIXED" && (
                    <span className="block text-micro text-coral">Mixed estimated costs</span>
                  )}
                </td>
                <td className="tnum px-3 py-2.5 text-right text-body-md text-ink">
                  {row.netRealization?.value == null
                    ? "Unavailable"
                    : formatInr(row.netRealization.value)}
                </td>
                <td className="tnum px-3 py-2.5 text-right text-body-md text-body">
                  {row.differenceFromWinner.value === null
                    ? "Unavailable"
                    : row.differenceFromWinner.value === 0
                      ? "Best"
                      : `−${formatInr(Math.abs(row.differenceFromWinner.value))}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ComparisonGroups({
  decision,
  params,
}: {
  decision: Decision;
  params: Record<string, string | string[] | undefined>;
}) {
  const groups = decision.comparisonGroups;
  if (groups.length <= 1) return null;

  const baseParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) {
      value.forEach((v) => baseParams.append(key, v));
    } else {
      baseParams.set(key, value);
    }
  }

  return (
    <section aria-labelledby="comparison-heading" className="mt-10">
      <SectionHeading hint="The verified data contains multiple variety/grade groups for this commodity. Select a group to compare markets correctly.">
        <span id="comparison-heading">Like for like comparison required</span>
      </SectionHeading>
      <p className="mt-2 max-w-prose text-body-md text-body">
        MandiProof will not declare a winner across different varieties or grades.
        Select a group below to see its definitive market comparison.
      </p>

      <div className="mt-6 space-y-4">
        {groups.map((group) => {
          const grossValues = group.markets
            .map((row) => row.gross.value)
            .filter((v): v is number => v !== null);
          const highestGross =
            grossValues.length > 0 ? Math.max(...grossValues) : null;
          const completeCount = group.markets.filter(
            (m) => m.calculationStatus === "COMPLETE",
          ).length;
          const partialCount = group.markets.filter(
            (m) => m.calculationStatus !== "COMPLETE",
          ).length;
          const conflictCount = group.markets.filter(
            (m) => m.sourceStatus === "SOURCE_CONFLICT",
          ).length;
          const winner = group.winner;
          const provisional = [...group.partialMarkets]
            .filter((market) => market.netAfterKnownSellerCosts?.value != null)
            .sort(
              (a, b) =>
                (b.netAfterKnownSellerCosts?.value ?? -Infinity) -
                (a.netAfterKnownSellerCosts?.value ?? -Infinity),
            )[0] ?? null;

          return (
            <article
              key={group.key}
              className="rounded-lg border border-hairline p-5"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-3">
                <div>
                  <p className="text-title-md text-ink">
                    {group.variety}{group.grade ? ` (${group.grade})` : ""}
                  </p>
                  <p className="mt-1 text-caption text-muted">
                    {group.markets.length} eligible market{" "}
                    {group.markets.length === 1 ? "" : "s"} ·{" "}
                    {completeCount} complete · {partialCount} partial · {conflictCount} source conflict
                  </p>
                </div>
                <div className="text-right">
                  <p className="tnum text-title-md text-ink">
                    {highestGross === null
                      ? "Unavailable"
                      : formatInr(highestGross)}
                  </p>
                  <p className="mt-1 text-micro text-muted">
                    Highest observed gross
                  </p>
                </div>
              </div>
              <div className="mt-3 pt-3 border-t border-hairline-strong">
                <p className="text-caption uppercase tracking-wide text-muted">
                  {winner ? "Definitive winner" : provisional ? "Best available provisional" : "Definitive winner"}
                </p>
                {winner ? (
                  <p className="tnum text-body-md text-ink">
                    {winner.market}{" "}
                    <span className="tnum text-title-md text-ink">
                      {winner.netRealization?.value == null
                        ? "Unavailable"
                        : formatInr(winner.netRealization.value)}
                    </span>{" "}
                    net
                  </p>
                ) : provisional ? (
                  <div>
                    <p className="tnum text-body-md text-ink">
                      {provisional.market}{" "}
                      <span className="tnum text-title-md text-ink">
                        {formatInr(provisional.netAfterKnownSellerCosts.value!)}
                      </span>{" "}
                      after known seller costs
                    </p>
                    <p className="mt-1 text-caption text-muted">
                      Provisional only. Missing: {provisional.missingSellerCosts.join(", ")}.
                      MandiProof will not call this a definitive winner until those
                      seller-borne costs are established.
                    </p>
                    <a
                      href="#assumptions-heading"
                      className="mt-2 inline-block text-sm text-link underline decoration-hairline-strong underline-offset-2 hover:text-ink"
                    >
                      Enter known costs below
                    </a>
                  </div>
                ) : conflictCount > 0 ? (
                  <p className="text-body-md text-muted">
                    No definitive winner — source conflict. The complete market
                    has a price conflict with an independent source that must be
                    resolved before it can participate in the definitive
                    recommendation.
                  </p>
                ) : (
                  <p className="text-body-md text-muted">
                    No definitive winner — seller costs unavailable.
                  </p>
                )}
                <Link
                  key={group.key}
                  href={`/decision?${baseParams.toString()}&variety=${group.variety}`}
                  className="mt-2 text-sm text-link underline decoration-hairline-strong underline-offset-2 hover:text-ink"
                >
                  Select {group.variety} to compare
                </Link>
                {conflictCount > 0 && (
                  <div className="mt-3 rounded-lg border border-hairline bg-coral-soft px-3 py-2">
                    <p className="text-micro text-coral uppercase tracking-wider">
                      Source conflict — excluded from definitive ranking
                    </p>
                    <ul className="mt-1 space-y-0.5">
                      {group.markets
                        .filter((m) => m.sourceStatus === "SOURCE_CONFLICT")
                        .map((m) => (
                          <li
                            key={m.observation.id}
                            className="text-sm text-body flex justify-between items-baseline"
                          >
                            <span>
                              {m.market}{" "}
                              {formatInr(m.observation.modalPrice)} per quintal
                            </span>
                            <span className="text-micro text-muted">
                              not ranked
                            </span>
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

export function CostSpectrum({ entries }: { entries: CostSpectrumEntry[] }) {
  const available = entries.filter((entry) => entry.min !== null);
  const unavailable = entries.filter((entry) => entry.min === null);
  if (entries.length === 0) return null;

  return (
    <section aria-labelledby="cost-heading" className="mt-10">
      <SectionHeading hint="Cheapest and most expensive market for each cost component across the compared markets. Where a component could not be established anywhere, it is listed as unavailable instead of being given a range.">
        <span id="cost-heading">Cost spectrum</span>
      </SectionHeading>

      {available.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-hairline">
          <table className="w-full min-w-[640px] text-left">
            <caption className="sr-only">Cost component ranges across compared markets</caption>
            <thead className="bg-surface-soft">
              <tr>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  Component
                </th>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  Cheapest
                </th>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  Most expensive
                </th>
                <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                  Spread
                </th>
                <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                  Markets
                </th>
              </tr>
            </thead>
            <tbody>
              {available.map((entry) => (
                <tr key={entry.key} className="border-t border-hairline">
                  <th scope="row" className="px-3 py-2.5 text-body-md font-normal text-ink">
                    {entry.label}
                  </th>
                  <td className="px-3 py-2.5 text-body-md text-body">
                    <span className="tnum text-ink">{formatInr(entry.min!)}</span>
                    <span className="block text-micro text-muted">{entry.minMarket}</span>
                  </td>
                  <td className="px-3 py-2.5 text-body-md text-body">
                    <span className="tnum text-ink">{formatInr(entry.max!)}</span>
                    <span className="block text-micro text-muted">{entry.maxMarket}</span>
                  </td>
                  <td className="tnum px-3 py-2.5 text-right text-body-md text-ink">
                    {formatInr(entry.spread ?? 0)}
                  </td>
                  <td className="tnum px-3 py-2.5 text-right text-body-md text-muted">
                    {entry.availableInMarkets}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {unavailable.length > 0 && (
        <div className="mt-4 rounded-lg border border-hairline bg-surface-soft px-4 py-3">
          <p className="text-caption uppercase tracking-wide text-muted">
            Not available in any compared market
          </p>
          <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
            {unavailable.map((entry) => (
              <li key={entry.key} className="text-body-md text-body">
                {entry.label}
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-caption text-muted">
            These were not estimated. Enter them in the assumptions panel if you know
            the real rate.
          </p>
        </div>
      )}
    </section>
  );
}

export function WinnerEvidence({ winner }: { winner: MarketComparison }) {
  return (
    <section aria-labelledby="evidence-heading" className="mt-10">
      <SectionHeading hint="The full source chain for the winning market. Every value traces to a record, a route or an input you entered.">
        <span id="evidence-heading">Source of every number</span>
      </SectionHeading>

      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <div className="rounded-lg border border-hairline px-4 py-3">
          <p className="text-caption uppercase tracking-wide text-muted">Modal price</p>
          <MeasureValue measure={winner.pricePerQuintal} showCalculation />
        </div>
        <div className="rounded-lg border border-hairline px-4 py-3">
          <p className="text-caption uppercase tracking-wide text-muted">Road distance</p>
          <MeasureValue measure={winner.distance} showCalculation />
        </div>
        <div className="rounded-lg border border-hairline px-4 py-3">
          <p className="text-caption uppercase tracking-wide text-muted">Gross sale value</p>
          <MeasureValue measure={winner.gross} showCalculation />
        </div>
        {winner.components.map((component) => (
          <div
            key={component.key}
            className="rounded-lg border border-hairline px-4 py-3"
          >
            <p className="text-caption uppercase tracking-wide text-muted">
              {component.label}
            </p>
            <MeasureValue measure={component.measure} showCalculation />
          </div>
        ))}
        <div className="rounded-lg border border-hairline px-4 py-3">
          <p className="text-caption uppercase tracking-wide text-muted">
            Total seller-borne cost
          </p>
          {winner.knownSellerBorneTotal ? (
            <MeasureValue measure={winner.knownSellerBorneTotal} showCalculation />
          ) : (
            <p className="text-muted">Not established</p>
          )}
        </div>
        <div className="rounded-lg border border-hairline px-4 py-3">
          <p className="text-caption uppercase tracking-wide text-muted">
            Net realization
          </p>
          {winner.netRealization ? (
            <MeasureValue measure={winner.netRealization} showCalculation />
          ) : (
            <p className="text-muted">Not determinable – seller costs incomplete</p>
          )}
        </div>
      </div>
    </section>
  );
}

export function AssumptionPanel({
  inputs,
  commodityOptions,
  originOptions,
  varietyOptions,
  originValue,
}: {
  inputs: FarmerInputs;
  commodityOptions: string[];
  originOptions: string[];
  varietyOptions: string[];
  originValue: string;
}) {
  const originChoices = originOptions.includes(originValue)
    ? originOptions
    : [originValue, ...originOptions];

  return (
    <section aria-labelledby="assumptions-heading" className="mt-10">
      <SectionHeading hint="Change anything and recalculate. The comparison is recomputed from scratch each time; nothing is cached from the previous result.">
        <span id="assumptions-heading">Change assumptions</span>
      </SectionHeading>

      <form method="get" action="/decision" className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label htmlFor="commodity" className="field-label">
              Commodity
            </label>
            <select id="commodity" name="commodity" defaultValue={inputs.commodity} className="field">
              {commodityOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="qty" className="field-label">
              Quantity (quintal)
            </label>
            <input
              id="qty"
              name="qty"
              type="number"
              min="0.1"
              step="0.1"
              defaultValue={String(inputs.quantityKg / 100)}
              className="field"
            />
            <input type="hidden" name="unit" value="quintal" />
          </div>
          <div>
            <label htmlFor="origin" className="field-label">
              Origin
            </label>
            <select id="origin" name="origin" defaultValue={originValue} className="field">
              {originChoices.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="variety" className="field-label">
              Variety
            </label>
            <select id="variety" name="variety" defaultValue={inputs.variety ?? ""} className="field">
              <option value="">Any variety</option>
              {varietyOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="rounded-lg border border-hairline p-4">
          <h3 className="text-label-md text-ink">Farmer-borne costs</h3>
          <p className="mt-1 text-caption text-muted">
            Transport is estimated automatically from the road route and evidence-backed
            freight benchmarks. You do not need to enter a freight rate. Other optional
            seller-side costs can be entered when you know the real rate.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <label htmlFor="hamali" className="field-label">
                Hamali / handling (₹ per quintal)
              </label>
              <input
                id="hamali"
                name="hamali"
                type="number"
                min="0"
                step="1"
                defaultValue={inputs.hamaliPerQuintal ?? ""}
                placeholder="Not entered"
                className="field"
              />
            </div>
            <div>
              <label htmlFor="weighing" className="field-label">
                Weighing / measurement (₹ per quintal)
              </label>
              <input
                id="weighing"
                name="weighing"
                type="number"
                min="0"
                step="1"
                defaultValue={inputs.weighingPerQuintal ?? ""}
                placeholder="Not entered"
                className="field"
              />
            </div>
            <div>
              <label htmlFor="storage" className="field-label">
                Storage total (₹)
              </label>
              <input
                id="storage"
                name="storage"
                type="number"
                min="0"
                step="1"
                defaultValue={inputs.storageTotal ?? ""}
                placeholder="Not entered"
                className="field"
              />
            </div>
          </div>
        </div>

        <div className="rounded-lg border border-hairline p-4">
          <h3 className="text-label-md text-ink">Buyer-borne transaction charges</h3>
          <p className="mt-1 text-caption text-muted">
            These charges are paid by the buyer/trader and are NOT deducted from your net
            realization. They are shown for transparency only.
          </p>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-2">
            <div>
              <label htmlFor="fee" className="field-label">
                Market fee (percent)
              </label>
              <input
                id="fee"
                name="fee"
                type="number"
                min="0"
                step="0.01"
                defaultValue={inputs.marketFeePercent ?? ""}
                placeholder="Not entered"
                className="field"
              />
            </div>
            <div>
              <label htmlFor="comm" className="field-label">
                Commission / ADT (percent)
              </label>
              <input
                id="comm"
                name="comm"
                type="number"
                min="0"
                step="0.01"
                defaultValue={inputs.commissionPercent ?? ""}
                placeholder="Not entered"
                className="field"
              />
            </div>
          </div>
        </div>

        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full sm:w-auto">
            Recalculate
          </button>
        </div>

        <p className="max-w-prose text-caption text-muted">
          Blank means unavailable, not zero. Transport is never left for the farmer to estimate
          per kilometre; MandiProof estimates it automatically from the selected origin, road
          distance, quantity and its documented freight benchmark.
        </p>
      </form>
    </section>
  );
}
export function ExcludedMarkets({ excluded }: { excluded: MarketComparison[] }) {
  if (excluded.length === 0) return null;
  return (
    <section aria-labelledby="excluded-heading" className="mt-10">
      <SectionHeading hint="These markets have a verified observation but could not be compared. They are shown rather than hidden.">
        <span id="excluded-heading">Not compared</span>
      </SectionHeading>
      <ul className="space-y-3">
        {excluded.map((row) => (
          <li key={row.observation.id} className="rounded-lg border border-hairline px-4 py-3">
            <p className="text-label-md text-ink">
              {row.market}
              <span className="ml-2 text-body-md font-normal text-muted">
                {formatInr(row.observation.modalPrice)} per quintal observed
              </span>
            </p>
            <p className="mt-1 text-body-md text-body">{row.eligibilityReason}</p>
            <SourceLine measure={row.pricePerQuintal} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SourceConflicts({ decision }: { decision: Decision }) {
  const conflicts = decision.conflictedMarkets;
  if (conflicts.length === 0) return null;

  return (
    <section
      aria-labelledby="source-conflicts-heading"
      className="mt-10 rounded-lg border border-hairline bg-coral-soft px-5 py-4"
    >
      <h2 id="source-conflicts-heading" className="text-label-md text-coral">
        Source conflict — not used for a definitive recommendation
      </h2>
      <p className="mt-2 max-w-prose text-body-md text-body">
        These markets have an observed price in AGMARKNET that disagrees with an
        independent MSAMB report for the same commodity, market, variety, grade and
        date. Both observations are preserved and shown; the market is not used for
        a definitive winner until the discrepancy is resolved.
      </p>
      <ul className="mt-4 space-y-3">
        {conflicts.map((row) => {
          const cs = row.sourceRelationship?.conflictingSource;
          return (
            <li key={row.observation.id} className="rounded-lg border border-hairline p-3">
              <p className="text-label-md text-ink flex items-baseline gap-2">
                {row.market}
                <span className="chip border rounded-full text-micro">
                  Source conflict — not ranked
                </span>
              </p>
              <ul className="mt-1.5 space-y-1 text-sm text-body">
                <li>
                  <strong className="text-ink">AGMARKNET modal:</strong>{" "}
                  {formatInr(row.observation.modalPrice)} per quintal
                </li>
                {cs && (
                  <li>
                    <strong className="text-ink">MSAMB general price:</strong>{" "}
                    {cs.value === null ? "Unavailable" : formatInr(cs.value)} per quintal
                  </li>
                )}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
