# No synthetic data policy

This policy is not advisory. It is the constraint the whole product is built around.

## The rule

**Unavailable is always preferable to fabricated.**

If a real value cannot be obtained from a source named in `DATA_SOURCE_REGISTRY.md`, it
is displayed as unavailable and the reason is named. It is never replaced by a plausible
number, a placeholder, a default, a range midpoint, an average or a model output.

## Forbidden in this repository

- Fake farmers or farmer profiles
- Fake mandi prices
- Fake mandi arrivals
- Fake market records or markets that do not appear in a government release
- Fake buyers or manufactured buyer demand
- Fake transactions, bids or payment records
- Fabricated historical observations
- Synthetic training data or synthetic demonstration data
- Randomly generated example rows
- Hardcoded sample values presented as live values
- Placeholder values presented as real values
- Model generated numbers presented as factual data
- A straight line distance presented as a driving distance
- A forecast presented as an observation

## Permitted

**Observed values.** Reported by an authoritative source and displayed unchanged, with
the source, dataset, record identifier, observation date and retrieval time attached.

**Derived values.** Computed only from observed values and values the farmer entered.
The calculation string is stored with the value and shown in the interface.

**User provided values.** Typed by the farmer. Labelled as such, never merged into an
observed figure.

**Estimates.** Permitted only when a real published benchmark exists, with its source,
date, unit and method shown, and labelled Estimated. This build contains no benchmark,
so nothing is labelled Estimated. Transport is not benchmarked and stays unavailable
until the farmer supplies a rate.

## How this is enforced in code

1. `Measure` in `src/lib/domain/types.ts` pairs every value with a `Provenance`. There is
   no code path that renders a bare number.
2. `src/lib/domain/measures.ts` exposes exactly four constructors, `observed`,
   `derived`, `userProvided` and `unavailable`. Each stamps the data class.
3. `Measure.value` is `number | null`. Null means unavailable and the formatter returns
   the string "Unavailable". It never coerces to zero.
4. The engine never reads from the network and never calls a model. Its inputs are the
   snapshot, the route table and farmer inputs.
5. `scripts/build_snapshot.py` rejects invalid records with a reason and records them. It
   does not repair them silently.
6. `scripts/geocode.py` rejects a geocoding hit whose address does not contain the
   district the government record reports, and falls back to the district centre with an
   explicit precision label rather than accepting a wrong place.
7. The routing provider returns null on failure. It has no fallback distance.

## How a reviewer can check it

- `grep -r "Math.random" src/` returns nothing.
- `grep -r "NEXT_PUBLIC_" src/` returns nothing.
- The comparison table shows "Unavailable" for transport when no freight rate is
  entered, and the caveat explains the consequence.
- `/api/decide` returns the full provenance of every value in the response.
- `/coverage` lists exactly what the source does not provide.

## If a future contributor needs data that is not present

Add the source to `DATA_SOURCE_REGISTRY.md` first, then ingest it, then display it with
its provenance. Do not add a default value to make the interface look complete.
