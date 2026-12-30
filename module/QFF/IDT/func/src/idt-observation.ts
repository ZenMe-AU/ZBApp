/**
 * IDT's handling of external observations received from IdentityRepository.
 *
 * This is executable logic, not an observation data file or an MCP tool.
 * Repository reads <identityId>-input.json and selects eligible records.
 * IDT validates their metadata here before giving sources to either provider path.
 * Attribution is copied from the source, never from a model-generated answer.
 *
 * These checks do not authenticate the reporter, establish freshness, resolve
 * conflicting reports, or prove a preference. Even validated/incorporated records
 * remain external reports; semantic support still requires the answer review.
 */
import type { TwinSource } from "./contracts.ts";
import { record, text } from "./http.ts";

type ObservationMetadata = Pick<TwinSource, "source_identity_id" | "source_type" | "created_at" | "status" | "confidence">;

/** Validate and allowlist observation metadata. Other source kinds are unchanged. */
export function readObservationMetadata(source: unknown, identityId: string): ObservationMetadata {
  if (!record(source)) throw new Error("Invalid observation source");
  if (source.kind !== "observation") return {};
  if (!text(source.source_identity_id, 200) || source.source_identity_id === identityId
    || !text(source.source_type, 200) || !text(source.created_at, 100)
    || !Number.isFinite(Date.parse(source.created_at))
    || !["received", "validated", "incorporated"].includes(source.status as string)
    || (source.confidence !== undefined && (typeof source.confidence !== "number"
      || !Number.isFinite(source.confidence) || source.confidence < 0 || source.confidence > 1))) {
    throw new Error("Invalid observation metadata");
  }
  return { source_identity_id: source.source_identity_id, source_type: source.source_type,
    created_at: source.created_at, status: source.status as string, confidence: source.confidence as number | undefined };
}

/** Preserve the original reporter and timestamp in an answer's verified citation. */
export function observationAttribution(source: TwinSource): Pick<TwinSource, "source_identity_id" | "created_at"> {
  return source.kind === "observation"
    ? { source_identity_id: source.source_identity_id, created_at: source.created_at }
    : {};
}
