# Calculation specification

Every financial calculation in the product. Implemented in `src/lib/domain/engine.ts`.
If this document and the code disagree, the code is wrong.

Internal units: kilograms for quantity, quintals for price basis, rupees for money,
kilometres for distance, percent for rates.

`INR_PER_QUINTAL` is the unit of every government price in this source. It is never
converted to per kilogram for calculation, only for display of net per kilogram.

---

## 1. Quantity

```
quantity_quintal = quantity_kg / 100
```

- Inputs: `quantity_kg`, user provided, positive.
- Unit: kilograms to quintals.
- Missing: the decision page refuses to compute and asks for a quantity. A zero or
  negative quantity is rejected at the parameter parser.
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

## 3. Transport

```
transport = road_distance_km x freight_rate_per_km
```

- Inputs: `road_distance_km` (Derived, OSRM), `freight_rate_per_km` (User provided).
- Unit: rupees.
- Source requirement: distance must come from a road router over OpenStreetMap. A
  straight line distance is not accepted.
- Fallback ladder, in order:
  1. farmer supplied per kilometre rate, used here
  2. a verified provider quote, not integrated
  3. a published benchmark, not integrated
  4. a documented derived estimate, not integrated
  5. unavailable
- Missing: if no rate is entered, or no route exists, transport is `UNAVAILABLE`. It is
  never zero and never a default.
- Rounding: nearest rupee.

A lump sum freight quote is deliberately not supported. A single lump sum is specific to
one route, and applying it to every market would fabricate costs for the other routes.

---

## 4. Market fee

```
market_fee = gross x market_fee_percent / 100
```

- Inputs: `gross` (Derived), `market_fee_percent` (User provided).
- Unit: rupees.
- Source requirement: no verified per APMC schedule is integrated, so this is only ever a
  farmer supplied rate. It is labelled User provided.
- Missing: `UNAVAILABLE`.
- Rounding: nearest rupee.

---

## 5. Commission

```
commission = gross x commission_percent / 100
```

Identical rules to market fee.

---

## 6. Handling and loading

```
handling = handling_per_quintal x quantity_quintal
```

- Inputs: `handling_per_quintal` (User provided), `quantity_quintal`.
- Unit: rupees.
- Missing: `UNAVAILABLE`.
- Rounding: nearest rupee.

---

## 7. Storage

```
storage = storage_total
```

- Inputs: `storage_total` (User provided), a total for the lot.
- Unit: rupees.
- Source requirement: no verified facility or tariff is integrated, so this can only be a
  farmer supplied amount.
- Missing: `UNAVAILABLE`.

---

## 8. Total cost

```
total_cost = sum(component for component in components if component.value is not null)
```

- Inputs: every cost component.
- Unit: rupees.
- Rounding: nearest rupee.
- Missing: unavailable components are excluded from the sum and named. The resulting total
  is marked `confidence: low` and the interface labels it partial. The number of excluded
  components is reported next to it.
- Consequence: when transport is excluded the total understates the real cost, and the
  caveat says so in plain language.

---

## 9. Net realization

```
net = gross - total_cost
```

- Inputs: `gross`, `total_cost`.
- Unit: rupees.
- Rounding: nearest rupee.
- Missing: inherits the partial status of `total_cost`.
- Provenance: the measure records both input ids, so the graph resolves from net to gross
  and to every component.

---

## 10. Net per kilogram and per quintal

```
net_per_kg      = net / quantity_kg
net_per_quintal = net / quantity_quintal
```

- Unit: rupees per kilogram, rupees per quintal.
- Rounding: two decimals.
- Division by zero: prevented upstream, quantity must be positive.

---

## 11. Ranking

```
sort markets by net descending
  tie break: road distance ascending
  tie break: market name ascending
```

- Inputs: `net` for every eligible market.
- No weight, no multiplier, no adjustment, no override. Data freshness and completeness do
  not modify the order; they are surfaced as caveats instead.
- Deterministic: the same snapshot, routes and inputs produce the same order every time.
  Asserted in `tests/engine.test.ts`.
- Missing: a market is excluded from ranking only when a freight rate was entered and no
  route exists for it. It is then listed with the reason. A market missing a charge the
  farmer did not enter stays in the ranking and is marked partial.

---

## 12. Difference from the winner

```
difference = row.net - winner.net
```

- Unit: rupees.
- Zero for rank one. Negative for every other row.
- Rounding: nearest rupee.

---

## 13. Winner explanation

For the winner W and the runner up R:

```
price_contribution = (W.modal_price - R.modal_price) x quantity_quintal
cost_contribution[c] = R.component[c] - W.component[c]     for each cost component c
```

- Unit: rupees.
- Sign convention: positive means the factor favours the winner.
- Invariant: `sum of contributions == W.net - R.net`. Asserted in the test suite. This is
  what makes the explanation verifiable rather than narrative.
- Missing: a component unavailable on either side contributes zero and is reported as not
  comparable.

---

## 14. Cost spectrum

For each component and for total cost:

```
min, max = extremes across ranked markets where the value is not null
spread   = max - min
available_in_markets = count of markets with a non null value
```

- Unit: rupees.
- Missing: when no market has the component, `min`, `max` and `spread` are null and the
  component is listed under "not available in any compared market". It is never given a
  zero range.

---

## 15. Rounding policy, stated once

Money is rounded to the nearest rupee per value, not at the end of a chain, so the figures
a farmer reads add up on screen. Per kilogram and per quintal values carry two decimals.
Distances carry one decimal. Percentages carry two decimals.

---

## 16. Unit display rules

Every number is rendered with its unit by `formatMeasure`. There is no code path that
renders a bare number. Unavailable renders as the word "Unavailable", never as `0`, `-`
or a dash.
