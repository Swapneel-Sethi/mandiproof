# MandiProof

A market decision engine for Maharashtra farmers. It does not tell a farmer where to
sell. It proves which market gives the best net realization, using government price
data, real road distances and costs the farmer controls, and it shows the source under
every number.

Problem statement: SIH26132, Strengthening market linkages and price discovery for
farmers, Government of Maharashtra, Agriculture, FoodTech and Rural Development.
Built for the Adaptics Open Innovation Hackathon 2026.

## The problem this actually solves

A farmer with 200 quintals of onion sees one number per market on every portal: the
modal price. That number is not the amount the farmer receives. Two markets with the
same modal price can pay very differently once freight, hamali and weighing are
subtracted, and the market with the highest printed price is often not the
one that pays the most.

MandiProof computes the amount the farmer actually keeps, for every market that
published a price for that commodity, and it refuses to guess the inputs it does not
have.

## What it does

1. Reads a sentence in English, Hindi or Marathi and extracts commodity, quantity,
   origin and any rates the farmer stated.
2. Retrieves the government observation for that commodity in Maharashtra.
3. Computes driving distance from the origin to every candidate market on the
   OpenStreetMap road network, in one routing request.
4. Computes gross value, seller-borne cost components (transport, hamali, weighing,
   storage) and buyer-borne charges (market fee, commission) for every market with the
   same formula. Buyer-borne charges are shown but never deducted from net realization.
5. Ranks complete markets by net realization. Ties break on shorter distance, then name.
   Cross-variety: no winner is declared across varieties.
6. Decomposes the gap between the winner and the runner up into a price contribution
   and a cost contribution per component, and the parts sum to the whole.
7. Lets the farmer change quantity, origin, freight rate and charges and recompute.

## Real data philosophy

The product is built on one rule: unavailable is better than fabricated.

There is no fake farmer, no fake market, no invented price, no invented distance, no
invented fee, no invented buyer, no invented storage tariff and no forecast. Where a
value does not exist, the interface says so and names what is missing. See
`NO_SYNTHETIC_DATA_POLICY.md`.

Every displayed value carries exactly one data class: Observed, Derived, Estimated,
User provided, or Unavailable. The chip is rendered next to the number, and the source
line is rendered underneath it.

## Data sources

| Source | Used for | Class |
| --- | --- | --- |
| Government of India OGD, resource `9ef84268-d588-465a-a308-a864a43d0070` (AGMARKNET daily mandi prices) | modal, minimum and maximum price; market; district; commodity; variety; observation date | Observed |
| OpenStreetMap via Nominatim | coordinates for market towns and district centres | Observed |
| OSRM over OpenStreetMap | driving distance from origin to market | Derived |
| Adaption chat completions | turning a sentence into parameters only | not a source of any fact |
| Maharashtra State Agricultural Marketing Board (MSAMB) | independent corroboration architecture only; no records retrieved in this build | not integrated |

Full detail, including licences and failure behaviour, is in `DATA_SOURCE_REGISTRY.md`
and in the `/sources` page of the running application.

### Source integrity (MSAMB corroboration)

Every market observation carries a source relationship that says how its price relates
to independent sources:

- `SINGLE_SOURCE` — only the government OGD / AGMARKNET observation exists.
- `CORROBORATED` — an independent source reports the same semantic price value.
- `SOURCE_CONFLICT` — the same semantic price differs between sources; both are kept
  and the market is not used for a definitive winner.
- `SOURCE_SEMANTIC_DIFFERENCE` — the sources refer to different price concepts (for
  example AGMARKNET "modal price" vs MSAMB "general price"); not a conflict, shown
  transparently.
- `UNAVAILABLE` — no source could be read.

AGMARKNET remains the primary decision source. MSAMB "general price" is never treated
as equivalent to AGMARKNET "modal price", never averaged, and never silently substituted.
A market in `SOURCE_CONFLICT` keeps both observations visible but cannot produce a
definitive winner.

**Complete calculation is not the same as definitive ranking.** A market whose
seller-side costs are fully established (`calculationStatus === COMPLETE`) can still be
ineligible for definitive ranking (`eligibleForDefinitiveRanking === false`) when its
price source conflicts with an independent source. Such a market keeps
`calculationStatus === COMPLETE` — its economic calculation is not corrupted — but it
is excluded from `definitiveRanked`, from `comparisonGroups[*].definitiveMarkets`, and
from winner / runner up selection. It remains visible separately so the farmer sees the
observed values and the reason it is not definitive.

### What this source does not provide

The OGD resource currently exposes a single observation date. That means:

- no price history, therefore no trend, no volatility and no sale window recommendation
- no arrival volumes, therefore no market activity signal
- no market fee schedule, no storage tariff, no buyer demand

All of those are absent from the product rather than estimated. The `/coverage` page
states this explicitly.

## Architecture

```
farmer sentence
      |
      v
Adaption: sentence -> parameters        (no prices, no recommendation)
      |
      v
government snapshot (Observed)  +  OSRM routes (Derived)  +  farmer inputs (User provided)
      |
      v
deterministic engine: gross -> costs -> net -> rank -> explain
      |
      v
interface: every figure with its data class and source
```

