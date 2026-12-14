# Data source registry

Every external source the product touches. A source is not used in production until it
is documented here.

Source priority rule, applied when two sources could answer the same question: prefer the
source that is (1) the statutory publisher of the field, (2) more recent, (3) more
specific to the market. If two authoritative sources disagree, both observations are kept
and the discrepancy is shown rather than resolved silently. No such conflict exists in
the current build because only one price source is integrated.

---

## 1. Open Government Data Platform India, daily mandi prices

| Field | Value |
| --- | --- |
| Name | Current Daily Price of Various Commodities from Various Markets (Mandi) |
| Organisation | Government of India, Open Government Data Platform India, data originating from AGMARKNET under the Directorate of Marketing and Inspection |
| Purpose | Observed modal, minimum and maximum wholesale price per quintal; market; district; state; commodity; variety; grade; observation date |
| Resource identifier | `9ef84268-d588-465a-a308-a864a43d0070` |
| URL | https://www.data.gov.in/resource/current-daily-price-various-commodities-various-markets-mandi |
| API | https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070 |
| Licence | Government Open Data License India |
| Access method | HTTPS JSON. Credential supplied as the `api-key` **query parameter**, not a header. Paged with `limit` and `offset`. |
| Fields used | `state`, `district`, `market`, `commodity`, `variety`, `grade`, `arrival_date`, `min_price`, `max_price`, `modal_price` |
| Refresh frequency | Manual `npm run ingest`. Each run records its retrieval timestamp. |
| Data classification | Observed |
| Reliability notes | Prices are integer rupees per quintal. `arrival_date` is `DD/MM/YYYY` and is the observation date, not the retrieval date. Market labels carry inconsistent spellings and trailing whitespace, which the ingestion normalises for joining only. The resource exposes a single observation date per release at the time of writing. |
| Failure fallback | Serve the last snapshot and display its observation date. Never estimate a price. |
| Last verified | 2026-12-14 observation, retrieved in the run recorded in `src/data/mandi-snapshot.json` |

### Ingestion path

1. `scripts/probe_source.py` requests page 0 with `limit=5` to read `total`, then pages
   through the whole resource at 1000 records per page with a short delay, and writes
   `data/raw/mandi_raw.json` including `reported_total`, `fetched` and `retrieved_at`.
2. `scripts/build_snapshot.py` filters to `state == "Maharashtra"`, validates every field,
   rejects invalid records with a reason, and writes `src/data/mandi-snapshot.json`.

No other agricultural dataset is used. If the endpoint fails, the build does not fall
back to an unofficial source.

### What this source does not provide

Arrival volumes, traded quantity, buyer identity, buyer demand, market fee schedules,
commission rates, handling tariffs, storage tariffs and price history beyond the current
release. None of these are estimated anywhere in the product.

---

## 2. OpenStreetMap via Nominatim

| Field | Value |
| --- | --- |
| Name | Nominatim search API |
| Organisation | OpenStreetMap contributors |
| Purpose | Coordinates for market towns and district centres |
| URL | https://nominatim.openstreetmap.org/ |
| Licence | Open Database License 1.0 |
| Access method | HTTPS JSON, `format=jsonv2`, `countrycodes=in`, `addressdetails=1`. One request per second. A descriptive User-Agent is sent. Results are cached in `data/geo/geo.json` and committed, so the service is never called at runtime. |
| Fields used | `lat`, `lon`, `display_name`, `osm_type`, `osm_id`, `class`, `type` |
| Refresh frequency | Only when the government release contains a market that has not been geocoded yet |
| Data classification | Observed |
| Reliability notes | A naive `APMC <name>` query returns wrong places. Observed during development: `APMC Pune` resolved to a petrol pump in Baramati, `APMC Nagpur` to a market in Hinganghat, `Pune(Moshi)` to a school. The script therefore queries `<locality>, <district>, Maharashtra, India` using the district the government record itself reports, and rejects any hit whose `display_name` does not contain that district. It also checks whether the requested locality appears in the returned address and downgrades to `precision: district` when it does not. |
| Failure fallback | District centre coordinates with an explicit `precision: district` label, or no coordinates at all, in which case the market is reported as unlocatable |
| Last verified | Recorded per entry in `data/geo/geo.json` |

---

## 3. OSRM route table service

| Field | Value |
| --- | --- |
| Name | OSRM public demo server, driving profile |
| Organisation | Project OSRM over OpenStreetMap data |
| Purpose | Driving distance from the farmer's origin to each candidate market |
| URL | https://router.project-osrm.org/ (overridable with `OSRM_BASE_URL`) |
| Licence | BSD 2-Clause for the software, ODbL for the underlying OSM data |
| Access method | HTTPS. One `table/v1/driving` request per decision covering the origin and every candidate market, with `sources=0&annotations=distance`. A 12 second timeout is applied. Results are cached in process for identical origin and market pairs. |
| Fields used | `distances` matrix in metres, `code` |
| Refresh frequency | Per decision, with in process caching |
| Data classification | Derived |
| Reliability notes | The public demo server is a free service with no availability guarantee. It is used once per decision rather than once per market to keep load low. The provider sits behind `RouteProvider` so it can be replaced. |
| Failure fallback | Every route reported as unavailable with the reason. A straight line distance is never substituted, because that would understate transport cost and change the winning market. |
| Last verified | 2026-12-14, during the build of this project |

---

## 4. Maharashtra Directorate of Marketing — hamali / tolai / measurement FAQ

