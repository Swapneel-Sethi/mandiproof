/**
 * Adaption AI layer.
 *
 * Scope is deliberately narrow. The model turns a sentence into parameters and can
 * explain a finished calculation in words. It never supplies a price, a distance, a
 * fee or a recommendation: those come from the government snapshot, OSRM and the
 * deterministic engine. Every number it returns is treated as farmer supplied input
 * and is shown back to the farmer for confirmation before it is used.
 */

import { getSnapshot } from "@/lib/data/repository";

const BASE_URL =
  process.env.ADAPTION_API_BASE_URL ?? "https://api.prod.adaptionlabs.ai/api/v1";
/**
 * Chosen from GET /models on the configured account.
 * Measured on the same Hinglish extraction prompt: deepseek-v4-flash returned the
 * normalised commodity in 3.1s, glm-5.3-flash took 9.6s for the same answer.
 */
const MODEL = process.env.ADAPTION_MODEL ?? "deepseek-v4-flash";
const TIMEOUT_MS = 20_000;

export interface InterpretedIntent {
  commodity: string | null;
  quantityKg: number | null;
  origin: string | null;
  variety: string | null;
  freightRatePerKm: number | null;
  marketFeePercent: number | null;
  commissionPercent: number | null;
  handlingPerQuintal: number | null;
  storageTotal: number | null;
  objective: string;
  clarification: string | null;
}

export interface InterpretResult {
  ok: boolean;
  intent: InterpretedIntent | null;
  model: string;
  latencyMs: number;
  error?: string;
  raw?: string;
}

const EMPTY_INTENT: InterpretedIntent = {
  commodity: null,
  quantityKg: null,
  origin: null,
  variety: null,
  freightRatePerKm: null,
  marketFeePercent: null,
  commissionPercent: null,
  handlingPerQuintal: null,
  storageTotal: null,
  objective: "maximize_net_realization",
  clarification: null,
};

function buildSystemPrompt(): string {
  const snapshot = getSnapshot();
  const commodities = Object.values(snapshot.commodities)
    .map((c) => c.commodity)
    .sort();
  const districts = Object.values(snapshot.districts)
    .map((d) => d.name)
    .sort();
  // The market list is deliberately not sent. Extraction never produces a market
  // name, and including 42 labels made every request slower for no gain.

  return [
    "You convert a farmer's sentence into JSON parameters for a market comparison engine.",
    "",
    "Rules you must follow:",
    "1. Reply with JSON only. No prose, no code fences.",
    "2. Never invent a number. If the farmer did not state a quantity, a rate or a percentage, the value is null.",
    "3. Never provide a market price. Prices come from government data, not from you.",
    "4. Never recommend a market. The engine ranks markets deterministically.",
    "5. Convert quantities to kilograms. 1 quintal = 100 kg. 1 tonne = 1000 kg.",
    "6. Understand Hindi and Marathi words mixed with English, for example pyaaz, kanda, tamatar, kapus.",
    "7. If the commodity or origin is not in the supported lists, still return what the farmer said and set clarification.",
    "8. If quantity or origin is missing, set clarification to one short question asking for it.",
    "",
    `Supported commodities (exact strings): ${commodities.join("; ")}`,
    `Supported origin districts: ${districts.join("; ")}`,
    "",
    "Return exactly these keys:",
    "{",
    '  "commodity": string | null,',
    '  "quantity_kg": number | null,',
    '  "origin": string | null,',
    '  "variety": string | null,',
    '  "freight_rate_per_km": number | null,',
    '  "market_fee_percent": number | null,',
    '  "commission_percent": number | null,',
    '  "handling_per_quintal": number | null,',
    '  "storage_total": number | null,',
    '  "objective": "maximize_net_realization" | "compare_named_markets" | "explain_result",',
    '  "clarification": string | null',
    "}",
  ].join("\n");
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(parsed) && parsed >= 0) return parsed;
  }
  return null;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end === -1) throw new Error("Model did not return JSON");
  return JSON.parse(candidate.slice(start, end + 1));
}

export async function interpretQuery(query: string): Promise<InterpretResult> {
  const apiKey = process.env.ADAPTION_API_KEY;
  const startedAt = Date.now();

  if (!apiKey) {
    return {
      ok: false,
      intent: null,
      model: MODEL,
      latencyMs: 0,
      error: "ADAPTION_API_KEY is not configured on the server",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const response = await fetch(`${BASE_URL}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        messages: [
          { role: "system", content: buildSystemPrompt() },
          { role: "user", content: query },
        ],
      }),
    });

    const latencyMs = Date.now() - startedAt;

    if (!response.ok) {
      const body = await response.text();
      console.error(
        JSON.stringify({
          event: "adaption.failure",
          status: response.status,
          detail: body.slice(0, 300),
          latencyMs,
        }),
      );
      return {
        ok: false,
        intent: null,
        model: MODEL,
        latencyMs,
        error: `Adaption returned HTTP ${response.status}`,
      };
    }

    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content ?? "";
    const parsed = extractJson(content) as Record<string, unknown>;

    const intent: InterpretedIntent = {
      commodity: asString(parsed.commodity),
      quantityKg: asNumber(parsed.quantity_kg),
      origin: asString(parsed.origin),
      variety: asString(parsed.variety),
      freightRatePerKm: asNumber(parsed.freight_rate_per_km),
      marketFeePercent: asNumber(parsed.market_fee_percent),
      commissionPercent: asNumber(parsed.commission_percent),
      handlingPerQuintal: asNumber(parsed.handling_per_quintal),
      storageTotal: asNumber(parsed.storage_total),
      objective: asString(parsed.objective) ?? EMPTY_INTENT.objective,
      clarification: asString(parsed.clarification),
    };

    console.info(
      JSON.stringify({ event: "adaption.request", model: MODEL, ok: true, latencyMs }),
    );

    return { ok: true, intent, model: MODEL, latencyMs, raw: content };
  } catch (error) {
    const latencyMs = Date.now() - startedAt;
    const message =
      error instanceof Error && error.name === "AbortError"
        ? "Adaption request timed out"
        : error instanceof Error
          ? error.message
          : "Adaption request failed";
    console.error(JSON.stringify({ event: "adaption.failure", detail: message, latencyMs }));
    return { ok: false, intent: null, model: MODEL, latencyMs, error: message };
  } finally {
    clearTimeout(timer);
  }
}
