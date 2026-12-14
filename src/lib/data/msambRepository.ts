/**
 * Read access to the MSAMB source snapshot.
 *
 * Produced by `scripts/build_msamb_snapshot.py` (not yet wired to a live
 * endpoint). Read only at runtime: the application never invents an MSAMB record
 * to fill a gap. In this build no records have been retrieved, so MSAMB status
 * is unavailable and OGD / AGMARKNET remains the sole production price source.
 */

import rawSnapshot from "@/data/msamb-snapshot.json";
import type { MsambSnapshot } from "@/lib/domain/types";
import { indexMsambByIdentity as indexRecords } from "@/lib/domain/sourceRelationship";
import type { MsambObservation } from "@/lib/domain/sourceRelationship";

const snapshot = rawSnapshot as unknown as MsambSnapshot;

export function getMsambSnapshot(): MsambSnapshot {
  return snapshot;
}

export function msambIsAvailable(): boolean {
  return Boolean(snapshot.retrieval.retrievedAt) && snapshot.records.length > 0;
}

export function indexMsambByIdentity(): Map<string, MsambObservation> {
  return indexRecords(snapshot.records);
}
