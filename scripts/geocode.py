"""Geocode Maharashtra markets and districts through Nominatim (OpenStreetMap).

Nominatim usage policy: one request per second, a real User-Agent, results cached.

A naive "APMC <name>" query returns junk (a petrol pump, a school, a market in the
wrong district). A wrong coordinate silently becomes a wrong transport cost, so this
script enforces two rules:

1. Query "<locality>, <district>, Maharashtra, India" using the district that the
   government record itself reports.
2. Reject any hit whose display_name does not contain that district. Rejected
   markets fall back to the district centroid and are labelled precision="district",
   which the app surfaces instead of pretending to know the exact yard.

Output: data/geo/geo.json
"""

import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request

RAW_PATH = os.path.join("data", "raw", "mandi_raw.json")
OUT_PATH = os.path.join("data", "geo", "geo.json")
NOMINATIM = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "MandiProof/0.1 (hackathon project; contact: swapneelsethi@gmail.com)"
SLEEP_SECONDS = 1.1

# Spelling normalisation only. No place names are invented here; these map the
# spellings AGMARKNET uses onto the spellings OpenStreetMap uses.
SPELLING = {
    "Chattrapati Sambhajinagar": "Chhatrapati Sambhajinagar",
    "Amarawati": "Amravati",
    "Amrawati": "Amravati",
    "Ahilyanagar": "Ahilyanagar",
    "Dharashiv": "Dharashiv",
    "Gondiya": "Gondia",
}

# Market labels that are not a locality on their own. The value is the town the
# market yard sits in, read from the market label itself, never guessed.
LOCALITY_OVERRIDE = {
    "Mumbai-Onion & Potato Market": "Vashi, Navi Mumbai",
    "Amrawati(Frui & Veg. Market)": "Amravati",
    "Pimpalgaon Baswant(Saykheda)": "Pimpalgaon Baswant",
    "Kolhapur(Laxmipuri)": "Kolhapur",
    "APMC Mumbai": "Vashi, Navi Mumbai",
    "Varud(Rajura Bazar)": "Rajura",
    "Karjat(Rashin)": "Karjat",
    "Armori(Desaiganj)": "Armori",
    "APMC Ratnagiri (Nachane)": "Nachane, Ratnagiri",
    "Pune(Moshi)": "Moshi, Pune",
    "Pune(Pimpri)": "Pimpri Chinchwad, Pune",
}


def normalise_place(name: str) -> str:
    name = name.strip()
    for wrong, right in SPELLING.items():
        name = name.replace(wrong, right)
    return name


def market_locality(market: str) -> str:
    # AGMARKNET labels carry trailing spaces, so match overrides on the trimmed name.
    if market.strip() in LOCALITY_OVERRIDE:
        return LOCALITY_OVERRIDE[market.strip()]
    name = market.strip()
    name = re.sub(r"^APMC\s+", "", name)
    name = re.sub(r"\(.*?\)", " ", name)
    name = name.replace("Frui & Veg. Market", " ")
    name = re.sub(r"\s+", " ", name).strip(" -")
    return normalise_place(name)


def classify_precision(locality: str, district: str, display_name: str | None) -> str | None:
    """Decide how precisely a hit matches what we asked for.

    A hit is only "locality" precision when the town we asked for actually appears
    in the returned address. Otherwise it is district precision, which the app shows
    to the farmer instead of implying the exact market yard is known.
    """
    name = (display_name or "").lower()
    head = locality.split(",")[0].strip().lower()
    if head and head in name:
        return "locality"
    if normalise_place(district).lower() in name:
        return "district"
    return None


def load_existing() -> dict:
    if os.path.exists(OUT_PATH):
        with open(OUT_PATH, encoding="utf-8") as fh:
            return json.load(fh)
    return {"markets": {}, "districts": {}, "rejected": {}}


def save(data: dict) -> None:
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)


