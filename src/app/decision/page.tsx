import Link from "next/link";
import { findCommodity, getSnapshot, listCommodities, listOrigins, resolveOrigin } from "@/lib/data/repository";
import { indexMsambByIdentity } from "@/lib/data/msambRepository";
import { computeDecision, selectCandidates, varietiesFor } from "@/lib/domain/engine";
import type { FarmerInputs, MarketLocation, QuantityUnit } from "@/lib/domain/types";
import { formatDate, normaliseUnit, unitToKg } from "@/lib/domain/measures";
import { createRouteProvider } from "@/lib/routing/osrm";
import {
  AssumptionPanel,
  CaveatList,
  ComparisonTable,
  ContributionTable,
  CostSpectrum,
  ExcludedMarkets,
  SectionHeading,
  ComparisonGroups,
  SourceConflicts,
  WinnerCard,
  WinnerEvidence,
} from "@/components/DecisionSections";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function first(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function numericParam(
  value: string | string[] | undefined,
): { value: number | null; error: string | null } {
  const raw = first(value);
  if (raw === undefined || raw.trim() === "") return { value: null, error: null };
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return { value: null, error: `Invalid value: "${raw}" is not a valid non-negative number` };
  }
  return { value: parsed, error: null };
}

function normaliseUnitWithError(
  value: string | string[] | undefined,
): { value: string | null; error: string | null } {
  const raw = first(value);
  if (raw === undefined || raw.trim() === "") return { value: null, error: null };
  const normalised = normaliseUnit(raw);
  if (normalised === null) {
    return { value: null, error: `Invalid unit: "${raw}" must be kg, quintal, or tonne` };
  }
  return { value: normalised, error: null };
}

