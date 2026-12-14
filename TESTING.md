# Testing

```
npm test
```

Vitest, one suite, 86 tests, all passing at the time of writing (51 engine tests in
`tests/engine.test.ts`, 20 source relationship tests in
`tests/sourceRelationship.test.ts` and 15 source conflict exclusion tests in
`tests/sourceConflict.test.ts`).

## Fixtures are real

`tests/engine.test.ts` imports `src/data/mandi-snapshot.json`, the snapshot built by the
ingestion pipeline from the government release. No price in the test file is invented.
Expected values are computed from the same records the application serves, so the tests
fail if the arithmetic drifts away from the data.

`tests/sourceRelationship.test.ts` uses synthetic fixtures **only inside the test file**
to exercise the source relationship logic (corroboration, conflict, semantic difference,
no-match, single source, unavailable). No synthetic value is placed in production data
(`src/data/`).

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
| Percentage charges | market fee and commission applied to gross (buyer borne, not deducted) |
| Net arithmetic | `net_realization = gross - known_seller_borne_total` when complete; partial markets show `net_after_known_seller_costs` and are not ranked |
| Ranking | strictly descending by `net_realization` over complete markets only, winner has rank 1; partial markets are not ranked |
| Determinism | two runs produce the identical order |
| Winner is not fixed | changing the freight rate changes the order |
| Difference from winner | zero at rank 1, negative everywhere else; absent cross-variety |
| Explanation integrity | seller-borne contributions sum exactly to the difference in net realization |
| Explanation coverage | a price contribution plus one per seller-borne cost component |
| Provenance graph | `net_realization` points at gross and `known_seller_borne_total`; total points at every seller-borne component |
| Source attribution | every price carries the government organisation, observation date, record identifier and URL |
| Route failure | a market with no route is partial when a rate is set, and its reason says so |
| Route failure without a rate | price comparison still includes the market |
| Empty data | an unknown commodity yields no winner, no ranking and no explanation, without throwing |
| Sparse data | a commodity with a single market yields a winner and no runner up |
| Cost spectrum | null range when a component is absent everywhere, real min, max and spread when present |
| Cross-variety | no variety selected yields `comparisonStatus: CROSS_VARIETY`, `winner: null`, empty `definitiveRanked`, variety groups visible |
| Buyer charges | market fee and commission are `BUYER` borne and never reduce farmer net |
| Source relationship | exact semantic match same value → `CORROBORATED`; same value different value → `SOURCE_CONFLICT`; modal vs general → `SOURCE_SEMANTIC_DIFFERENCE`; different variety/grade/date/market/unit → no match (`SINGLE_SOURCE`); no source → `UNAVAILABLE`; `CORROBORATED` remains eligible; `SOURCE_CONFLICT` excluded from winner but both observations preserved; `SOURCE_SEMANTIC_DIFFERENCE` does not become a conflict; OGD modal remains the decision price |
| Source conflict exclusion | `SOURCE_CONFLICT` absent from `definitiveRanked` and from `comparisonGroups[*].definitiveMarkets`; conflict-only group has `winner: null`; eligible market beats a conflicted higher-net market; two eligible plus one conflict yields exactly two definitive markets; conflicted market has `rank: null` and `differenceFromWinner` unavailable; conflicted market is never `runnerUp` and contributes nothing to the winner explanation; group winner chosen only from eligible complete markets; `calculationStatus` stays `COMPLETE` for conflicted markets |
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

Check the response by hand: gross equals price times 200 quintal; transport equals distance times 18; hamali and weighing apply per quintal; market fee and commission are buyer borne and not deducted; `net_realization` equals gross minus `known_seller_borne_total` only when complete; cross-variety (no `variety`) returns `winner: null` and empty `definitiveRanked`; every market exposes `sourceStatus` (`SINGLE_SOURCE` in this build since MSAMB is not retrieved) and `eligibleForDefinitiveRanking`; every row in `definitiveRanked` has `calculationStatus === "COMPLETE"`, `eligibleForDefinitiveRanking === true` and `rank !== null`.

To confirm no synthetic data:

```
findstr /S /I /C:"Math.random" src\*.ts src\*.tsx
findstr /S /I /C:"NEXT_PUBLIC_" src\*.ts src\*.tsx
```

Both must return nothing.
