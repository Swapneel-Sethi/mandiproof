import { NextResponse } from "next/server";
import { interpretQuery } from "@/lib/ai/interpret";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let query = "";
  try {
    const body = (await request.json()) as { query?: unknown };
    query = typeof body.query === "string" ? body.query.slice(0, 500) : "";
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request body" }, { status: 400 });
  }

  if (query.trim().length < 4) {
    return NextResponse.json(
      { ok: false, error: "Describe the crop, the quantity and the location." },
      { status: 400 },
    );
  }

  console.info(JSON.stringify({ event: "user.query", length: query.length }));

  const result = await interpretQuery(query);

  if (!result.ok) {
    // The deterministic engine still works through the structured form, so an AI
    // outage degrades the experience instead of breaking the product.
    return NextResponse.json(
      {
        ok: false,
        error:
          "The language model could not read that sentence. The structured form below works without it.",
        detail: result.error,
        model: result.model,
      },
      { status: 503 },
    );
  }

  return NextResponse.json({
    ok: true,
    intent: result.intent,
    model: result.model,
    latencyMs: result.latencyMs,
  });
}
