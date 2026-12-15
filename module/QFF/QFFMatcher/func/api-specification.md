# Fixture Matcher API — first prototype

Status: implemented for local fixture research. This is a Matcher contract, not a Definition/Execution or Expert dataset persistence schema.

## POST /api/v1/matches

Request:

```json
{ "criteria": "Find people who enjoy hiking" }
```

`criteria` is a nonblank string, up to 6000 characters. Request JSON is bounded to 64 KiB. The request cannot restrict candidate IDs; the service enumerates all fixtures on every search.

Response fields:

| Field | Meaning |
| --- | --- |
| `request_id` | Server-generated ID for this response, not a durable execution or idempotency key. |
| `criteria` | Trimmed input criteria. |
| `created_at` | UTC response-workflow creation timestamp. |
| `total_identities` | Number of identities returned by the repository listing. |
| `evaluated_identities` | Number with successfully source-validated assessments. |
| `complete` | True only when every listed fixture was evaluated without errors. Information gaps are valid assessments, not transport failures. |
| `matches` | Supported matching candidates. |
| `non_matches` | Candidates with evidenced contradictions to required conditions. |
| `insufficient_info` | Candidates whose decisive information is absent or criteria are ambiguous. |
| `errors` | Identity IDs with source/AI failures; not classified as non-matches. |

Each assessment contains `identity_id`, `display_name`, `profile_revision`, `status`, `summary`, `evidence` (source ID and exact source quote), and `unknowns`. Identity metadata comes from the repository, not the model. A `match` or `no_match` requires cited evidence. An `insufficient_info` assessment requires an explicit gap. All identities are assessed in one AI call. The server checks ID coverage, response shape and exact quotes against the owning identity’s current sources; it does not ask a second AI to review. Missing/invalid rows become per-identity errors; duplicate or foreign IDs invalidate the batch.

Categorical Research now reuses the conditional Expert engine internally: one AI call extracts eligible preference conditions and per-identity evidence, then code applies required AND/OR gates. Personal attributes are excluded even when the request calls them mandatory. Unknown required preferences prevent a match; optional preferences have no numeric cutoff in this categorical route, and zero support never confirms a match. The internal plan and evaluations are removed from the existing response. Numeric thresholds remain part of conditional Expert requests; no automatic Missing Info registration was added to Research search.

The three assessment arrays preserve semantic retrieval order within each status. A query embedding searches all compatible, current index generations using cosine distance, grouping source hits by identity. Identities without current indexed vectors remain in the assessment after ranked identities. All live active preferences are retained; attributes and relations are excluded; no fixed top-N or similarity cutoff is used. Similarity is not probability or proof of a match. Empty `matches` with `complete: false` must not be presented as a successful search with no matches.

A completed HTTP request returns 200, including explicit per-identity errors when only part of a search could be evaluated. Invalid criteria/body return 400; oversized body 413; another active search 409; unavailable local mode/provider configuration or semantic retrieval 503; repository list/read transport failures before evaluation 502. Unhandled service failures return a sanitized 500. A valid empty repository yields zero identities and `complete: true`.

## GET /api/v1/health

Returns service name and provider configuration availability. It makes no model call.

## Source and operating constraints

Local fixture mode uses ordinary fixture IDs. Matcher requests `GET /api/v1/profiles/{id}?scope=matching`. Only active interests and explicit goals are eligible. External IDT research follows the same restriction. Missing Info registration still deduplicates questions inside Identity Repository.

Matcher never approves or changes identity facts. It can register unanswered preference questions through the existing Missing Info API when requested. It does not persist executions/results or retry AI automatically; Expert separately owns saved Research snapshots. A response ID is not a saved execution. Source loading and model assessment failures remain explicit.

## Conditional Expert requests

Use `evaluation_mode: "conditions"` for required/optional preference conditions, scores and coverage. Optional `match_threshold` (0–100) overrides percentage wording; the default is 80. `record_missing_info: true` registers applicable unknown preference questions through Identity Repository. A known classification requires an exact owned **preference** quotation; non-preference citations are rejected.

`plan.conditions: []` is valid when the request contains no eligible preference criteria, for example “Who lives in Brisbane?”. Each evaluated identity returns `insufficient_info`, score and coverage 0, an unknown required status and no condition rows. This is a completed out-of-scope search, not a provider failure, and generates no Missing Info questions. Zero support never becomes a confirmed match even with a zero minimum. Missing willingness to make friends is unknown (not dislike); student status and residence do not contribute a score.

## Threshold changes

Every conditional request reloads the candidate snapshot. Matcher can reuse the last complete batch in this process for up to five minutes from its initial assessment. Reuse requires a different threshold, the same exact definition and an identical fingerprint of candidates, revisions and eligible sources. The same threshold triggers fresh evaluation. A changed snapshot, read error, expired batch or service restart also prevents reuse.

On a hit, `assessment_cache_hit` is 1 and both `ai_calls` and `embedding_calls` are 0. Matcher checks the evidence again and applies the current score policy. The separate `plan_cache_hit` metric only indicates reuse of a validated interpretation. A fresh evaluation can still differ from earlier model judgments.
