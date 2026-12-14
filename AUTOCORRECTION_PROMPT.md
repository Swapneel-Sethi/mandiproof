# Autocorrection log

Every defect found during the build and audit loop, with the evidence, the root cause, the
fix and how it was verified. This file records what actually happened, not a plan.

---

## A1. Geocoder silently resolved markets to the wrong place

**Problem.** `APMC Pune` resolved to a petrol pump on SH221 in Baramati. `APMC Nagpur`
resolved to a market in Hinganghat, a different district. `Pune(Moshi)` resolved to a
school. `Kolhapur(Laxmipuri)` resolved to a municipal transport office.

**Evidence.** First geocoding run output:
`ok APMC Nagpur -> 20.5340,78.8328 [APMC Hinganghat, Nagpur Adilabad Road, Hinganghat, Wardha]`
and `ok APMC Pune -> 18.1468,74.5843 [APMC Petrol Pump, SH221, ... Baramati, Pune]`.

**Root cause.** Nominatim was queried with the raw AGMARKNET label `APMC <name>, Maharashtra,
India`. There is no verification that the returned place is the intended one, and the
first result is frequently a business named after the market rather than the town.

**Required fix.** Query `<locality>, <district>, Maharashtra, India` using the district that
the government record itself reports, then reject any hit whose `display_name` does not
contain that district. Fall back to the district centre with an explicit precision label
instead of accepting a wrong coordinate.

**Applied.** Rewrote `scripts/geocode.py` with `market_locality`, `classify_precision` and a
district containment check. 42 of 42 markets resolved, 39 at locality precision, 3 at
district precision.

**Validation.** `python scripts/geocode.py` then inspect `data/geo/geo.json`. Pune(Moshi) now
resolves to 18.6523,73.8442 which is Moshi, not the Pune city centroid at 18.5214,73.8545.

**Result.** Distances now start from the right place. A wrong coordinate would have
produced a wrong transport cost and could have flipped the recommendation.

---

## A2. Locality overrides never matched because of trailing whitespace

**Problem.** The override table that maps awkward market labels to a town had no effect.
`Pune(Moshi)` and `Pune(Pimpri)` both still resolved to the Pune district centroid.

**Evidence.** `data/geo/geo.json` stored keys as `'Pune(Moshi) '` with a trailing space,
while the override keys were written without it. `market in LOCALITY_OVERRIDE` was always
false.

**Root cause.** AGMARKNET market labels carry trailing whitespace, and the lookup happened
before trimming.

**Applied.** Trim the market name before the override lookup, and strip keys when building
the market and district maps. Also applied the same normalisation in `build_snapshot.py`.

**Validation.** `Pune(Moshi)` moved from 18.5214,73.8545 to 18.6523,73.8442, and
`Pune(Pimpri)` to 18.6279,73.8010.

**Result.** Two markets that sit about 20 km from the city centre are no longer measured
from it.

---

## A3. Precision label overstated how well a market was located

**Problem.** A hit was labelled `locality` whenever the district name appeared anywhere in
the returned address. That made a city level hit look like an exact market town hit.

**Evidence.** `Pune(Moshi)` came back as `Pune, Pune City Subdistrict, Pune, Maharashtra,
411001` and was labelled locality precision.

**Root cause.** The validation only checked the district, not the locality.

**Applied.** `classify_precision` returns `locality` only when the requested town appears in
the returned address, otherwise `district`, otherwise rejects the hit.

**Validation.** APMC Vai and Pune(Pimpri) are now correctly labelled district precision, and
the caveat on the decision page names the markets whose distance is approximate.

---

## A4. Production build failed on a nullable measure value

**Problem.** `next build` failed with `Type error: Type 'number | null' is not assignable to
type 'number'` at `src/lib/domain/engine.ts:423`.

**Root cause.** The rank difference measure used a conditional expression that could yield
`null`, but the `derived` constructor requires a number. The branch was also dead: the loop
only runs over the ranked pool, which is non empty whenever a winner exists.

**Applied.** Removed the conditional, used the non null winner reference, and dropped the
now impossible fallback calculation string.

**Validation.** `npm run build` completes, type check passes, `npm test` still 27 passing.

---

## A5. Next.js pinned to a version with a critical CVE

