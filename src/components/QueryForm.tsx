"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

interface InterpretResponse {
  ok: boolean;
  error?: string;
  model?: string;
  latencyMs?: number;
  intent?: {
    commodity: string | null;
    quantityKg: number | null;
    origin: string | null;
    variety: string | null;
    freightRatePerKm: number | null;
    marketFeePercent: number | null;
    commissionPercent: number | null;
    handlingPerQuintal: number | null;
    storageTotal: number | null;
    clarification: string | null;
  } | null;
}

const EXAMPLES = [
  "I have 200 quintals of onion from Nashik. Which market should I sell at today after transport and all charges?",
  "mere paas Nashik se 150 quintal pyaaz hai, kaha bechna better rahega?",
  "I have tomato from Ahmednagar, want the highest net realization",
];

export function QueryForm({ commodities }: { commodities: string[] }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"idle" | "working" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (query.trim().length < 4) {
      setStatus("error");
      setMessage("Describe the crop, the quantity and where it is, in your own words.");
      return;
    }

    setStatus("working");
    setMessage(null);

    try {
      const response = await fetch("/api/interpret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      });
      const data = (await response.json()) as InterpretResponse;

      if (!data.ok || !data.intent) {
        setStatus("error");
        setMessage(
          data.error ??
            "The language model is unavailable. Use the structured form below, the calculation engine works without it.",
        );
        return;
      }

      const params = new URLSearchParams();
      if (data.intent.commodity) params.set("commodity", data.intent.commodity);
      if (data.intent.quantityKg) {
        params.set("qty", String(data.intent.quantityKg));
        // The interpreter normalizes quantity to kg. Keep the unit explicit so
        // the decision page never has to guess how the quantity was represented.
        params.set("unit", "kg");
      }
      if (data.intent.origin) params.set("origin", data.intent.origin);
      if (data.intent.variety) params.set("variety", data.intent.variety);
      if (data.intent.marketFeePercent !== null)
        params.set("fee", String(data.intent.marketFeePercent));
      if (data.intent.commissionPercent !== null)
        params.set("comm", String(data.intent.commissionPercent));
      if (data.intent.handlingPerQuintal !== null)
        params.set("hamali", String(data.intent.handlingPerQuintal));
      if (data.intent.storageTotal !== null)
        params.set("storage", String(data.intent.storageTotal));
      params.set("q", query);

      if (data.intent.clarification) {
        params.set("note", data.intent.clarification);
      }

      router.push(`/decision?${params.toString()}`);
    } catch {
      setStatus("error");
      setMessage("Could not reach the server. Use the structured form below.");
    }
  }

  return (
    <div>
      <form onSubmit={onSubmit} className="mt-6">
        <label htmlFor="query" className="field-label">
          What do you have, and where is it?
        </label>
        <textarea
          id="query"
          name="query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          rows={3}
          placeholder="200 quintal onion from Nashik, which market gives the best net amount?"
          className="field resize-y"
          aria-describedby="query-help"
        />
        <p id="query-help" className="mt-1.5 text-caption text-muted">
          Hindi, Marathi or English. The model only extracts what you said. It never
          supplies a price.
        </p>

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn-primary" disabled={status === "working"}>
            {status === "working" ? "Reading your sentence" : "Compare markets"}
          </button>
          <span className="text-caption text-muted">
            MandiProof shows the extracted request on the next screen before you review the comparison.
          </span>
        </div>

        {status === "error" && message && (
          <p role="alert" className="mt-3 rounded-md border border-coral/40 bg-coral-soft px-3 py-2 text-body-md text-ink">
            {message}
          </p>
        )}
      </form>

      <div className="mt-6">
        <p className="text-caption uppercase tracking-wide text-muted">
          Try one of these
        </p>
        <ul className="mt-2 space-y-1">
          {EXAMPLES.map((example) => (
            <li key={example}>
              <button
                type="button"
                onClick={() => setQuery(example)}
                className="text-left text-body-md text-body underline decoration-hairline-strong underline-offset-2 hover:text-ink"
              >
                {example}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <p className="mt-4 text-caption text-muted">
        {commodities.length} commodities have verified observations in the current
        government release.
      </p>
    </div>
  );
}