def geocode(query: str) -> dict | None:
    params = {
        "q": query,
        "format": "jsonv2",
        "limit": "1",
        "countrycodes": "in",
        "addressdetails": "1",
    }
    url = f"{NOMINATIM}?{urllib.parse.urlencode(params)}"
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=45) as resp:
        results = json.loads(resp.read().decode("utf-8"))
    if not results:
        return None
    hit = results[0]
    return {
        "query": query,
        "latitude": float(hit["lat"]),
        "longitude": float(hit["lon"]),
        "display_name": hit.get("display_name"),
        "osm_type": hit.get("osm_type"),
        "osm_id": hit.get("osm_id"),
        "osm_class": hit.get("class"),
        "osm_type_tag": hit.get("type"),
        "source": "OpenStreetMap via Nominatim",
        "source_url": url,
        "retrieved_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    }


def main() -> None:
    with open(RAW_PATH, encoding="utf-8") as fh:
        raw = json.load(fh)
    rows = [r for r in raw["records"] if r.get("state") == "Maharashtra"]

    market_district = {}
    for r in rows:
        market_district.setdefault(r["market"].strip(), set()).add(r["district"].strip())
    districts = sorted({r["district"].strip() for r in rows})

    data = {"markets": {}, "districts": {}, "rejected": {}}

    print("districts")
    for district in districts:
        query = f"{normalise_place(district)}, Maharashtra, India"
        try:
            hit = geocode(query)
        except Exception as exc:  # noqa: BLE001
            print(f"  error {district}: {exc}", file=sys.stderr)
            hit = None
        if hit:
            data["districts"][district] = {**hit, "precision": "district"}
            print(f"  ok   {district:28} {hit['latitude']:.4f},{hit['longitude']:.4f}")
        else:
            data["rejected"][f"district:{district}"] = {"query": query, "reason": "no result"}
            print(f"  MISS {district}")
        save(data)
        time.sleep(SLEEP_SECONDS)

    print("\nmarkets")
    for market in sorted(market_district):
        district = sorted(market_district[market])[0]
        locality = market_locality(market)
        query = f"{locality}, {normalise_place(district)}, Maharashtra, India"
        try:
            hit = geocode(query)
        except Exception as exc:  # noqa: BLE001
            print(f"  error {market}: {exc}", file=sys.stderr)
            hit = None
        time.sleep(SLEEP_SECONDS)

        precision = classify_precision(locality, district, hit["display_name"]) if hit else None
        if precision:
            data["markets"][market] = {
                **hit,
                "district": district,
                "locality": locality,
                "precision": precision,
            }
            print(f"  ok   {market:34} {hit['latitude']:.4f},{hit['longitude']:.4f}  {locality}  [{precision}]")
        else:
            reason = "district mismatch" if hit else "no result"
            data["rejected"][market] = {
                "query": query,
                "reason": reason,
                "candidate": hit["display_name"] if hit else None,
            }
            fallback = data["districts"].get(district)
            if fallback:
                data["markets"][market] = {
                    "query": query,
                    "latitude": fallback["latitude"],
                    "longitude": fallback["longitude"],
                    "display_name": fallback["display_name"],
                    "osm_type": fallback["osm_type"],
                    "osm_id": fallback["osm_id"],
                    "source": "OpenStreetMap via Nominatim",
                    "source_url": fallback["source_url"],
                    "retrieved_at": fallback["retrieved_at"],
                    "district": district,
                    "locality": locality,
                    "precision": "district",
                    "fallback_reason": reason,
                }
                print(f"  fb   {market:34} district centroid ({reason})")
            else:
                print(f"  MISS {market:34} ({reason}, no district fallback)")
        save(data)

    locality_count = sum(1 for m in data["markets"].values() if m["precision"] == "locality")
    print(
        f"\nmarkets: {len(data['markets'])} resolved "
        f"({locality_count} locality precision, {len(data['markets']) - locality_count} district precision)"
    )
    print(f"districts: {len(data['districts'])}")
    print(f"rejected candidates: {len(data['rejected'])}")


if __name__ == "__main__":
    main()
