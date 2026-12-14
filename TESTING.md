# Testing

```
npm test
```

Vitest, one suite, 27 tests, all passing at the time of writing.

## Fixtures are real

`tests/engine.test.ts` imports `src/data/mandi-snapshot.json`, the snapshot built by the
ingestion pipeline from the government release. No price in the test file is invented.
Expected values are computed from the same records the application serves, so the tests
fail if the arithmetic drifts away from the data.

Where a route table is needed, distances are derived from the real OpenStreetMap
coordinates in the snapshot at a declared separation, and the test asserts the arithmetic
the engine performs on them. The one place a literal number appears is the freight rate,
which is a user input by definition, and the 18 rupees per kilometre used in the walkthrough
is stated in the test as the input it is.

## What is covered

| Area | Test |
| --- | --- |
| Snapshot integrity | every observation is Maharashtra, has a parsed ISO observation date, a positive modal price and `min <= max` |
| Referential integrity | every observation resolves to a market with finite coordinates |
| Unit conversion | kilograms to quintals, rupee rounding at the .5 boundary |
| Candidate selection | commodity filter, empty result for an unknown commodity, variety filter |
| Transport never assumed | transport is `UNAVAILABLE` with no rate, and renders as "Unavailable" rather than zero |
| Unavailable is not zero | no component with a null value formats as a rupee figure |
| Transport arithmetic | `distance x rate`, classed Derived |
| Gross arithmetic | `observed modal price x quantity in quintals`, classed Derived |
| Percentage charges | market fee and commission applied to gross |
| Net arithmetic | total cost equals the sum of components, net equals gross minus total, per kg and per quintal match |
| Ranking | strictly descending by net, winner has rank 1 |
| Determinism | two runs produce the identical order |
| Winner is not fixed | changing the freight rate changes the order |
| Difference from winner | zero at rank 1, negative everywhere else |
| Explanation integrity | the contributions sum exactly to the difference in net realization |
| Explanation coverage | a price contribution plus one per cost component |
| Provenance graph | net points at gross and total cost, total cost points at every component |
| Source attribution | every price carries the government organisation, observation date, record identifier and URL |
| Route failure | a market with no route is excluded when a rate is set, and its reason says so |
| Route failure without a rate | price comparison still includes the market |
| Empty data | an unknown commodity yields no winner, no ranking and no explanation, without throwing |
| Sparse data | a commodity with a single market yields a winner and no runner up |
| Cost spectrum | null range when a component is absent everywhere, real min, max and spread when present |
| AI degradation | with no Adaption key the interpreter returns a clean failure rather than throwing |

## What is deliberately not covered

- Live network calls to the government API, OSRM and Adaption are not part of the unit
  suite, because a test that fails when a third party is down does not describe this
  codebase. They are exercised manually in the audit log in `AUTOCORRECTION_PROMPT.md`.
- Visual regression. The responsive behaviour was checked by inspecting the rendered
  markup and the class contract, not by screenshot diffing.
- The ingestion scripts are Python and are validated by their own output: accepted and
  rejected counts are written into the snapshot and surfaced on `/coverage` and
  `/sources`, so a silent failure would be visible as a wrong count.

## Manual verification steps

```
npm run build
npm start
curl "http://localhost:3000/api/decide?commodity=Onion&qty=200&unit=quintal&origin=Nashik&rate=18"
```

Check the response by hand: gross equals price times 200, transport equals distance times
18, net equals gross minus total cost, and the contributions sum to the gap between the
winner and the runner up.

To confirm no synthetic data:

```
findstr /S /I /C:"Math.random" src\*.ts src\*.tsx
findstr /S /I /C:"NEXT_PUBLIC_" src\*.ts src\*.tsx
```

Both must return nothing.
