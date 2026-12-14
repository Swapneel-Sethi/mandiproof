# Calculation specification

Every financial calculation in the product. Implemented in `src/lib/domain/engine.ts`.
If this document and the code disagree, the code is wrong.

Internal units: kilograms for quantity, quintals for price basis, rupees for money,
kilometres for distance, percent for rates.

`INR_PER_QUINTAL` is the unit of every government price in this source. It is never
converted to per kilogram for calculation, only for display of net per kilogram.

---

## Payer discipline (core rule)

Every cost component carries a `payer`:

- `FARMER` — economically borne by the farmer; deducted from gross sale value to
  produce farmer net realization.
- `BUYER` — economically borne by the buyer/trader; shown for transaction
  transparency but NEVER deducted from farmer net realization.
- `CONDITIONAL` — responsibility depends on transaction type, market or rule;
  not deducted until resolved.
- `UNKNOWN` — responsibility not established; not deducted.

Under the Maharashtra APMC framework, market fee and commission/ADT are buyer borne.
They are never farmer deductions unless a verified source proves otherwise for a
specific scenario.

Availability states, distinct from each other:

- `KNOWN` — a verified or farmer-entered value exists.
- `MISSING` — no defensible value exists. Never rendered as `0`.
- `NOT_APPLICABLE` — the component does not apply to this scenario (e.g. storage
  for an immediate sale). Not the same as missing or zero.

---

## 1. Quantity

```
quantity_quintal = quantity_kg / 100
```

- Inputs: `quantity_kg` (User provided), positive; `unit` (kg/quintal/tonne,
  normalized case-insensitively, whitespace trimmed, missing defaults to kg).
- Unit: kilograms to quintals.
- Missing: the page refuses to compute and asks for a quantity. Zero or negative is
  rejected at the parameter parser.
- Rounding: none. Kept at full precision, displayed to two decimals.

---

## 2. Gross sale value

```
gross = modal_price_per_quintal x quantity_quintal
```

- Inputs: `modal_price` (Observed, integer rupees per quintal), `quantity_quintal`
  (User provided).
- Unit: rupees.
- Source requirement: `modal_price` must come from a government observation. No other
  price input is accepted.
- Rounding: nearest rupee, applied once at the end.
- Missing: impossible. If the observation is absent the market is not a candidate.

---

## 3. Seller-borne costs

These are deducted from gross. Each is `FARMER` borne.

### Transport

```
transport = road_distance_km x freight_rate_per_km
```

- Inputs: `road_distance_km` (Derived, OSRM driving), `freight_rate_per_km`
  (User provided), or `quoted_freight_total` (User provided lump sum).
- Unit: rupees.
- Source requirement: distance from a road router over OpenStreetMap. A straight line
  distance is not accepted.
- Precedence: a farmer-supplied quoted total is used directly for that market only and
  outranks the per-km rate; otherwise per-km rate × distance.
- Missing: if no rate/quote is entered, or no route exists, transport is `UNAVAILABLE`.
  It is never zero and never a default.
- Rounding: nearest rupee.
- A lump sum freight quote applies to that exact route only; it is never propagated
  to other markets.

### Hamali / handling / loading

```
hamali = hamali_per_quintal x quantity_quintal
```

- Inputs: `hamali_per_quintal` (User provided), `quantity_quintal`.
- Unit: rupees.
- Maharashtra APMC practice: hamali/handling/loading is farmer borne.
- Missing: `UNAVAILABLE`. Never zero.
- Rounding: nearest rupee.

### Weighing / measurement

```
weighing = weighing_per_quintal x quantity_quintal
```

- Inputs: `weighing_per_quintal` (User provided), `quantity_quintal`.
- Unit: rupees.
- Maharashtra APMC practice: weighing/measurement is farmer borne.
- Missing: `UNAVAILABLE`. Never zero.
- Rounding: nearest rupee.

### Storage

Storage is scenario dependent. It applies only when the farmer elects to store.

```
storage = storage_total   (only when storage elected)
```

- Inputs: `storage_total` (User provided), `storage_days`.
- Unit: rupees.
- Immediate sale (no storage elected): `NOT_APPLICABLE`, not `UNAVAILABLE`, not `0`.
  Not deducted.
- Storage elected: farmer-supplied total, `FARMER` borne, deducted.
- Missing: no verified facility/tariff is integrated, so without farmer input there is
  no value.

`known_seller_borne_total = sum of every established seller-borne cost`

- If no seller-borne cost is established at all, this is `null`, never `0`.
- Rounding: nearest rupee.

`net_after_known_seller_costs = gross - known_seller_borne_total`

