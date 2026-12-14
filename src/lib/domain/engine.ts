/**
 * The deterministic decision engine.
 *
 * This module is the economic authority of the product. No language model output
 * reaches it: the only inputs are government observations, OpenStreetMap routes and
 * values the farmer typed. Everything it emits is either derived from those inputs
 * or explicitly marked unavailable.
 */

import {
  derived,
  formatDate,
  kgToQuintal,
  observed,
  roundRupees,
  roundTo,
  unavailable,
  userProvided,
} from "./measures";
import type {
  Contribution,
  CostComponent,
  CostComponentKey,
  CostSpectrumEntry,
  Decision,
  FarmerInputs,
  MarketComparison,
  MarketObservation,
  Measure,
  RouteTable,
  Snapshot,
} from "./types";

export const COST_LABELS: Record<CostComponentKey, string> = {
  transport: "Transport",
  marketFee: "Market fee",
  commission: "Commission",
  handling: "Handling and loading",
  storage: "Storage",
};

export const COST_ORDER: CostComponentKey[] = [
  "transport",
  "marketFee",
  "commission",
  "handling",
  "storage",
];

function normalise(value: string): string {
  return value.trim().toLowerCase();
}

/**
 * Candidate observations for a commodity. One row per market and variety, because
 * the same market can report two varieties at genuinely different prices and
 * collapsing them would hide a real difference from the farmer.
 */
export function selectCandidates(
  snapshot: Snapshot,
  commodity: string,
  variety: string | null,
): MarketObservation[] {
  const target = normalise(commodity);
  return snapshot.observations.filter((obs) => {
    if (normalise(obs.commodity) !== target) return false;
    if (variety && normalise(obs.variety) !== normalise(variety)) return false;
    return true;
  });
}

export function varietiesFor(snapshot: Snapshot, commodity: string): string[] {
  const target = normalise(commodity);
  const seen = new Set<string>();
  for (const obs of snapshot.observations) {
    if (normalise(obs.commodity) === target && obs.variety) seen.add(obs.variety);
  }
  return [...seen].sort();
}

function priceMeasure(obs: MarketObservation, snapshot: Snapshot): Measure {
  return observed({
    label: "Modal price",
    value: obs.modalPrice,
    unit: "INR_PER_QUINTAL",
    sourceName: snapshot.source.organization,
    sourceOrganization: snapshot.source.organization,
    sourceUrl: snapshot.source.url,
    dataset: `${snapshot.source.dataset} (resource ${snapshot.source.resource_id})`,
    recordIdentifier: obs.sourceRecord,
    observationDate: obs.observationDate,
    retrievedAt: snapshot.retrieval.retrievedAt,
    originalValue: `min ${obs.minPrice}, max ${obs.maxPrice}, modal ${obs.modalPrice} INR per quintal`,
    notes: `${obs.market}, ${obs.district}. Variety ${obs.variety || "not stated"}, grade ${obs.grade || "not stated"}.`,
    id: `price:${obs.id}`,
  });
}

function distanceMeasure(
  obs: MarketObservation,
  routes: RouteTable,
  originLabel: string,
): Measure {
  const route = routes[obs.market];
  if (!route || route.distanceKm === null) {
    return unavailable(
      "Road distance",
      "KM",
      `No road route could be computed from ${originLabel} to ${obs.market.trim()}. Transport cost stays unavailable rather than being approximated.`,
      `distance:${obs.id}`,
    );
  }
  return derived({
    label: "Road distance",
    value: roundTo(route.distanceKm, 1),
    unit: "KM",
    calculation: `Driving route from ${originLabel} to ${obs.market.trim()} computed on the OpenStreetMap road network`,
    sourceName: "OpenStreetMap road network via OSRM",
    sourceOrganization: "OpenStreetMap contributors, routing by OSRM",
    sourceUrl: "https://project-osrm.org/",
    inputs: [`origin:${originLabel}`, `market:${obs.market}`],
    confidence: "high",
    notes: `Market coordinates: ${route.provenance.notes ?? ""}`,
    id: `distance:${obs.id}`,
  });
}

interface BuildArgs {
  obs: MarketObservation;
  snapshot: Snapshot;
  inputs: FarmerInputs;
  routes: RouteTable;
  quantityQuintal: number;
  gross: Measure;
  distance: Measure;
}