**Problem.** `npm install` warned that `next@15.5.4` has a security vulnerability.

**Evidence.** CVE-2025-66478, CVSS 10.0, remote code execution in the React Server
Components protocol, affects all Next 15.x App Router applications. A follow up advisory on
2025-12-11 added CVE-2025-55183 and CVE-2025-55184 with the complete denial of service fix
in CVE-2025-67779.

**Root cause.** The initial `package.json` pinned a version from memory rather than checking
the current advisory.

**Applied.** Upgraded to `next@15.5.9`, the version patched for both advisories in the 15.5
line, and bumped React to latest 19.x.

**Validation.** `npm install` no longer prints a deprecation warning, and the build reports
`Next.js 15.5.9`. Documented in `SECURITY.md` with the `npm ls next` check.

**Result.** The deployed application is not exposed to a known remote code execution defect.

---

## A6. Language layer took 9.6 seconds for a single extraction

**Problem.** A Hinglish sentence took 9618 ms to return parameters. Unusable in a two minute
demo.

**Evidence.** `/api/interpret` response recorded `"latencyMs":9618` with model
`glm-5.3-flash`. A direct comparison with `deepseek-v4-flash` on the same prompt and the
same sentence returned in 2508 ms, and 3121 ms with the full system prompt, both correctly
normalising `pyaaz` to the supported string `Onion`.

**Root cause.** The chosen model spends most of its tokens on reasoning for a task that is
pure extraction.

**Applied.** Default model changed to `deepseek-v4-flash`, still overridable with
`ADAPTION_MODEL`. The measurement is recorded in the source comment so the choice is
explainable.

**Validation.** Re-ran the extraction through the application and compared the normalised
commodity against the supported list.

---

## A7. Next inferred the wrong workspace root

**Problem.** Build warned that it detected multiple lockfiles and selected
`C:\Users\Swapneel\package-lock.json` as the root, which would produce an incomplete server
bundle when deployed.

**Root cause.** A stray lockfile exists in the user home directory. Next walks up looking for
a workspace root and found that one first.

**Applied.** Set `outputFileTracingRoot: __dirname` in `next.config.ts`.

**Validation.** The warning is gone from the build output.

---

## A8. `.env.example` had two variables merged onto one line

**Problem.** The generated template read `DATA_GOV_IN_API_KEY=...=9ef84268-...`, merging the
key name and the resource id, and the same for the Adaption block. Anyone copying it would
get a broken environment.

**Root cause.** A single line write that concatenated two assignments.

**Applied.** Rewrote `.env.example` with one variable per line, empty values, and a comment
stating that nothing may be prefixed with `NEXT_PUBLIC_`.

**Validation.** Read the file back and confirm five distinct assignments.

---

## A9. Ambiguous input handling: a lump sum freight quote

**Problem.** The engine accepted a `quotedFreightTotal` field. A lump sum is specific to one
route, so applying it to every market would fabricate transport costs for the other routes
while looking like a real farmer quote.

**Root cause.** Modelling a route specific value as a global input.

**Applied.** The field is retained in the type for a future per market quote, but it is not
read by the engine, and `CALCULATION_SPEC.md` states that a lump sum is deliberately not
supported.

**Validation.** `grep` confirms the engine does not read the field, and the specification
documents the omission rather than leaving it as a silent gap.

---

## Open items, stated rather than hidden

These are known and not fixed. They are limitations, not defects.

1. **One observation date.** The government resource exposes a single date per release, so
   there is no trend, no volatility and no sale window recommendation. A forecast would
   require history that does not exist here, so none is shown.
2. **No per market charge schedule.** Maharashtra fee and commission rates are published per
   APMC committee and vary by commodity. No verified machine readable schedule was
   integrated, so these are farmer inputs and stay unavailable otherwise.
3. **No storage facilities or buyers.** Not integrated, so not shown. No facility, tariff or
   buyer is invented.
4. **Public OSRM.** A free service with no availability guarantee. Behind a provider
   interface, and its failure is reported rather than approximated.
5. **No persistence.** Decisions are not saved. There is no database in this build, and the
   documentation says so rather than implying one.
6. **Three markets at district precision.** Their road distance is approximate, which the
   caveat on the decision page names explicitly.
