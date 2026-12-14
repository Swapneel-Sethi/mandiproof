"""Probe the data.gov.in mandi resource: total size, fields, and Maharashtra coverage.

Writes the raw records to data/raw/mandi_raw.json and prints a summary so we know
exactly what the authoritative source actually contains before designing a schema.
"""

import json
import os
import sys
import time
import urllib.parse
import urllib.request
from collections import Counter


def load_dotenv(path: str = ".env.local") -> None:
    """Minimal .env.local loader so scripts run without shell-specific syntax."""
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, _, value = line.partition("=")
            os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


load_dotenv()

BASE = os.environ.get("DATA_GOV_IN_BASE_URL", "https://api.data.gov.in/resource")
RESOURCE_ID = os.environ.get(
    "DATA_GOV_IN_RESOURCE_ID", "9ef84268-d588-465a-a308-a864a43d0070"
)
API_KEY = os.environ["DATA_GOV_IN_API_KEY"]

PAGE_LIMIT = 1000
MAX_PAGES = 40
OUT_DIR = os.path.join("data", "raw")


def fetch_page(offset: int, limit: int = PAGE_LIMIT) -> dict:
    params = {
        "api-key": API_KEY,
        "format": "json",
        "limit": str(limit),
        "offset": str(offset),
    }
    url = f"{BASE}/{RESOURCE_ID}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": "MandiProof/0.1 (data ingestion)"})
    for attempt in range(4):
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:  # noqa: BLE001
            print(f"  retry {attempt + 1} at offset {offset}: {exc}", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    raise SystemExit(f"failed to fetch offset {offset}")


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)

    first = fetch_page(0, 5)
    total = int(first.get("total", 0))
    print(f"reported total records: {total}")
    print(f"top level keys: {sorted(first.keys())}")
    print(f"sample record keys: {sorted(first['records'][0].keys())}")

    records: list[dict] = []
    offset = 0
    for page in range(MAX_PAGES):
        payload = fetch_page(offset)
        batch = payload.get("records", [])
        if not batch:
            break
        records.extend(batch)
        offset += len(batch)
        print(f"  page {page + 1}: +{len(batch)} (cumulative {len(records)}/{total})")
        if offset >= total:
            break
        time.sleep(0.3)

    deduped: dict[str, dict] = {}
    for rec in records:
        key = "|".join(
            str(rec.get(f, ""))
            for f in ("state", "district", "market", "commodity", "variety", "grade", "arrival_date")
        )
        deduped[key] = rec

    out_path = os.path.join(OUT_DIR, "mandi_raw.json")
    with open(out_path, "w", encoding="utf-8") as fh:
        json.dump(
            {
                "source": "data.gov.in OGD / AGMARKNET",
                "resource_id": RESOURCE_ID,
                "retrieved_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
                "reported_total": total,
                "fetched": len(records),
                "unique": len(deduped),
                "records": list(deduped.values()),
            },
            fh,
            ensure_ascii=False,
        )
    print(f"wrote {len(deduped)} unique records to {out_path}")

    rows = list(deduped.values())
    states = Counter(r.get("state") for r in rows)
    print(f"\ndistinct states: {len(states)}")
    print("top states:", states.most_common(6))

    mh = [r for r in rows if r.get("state") == "Maharashtra"]
    print(f"\nMaharashtra records: {len(mh)}")
    if mh:
        print(f"  distinct commodities: {len({r.get('commodity') for r in mh})}")
        print(f"  distinct markets:     {len({r.get('market') for r in mh})}")
        print(f"  distinct districts:   {len({r.get('district') for r in mh})}")
        print(f"  arrival_date range:   {min(r['arrival_date'] for r in mh)} .. {max(r['arrival_date'] for r in mh)}")
        print(f"  sample: {json.dumps(mh[0], ensure_ascii=False)}")
        print("\n  top commodities in Maharashtra:")
        for name, count in Counter(r.get("commodity") for r in mh).most_common(15):
            print(f"    {name}: {count}")
        print("\n  top markets in Maharashtra:")
        for name, count in Counter(r.get("market") for r in mh).most_common(10):
            print(f"    {name}: {count}")


if __name__ == "__main__":
    main()
