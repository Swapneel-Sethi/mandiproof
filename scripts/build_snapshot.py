"""Build the app data snapshot from the raw government download plus OSM coordinates.

Every record that reaches the app passes validation. Anything that fails is written
to a rejection list with a reason, never silently repaired. The snapshot carries the
source, the observation date and the retrieval time so the UI can show exactly what
it is displaying and how old it is.
"""

import json
import os
import re
import time
from collections import Counter, defaultdict

RAW_PATH = os.path.join("data", "raw", "mandi_raw.json")
GEO_PATH = os.path.join("data", "geo", "geo.json")
OUT_PATH = os.path.join("src", "data", "mandi-snapshot.json")

SOURCE = {
    "name": "Current Daily Price of Various Commodities from Various Markets (Mandi)",
    "organization": "Government of India, Open Government Data Platform India",
    "dataset": "AGMARKNET daily wholesale prices",
    "resource_id": "9ef84268-d588-465a-a308-a864a43d0070",
    "url": "https://www.data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi",
    "api_url": "https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070",
    "license": "Government Open Data License India",
}

GEO_SOURCE = {
    "name": "OpenStreetMap via Nominatim",
    "organization": "OpenStreetMap contributors",
    "url": "https://nominatim.openstreetmap.org/",
    "license": "Open Database License (ODbL) 1.0",
}

# AGMARKNET spellings that need normalising to be joinable and searchable.
DISTRICT_NORMALISE = {
    "Chattrapati Sambhajinagar": "Chhatrapati Sambhajinagar",
    "Amarawati": "Amravati",
    "Gondiya": "Gondia",
}

DATE_RE = re.compile(r"^(\d{2})/(\d{2})/(\d{4})$")


def normalise_district(name: str) -> str:
    name = name.strip()
    return DISTRICT_NORMALISE.get(name, name)


def parse_date(raw: str) -> str | None:
    match = DATE_RE.match((raw or "").strip())
    if not match:
        return None
    day, month, year = match.groups()
    try:
        return time.strftime("%Y-%m-%d", time.strptime(f"{day}/{month}/{year}", "%d/%m/%Y"))
    except ValueError:
        return None


def to_int(raw):
    if isinstance(raw, int):
        return raw
    if isinstance(raw, str) and raw.strip().isdigit():
        return int(raw.strip())
    return None


