# Judge demo

Two minutes, real data, no slides.

## Before you start

Open the deployed URL on a laptop. Keep a phone next to it to show the same flow on a
small screen.

## 1. The claim, in one line (10 seconds)

Read the home page headline: which market actually pays you more, after every cost.

Point at the freshness panel: latest verified observation is a specific date, the counts
are markets, districts, commodities and accepted records. Say plainly: this is the
government's published release, not a live feed, and the product says so.

## 2. Natural language in (20 seconds)

Type, exactly:

```
mere paas Nashik se 150 quintal pyaaz hai, Lasakhgaon aur Pune mein kaha bechna better
```

Press compare. The model returns parameters only. On the next screen the interpreted strip
shows commodity Onion, quantity 15000 kg, origin Nashik. Point out that the model did not
produce a price and did not pick a market.

If the model is slow or unavailable, use the structured form on the right of the home page.
Say why: the decision engine does not depend on the model.

## 3. The winner (20 seconds)

The green block is the recommendation. Read four figures out loud: net realization, gross
sale value, known seller borne cost, and net per quintal. Then the line underneath: beats
the second market by a specific amount on the same quantity and the same seller-borne cost
assumptions.

Add the freight rate if it is not already set. Use a round number such as 18 rupees per
kilometre and press recalculate. Note whether the winner changes. That is the point: the
winner is computed from costs, not chosen.

## 4. Show the honesty (20 seconds)

Scroll to "What this comparison does not cover". It states, from the actual run, that
transport was excluded because no rate was entered, or how many markets are partial, and
that the government resource exposes a single observation date so no trend is shown.

Open `/coverage`. It lists what the source does not provide: no history, no arrivals, no
fee schedule, no storage tariff, no buyer demand. None of those are faked anywhere.

## 5. Prove a number (25 seconds)

Scroll to "Source of every number" under the winner. Each figure has a chip: Observed,
Derived, User provided or Unavailable, and a source line under it.

Expand the modal price. It names the government organisation, the AGKARNET dataset, the
record identifier, the observation date and the retrieval timestamp, with a link.

Scroll to "Why this market wins". The table adds the price advantage and each cost
advantage between the winner and the runner up, and the total equals the difference in net
realization. Nothing in that table is narrative.

## 6. Reproduce it yourself (20 seconds)

In a terminal:

```
curl "https://<deployment>/api/decide?commodity=Onion&qty=200&unit=quintal&origin=Nashik&rate=18"
```

Point at the JSON: every ranked market, every component, the calculation string, the input
ids. Say that the entire recommendation is observable gross value minus the components that
could be established, sorted, and that a reviewer can do that arithmetic by hand.

## 7. Show source integrity (20 seconds)

On the decision page, look at the "Market comparison" table. Every row carries a source
status chip:

- "Single source" — only AGMARKNET reported this market (the state in this build).
- "Corroborated (2 sources)" — MSAMB independently reported the same modal price value.
- "Different price concepts" — AGMARKNET modal price vs MSAMB general price; shown
  transparently, not averaged, not treated as a conflict.
- "Source conflict — not ranked" — same semantic price, different values; both
  observations are preserved but the market cannot be the definitive winner.

A market can have complete seller-side cost data yet be ineligible for definitive
ranking when its price source conflicts. Its economic calculation stays "complete"
but it is excluded from the winner, the ranking and the "best market" language —
shown visibly, but not definitive.

Open `/sources` to see OGD as the primary price source and MSAMB listed as an independent
corroboration source that is not retrieved in this build. Emphasize: MSAMB never replaces
OGD, and `general price` is never treated as `modal price`.

## 8. Close (5 seconds)

Real data in. Transparent calculations. Complete market comparison. Source under every
important number.

## Questions you should expect

**Is this data live?**
No. It is the latest published government release, and every screen states the observation
date and the retrieval time. Calling it live would be a lie.

**Where do the market fees come from?**
They do not. No verified per APMC schedule is integrated, so they are blank and marked
unavailable until the farmer enters them. The product does not assume a Maharashtra rate.

**What if AGMARKNET and MSAMB disagree?**
Both observations are kept. If they report the same semantic price (modal) with different
values, the market is marked "Source conflict", both values are shown, and it cannot be the
definitive winner until the discrepancy is resolved. If they report different concepts
(AGMARKNET modal vs MSAMB general), it is shown as "Different price concepts" — not a
conflict, not averaged — and AGMARKNET modal remains the decision price.

**What if two markets have the same net?**
Ties break on shorter road distance, then market name. The rule is in the ranking basis
text on the decision page.

**Is the AI choosing the market?**
No. The model converts a sentence to parameters and is validated against the commodity and
district lists. The ranking module has no network access and no model access.

**Why is a market missing?**
Either it did not report a price for that commodity in this release, or a freight rate was
entered and no road route exists. Either way it is listed with the reason rather than
hidden.

**What would you add next?**
Price history, which the source does not currently expose, and verified per market charge
schedules. Both are absent today because inventing them would break the one rule the
product is built on.
