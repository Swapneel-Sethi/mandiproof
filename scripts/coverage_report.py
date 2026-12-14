"""Coverage report: how many distinct Maharashtra markets exist per commodity.

This decides what the comparison engine can honestly rank. No numbers here are
invented; everything is counted from the ingested government snapshot.
"""

import json
from collections import defaultdict

with open("data/raw/mandi_raw.json", encoding="utf-8") as fh:
    payload = json.load(fh)

rows = [r for r in payload["records"] if r.get("state") == "Maharashtra"]

by_commodity = defaultdict(list)
for r in rows:
    by_commodity[r["commodity"].strip()].append(r)

print(f"{'commodity':32} {'records':>7} {'markets':>7} {'districts':>9}")
print("-" * 60)
for commodity, recs in sorted(by_commodity.items(), key=lambda kv: -len(kv[1])):
    markets = {r["market"].strip() for r in recs}
    districts = {r["district"].strip() for r in recs}
    print(f"{commodity:32} {len(recs):>7} {len(markets):>7} {len(districts):>9}")

print()
print(f"commodities with 3+ markets: {sum(1 for r in by_commodity.values() if len({x['market'] for x in r}) >= 3)}")
print(f"commodities with 5+ markets: {sum(1 for r in by_commodity.values() if len({x['market'] for x in r}) >= 5)}")
print(f"total distinct Maharashtra markets: {len({r['market'].strip() for r in rows})}")

# Varieties and grades are what drive the price, so they matter for comparison fairness.
print("\nonion variants in Maharashtra:")
for r in rows:
    if r["commodity"].strip().lower() == "onion":
        print(f"  {r['market'].strip():32} {r['variety'].strip():14} {r['grade'].strip():8} modal={r['modal_price']}")