| Field | Value |
| --- | --- |
| Name | Directorate of Marketing, Government of Maharashtra — market committee bylaws / hamali and measurement (tolai) charges FAQ |
| Organisation | Government of Maharashtra, Directorate of Marketing |
| Purpose | Establishes that farmers pay hamali and measurement/tolai charges according to the concerned market committee's bylaws; buyers/traders pay market fee, adt, market fee related charges and supervision fee; farmers cannot be charged adt |
| URL | https://agmarknet.gov.in/ (Directorate of Marketing, Maharashtra) — FAQ page |
| Licence | Government of Maharashtra |
| Access method | HTTPS HTML page, read-only |
| Fields used | hamali, measurement/tolai charge responsibility; market fee responsibility; adt responsibility; buyer responsibility |
| Refresh frequency | Not applicable — policy FAQ, not a data feed |
| Data classification | POLICY LIMIT / STATUTORY RULE (not OBSERVED transaction data) |
| Reliability notes | States that hamali and measurement rates are fixed by each market committee's bylaws. Does NOT provide a Maharashtra-wide fixed rate. No per-market rate is integrated from this source until a market committee bylaw document is verified. |
| Failure fallback | Hamali/weighing remain `UNAVAILABLE` (farmer-entered or missing), never assumed. |
| Last verified | Referenced from the Directorate FAQ; circular `हमाल तोलाईचे दर ठरविणेबाबत` (31 March 2022) not yet verified as integrated |

### What this source does not establish

A Maharashtra-wide hamali or tolai rate. Rates are market committee-specific. Until a
market committee bylaw or tariff document is verified and integrated, hamali and
measurement stay `UNAVAILABLE` unless the farmer enters them.

---

## 5. Adaption Labs chat completions

| Field | Value |
| --- | --- |
| Name | Adaption chat completions API |
| Organisation | Adaption Labs |
| Purpose | Convert a farmer sentence into parameters. It is not a source for any displayed fact. |
| URL | https://api.prod.adaptionlabs.ai/api/v1 |
| Documentation | https://docs.adaptionlabs.ai/ |
| Licence | Provider commercial terms |
| Access method | HTTPS JSON, `POST /chat/completions`, bearer token held server side only. Model list read from `GET /models`. |
| Model in use | `deepseek-v4-flash`, selected after measuring both candidates on the same Hinglish extraction prompt: 3.1s and correct commodity normalisation, against 9.6s for `glm-5.3-flash`. Overridable with `ADAPTION_MODEL`. |
| Fields used | `choices[0].message.content`, parsed as JSON |
| Refresh frequency | Per request |
| Data classification | Not a source of any displayed fact. Any number it returns is treated as farmer supplied input and shown back for confirmation. |
| Reliability notes | `api.adaptionlabs.ai` returns 503. The working base URL is `api.prod.adaptionlabs.ai/api/v1`. Model output is validated against the commodity and district lists in the snapshot before use. |
| Failure fallback | The structured form still produces a full comparison. The deterministic engine has no dependency on the model. |
| Last verified | 2026-12-14, `GET /models` returned 200 with ten models |

| Last verified | 2026-12-14, `GET /models` returned 200 with ten models |

---

## 6. Maharashtra State Agricultural Marketing Board (MSAMB) — daily APMC prices

| Field | Value |
| --- | --- |
| Name | Maharashtra State Agricultural Marketing Board (MSAMB) — daily APMC market prices |
| Organisation | Maharashtra State Agricultural Marketing Board |
| Purpose | Daily commodity arrivals and prices at APMC markets across Maharashtra; commodity, market committee, variety/grade, quantity, arrivals, minimum price, maximum price, general price |
| URL | https://msamb.com/ |
| Licence | Government of Maharashtra |
| Access method | HTTPS web page; daily price listings published on the MSAMB website. The price page loads through JavaScript after commodity / market committee / district selection; no stable official backend endpoint was verified for automated production retrieval. An ingestion adapter (`scripts/build_msamb_snapshot.py`, not yet wired to a live endpoint) and an explicit snapshot (`src/data/msamb-snapshot.json`) exist alongside the OGD snapshot. |
| Fields used | commodity, market committee, variety/grade, quantity, arrivals, minimum price, maximum price, general price |
| Refresh frequency | Daily, as published by APMCs |
| Data classification | OBSERVED |
| Reliability notes | Official MSAMB daily price bulletin. MSAMB "general price" is a different price concept from AGMARKNET "modal price" and is never assumed equivalent. Corroboration requires all identity fields to match: commodity, market, variety/grade, observation date and unit. The source relationship engine (CORROBORATED / SOURCE_CONFLICT / SOURCE_SEMANTIC_DIFFERENCE / SINGLE_SOURCE / UNAVAILABLE) is implemented, but no MSAMB records are retrieved in this build, so no corroboration is claimed and MSAMB never replaces OGD. |
| Failure fallback | Not retrieved in production; OGD remains the sole price source. MSAMB status is `UNAVAILABLE` and every observation is `SINGLE_SOURCE` until ingestion is verified. |
| Last verified | 2026-12-14, website accessible and publishing daily prices; no records ingested |

---

## Sources deliberately not integrated

| Source | Why not |
| --- | --- |
| eNAM | No public machine readable endpoint with the fields required here was verified. Buyer demand is therefore absent rather than proxied. |
| National Horticulture Board, WDRA | Storage facility and tariff data was not integrated. No facility or rate is invented. |

MSAMB price corroboration is tracked in section 6: the architecture exists, no records are retrieved in this build, and it is not integrated as a production price source.

Any of these can be added, but the registry entry must exist before the field appears in
the interface.
