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

The three assessment arrays preserve semantic retrieval order within each status. A query embedding searches all compatible, current index generations using cosine distance, grouping source hits by identity. Identities without current indexed vectors remain in the assessment after ranked identities. All live source records are retained; no fixed top-N or similarity cutoff is used. Similarity is not probability or proof of a match. Empty `matches` with `complete: false` must not be presented as a successful search with no matches.

A completed HTTP request returns 200, including explicit per-identity errors when only part of a search could be evaluated. Invalid criteria/body return 400; oversized body 413; another active search 409; unavailable local mode/provider configuration or semantic retrieval 503; repository list/read transport failures before evaluation 502. Unhandled service failures return a sanitized 500. A valid empty repository yields zero identities and `complete: true`.

## GET /api/v1/health

Returns service name and provider configuration availability. It makes no model call.

## Source and operating constraints

Local fixture mode is required. Ordinary fixture IDs are used, without user-level security filtering or pairwise mapping. Source collection projects saved identity details, active preferences and recorded relations; scripted test personas and Buddy state are not matching evidence. External observation enrichment is reserved for the later IDT follow-up integration.

No identity writes, Expert execution records, QFF result writes, automatic retries or server-side result history are implemented. Source loading and model assessment failures remain explicit. A later Expert integration must decide persistence and execution semantics rather than treating this response ID as a saved execution.