export default async function DecisionPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const snapshot = getSnapshot();
  const commodityQuery = first(params.commodity) ?? "";
  const quantityRaw = numericParam(params.qty);
  const originQuery = first(params.origin) ?? "";
  const note = first(params.note);
  const unitResult = normaliseUnitWithError(first(params.unit));

  const validationErrors: string[] = [];
  if (quantityRaw.error) validationErrors.push(quantityRaw.error);
  if (unitResult.error) validationErrors.push(unitResult.error);

  const commodity = findCommodity(commodityQuery);
  const origin = resolveOrigin(originQuery);

  const missing: string[] = [];
  if (!commodityQuery) missing.push("a commodity");
  else if (!commodity) missing.push(`a commodity we hold data for (you said "${commodityQuery}")`);
  if (!quantityRaw.value || quantityRaw.value <= 0) missing.push("a quantity");
  if (!unitResult.value) missing.push("a valid quantity unit (kg, quintal or tonne)");
  if (!originQuery) missing.push("an origin district");
  else if (!origin) missing.push(`an origin we can locate (you said "${originQuery}")`);

  if (validationErrors.length > 0 || missing.length > 0) {
    return (
      <div className="mx-auto max-w-content px-5 py-12">
        <h1 className="text-display-md">The comparison needs more information</h1>
        <p className="mt-2 max-w-prose text-body-md text-body">
          MandiProof will not fill a gap with a guess. It needs{" "}
          {[...validationErrors, ...missing].join("; ")}. Nothing has been calculated yet.
        </p>
        <Link href="/" className="btn-secondary mt-6">
          Start again
        </Link>
      </div>
    );
  }

  const quantityKg = unitToKg(
    quantityRaw.value!,
    unitResult.value! as QuantityUnit,
  );
  const commodityName = commodity!.commodity;
  const requestedVariety = first(params.variety) ?? null;
  const availableVarieties = varietiesFor(snapshot, commodityName);
  const variety =
    requestedVariety &&
    availableVarieties.some((option) => option.trim().toLowerCase() === requestedVariety.trim().toLowerCase())
      ? requestedVariety
      : null;
  const candidates = selectCandidates(snapshot, commodityName, variety);
  const markets: MarketLocation[] = [];
  const seen = new Set<string>();
  for (const obs of candidates) {
    const market = snapshot.markets[obs.market];
    if (market && !seen.has(obs.market)) {
      seen.add(obs.market);
      markets.push(market);
    }
  }

  const inputs: FarmerInputs = {
    commodity: commodityName,
    quantityKg,
    originLabel: origin!.label,
    originLat: origin!.latitude,
    originLon: origin!.longitude,
    originPrecision: origin!.precision,
    variety,
    // Transport is estimated automatically. The farmer-facing page never accepts
    // a per-kilometre freight override.
    freightRatePerKm: null,
    quotedFreightTotalsByMarket: {},
    hamaliPerQuintal: numericParam(params.hamali).value,
    weighingPerQuintal: numericParam(params.weighing).value,
    marketFeePercent: numericParam(params.fee).value,
    commissionPercent: numericParam(params.comm).value,
    storageTotal: numericParam(params.storage).value,
    storageDays: null,
  };

  if (
    numericParam(params.hamali).error ||
    numericParam(params.weighing).error ||
    numericParam(params.fee).error ||
    numericParam(params.comm).error ||
    numericParam(params.storage).error
  ) {
    return (
      <div className="mx-auto max-w-content px-5 py-12">
        <h1 className="text-display-md">Invalid input</h1>
        <p className="mt-2 max-w-prose text-body-md text-body">
          {[...validationErrors].join("; ")}. Nothing has been calculated yet.
        </p>
        <Link href="/" className="btn-secondary mt-6">
          Start again
        </Link>
      </div>
    );
  }

  const provider = createRouteProvider();
  const routes = await provider.routeMany({
    origin: { latitude: origin!.latitude, longitude: origin!.longitude, label: origin!.label },
    markets,
  });

  const msambIndex = indexMsambByIdentity();
  const decision = computeDecision(snapshot, inputs, routes, msambIndex);

  console.info(
    JSON.stringify({
      event: "recommendation.computed",
      commodity: inputs.commodity,
      quantityKg,
      origin: inputs.originLabel,
      marketsCompared:
        decision.definitiveRanked.length + decision.partialRanked.length,
      marketsExcluded: decision.excluded.length,
      winner: decision.winner?.market ?? null,
      winnerNet: decision.winner?.netRealization?.value ?? null,
      transportCostMode: "AUTOMATIC_EVIDENCE_BACKED_ESTIMATE",
    }),
  );

  return (
    <div className="mx-auto max-w-content px-5 py-8 sm:py-10">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <p className="text-caption uppercase tracking-wider text-muted">
            Interpreted from your request
          </p>
          <h1 className="mt-1 text-title-lg text-ink">
            {inputs.commodity}, {inputs.quantityKg / 100} quintal, from{" "}
            {inputs.originLabel}
          </h1>
        </div>
        <Link href="/" className="text-body-md text-body underline decoration-hairline-strong underline-offset-2">
          Change request
        </Link>
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2 border-y border-hairline py-3 sm:grid-cols-4">
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">Commodity</dt>
          <dd className="text-body-md text-ink">{inputs.commodity}</dd>
        </div>
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">Quantity</dt>
          <dd className="tnum text-body-md text-ink">{inputs.quantityKg} kg</dd>
        </div>
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">Origin</dt>
          <dd className="text-body-md text-ink">
            {inputs.originLabel}
            <span className="block text-micro text-muted">
              {origin!.precision === "district"
                ? "Located to district centre"
                : "Located to market town"}
            </span>
          </dd>
        </div>
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">
            Observation date
          </dt>
          <dd className="text-body-md text-ink">
            {formatDate(decision.snapshot.observationDates[decision.snapshot.observationDates.length - 1])}
            <span className="block text-micro text-muted">Government release</span>
          </dd>
        </div>
      </dl>

      {note && (
        <p
          role="status"
          className="mt-4 rounded-md border border-hairline-strong bg-cream px-4 py-3 text-body-md text-ink"
        >
          <strong className="font-medium">From your request: </strong>
          {note}
        </p>
      )}

      {decision.comparisonStatus === "CROSS_VARIETY" || decision.comparisonStatus === "CROSS_GRADE" ? (
        <ComparisonGroups decision={decision} params={params} />
      ) : (
        <div className="mt-6">
          <WinnerCard decision={decision} />
        </div>
      )}

      <CaveatList caveats={decision.caveats} />

      <ContributionTable
        contributions={decision.contributions}
        winner={decision.winner}
        runnerUp={decision.runnerUp}
      />

      {decision.comparisonStatus === "CROSS_VARIETY" || decision.comparisonStatus === "CROSS_GRADE" ? null : (
        <ComparisonTable decision={decision} />
      )}

      <SourceConflicts decision={decision} />

      <CostSpectrum entries={decision.costSpectrum} />

      {decision.winner && <WinnerEvidence winner={decision.winner} />}

      <ExcludedMarkets excluded={decision.excluded} />

      <AssumptionPanel
        inputs={inputs}
        originValue={first(params.origin) ?? origin!.label}
        commodityOptions={listCommodities().map((c) => c.commodity)}
        originOptions={listOrigins().map((o) => o.label)}
        varietyOptions={varietiesFor(snapshot, inputs.commodity)}
      />

      <section className="mt-10 rounded-lg bg-surface-soft px-5 py-4">
        <SectionHeading>
          <span id="ranking-basis">Ranking basis</span>
        </SectionHeading>
        <p className="max-w-prose text-body-md text-body">{decision.rankingBasis}</p>
        <p className="mt-2 max-w-prose text-caption text-muted">
          {decision.definitiveRanked.length + decision.partialRanked.length} markets compared,{decision.excluded.length} excluded.
          Observation {formatDate(decision.snapshot.observationDates[0])}, retrieved{" "}
          {decision.snapshot.retrievedAt}. Source: {decision.snapshot.sourceOrganization}.
        </p>
      </section>
    </div>
  );
}
