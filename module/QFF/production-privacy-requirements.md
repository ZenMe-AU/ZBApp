# Future production requirements

Fixture mode intentionally retains synthetic names, identity IDs, per-condition findings and evidence for debugging. Current Expert and Matcher handlers reject non-fixture and hosted execution. Those guards are not production authentication.

Before enabling production:

- Authenticate the caller and authorize tenant, purpose and requested audience at the backend. Do not rely on hiding UI columns.
- Return aggregate, anonymised audience statistics. Never return individual identity IDs, names, profiles, exact source quotations, or individual matching results to Expert users.
- Define minimum cohort sizes, suppression of small cells, query budgets and protection against differencing/reidentification across repeated searches, exports and saved research.
- Enforce the same rules on search, narrowing, saved results, error responses, usage logs and any future recipient/question/advertisement workflow.
- Route audience questions and advertisements through a consent-aware intermediary. Do not expose the recipient list to the sender. Support opt-out, purpose limits, retention/deletion and audit records.
- Resolve unsupported private criteria without reading or inferring private attributes. Restrict both retrieval and response generation; an LLM instruction alone is not an access control.
- Keep production data, database history, model prompts, credentials and logs out of Git. Shared demo fixtures must be independently reviewed synthetic data.
- Add backend tests for authorization, tenant isolation, aggregate-only outputs, minimum cohorts, export restrictions and adversarial repeated queries before changing the fixture guards.

These are future acceptance criteria, not claims of a completed production privacy implementation. Fixture debugging remains available.
