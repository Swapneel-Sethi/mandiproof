export const metadata = {
  title: "Method · MandiProof",
};

const CLASSES = [
  {
    name: "Observed",
    body: "Reported by an authoritative source and displayed unchanged: the modal, minimum and maximum price, the market, the district, the commodity, the variety and the observation date.",
  },
  {
    name: "Derived",
    body: "Computed only from observed values and values you entered: gross value, distance, transport, total cost, net realization, net per kilogram and per quintal, rank and difference from the winner.",
  },
  {
    name: "Estimated",
    body: "A documented benchmark with an explicit method. This build has no benchmark wired in, so nothing is labelled estimated. The category exists because a real benchmark would belong here, not among observed values.",
  },
  {
    name: "User provided",
    body: "Entered by you: quantity, origin, freight rate, market fee, commission, handling and storage.",
  },
  {
    name: "Unavailable",
    body: "No sufficiently trustworthy source. Shown as unavailable, never as zero, and never replaced by a plausible number.",
  },
];

export default function MethodPage() {
  return (
    <div className="mx-auto max-w-content px-5 py-10">
      <h1 className="text-display-md text-ink">Method</h1>
      <p className="mt-2 max-w-prose text-title-md text-body">
        The language model reads your sentence. The engine makes the decision. This page
        is the contract between the two.
      </p>

      <section aria-labelledby="flow" className="mt-10">
        <h2 id="flow" className="section-title">
          How a decision is produced
        </h2>
        <ol className="mt-3 max-w-prose space-y-2 text-body-md text-body">
          <li>
            <strong className="font-medium text-ink">1. Read.</strong> Adaption extracts
            commodity, quantity, origin and any rates you stated. It is instructed never
            to supply a price or a recommendation, and its output is validated against the
            commodity and district lists before use.
          </li>
          <li>
            <strong className="font-medium text-ink">2. Retrieve.</strong> The government
            snapshot is filtered to your commodity in Maharashtra. One row per market and
            variety.
          </li>
          <li>
            <strong className="font-medium text-ink">3. Route.</strong> A single OSRM table
            request returns driving distance from your origin to every candidate market.
          </li>
          <li>
            <strong className="font-medium text-ink">4. Compute.</strong> Gross value,
            each cost component, total cost, net realization and net per kilogram are
            computed for every market with the same formula and the same inputs.
          </li>
          <li>
            <strong className="font-medium text-ink">5. Rank.</strong> Markets are sorted
            by net realization. Ties break on shorter distance, then market name. No
            weight, no adjustment and no override. A market whose price conflicts with an
            independent source is preserved and shown, but it cannot be the definitive
            winner.
          </li>
          <li>
            <strong className="font-medium text-ink">6. Explain.</strong> The difference
            between the winner and the runner up is decomposed into a price contribution
            and a cost contribution per component. The parts sum to the whole.
          </li>
        </ol>
      </section>

      <section aria-labelledby="classes" className="mt-10">
        <h2 id="classes" className="section-title">
          The five data classes
        </h2>
        <p className="mt-1 max-w-prose text-body-md text-body">
          Every value on screen carries exactly one of these labels. There is no sixth
          class and no synthetic class.
        </p>
        <dl className="mt-4 space-y-4">
          {CLASSES.map((item) => (
            <div key={item.name} className="border-l-2 border-hairline pl-4">
              <dt className="text-label-md text-ink">{item.name}</dt>
              <dd className="mt-1 max-w-prose text-body-md text-body">{item.body}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="formulas" className="mt-10">
        <h2 id="formulas" className="section-title">
          Formulas
        </h2>
        <div className="mt-3 max-w-prose space-y-2 font-mono text-body-md text-ink">
          <p>quantity_quintal = quantity_kg / 100</p>
          <p>gross = modal_price_per_quintal x quantity_quintal</p>
          <p>transport = road_distance_km x freight_rate_per_km</p>
          <p>hamali = hamali_per_quintal x quantity_quintal</p>
          <p>weighing = weighing_per_quintal x quantity_quintal</p>
          <p>storage = storage_total (only when the farmer elects storage)</p>
          <p>market_fee = gross x market_fee_percent / 100   (buyer borne, not deducted)</p>
          <p>commission = gross x commission_percent / 100   (buyer borne, not deducted)</p>
          <p>known_seller_borne_total = sum of established seller-borne costs</p>
          <p>net_after_known = gross - known_seller_borne_total   (provisional)</p>
          <p>net_realization = net_after_known   (only when complete)</p>
          <p>net_per_kg = net_realization / quantity_kg</p>
          <p>net_per_quintal = net_realization / quantity_quintal</p>
        </div>
        <p className="mt-3 max-w-prose text-body-md text-body">
          Rupee amounts are rounded to the nearest rupee after each step. Net per
          kilogram and per quintal keep two decimals. A component that is unavailable is
          excluded from the total and named in the interface, which is why a total can be
          labelled partial.
        </p>
      </section>

      <section aria-labelledby="sources" className="mt-10">
        <h2 id="sources" className="section-title">
          Source relationship and corroboration
        </h2>
        <p className="mt-1 max-w-prose text-body-md text-body">
          The Government of India OGD / AGMARKNET release is the primary price source.
          MSAMB (Maharashtra State Agricultural Marketing Board) is an independent
          corroboration source only. It is not retrieved in this build, so every market is
          "Single source" until MSAMB ingestion is verified against a live endpoint.
        </p>
        <ul className="mt-2 max-w-prose space-y-2 text-body-md text-body">
          <li>
            <strong className="text-ink">Same semantic value, same source value →
            Corroborated.</strong> Both observations are kept; OGD remains the decision
            price.
          </li>
          <li>
            <strong className="text-ink">Same semantic value, different values → Source
            conflict.</strong> Both observations are preserved and shown, but the market
            cannot be the definitive winner. No source is silently preferred.
          </li>
          <li>
            <strong className="text-ink">Different price concepts → Source difference.</strong>
            AGMARKNET "modal price" and MSAMB "general price" are not the same thing. The
            difference is shown, not averaged, and AGMARKNET modal remains the decision
            price.
          </li>
          <li>
            <strong className="text-ink">Only one source → Single source.</strong> No
            corroboration is claimed.
          </li>
          <li>
            <strong className="text-ink">No source → Unavailable.</strong> Never shown as
            zero.
          </li>
        </ul>
        <p className="mt-2 max-w-prose text-body-md text-body">
          Matching requires commodity, market, variety, grade, observation date and unit
          to agree. Matching on commodity, market and date alone is never enough.
        </p>
        <p className="mt-2 max-w-prose text-body-md text-body">
          "Complete" seller-side cost data is not the same as "eligible for definitive
          ranking." A market whose costs are complete can still be ineligible when its
          price source conflicts with an independent source. It remains visible but is
          never ranked and never the winner; its economic calculation status is not
          corrupted to encode source trust.
        </p>
      </section>

      <section aria-labelledby="eligibility" className="mt-10">
        <h2 id="eligibility" className="section-title">
          Eligibility and exclusion
        </h2>
        <ul className="mt-2 max-w-prose space-y-2 text-body-md text-body">
          <li>
            A market enters the comparison when it has a verified observation for your
            commodity and its coordinates are resolved.
          </li>
          <li>
            If you enter a freight rate and no road route can be computed to a market,
            that market is excluded and listed with the reason, because its net
            realization would be a guess.
          </li>
          <li>
            Markets missing a charge you did not enter stay in the comparison and are
            marked partial. Their rank is still computed, and the caveat says so.
          </li>
        </ul>
      </section>

      <section aria-labelledby="limits" className="mt-10">
        <h2 id="limits" className="section-title">
          What this build deliberately does not do
        </h2>
        <ul className="mt-2 max-w-prose space-y-2 text-body-md text-body">
          <li>No price forecast. The source holds one observation date, so a forecast would be fabricated.</li>
          <li>No buyer demand. No verified demand source is integrated, so none is shown.</li>
          <li>No quality grade. Nothing is inferred from a description.</li>
          <li>No storage tariff. No facility or rate is invented.</li>
          <li>No straight line distance presented as a road distance.</li>
        </ul>
      </section>
    </div>
  );
}