- Provisional. Labelled "net after known seller costs", never "net realization" unless
  `calculationStatus === COMPLETE`.

---

## 4. Buyer-borne charges (shown, never deducted)

### Market fee

```
market_fee = gross x market_fee_percent / 100
```

- Inputs: `gross` (Derived), `market_fee_percent` (User provided or policy limit).
- Payer: `BUYER` under the Maharashtra APMC framework.
- Never deducted from farmer net realization.
- A statutory maximum is labelled `POLICY LIMIT`, not `OBSERVED` actual cost.
- Missing: `UNAVAILABLE`.

### Commission / ADT

```
commission = gross x commission_percent / 100
```

- Inputs: `gross` (Derived), `commission_percent` (User provided or policy limit).
- Payer: `BUYER`. Cannot be collected from the farmer under Maharashtra APMC rules.
- Never deducted from farmer net realization.
- A statutory maximum is labelled `POLICY LIMIT`, not `OBSERVED` actual cost.
- Missing: `UNAVAILABLE`.

---

## 5. Farmer net realization (complete only)

```
net_realization = gross - known_seller_borne_total
```

- Exists only when `calculationStatus === COMPLETE`, i.e. every applicable seller-borne
  cost is established.
- `calculationStatus`:
  - `COMPLETE` — gross established and every applicable seller-borne cost established.
  - `PARTIAL` — gross established but at least one applicable seller-borne cost missing.
    Net realization is `null`; `net_after_known_seller_costs` is shown instead.
  - `INSUFFICIENT_DATA` — no gross (no observation).
- Rounding: nearest rupee.

---

## 6. Net per kilogram and per quintal

```
net_per_kg      = net_realization / quantity_kg
net_per_quintal = net_realization / quantity_quintal
```

- Unit: rupees per kilogram, rupees per quintal.
- Rounding: two decimals.
- Only defined when `net_realization` is not null; otherwise `UNAVAILABLE`.

---

## 7. Variety comparability

Prices for different varieties of the same commodity are not interchangeable
(e.g. Red onion vs Local onion are quality differences, not market advantage).

- If the farmer supplies a variety: compare only matching observations.
- If no variety is supplied and eligible observations span multiple varieties:
  `comparisonStatus = CROSS_VARIETY`. No definitive winner is declared.
  Markets are grouped by commodity|variety|grade in `comparisonGroups`;
  each group may independently produce a definitive winner if all its markets
  are complete.
- If one variety: normal single-variety ranking.

Each market carries a `comparisonGroupKey` of the form
`commodity|variety|grade`. Markets in different groups are different quality
identities and must never be ranked against each other.

If one variety but multiple grades exist:
`comparisonStatus = CROSS_GRADE`. No definitive winner is declared across grades.
Markets are grouped by commodity|variety|grade in `comparisonGroups`.
---

## 8. Ranking

```
rank by net_realization descending (COMPLETE markets only)
  tie break: road distance ascending
  tie break: market name ascending
```

- Inputs: `net_realization` for every complete, comparable market.
- No weight, no multiplier, no adjustment, no override.
- Deterministic: same snapshot, routes, inputs → same order.
- Partial markets (`calculationStatus !== COMPLETE`) are NOT ranked and NOT winners.
- They are provisionally ordered by `net_after_known_seller_costs` for direction only
  and carry no rank or winner status.
- `definitiveRanked` = complete markets in rank order.
- `partialRanked` = partial markets, no rank.
- When `comparisonStatus === CROSS_VARIETY`: `definitiveRanked = []`, `winner = null`.
  A judge consuming the API must not mistake a global sort for a winner.

---

## 9. Difference from the winner

```
difference = row.net_realization - winner.net_realization
```

- Only computed between complete, comparable markets with a declared winner.
- Zero for rank one. Negative for every other row.
- Rounding: nearest rupee.
- Cross-variety: no difference-from-winner at the top level.

---

## 10. Winner explanation

For winner W and runner-up R (both complete, same variety):

```
price_contribution = (W.modal_price - R.modal_price) x quantity_quintal
cost_contribution[c] = R.seller_borne[c] - W.seller_borne[c]
```

- Summed over seller-borne components only (transport, hamali, weighing, storage).
- Buyer-borne charges contribute nothing and are not listed as cost factors.
- Unit: rupees.
- Sign convention: positive means the factor favours the winner.
- Invariant: `sum of contributions == W.net_realization - R.net_realization`.
- Missing component on either side: contribution `0`, labelled "not comparable".
- Cross-variety or incomplete: no winner explanation. "Definitive net advantage cannot
  be established." Observed gross price advantage may be shown separately and is never
  confused with net advantage.

