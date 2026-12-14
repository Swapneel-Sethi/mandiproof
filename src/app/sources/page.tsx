import { getSnapshot, snapshotMeta } from "@/lib/data/repository";
import { getMsambSnapshot, msambIsAvailable } from "@/lib/data/msambRepository";
import { formatDate, formatTimestamp } from "@/lib/domain/measures";

export const metadata = {
  title: "Sources · MandiProof",
};

interface SourceRow {
  name: string;
  organization: string;
  purpose: string;
  url: string;
  licence: string;
  access: string;
  classification: string;
  refresh: string;
  fallback: string;
  verified: string;
}

export default function SourcesPage() {
  const snapshot = getSnapshot();
  const meta = snapshotMeta();
  const latestGeocodeRetrievedAt = Object.values(snapshot.markets)
    .map((market) => market.geocodeRetrievedAt)
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1);

  const rows: SourceRow[] = [
    {
      name: snapshot.source.name,
      organization: snapshot.source.organization,
      purpose: "Observed mandi price, market, district, commodity, variety and observation date",
      url: snapshot.source.url,
      licence: snapshot.source.license,
      access: `HTTPS JSON API, resource ${snapshot.source.resource_id}, key supplied as the api-key query parameter`,
      classification: "Observed",
      refresh: "Manual ingest run, recorded with retrieval timestamp",
      fallback: "Serve the last snapshot and display its observation date. Never estimate a price.",
      verified: formatTimestamp(meta.retrievedAt),
    },
    {
      name: snapshot.geoSource.name,
      organization: snapshot.geoSource.organization,
      purpose: "Coordinates for market towns and district centres",
      url: snapshot.geoSource.url,
      licence: snapshot.geoSource.license,
      access: "HTTPS search API, one request per second, results cached in the repository",
      classification: "Observed",
      refresh: "Only when a new market appears in the government release",
      fallback: "District centre with an explicit precision label, or no coordinates at all",
      verified: latestGeocodeRetrievedAt ? formatTimestamp(latestGeocodeRetrievedAt) : "Not recorded",
    },
    {
      name: "OSRM route table service",
      organization: "OpenStreetMap contributors, routing by OSRM",
      purpose: "Driving distance from the origin to each market",
      url: "https://project-osrm.org/",
      licence: "BSD 2-Clause for the software, ODbL for the underlying OSM data",
      access: "HTTPS table service, one request per decision covering all markets",
      classification: "Derived",
      refresh: "Per request, cached in process for identical origin and market pairs",
      fallback: "Road distance shown as unavailable. A straight line distance is never substituted.",
      verified: "Not recorded",
    },
    {
      name: "Adaption chat completions",
      organization: "Adaption Labs",
      purpose: "Turning a farmer sentence into parameters. No factual value originates here.",
      url: "https://docs.adaptionlabs.ai/",
      licence: "Commercial API terms of the provider",
      access: "HTTPS JSON API, bearer token held server side only",
      classification: "Not a data source for any displayed fact",
      refresh: "Per request",
      fallback: "Structured form. The engine is fully usable with the model offline.",
      verified: "Not recorded",
    },
    {
      name: "Maharashtra State Agricultural Marketing Board (MSAMB)",
      organization: "Maharashtra State Agricultural Marketing Board",
      purpose: "Independent corroboration of mandi price (commodity, market, variety/grade, quantity, arrivals, min/max/general price)",
      url: "https://www.msamb.com/ApmcDetail/APMCPriceInformation",
      licence: "Government of Maharashtra",
      access: "HTTPS web page (JavaScript driven); no verified production endpoint",
      classification: msambIsAvailable() ? "Observed" : "Not retrieved",
      refresh: "Daily, as published by APMCs",
      fallback: msambIsAvailable()
        ? "Corroboration relationship computed per observation"
        : "OGD remains the sole price source; every market is SINGLE_SOURCE",
      verified: msambIsAvailable()
        ? formatTimestamp(getMsambSnapshot().retrieval.retrievedAt ?? "")
        : "No records retrieved",
    },
  ];

  return (
    <div className="mx-auto max-w-content px-5 py-10">
      <h1 className="text-display-md text-ink">Sources</h1>
      <p className="mt-2 max-w-prose text-title-md text-body">
        Every external system this product touches, what it is used for, and what
        happens when it fails. If a source is not listed here it is not used.
      </p>

      <div className="mt-8 space-y-5">
        {rows.map((row) => (
          <article key={row.name} className="rounded-lg border border-hairline px-5 py-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-title-sm text-ink">{row.name}</h2>
              <span className="chip border-hairline-strong bg-surface-soft text-muted">
                {row.classification}
              </span>
            </div>
            <p className="mt-1 text-body-md text-body">{row.organization}</p>
            <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">Used for</dt>
                <dd className="text-body-md text-body">{row.purpose}</dd>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">Access</dt>
                <dd className="text-body-md text-body">{row.access}</dd>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">Licence</dt>
                <dd className="text-body-md text-body">{row.licence}</dd>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">Refresh</dt>
                <dd className="text-body-md text-body">{row.refresh}</dd>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">
                  On failure
                </dt>
                <dd className="text-body-md text-body">{row.fallback}</dd>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">
                  Last verified
                </dt>
                <dd className="text-body-md text-body">{row.verified}</dd>
              </div>
            </dl>
            <p className="mt-3">
              <a
                href={row.url}
                target="_blank"
                rel="noreferrer noopener"
                className="text-body-md text-link"
              >
                {row.url}
              </a>
            </p>
          </article>
        ))}
      </div>

      <section aria-labelledby="ingest-heading" className="mt-10">
        <h2 id="ingest-heading" className="section-title">
          Last ingest run
        </h2>
        <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-caption uppercase tracking-wide text-muted">Retrieved</dt>
            <dd className="text-body-md text-ink">{formatTimestamp(meta.retrievedAt)}</dd>
          </div>
          <div>
            <dt className="text-caption uppercase tracking-wide text-muted">
              Snapshot built
            </dt>
            <dd className="text-body-md text-ink">{formatTimestamp(meta.generatedAt)}</dd>
          </div>
          <div>
            <dt className="text-caption uppercase tracking-wide text-muted">
              Accepted / rejected
            </dt>
            <dd className="tnum text-body-md text-ink">
              {meta.accepted} / {meta.rejected}
            </dd>
          </div>
          <div>
            <dt className="text-caption uppercase tracking-wide text-muted">
              Rejection reasons
            </dt>
            <dd className="text-body-md text-ink">
              {Object.entries(meta.rejectionReasons).length === 0
                ? "None in this run"
                : Object.entries(meta.rejectionReasons)
                    .map(([reason, count]) => `${reason} (${count})`)
                    .join(", ")}
            </dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
