import Link from "next/link";
import { QueryForm } from "@/components/QueryForm";
import { listCommodities, listOrigins, snapshotMeta } from "@/lib/data/repository";
import { formatDate, formatTimestamp } from "@/lib/domain/measures";

export default function HomePage() {
  const meta = snapshotMeta();
  const commodities = listCommodities();
  const origins = listOrigins();
  const latest = meta.observationDates[meta.observationDates.length - 1];

  return (
    <div className="mx-auto max-w-content px-5 py-10 sm:py-14">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:gap-14">
        <section aria-labelledby="intro">
          <p className="text-caption uppercase tracking-wider text-forest">
            Maharashtra · SIH26132 market linkages
          </p>
          <h1 id="intro" className="mt-3 text-display-lg text-ink">
            Which market actually pays you more, after every cost?
          </h1>
          <p className="mt-3 max-w-prose text-title-md text-body">
            MandiProof compares verified mandi prices across Maharashtra, subtracts
            real road distance and the costs you enter, and ranks the markets by net
            realization. Every number shows where it came from.
          </p>

          <QueryForm commodities={commodities.map((c) => c.commodity)} />
        </section>

        <aside aria-labelledby="freshness" className="lg:pt-14">
          <div className="rounded-lg border border-hairline bg-surface-soft px-5 py-5">
            <h2 id="freshness" className="text-label-md text-ink">
              What this build holds
            </h2>
            <dl className="mt-3 space-y-3">
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">
                  Latest verified observation
                </dt>
                <dd className="text-title-md text-ink">{formatDate(latest)}</dd>
                <dd className="text-micro text-muted">
                  Retrieved {formatTimestamp(meta.retrievedAt)}
                </dd>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <dt className="text-caption uppercase tracking-wide text-muted">
                    Markets
                  </dt>
                  <dd className="tnum text-title-md text-ink">{meta.marketCount}</dd>
                </div>
                <div>
                  <dt className="text-caption uppercase tracking-wide text-muted">
                    Districts
                  </dt>
                  <dd className="tnum text-title-md text-ink">{meta.districtCount}</dd>
                </div>
                <div>
                  <dt className="text-caption uppercase tracking-wide text-muted">
                    Commodities
                  </dt>
                  <dd className="tnum text-title-md text-ink">{meta.commodityCount}</dd>
                </div>
              </div>
              <div>
                <dt className="text-caption uppercase tracking-wide text-muted">
                  Records accepted
                </dt>
                <dd className="tnum text-body-md text-ink">
                  {meta.accepted} of {meta.accepted + meta.rejected} Maharashtra records
                </dd>
                <dd className="text-micro text-muted">
                  {meta.rejected} rejected by validation
                </dd>
              </div>
            </dl>

            <p className="mt-4 border-t border-hairline pt-3 text-caption text-muted">
              Source: {meta.source.organization}, {meta.source.dataset}. This is the
              latest published release, not a live feed.
            </p>
          </div>

          <div className="mt-5">
            <h2 className="text-label-md text-ink">Or enter it directly</h2>
            <form method="get" action="/decision" className="mt-3 space-y-3">
              <div>
                <label htmlFor="commodity-direct" className="field-label">
                  Commodity
                </label>
                <select id="commodity-direct" name="commodity" className="field" required>
                  <option value="">Select a commodity</option>
                  {commodities.map((item) => (
                    <option key={item.commodity} value={item.commodity}>
                      {item.commodity} ({item.markets} markets)
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="qty-direct" className="field-label">
                    Quantity (quintal)
                  </label>
                  <input
                    id="qty-direct"
                    name="qty"
                    type="number"
                    min="0.1"
                    step="0.1"
                    className="field"
                    required
                  />
                  <input type="hidden" name="unit" value="quintal" />
                </div>
                <div>
                  <label htmlFor="origin-direct" className="field-label">
                    Origin
                  </label>
                  <select id="origin-direct" name="origin" className="field" required>
                    <option value="">Select a district</option>
                    {origins.map((origin) => (
                      <option key={origin.label} value={origin.label}>
                        {origin.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="rate-direct" className="field-label">
                  Freight rate (₹ per km, optional)
                </label>
                <input
                  id="rate-direct"
                  name="rate"
                  type="number"
                  min="0"
                  step="0.5"
                  className="field"
                  placeholder="Leave blank to exclude transport"
                />
              </div>
              <button type="submit" className="btn-secondary w-full">
                Compare markets
              </button>
            </form>
          </div>

          <p className="mt-5 text-caption text-muted">
            No price, distance or fee in this product is invented. Where a value is not
            available it is labelled unavailable.{" "}
            <Link href="/method" className="text-link">
              How the engine works
            </Link>
            .
          </p>
        </aside>
      </div>
    </div>
  );
}