def main() -> None:
    with open(RAW_PATH, encoding="utf-8") as fh:
        raw = json.load(fh)
    with open(GEO_PATH, encoding="utf-8") as fh:
        geo = json.load(fh)

    geo_markets = {k.strip(): v for k, v in geo["markets"].items()}
    geo_districts = {k.strip(): v for k, v in geo["districts"].items()}

    accepted: list[dict] = []
    rejected: list[dict] = []
    warnings: Counter = Counter()
    seen_keys: set[str] = set()
    markets_meta: dict[str, dict] = {}

    for index, rec in enumerate(raw["records"]):
        raw_id = f"{index}"
        state = (rec.get("state") or "").strip()
        if state != "Maharashtra":
            continue

        district = normalise_district(rec.get("district") or "")
        market = (rec.get("market") or "").strip()
        commodity = (rec.get("commodity") or "").strip()
        variety = (rec.get("variety") or "").strip()
        grade = (rec.get("grade") or "").strip()
        arrival_date_raw = (rec.get("arrival_date") or "").strip()

        def reject(reason: str) -> None:
            rejected.append(
                {"source_record": raw_id, "market": market, "commodity": commodity, "reason": reason}
            )

        if not market or not commodity:
            reject("missing market or commodity")
            continue

        observation_date = parse_date(arrival_date_raw)
        if observation_date is None:
            reject(f"unparseable arrival_date {arrival_date_raw!r}")
            continue

        prices = {}
        bad_price = False
        for field in ("min_price", "max_price", "modal_price"):
            value = to_int(rec.get(field))
            if value is None:
                reject(f"non numeric {field}")
                bad_price = True
                break
            prices[field] = value
        if bad_price:
            continue

        if prices["modal_price"] <= 0:
            reject("modal_price not positive")
            continue
        if prices["min_price"] > prices["max_price"]:
            reject("min_price greater than max_price")
            continue
        if not (prices["min_price"] <= prices["modal_price"] <= prices["max_price"]):
            # Keep the record but flag it: the modal price outside the reported range
            # is a real data quality problem the farmer should see.
            warnings["modal_price outside min max range"] += 1

        dedupe_key = f"{market}|{commodity}|{variety}|{grade}|{observation_date}"
        if dedupe_key in seen_keys:
            reject("duplicate record")
            continue
        seen_keys.add(dedupe_key)

        coords = geo_markets.get(market)
        if coords is None:
            reject("market has no resolved coordinates")
            continue

        markets_meta[market] = {
            "name": market,
            "district": district,
            "latitude": coords["latitude"],
            "longitude": coords["longitude"],
            "locationPrecision": coords["precision"],
            "locationDisplayName": coords["display_name"],
            "geocodeSource": GEO_SOURCE["name"],
            "geocodeUrl": coords.get("source_url"),
            "geocodeRetrievedAt": coords.get("retrieved_at"),
        }

        accepted.append(
            {
                "id": dedupe_key,
                "state": state,
                "district": district,
                "market": market,
                "commodity": commodity,
                "variety": variety,
                "grade": grade,
                "observationDate": observation_date,
                "arrivalDateRaw": arrival_date_raw,
                "minPrice": prices["min_price"],
                "maxPrice": prices["max_price"],
                "modalPrice": prices["modal_price"],
                "priceUnit": "INR_PER_QUINTAL",
                "sourceRecord": raw_id,
            }
        )

    by_commodity: dict[str, dict] = {}
    grouped: dict[str, list[dict]] = defaultdict(list)
    for rec in accepted:
        grouped[rec["commodity"]].append(rec)
    for commodity, records in grouped.items():
        by_commodity[commodity] = {
            "commodity": commodity,
            "records": len(records),
            "markets": len({r["market"] for r in records}),
            "districts": len({r["district"] for r in records}),
            "varieties": sorted({r["variety"] for r in records if r["variety"]}),
            "latestObservation": max(r["observationDate"] for r in records),
        }

    districts_meta = {}
    for name, coords in geo_districts.items():
        districts_meta[name] = {
            "name": name,
            "latitude": coords["latitude"],
            "longitude": coords["longitude"],
            "locationPrecision": "district",
            "locationDisplayName": coords["display_name"],
        }

    snapshot = {
        "generatedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "source": SOURCE,
        "geoSource": GEO_SOURCE,
        "retrieval": {
            "retrievedAt": raw.get("retrieved_at"),
            "reportedTotal": raw.get("reported_total"),
            "fetched": raw.get("fetched"),
            "uniqueInSource": raw.get("unique"),
            "accepted": len(accepted),
            "rejected": len(rejected),
            "rejectionReasons": dict(Counter(r["reason"] for r in rejected)),
            "warnings": dict(warnings),
        },
        "observationDates": sorted({r["observationDate"] for r in accepted}),
        "markets": markets_meta,
        "districts": districts_meta,
        "commodities": by_commodity,
        "observations": accepted,
        "rejected": rejected,
    }

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(snapshot, fh, ensure_ascii=False, separators=(",", ":"))

    print(f"accepted {len(accepted)} of {len(raw['records'])} records")
    print(f"rejected {len(rejected)}")
    print(f"markets {len(markets_meta)}, districts {len(districts_meta)}, commodities {len(by_commodity)}")
    print(f"observation dates {snapshot['observationDates']}")
    print(f"warnings {dict(warnings)}")
    print(f"wrote {OUT_PATH} ({os.path.getsize(OUT_PATH) / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