function buildComponents({
  obs,
  inputs,
  routes,
  quantityQuintal,
  gross,
  distance,
}: BuildArgs): CostComponent[] {
  const components: CostComponent[] = [];

  let transport: Measure;
  if (inputs.freightRatePerKm === null) {
    transport = unavailable(
      "Transport",
      "INR",
      "No freight rate entered. A rate is never assumed, because transport is usually the largest cost that changes the winning market.",
      `transport:${obs.id}`,
    );
  } else if (distance.value === null) {
    transport = unavailable(
      "Transport",
      "INR",
      "Freight rate entered, but no road distance is available for this market.",
      `transport:${obs.id}`,
    );
  } else {
    const rate = userProvided({
      label: "Freight rate",
      value: inputs.freightRatePerKm,
      unit: "INR_PER_KM",
      notes: "Rate entered by the farmer for this calculation.",
      id: `rate:${obs.id}`,
    });
    transport = derived({
      label: "Transport",
      value: roundRupees(distance.value * rate.value!),
      unit: "INR",
      calculation: `${roundTo(distance.value, 1)} km x ₹${inputs.freightRatePerKm} per km`,
      inputs: [distance.id, rate.id],
      sourceName: "OpenStreetMap route x farmer freight rate",
      sourceOrganization: "OSRM routing over OpenStreetMap, rate from farmer input",
      notes: `Route to ${obs.market.trim()}.`,
      id: `transport:${obs.id}`,
    });
  }
  components.push({ key: "transport", label: COST_LABELS.transport, measure: transport });

  components.push({
    key: "marketFee",
    label: COST_LABELS.marketFee,
    measure:
      inputs.marketFeePercent === null
        ? unavailable(
            COST_LABELS.marketFee,
            "INR",
            "No verified per market fee schedule is integrated for this APMC, so nothing is assumed.",
            `marketFee:${obs.id}`,
          )
        : derived({
            label: COST_LABELS.marketFee,
            value: roundRupees((gross.value! * inputs.marketFeePercent) / 100),
            unit: "INR",
            calculation: `${inputs.marketFeePercent}% of gross sale value`,
            inputs: [gross.id],
            notes: "Percentage entered by the farmer, applied to the observed gross value.",
            id: `marketFee:${obs.id}`,
          }),
  });

  components.push({
    key: "commission",
    label: COST_LABELS.commission,
    measure:
      inputs.commissionPercent === null
        ? unavailable(
            COST_LABELS.commission,
            "INR",
            "Commission rates vary by market and commodity, and no verified schedule is integrated, so nothing is assumed.",
            `commission:${obs.id}`,
          )
        : derived({
            label: COST_LABELS.commission,
            value: roundRupees((gross.value! * inputs.commissionPercent) / 100),
            unit: "INR",
            calculation: `${inputs.commissionPercent}% of gross sale value`,
            inputs: [gross.id],
            notes: "Percentage entered by the farmer.",
            id: `commission:${obs.id}`,
          }),
  });

  components.push({
    key: "handling",
    label: COST_LABELS.handling,
    measure:
      inputs.handlingPerQuintal === null
        ? unavailable(
            COST_LABELS.handling,
            "INR",
            "No verified handling tariff is integrated, so nothing is assumed.",
            `handling:${obs.id}`,
          )
        : derived({
            label: COST_LABELS.handling,
            value: roundRupees(inputs.handlingPerQuintal * quantityQuintal),
            unit: "INR",
            calculation: `₹${inputs.handlingPerQuintal} per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
            notes: "Rate entered by the farmer.",
            id: `handling:${obs.id}`,
          }),
  });

  components.push({
    key: "storage",
    label: COST_LABELS.storage,
    measure:
      inputs.storageTotal === null
        ? unavailable(
            COST_LABELS.storage,
            "INR",
            "No verified storage tariff is integrated for this market, so nothing is assumed.",
            `storage:${obs.id}`,
          )
        : userProvided({
            label: COST_LABELS.storage,
            value: inputs.storageTotal,
            unit: "INR",
            notes: "Total storage cost entered by the farmer.",
            id: `storage:${obs.id}`,
          }),
  });

  return components;
}

export function computeDecision(
  snapshot: Snapshot,
  inputs: FarmerInputs,
  routes: RouteTable,
): Decision {
  const quantityQuintal = kgToQuintal(inputs.quantityKg);
  const candidates = selectCandidates(snapshot, inputs.commodity, inputs.variety);
  const rankedPool: MarketComparison[] = [];
  const excluded: MarketComparison[] = [];

  for (const obs of candidates) {
    const location = snapshot.markets[obs.market];
    const price = priceMeasure(obs, snapshot);

    if (!location) {
      excluded.push(
        emptyComparison(obs, snapshot, inputs, routes, "Market coordinates are not resolved."),
      );
      continue;
    }

    const gross = derived({
      label: "Gross sale value",
      value: roundRupees(price.value! * quantityQuintal),
      unit: "INR",
      calculation: `${obs.modalPrice} INR per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
      inputs: [price.id],
      notes: "Observed modal price multiplied by the quantity the farmer entered.",
      id: `gross:${obs.id}`,
    });

    const distance = distanceMeasure(obs, routes, inputs.originLabel);
    const components = buildComponents({
      obs,
      snapshot,
      inputs,
      routes,
      quantityQuintal,
      gross,
      distance,
    });

    const missing = components.filter((c) => c.measure.value === null).map((c) => c.key);
    const knownTotal = components.reduce((sum, c) => sum + (c.measure.value ?? 0), 0);

    const totalCost = derived({
      label: "Total cost",
      value: roundRupees(knownTotal),
      unit: "INR",
      calculation:
        missing.length > 0
          ? `Sum of the ${components.length - missing.length} of ${components.length} cost components that could be established. Excluded: ${missing
              .map((k) => COST_LABELS[k])
              .join(", ")}.`
          : `Sum of all ${components.length} cost components.`,
      inputs: components.map((c) => c.measure.id),
      confidence: missing.length > 0 ? "low" : "high",
      notes:
        missing.length > 0
          ? "This total is partial. Components that could not be established are listed, not estimated."
          : undefined,
      id: `totalCost:${obs.id}`,
    });

    const netValue = gross.value! - totalCost.value!;
    const net = derived({
      label: "Net realization",
      value: roundRupees(netValue),
      unit: "INR",
      calculation: `Gross sale value ${roundRupees(gross.value!)} - total cost ${roundRupees(totalCost.value!)}`,
      inputs: [gross.id, totalCost.id],
      confidence: missing.length > 0 ? "low" : "high",
      notes:
        missing.length > 0
          ? `Partial: excludes ${missing.map((k) => COST_LABELS[k]).join(", ")}.`
          : undefined,
      id: `net:${obs.id}`,
    });

    const netPerKg = derived({
      label: "Net per kg",
      value: roundTo(netValue / inputs.quantityKg, 2),
      unit: "INR_PER_KG",
      calculation: `${roundRupees(netValue)} / ${inputs.quantityKg} kg`,
      inputs: [net.id],
      confidence: missing.length > 0 ? "low" : "high",
      id: `netPerKg:${obs.id}`,
    });

    const netPerQuintal = derived({
      label: "Net per quintal",
      value: roundTo(netValue / quantityQuintal, 2),
      unit: "INR_PER_QUINTAL",
      calculation: `${roundRupees(netValue)} / ${roundTo(quantityQuintal, 2)} quintal`,
      inputs: [net.id],
      confidence: missing.length > 0 ? "low" : "high",
      id: `netPerQuintal:${obs.id}`,
    });

    const transportMissing = inputs.freightRatePerKm !== null && distance.value === null;
    const eligible = !transportMissing;
    const eligibilityReason = transportMissing
      ? "A freight rate was entered but no road route to this market could be computed, so net realization cannot be compared."
      : undefined;

    const comparison: MarketComparison = {
      market: obs.market.trim(),
      district: obs.district,
      observation: obs,
      location,
      distance,
      pricePerQuintal: price,
      quantityQuintal,
      gross,
      components,
      totalCost,
      net,
      netPerKg,
      netPerQuintal,
      incomplete: missing.length > 0,
      missingComponents: missing,
      eligible,
      eligibilityReason,
      varietyComparable: inputs.variety === null || normalise(obs.variety) === normalise(inputs.variety),
      rank: null,
      differenceFromWinner: unavailable("Difference from winner", "INR", "Ranking not yet applied."),
    };

    if (eligible) rankedPool.push(comparison);
    else excluded.push(comparison);
  }

  // Ranking is purely by computed net realization. Ties break on shorter distance,
  // then market name, so the order is reproducible from the data alone.
  rankedPool.sort((a, b) => {
    const netDiff = (b.net.value ?? 0) - (a.net.value ?? 0);
    if (netDiff !== 0) return netDiff;
    const aDist = a.distance.value ?? Number.POSITIVE_INFINITY;
    const bDist = b.distance.value ?? Number.POSITIVE_INFINITY;
    if (aDist !== bDist) return aDist - bDist;
    return a.market.localeCompare(b.market);
  });

  const winner = rankedPool[0] ?? null;
  const runnerUp = rankedPool[1] ?? null;

  rankedPool.forEach((row, index) => {
    row.rank = index + 1;
    row.differenceFromWinner = derived({
      label: "Difference from winner",
      value: roundRupees((row.net.value ?? 0) - (winner!.net.value ?? 0)),
      unit: "INR",
      calculation: `${row.market} net ${roundRupees(row.net.value ?? 0)} - ${winner!.market} net ${roundRupees(
        winner!.net.value ?? 0,
      )}`,
      inputs: [row.net.id, winner!.net.id],
      id: `difference:${row.observation.id}`,
    });
  });

  const contributions = winner && runnerUp ? buildContributions(winner, runnerUp) : [];
  const costSpectrum = buildCostSpectrum(rankedPool);
  const grossSpread = buildGrossSpread(rankedPool);

  return {
    inputs,
    winner,
    runnerUp,
    ranked: rankedPool,
    excluded,
    contributions,
    costSpectrum,
    grossSpread,
    rankingBasis:
      "Markets are ordered by net realization, which is observed gross sale value minus every cost component that could be established. Ties break on the shorter road distance, then on market name. No weight is applied and no result is overridden.",
    caveats: buildCaveats(snapshot, inputs, rankedPool, excluded),
    snapshot: {
      observationDates: snapshot.observationDates,
      retrievedAt: snapshot.retrieval.retrievedAt,
      generatedAt: snapshot.generatedAt,
      sourceName: snapshot.source.name,
      sourceOrganization: snapshot.source.organization,
      sourceUrl: snapshot.source.url,
    },
  };
}

function emptyComparison(
  obs: MarketObservation,
  snapshot: Snapshot,
  inputs: FarmerInputs,
  routes: RouteTable,
  reason: string,
): MarketComparison {
  const quantityQuintal = kgToQuintal(inputs.quantityKg);
  const price = priceMeasure(obs, snapshot);
  const gross = derived({
    label: "Gross sale value",
    value: roundRupees(price.value! * quantityQuintal),
    unit: "INR",
    calculation: `${obs.modalPrice} INR per quintal x ${roundTo(quantityQuintal, 2)} quintal`,
    inputs: [price.id],
    id: `gross:${obs.id}`,
  });
  const distance = distanceMeasure(obs, routes, inputs.originLabel);
  const totalCost = unavailable("Total cost", "INR", reason, `totalCost:${obs.id}`);
  const net = unavailable("Net realization", "INR", reason, `net:${obs.id}`);

  return {
    market: obs.market.trim(),
    district: obs.district,
    observation: obs,
    location: {
      name: obs.market,
      district: obs.district,
      latitude: Number.NaN,
      longitude: Number.NaN,
      locationPrecision: "district",
      geocodeSource: "Not resolved",
    },
    distance,
    pricePerQuintal: price,
    quantityQuintal,
    gross,
    components: [],
    totalCost,
    net,
    netPerKg: unavailable("Net per kg", "INR_PER_KG", reason, `netPerKg:${obs.id}`),
    netPerQuintal: unavailable("Net per quintal", "INR_PER_QUINTAL", reason, `netPerQuintal:${obs.id}`),
    incomplete: true,
    missingComponents: COST_ORDER,
    eligible: false,
    eligibilityReason: reason,
    varietyComparable: true,
    rank: null,
    differenceFromWinner: unavailable("Difference from winner", "INR", reason),
  };
}

function buildContributions(winner: MarketComparison, other: MarketComparison): Contribution[] {
  const contributions: Contribution[] = [];
  const qty = winner.quantityQuintal;

  const priceAdvantage = roundRupees(
    (winner.pricePerQuintal.value! - other.pricePerQuintal.value!) * qty,
  );
  contributions.push({
    key: "price",
    label: "Observed price advantage",
    amount: priceAdvantage,
    explanation: `Modal price ${roundRupees(winner.pricePerQuintal.value!)} against ${roundRupees(
      other.pricePerQuintal.value!,
    )} INR per quintal on ${roundTo(qty, 2)} quintal.`,
  });

  for (const key of COST_ORDER) {
    const a = winner.components.find((c) => c.key === key);
    const b = other.components.find((c) => c.key === key);
    if (!a || !b) continue;
    if (a.measure.value === null || b.measure.value === null) {
      contributions.push({
        key,
        label: COST_LABELS[key],
        amount: 0,
        explanation: "Not comparable because at least one side has no verified value.",
      });
      continue;
    }
    const advantage = roundRupees(b.measure.value - a.measure.value);
    contributions.push({
      key,
      label: COST_LABELS[key],
      amount: advantage,
      explanation: `${winner.market} ${roundRupees(a.measure.value)} against ${other.market} ${roundRupees(
        b.measure.value,
      )} INR.`,
    });
  }

  return contributions;
}

function buildCostSpectrum(rows: MarketComparison[]): CostSpectrumEntry[] {
  const entries: CostSpectrumEntry[] = [];

  const consider = (key: CostComponentKey | "total", label: string, get: (r: MarketComparison) => number | null) => {
    const available = rows
      .map((row) => ({ market: row.market, value: get(row) }))
      .filter((x): x is { market: string; value: number } => x.value !== null);
    if (available.length === 0) {
      entries.push({
        key,
        label,
        min: null,
        max: null,
        minMarket: null,
        maxMarket: null,
        spread: null,
        availableInMarkets: 0,
      });
      return;
    }
    const sorted = [...available].sort((a, b) => a.value - b.value);
    const min = sorted[0];
    const max = sorted[sorted.length - 1];
    entries.push({
      key,
      label,
      min: min.value,
      max: max.value,
      minMarket: min.market,
      maxMarket: max.market,
      spread: max.value - min.value,
      availableInMarkets: available.length,
    });
  };

  for (const key of COST_ORDER) {
    consider(key, COST_LABELS[key], (row) => {
      const component = row.components.find((c) => c.key === key);
      return component?.measure.value ?? null;
    });
  }
  consider("total", "Total cost", (row) => row.totalCost.value);

  return entries;
}

function buildGrossSpread(rows: MarketComparison[]) {
  if (rows.length === 0) return null;
  const sorted = [...rows].sort((a, b) => (a.gross.value ?? 0) - (b.gross.value ?? 0));
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  return {
    min: min.gross.value!,
    max: max.gross.value!,
    minMarket: min.market,
    maxMarket: max.market,
  };
}

function buildCaveats(
  snapshot: Snapshot,
  inputs: FarmerInputs,
  ranked: MarketComparison[],
  excluded: MarketComparison[],
): string[] {
  const caveats: string[] = [];

  if (inputs.freightRatePerKm === null) {
    caveats.push(
      "Transport is excluded because no freight rate was entered. Net realization here is gross value minus known charges only, so a distant high price market may look better than it really is.",
    );
  }

  const partial = ranked.filter((r) => r.incomplete);
  if (partial.length > 0) {
    caveats.push(
      `${partial.length} of ${ranked.length} compared markets are missing at least one cost component. The missing components are listed per market and were not estimated.`,
    );
  }

  if (excluded.length > 0) {
    caveats.push(
      `${excluded.length} market${excluded.length === 1 ? "" : "s"} could not be compared and ${excluded.length === 1 ? "is" : "are"} listed separately with the reason.`,
    );
  }

  if (snapshot.observationDates.length === 1) {
    caveats.push(
      `The government resource currently exposes a single observation date (${formatDate(
        snapshot.observationDates[0],
      )}). No price history is available from this source, so no trend or sale window recommendation is shown.`,
    );
  }

  const districtPrecision = ranked.filter((r) => r.location.locationPrecision === "district");
  if (districtPrecision.length > 0) {
    caveats.push(
      `${districtPrecision.length} market location${districtPrecision.length === 1 ? " is" : "s are"} resolved only to district precision, so the road distance to ${districtPrecision
        .slice(0, 3)
        .map((r) => r.market)
        .join(", ")} is approximate.`,
    );
  }

  const varieties = new Set(ranked.map((r) => r.observation.variety).filter(Boolean));
  if (varieties.size > 1 && inputs.variety === null) {
    caveats.push(
      `Markets reported more than one variety (${[...varieties].join(", ")}). Price differences between varieties are real quality differences, not market advantage. Select a variety to compare like with like.`,
    );
  }

  return caveats;
}