---

## 11. Cost spectrum

For each seller-borne component (transport, hamali, weighing, storage):

```
min, max = extremes across markets where the value is not null
spread = max - min
available_in_markets = count of markets with a non null value
```

- Unit: rupees.
- Buyer-borne components are excluded — they are not farmer costs.
- Missing: when no market has the component, `min`/`max`/`spread` are null and the
  component is listed "not available in any compared market". Never a zero range.

---

## 12. Rounding policy

Money is rounded to the nearest rupee per value, not at the end of a chain, so the
figures a farmer reads add up on screen. Per kilogram and per quintal values carry two
decimals. Distances carry one decimal. Percentages carry two decimals.

---

## 13. Unit display rules

Every number is rendered with its unit by `formatMeasure`. There is no code path that
renders a bare number. `UNAVAILABLE` renders as "Unavailable", never as `0`, `-` or a
dash. `NOT_APPLICABLE` renders as "Not applicable".

---

## 14. Column labels

- Complete market: "Total seller borne cost", "Farmer net realization".
- Partial market: "Known seller costs", "Net after known seller costs".
- Never "Total cost: ₹X" when unknown seller costs remain.

## 16. Source relationship and corroboration

The primary price source is the Government of India OGD / AGMARKNET resource
(`9ef84268-d588-465a-a308-a864a43d0070`). MSAMB (Maharashtra State Agricultural
Marketing Board) is an independent corroboration source only. It is **not** retrieved
in this build, so every observation is `SINGLE_SOURCE` until MSAMB ingestion is
verified against a live endpoint.

Each market observation carries a `sourceStatus`:

| State | Meaning | Eligible for definitive winner |
| --- | --- | --- |
| `SINGLE_SOURCE` | Only OGD is available for this market. | Yes |
| `CORROBORATED` | MSAMB reports the same semantic price value as OGD. | Yes |
| `SOURCE_CONFLICT` | Same semantic price, different values; both preserved. | No |
| `SOURCE_SEMANTIC_DIFFERENCE` | Different price concepts (OGD modal vs MSAMB general); not a conflict. | Yes |
| `UNAVAILABLE` | No source could be read. | No |

Matching requires all identity fields to agree: commodity, market, variety, grade,
observation date and unit. Matching on commodity, market and date alone is never
enough.

AGMARKNET "modal price" and MSAMB "general price" are different price concepts and
are never collapsed into a generic "price". A modal-vs-general difference is
`SOURCE_SEMANTIC_DIFFERENCE`, not `SOURCE_CONFLICT`, and the OGD modal observation
remains the decision price.

A `SOURCE_CONFLICT` market is preserved in the comparison result with both source
observations visible, but it cannot be the definitive winner and is not ranked. No
source is silently preferred (not OGD, not MSAMB, not higher, not lower).

OGD remains the primary decision source unless a separate deterministic policy is
explicitly established and justified.

## 17. Complete calculation versus definitive ranking eligibility

A market's `calculationStatus` (economic completeness) and its eligibility for
definitive ranking (source integrity) are independent concepts:

| Concept | Meaning |
| --- | --- |
| `calculationStatus === COMPLETE` | The seller-side economic calculation is complete: gross and every applicable seller-borne cost are established. |
| `eligibleForDefinitiveRanking === true` | The calculation is complete AND source integrity permits definitive ranking (not a source conflict, not unavailable). |

A market can therefore be:

- `COMPLETE` + eligible → ranked, can be winner or runner up.
- `COMPLETE` + `SOURCE_CONFLICT` → not eligible; preserved and shown, but never ranked, never the winner, never a runner up.
- `PARTIAL` → not ranked; calculation incomplete.

`calculationStatus` is never corrupted to encode source trust. A conflicted market with
complete seller costs remains `calculationStatus === COMPLETE`; its ineligibility is
carried separately by `eligibleForDefinitiveRanking`.

Definitive ranking collections contain **only eligible complete markets**:

- `definitiveRanked` — every row has `calculationStatus === COMPLETE`,
  `eligibleForDefinitiveRanking === true` and `rank !== null`.
- `comparisonGroups[*].definitiveMarkets` — same invariant, scoped to the group.
- `group.winner` — the highest eligible definitive market in the group, or `null`
  when no eligible market exists.

A separate `conflictedMarkets` collection holds complete-but-conflicted markets so
they remain visible (observed price and provisional economics shown) without being
definitive.

A `SOURCE_CONFLICT` market is never silently resolved: not OGD, not MSAMB, not
higher, not lower. Both observations are preserved and the discrepancy is shown.
