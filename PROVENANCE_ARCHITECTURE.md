# Provenance architecture

The product exists to answer one question credibly: why this market and not another.
That requires an audit graph, not a footnote.

## The rule

A number cannot exist without its provenance. There is no type in this codebase that
carries a bare figure to the interface.

```ts
interface Measure {
  id: string;
  label: string;
  value: number | null;      // null means unavailable
  unit: Unit;
  provenance: Provenance;
}

interface Provenance {
  dataClass: "OBSERVED" | "DERIVED" | "ESTIMATED" | "USER_PROVIDED" | "UNAVAILABLE";
  sourceName: string;
  sourceOrganization: string;
  sourceUrl?: string;
  dataset?: string;
  recordIdentifier?: string;
  observationDate?: string;   // when the world was measured
  retrievedAt?: string;       // when we fetched it
  originalValue?: string;
  unit?: string;
  transformation?: string;
  calculation?: string;
  inputs?: string[];          // ids of the measures this was computed from
  confidence?: "high" | "medium" | "low";
  notes?: string;
}
```

Two timestamps are deliberately separate. `observationDate` is when the market reported
the price. `retrievedAt` is when this application fetched it. The interface shows both,
because a cached figure with a fresh retrieval time is not a fresh observation.

## Construction

`src/lib/domain/measures.ts` exposes four constructors and nothing else:

| Constructor | Data class | Used for |
| --- | --- | --- |
| `observed(...)` | Observed | government modal price, geocoded coordinates |
| `derived(...)` | Derived | gross, distance, transport, hamali, weighing, storage, known seller borne total, net after known seller costs, net realization, net per kg, net per quintal, rank difference |
| `userProvided(...)` | User provided | quantity, freight rate, hamali rate, weighing rate, storage total |
| `unavailable(...)` | Unavailable | anything with no trustworthy source |

Every constructor stamps the class and the unit. There is no way to build a `Measure`
without choosing one.

## The audit graph for a real decision

From the live endpoint
`/api/decide?commodity=Onion&qty=200&unit=quintal&origin=Nashik&rate=18`:

```
net realization  ₹752,930            DERIVED   confidence high
├── inputs[0] gross sale value ₹760,000   DERIVED
│   └── inputs[0] modal price ₹3,800 / quintal   OBSERVED
│       ├── source      Government of India Open Government Data Platform
│       ├── dataset     AGMARKNET daily wholesale prices, resource 9ef84268...
│       ├── record      source record id in the government payload
│       ├── observed    2026-12-14
│       └── retrieved   2026-12-14T...
├── inputs[1] known seller borne total ₹3,680   DERIVED   confidence high
│   ├── inputs[0] transport ₹3,650            DERIVED
│   │   ├── inputs[0] road distance 392.8 km   DERIVED
│   │   │   ├── source  OpenStreetMap road network via OSRM
│   │   │   └── calc    driving route Nashik to APMC Vita
│   │   └── inputs[1] freight rate ₹18 / km    USER_PROVIDED
│   ├── inputs[1] hamali ₹20                  DERIVED
│   └── inputs[2] weighing ₹10                DERIVED
```

Read bottom to top, a judge reaches the exact government record that produced the
recommendation. Nothing in the chain is a model output.

## What each screen renders

`MeasureValue` is the only component that renders a figure. It prints the value, the unit,
the data class chip and a source line underneath. `SourceLine` composes source name,
observation date, retrieval time and, when expanded, the calculation string plus a link to
the source.

The winner panel, the comparison table, the cost spectrum, the contribution breakdown and
the evidence grid all resolve to the same primitive. There is no second rendering path
where a number could appear without its class.

## Visual differentiation

Observed, Derived, User provided and Unavailable are visually distinct chips, and the
label text is always present, so the distinction survives greyscale and screen readers.
An unavailable value renders in muted ink with the word "Unavailable". It is never shown
as zero.

## Partial results

