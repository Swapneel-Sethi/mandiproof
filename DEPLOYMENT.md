# Deployment

## Target

Vercel, Node runtime for the two API routes and the decision page. The other pages are
static.

## Why the app does not need the government key at runtime

Ingestion runs before deployment and writes `src/data/mandi-snapshot.json`, which is
committed. The deployed application reads that snapshot. This means:

- the deployed app never calls the government API
- the deployed app cannot fail because the government API is down
- the deployed app always states the observation date of the data it is serving

Refreshing the data is a build step, not a runtime concern. That is stated in the
interface: the home page says "latest verified observation", never "live".

## Environment variables

Set in Vercel project settings, Production and Preview:

| Name | Required | Purpose |
| --- | --- | --- |
| `ADAPTION_API_KEY` | yes | server side language layer |
| `ADAPTION_API_BASE_URL` | no | defaults to `https://api.prod.adaptionlabs.ai/api/v1` |
| `ADAPTION_MODEL` | no | defaults to `deepseek-v4-flash` |
| `OSRM_BASE_URL` | no | defaults to `https://router.project-osrm.org` |

`DATA_GOV_IN_*` are needed only by `npm run ingest` and are not set on Vercel.

No variable is prefixed with `NEXT_PUBLIC_`.

## Build settings

- Framework preset: Next.js
- Build command: `npm run build`
- Output: `.next`
- Node version: 20 or newer
- Install command: `npm install`

`next.config.ts` pins `outputFileTracingRoot` to the project directory. Without it, a
stray lockfile in a parent directory makes Next infer the wrong workspace root and ship an
incomplete server bundle.

## Deploy

```
vercel link
vercel env add ADAPTION_API_KEY production
vercel deploy --prod
```

## Verify after deploy

1. `GET /` returns 200 and shows the observation date.
2. `GET /coverage` lists the market and commodity counts.
3. `GET /api/decide?commodity=Onion&qty=200&unit=quintal&origin=Nashik&rate=18` returns a
   winner with a full provenance block.
4. `POST /api/interpret` with a Hinglish sentence returns `ok: true`.
5. A decision page renders the winner, the comparison table and the caveats.
6. No console errors, no failed network requests other than none.

## Refreshing the data

```
npm run ingest
npm run build
git add src/data/mandi-snapshot.json data/geo/geo.json
git commit -m "Refresh government mandi snapshot"
vercel deploy --prod
```

The snapshot records the retrieval timestamp, the accepted and rejected counts and any
rejection reasons, so a bad ingest is visible before it is deployed.

## Known deployment constraints

- The public OSRM demo server is a free service. Under heavy load it may throttle. The
  provider reports distance as unavailable in that case and the comparison still runs on
  price, with the caveat shown. Replacing it means implementing `RouteProvider` and
  changing the factory in `src/lib/routing/osrm.ts`.
- Serverless functions have a request timeout. A decision makes one routing call with a 12
  second client side timeout, well inside the platform limit.
- There is no database in this build. The snapshot is the data layer, and the engine is
  pure. Adding persistence for saved decisions is a straightforward addition of a store
  behind the same repository interface, but it is not present, so it is not claimed.
