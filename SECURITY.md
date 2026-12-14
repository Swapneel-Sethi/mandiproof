# Security

## Secret handling

Two credentials exist: the government data API key and the Adaption key.

- Both live in `.env.local`, which is matched by `.gitignore` rule `.env.*` and verified
  with `git check-ignore -v .env.local`.
- `.env.example` contains variable names only, with empty values.
- Neither key is prefixed with `NEXT_PUBLIC_`. A repository wide search for `NEXT_PUBLIC_`
  in `src/` returns nothing, so no environment variable is inlined into the browser
  bundle.
- The Adaption key is read inside a server only module (`src/lib/ai/interpret.ts`), used
  by a route handler that declares `runtime = "nodejs"`. It never crosses into a client
  component.
- The government key is used only by the Python ingestion scripts, which run locally or in
  CI, never in the deployed application. The deployed application reads a committed
  snapshot.
- Errors returned to the browser from `/api/interpret` never include the token or the
  upstream response body. The upstream body is logged to the server console truncated to
  300 characters, and the client receives only a status code and a human message.

## Committed artefacts

The repository intentionally commits:

- `src/data/mandi-snapshot.json`, the validated government data with observation dates
- `data/geo/geo.json`, the geocoded coordinates with their OSM identifiers

Neither contains a credential. The snapshot is the deployed data source, which is why the
deployed application never needs the government key at runtime.

## Audit

Run before every release:

```
git check-ignore -v .env.local
git status --short
git log -p -- . | findstr /I "api-key pt_live gho_"      # expect no output
```

The last command searches history for key material. If it ever returns a hit, stop,
rotate the credential, and rewrite the affected file rather than leaving it in history.

## Boundaries

- No authentication, no accounts and no personal data are stored. The product holds no
  farmer records, so there is nothing to leak.
- No cookies, no tracking, no third party analytics.
- The only outbound calls are OSRM (distance) and Adaption (language). Both are made
  server side, so the browser never contacts a third party.
- Request bodies are length limited: `/api/interpret` truncates the query to 500
  characters before it reaches the model.
- `/api/decide` validates every parameter and returns 400 rather than passing an
  unvalidated string into the engine.

## Dependency vulnerabilities

`next` was pinned at `15.5.4` initially and npm reported CVE-2025-66478 (CVSS 10.0, RCE in
the React Server Components protocol). A second advisory the following week covered
CVE-2025-55183 and CVE-2025-55184, with a complete fix for the denial of service in
CVE-2025-67779.

The project is pinned to **next 15.5.9**, the version patched for both advisories in the
15.5 line. Verify with:

```
npm ls next
```

If that reports anything below 15.5.9, upgrade before deploying.

## Rate limiting and third party politeness

- Nominatim is called at one request per second, with a descriptive User-Agent, only
  during ingestion, never at runtime.
- OSRM receives one table request per decision, not one per market, and results are cached
  in process.
- The government API is called once per ingest run with a 300ms delay between pages.