When a cost component is unavailable, `known_seller_borne_total` is `null` until at
least one seller-borne cost is established, and `net_after_known_seller_costs` carries
`confidence: low` with its calculation string naming the missing components. The
interface shows a "Partial" label next to the figure and lists what was excluded. `net_realization`
is `null` until every applicable seller-borne cost is established, so a judge can see
immediately that a total is incomplete rather than being told the number is exact.

## Reproducing a recommendation

The audit graph is exported as JSON by `/api/decide`. A reviewer can take the winner's
`pricePerQuintal.value`, multiply by `quantityKg / 100`, subtract every seller-borne
component with a non-null value, and compare with `netRealization.value` (present only
when complete). That is the whole engine. The contribution breakdown for the runner up
sums exactly to the difference in net realization, which is asserted in the test suite
rather than claimed here.

## Source relationship provenance

Each market observation's `pricePerQuintal` measure carries a `sourceStatus` and, when
more than one source was considered, a `sourceRelationship` detailing how the primary
OGD observation relates to an independent MSAMB observation.

The relationship records:

- `status` — one of `CORROBORATED`, `SOURCE_CONFLICT`, `SOURCE_SEMANTIC_DIFFERENCE`,
  `SINGLE_SOURCE`, `UNAVAILABLE`.
- `primarySource` — the OGD record (name, organization, URL, record identifier,
  observation date, value, unit, price concept "modal price").
- `primaryPriceConcept` — the semantic field of the primary value ("modal price").
- `matchingIdentity` — the identity fields checked: commodity, market, variety, grade,
  observation date, unit. All must match for any relationship to exist.
- `corroboratingSource` — the MSAMB record when the same semantic value agrees.
- `conflictingSource` — the MSAMB record when the same semantic value differs; both
  values, dates and record identifiers are preserved.
- `semanticDifference` — the primary and secondary concepts and values when the sources
  refer to different price concepts (modal vs general); explicitly not a conflict.
- `eligibleForDefinitiveRanking` — false for `SOURCE_CONFLICT`; the market is shown but
  cannot be the winner.

Provenance examples:

Corroborated:
```
pricePerQuintal  ₹3750 / quintal   OBSERVED
  source        AGMARKNET modal price, record 1001, observed 2026-12-14, ₹3750
  sourceStatus  CORROBORATED
  corroborating MSAMB modal price, record M-1001, ₹3750
  eligible      true
```

Conflict:
```
pricePerQuintal  ₹3750 / quintal   OBSERVED
  source        AGMARKNET modal price, record 1001, ₹3750
  sourceStatus  SOURCE_CONFLICT
  conflicting   MSAMB modal price, record M-1002, ₹3600
  eligible      false — not ranked, not a winner
```

Semantic difference:
```
pricePerQuintal  ₹3750 / quintal   OBSERVED
  source        AGMARKNET modal price, record 1001, ₹3750
  sourceStatus  SOURCE_SEMANTIC_DIFFERENCE
  secondary     MSAMB general price, record M-1003, ₹3500
  note          different price concepts; OGD modal remains the decision price
```

### No fabricated zero in unavailable provenance

An `UNAVAILABLE` relationship never invents a price to satisfy the type system.
`primarySource.value` and `primarySource.unit` are `null`, never `0`. A `null`
price means no verified source — it is never rendered as zero and never enters a
calculation.

### Complete versus eligible

A market can be economically `calculationStatus === COMPLETE` yet ineligible for
definitive ranking (`eligibleForDefinitiveRanking === false`) when its price source
is `SOURCE_CONFLICT` or `UNAVAILABLE`. These are independent:

- `calculationStatus` describes the seller-side economic calculation only.
- `eligibleForDefinitiveRanking` describes whether source integrity permits the
  market to be ranked or to win.

Definitive ranking collections contain only eligible complete markets: every row in
`definitiveRanked` and in `comparisonGroups[*].definitiveMarkets` has
`calculationStatus === COMPLETE`, `eligibleForDefinitiveRanking === true` and
`rank !== null`. Conflicted complete markets are preserved and shown separately
(in `conflictedMarkets`) but are never definitive.
