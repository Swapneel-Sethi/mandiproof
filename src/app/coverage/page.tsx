import Link from "next/link";
import { getSnapshot, listCommodities, snapshotMeta } from "@/lib/data/repository";
import { formatDate, formatTimestamp } from "@/lib/domain/measures";

export const metadata = {
  title: "Data coverage · MandiProof",
};

export default function CoveragePage() {
  const snapshot = getSnapshot();
  const meta = snapshotMeta();
  const commodities = listCommodities();
  const markets = Object.values(snapshot.markets).sort((a, b) =>
    a.name.localeCompare(b.name),
  );

  const commodityGroups = [
    { label: "Five or more markets", test: (n: number) => n >= 5 },
    { label: "Three or four markets", test: (n: number) => n >= 3 && n < 5 },
    { label: "Two or fewer markets", test: (n: number) => n < 3 },
  ];

  return (
    <div className="mx-auto max-w-content px-5 py-10">
      <h1 className="text-display-md text-ink">Data coverage</h1>
      <p className="mt-2 max-w-prose text-title-md text-body">
        Exactly what this build holds, derived from the government release rather than
        configured by hand. A commodity with two markets can be compared; a commodity
        with one market has nothing to compare against and the engine will say so.
      </p>

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-y border-hairline py-4 sm:grid-cols-4">
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">Observation</dt>
          <dd className="text-body-md text-ink">
            {snapshot.observationDates.map((d) => formatDate(d)).join(", ")}
          </dd>
        </div>
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">Retrieved</dt>
          <dd className="text-body-md text-ink">{formatTimestamp(meta.retrievedAt)}</dd>
        </div>
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">
            Records accepted
          </dt>
          <dd className="tnum text-body-md text-ink">{meta.accepted}</dd>
        </div>
        <div>
          <dt className="text-caption uppercase tracking-wide text-muted">Rejected</dt>
          <dd className="tnum text-body-md text-ink">{meta.rejected}</dd>
        </div>
      </dl>

      <section aria-labelledby="commodities-heading" className="mt-10">
        <h2 id="commodities-heading" className="section-title">
          Commodity coverage
        </h2>
        <p className="mt-1 max-w-prose text-body-md text-body">
          Markets column is the number of distinct Maharashtra markets that reported a
          price for that commodity in this release. Varieties are listed because a
          price difference between varieties is a quality difference, not a market
          advantage.
        </p>

        {commodityGroups.map((group) => {
          const items = commodities.filter((c) => group.test(c.markets));
          if (items.length === 0) return null;
          return (
            <div key={group.label} className="mt-6">
              <h3 className="text-label-md text-ink">
                {group.label}{" "}
                <span className="font-normal text-muted">({items.length})</span>
              </h3>
              <div className="mt-2 overflow-x-auto rounded-lg border border-hairline">
                <table className="w-full min-w-[720px] text-left">
                  <caption className="sr-only">
                    Commodities with {group.label.toLowerCase()}
                  </caption>
                  <thead className="bg-surface-soft">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                        Commodity
                      </th>
                      <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                        Markets
                      </th>
                      <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                        Districts
                      </th>
                      <th scope="col" className="px-3 py-2 text-right text-caption uppercase tracking-wide text-muted">
                        Records
                      </th>
                      <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                        Varieties
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.commodity} className="border-t border-hairline">
                        <th scope="row" className="px-3 py-2 text-body-md font-normal text-ink">
                          <Link
                            href={`/decision?commodity=${encodeURIComponent(item.commodity)}&qty=100&unit=quintal&origin=Nashik`}
                            className="no-underline hover:underline"
                          >
                            {item.commodity}
                          </Link>
                        </th>
                        <td className="tnum px-3 py-2 text-right text-body-md text-ink">
                          {item.markets}
                        </td>
                        <td className="tnum px-3 py-2 text-right text-body-md text-body">
                          {item.districts}
                        </td>
                        <td className="tnum px-3 py-2 text-right text-body-md text-body">
                          {item.records}
                        </td>
                        <td className="px-3 py-2 text-body-md text-body">
                          {item.varieties.join(", ") || "Not stated"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </section>

      <section aria-labelledby="markets-heading" className="mt-10">
        <h2 id="markets-heading" className="section-title">
          Market universe
        </h2>
        <p className="mt-1 max-w-prose text-body-md text-body">
          Every market below appears in the government release. None was chosen by hand.
          Location precision records whether the road distance is measured to the market
          town or only to the district centre.
        </p>
        <div className="mt-3 overflow-x-auto rounded-lg border border-hairline">
          <table className="w-full min-w-[640px] text-left">
            <caption className="sr-only">Maharashtra markets in this build</caption>
            <thead className="bg-surface-soft">
              <tr>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  Market
                </th>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  District
                </th>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  Location precision
                </th>
                <th scope="col" className="px-3 py-2 text-caption uppercase tracking-wide text-muted">
                  Coordinates source
                </th>
              </tr>
            </thead>
            <tbody>
              {markets.map((market) => (
                <tr key={market.name} className="border-t border-hairline">
                  <th scope="row" className="px-3 py-2 text-body-md font-normal text-ink">
                    {market.name.trim()}
                  </th>
                  <td className="px-3 py-2 text-body-md text-body">{market.district}</td>
                  <td className="px-3 py-2 text-body-md text-body">
                    {market.locationPrecision === "locality" ? "Market town" : "District centre"}
                  </td>
                  <td className="px-3 py-2 text-body-md text-body">
                    {market.geocodeUrl ? (
                      <a
                        href={market.geocodeUrl}
                        target="_blank"
                        rel="noreferrer noopener"
                        className="text-link"
                      >
                        OpenStreetMap query
                      </a>
                    ) : (
                      "Not recorded"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="gaps-heading" className="mt-10">
        <h2 id="gaps-heading" className="section-title">
          What is missing from this build
        </h2>
        <ul className="mt-2 max-w-prose space-y-2 text-body-md text-body">
          <li>
            <strong className="font-medium text-ink">Price history.</strong> The
            government resource currently exposes one observation date only. There is no
            trend, volatility or sale window recommendation anywhere in the product,
            because that would require history this source does not provide.
          </li>
          <li>
            <strong className="font-medium text-ink">Arrival volumes.</strong> Not
            present in this resource, so market activity signals are not shown.
          </li>
          <li>
            <strong className="font-medium text-ink">Market charges.</strong> No verified
            per market fee or commission schedule is integrated. They are farmer inputs,
            and stay unavailable until entered.
          </li>
          <li>
            <strong className="font-medium text-ink">Storage tariffs and buyers.</strong>{" "}
            Not integrated. No facility, tariff or buyer is invented to fill the screen.
          </li>
        </ul>
      </section>
    </div>
  );
}