The model cannot influence the ranking. `src/lib/domain/engine.ts` accepts only
observations, routes and farmer inputs. It has no network access and no model access.

## Provenance

A number cannot exist without its provenance in this codebase. `Measure` pairs a value
with a `Provenance` record holding source, organisation, URL, dataset, record
identifier, observation date, retrieval time, original value, unit, transformation,
calculation, confidence and the ids of the inputs it was computed from.

That produces a traceable graph. For the winning market, net realization points at
gross value and known seller borne total, which points at every seller-borne
component; transport points at the route and the farmer rate, and the modal price
points at a specific government record. Buyer-borne charges (market fee, commission)
point at gross but are not inputs to net realization. See `PROVENANCE_ARCHITECTURE.md`.

## Deterministic calculations

`CALCULATION_SPEC.md` documents every formula with its inputs, units, rounding and
missing data behaviour. In short:

```
gross        = modal_price_per_quintal x (quantity_kg / 100)
transport    = road_distance_km x freight_rate_per_km           (FARMER borne)
hamali       = hamali_per_quintal x (quantity_kg / 100)         (FARMER borne)
weighing     = weighing_per_quintal x (quantity_kg / 100)       (FARMER borne)
storage      = storage_total                                    (FARMER borne, only when elected)
market_fee   = gross x market_fee_percent / 100                 (BUYER borne, NOT deducted)
commission   = gross x commission_percent / 100                 (BUYER borne, NOT deducted)
known_seller_borne_total = transport + hamali + weighing + storage (established only)
net_after_known   = gross - known_seller_borne_total            (provisional)
net_realization   = net_after_known                              (only when complete)
```

A component with no verified source is excluded from `known_seller_borne_total` and
named in the interface as missing. `net_realization` is `null` until every applicable
seller-borne cost is established; before that the result is `net_after_known` and the
interface labels it partial.

## How estimates are handled

There is no benchmark wired into this build, so nothing is labelled Estimated. The
class exists because a real published benchmark belongs there, not among observed
values. Transport is not benchmarked: it stays unavailable until the farmer enters a
freight rate. That is deliberate. Transport is usually the largest cost that changes the
winning market, so a guessed rate would change the recommendation while looking
authoritative.

## AI usage

Adaption does exactly one job in the request path: it converts a sentence into
parameters. Its output is validated against the commodity and district lists held in the
snapshot, and it is instructed never to supply a price or a recommendation. If the
model is unavailable, the structured form still produces a full comparison. The
deterministic product does not depend on the model.

## Run locally

Requires Node 20 or newer and Python 3.10 or newer.

```
npm install
copy .env.example .env.local      # then fill in the two API keys
npm run ingest                    # fetch government data, geocode markets, build snapshot
npm run dev
```

`npm run ingest` runs three scripts in order:

- `scripts/probe_source.py` fetches every page of the government resource and stores the
  raw payload with its retrieval timestamp
- `scripts/geocode.py` resolves market and district coordinates through Nominatim at one
  request per second, caching results, and rejects any hit whose address does not contain
  the district the government record reports
- `scripts/build_snapshot.py` validates every record, rejects the invalid ones with a
  reason, and writes `src/data/mandi-snapshot.json`

The geocoder is not called at runtime. Nominatim is not used by the application.

## Verify a recommendation independently

The same computation is exposed as JSON so a recommendation can be checked without the
interface:

```
curl "http://localhost:3000/api/decide?commodity=Onion&qty=200&unit=quintal&origin=Nashik&rate=18"
```

The response contains the inputs, every ranked market, the full provenance of each
measure, the contribution breakdown and the caveats. Reproducing the winner means
multiplying a price by a quantity, subtracting the costs and sorting. Nothing is hidden.

## Deployment

Vercel, Node runtime. Secrets are server side only and are never prefixed with
`NEXT_PUBLIC_`. See `DEPLOYMENT.md`.

## Tests

```
npm test
```

Fixtures are the real government snapshot, not invented prices. See `TESTING.md`.

## Documentation index

- `DATA_SOURCE_REGISTRY.md` every external source, licence and failure mode
- `NO_SYNTHETIC_DATA_POLICY.md` the rule the whole product is built on
- `CALCULATION_SPEC.md` every formula, unit and rounding rule
- `PROVENANCE_ARCHITECTURE.md` the audit graph
- `DESIGN_SYSTEM.md` the OpenDesignMD system this follows
- `SECURITY.md` secret handling and boundaries
- `TESTING.md` what is tested and how
- `DEPLOYMENT.md` build, environment and deploy steps
- `JUDGE_DEMO.md` the two minute walkthrough
- `AUTOCORRECTION_PROMPT.md` audit log and fixes applied

## Limits stated plainly

- One observation date, so no trend and no forecast.
- Market charges, storage and buyer demand are not integrated. They are farmer inputs
  or absent.
- Some market coordinates resolve only to the district centre, which the interface
  labels.
- The public OSRM demo server is a free service. It is used once per decision, and the
  provider is behind an interface so it can be replaced.
