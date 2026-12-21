# Jake feedback completion review

Branch: `codex/jake-feedback-completion`, based on `d67cc264`. Remote `jakeQFF` matched this commit when checked. Existing local changes and fixture edits were preserved. No database synchronization, reset, export or data commit was performed.

## Implemented in this follow-up

- Buddy advice marked as a recommendation is displayed in Recommendations from its persisted conversation turn. It remains separate from profile approval proposals. Wishes enter the approval queue; questions and AI advice do not become confirmed preferences. Conversation feedback retires declined/replaced advice.
- Expert scores use all applicable conditions as the denominator. Optional unknowns no longer inflate the score to 100%. If remaining unknowns could change a threshold outcome, the result remains insufficient information. Required unsupported private conditions are retained as unknown, never silently removed or evaluated using private data, and do not trigger requests to collect private attributes.
- Buddy extraction-review calls contribute to recorded token totals and cost estimates. Expert exposes per-run usage and cumulative completed-run estimates on the current browser (up to 500 runs); repeated result IDs do not double count. Unreported calls and unpriced models remain explicit. Saved research retains its existing metrics.
- A compact Expert help dialog explains required/optional conditions and saving/renaming. Technical warning panels remain removed.
- Read-only `QFFRepository/audit-demo.mjs` compares database table counts, schemas and Expert records without triggering migrations. Production privacy requirements are documented separately.

## Database findings and sharing workflow

`Save Expert` goes from the UI to Expert `/api/v1/experts`, then Repository `/api/v1/expert/configurations`, and writes `expert_configurations` in the configured `QFF_DATASET_PATH` or local `.data` default. Root `.gitignore` intentionally excludes `.data`; the tracked snapshot is `demo-lancedb`.

The audited databases each had 10 tables and six Expert rows, with matching schemas and 444 embedding records. The local store had four active Experts and two tombstones; the demo had six active Experts. `Fitness Coach` and `Internet Service Provider` existed in the demo but their IDs were absent locally. Equal row counts did not mean equal contents. `prepare-demo.mjs` copies a snapshot only into a new/empty local store, so pulling newer demo files does not overwrite local saved work.

To share changes, first run `node module/QFF/QFFRepository/audit-demo.mjs`. Review the intended synthetic records and their history. Use the existing explicit export workflow only after stopping writers and verifying that every included record is safe to share. That workflow replaces/stages/commits a full snapshot, so it must not be used merely to recover one absent Expert. Keep `.data` ignored. Missing Info is stored in each identity's missing-info JSON; profile recommendations and actionable advice are stored in its Buddy JSON/turns, with archived proposals in the separate Buddy archive. Do not commit user conversation data as fixtures without review.

## Pricing and limits

`ai-usage.mjs` uses DeepSeek's published Flash/Pro tariff ranges, verified 2026-12-20: https://api-docs.deepseek.com/quick_start/pricing/. Cached tokens are not counted twice. The min/max range covers peak/off-peak rates and, when unavailable, cache usage. These are model-call estimates, excluding embeddings, other services, taxes and account-specific discounts. Reverify the published rates when they change.

Other providers/deployments can set `QFF_MODEL_PRICING_JSON` to a JSON array of `{ "hostname": "provider.example", "model": "deployment-name", "input": 1, "output": 4, "cached": 0.5 }`, in USD per million tokens. Matching uses the exact endpoint hostname and model. Missing/invalid rates produce no estimate. Pricing configuration contains no credentials. Provider URLs, models and authentication settings were preserved; task 6 was explicitly excluded.

## Scope separation

Earlier conversation work modified `IDT/func`, the Identity Digital Twin UI/history, and Repository twin events/source handling. Those changes predate this follow-up and remain in the worktree. This follow-up does not add modifications to Digital Twin implementation. They must be reviewed separately from Jake's Buddy-only data-structure requirement; do not claim the entire dirty worktree complies with a no-Twin-change scope.

## Verification

Verified 2026-12-20:

- 185 automated tests passed: Identity Repository 102, Matcher 33, Repository 15, Expert service 15, existing IDT regression suite 14, Expert UI 3, advice projection 1, shared pricing/usage 2. Identity and Expert production UI builds and affected backend builds passed; `git diff --check` passed.
- Full Identity browser suite passed: CRUD, paging, approval, Contacts, Missing Info, recommendation feedback, advice-to-Recommendations navigation, reload, isolated profiles and responsive layouts. Full Expert browser suite passed: real disposable LanceDB, create/rename/save/load/delete, lost-save response retry, versioned research, threshold changes, Missing Info deduplication, independent browser contexts and mobile layouts. No production/user fixtures were used for these checks.
- `node module/QFF/feedback-live-check.mjs --live` passed 17 cases using the unchanged configured provider. Cases include multiple Buddy sessions, saved-interest recall, mixed GTA enjoyment/never-played/advice, wishes awaiting approval, reviewed corrections, sarcasm, hypotheticals, regret, simulator/screen-golf paraphrases, wish versus existing enjoyment, equivalent mandatory-residence queries and optional unknown criteria.
- Live testing exposed a second-call failure in mixed-clause extraction: the JSON-mode provider rejected a reviewer prompt that did not explicitly request JSON. The reviewer now explicitly requests JSON; the mixed GTA case passed and a regression test covers the instruction.
- Live testing also exposed treating a wish as evidence against enjoyment and dropping requested private constraints. Updated instructions distinguish absence from contradiction and preserve unsupported conditions. Server validation rejects unsupported positive/negative assessments and silently excluded declared conditions.
- Mobile help and usage dialogs were separately checked at 390×844 with screenshots; no horizontal overflow. Existing runtime/demo database snapshots remained unchanged by the audit and no database synchronization was performed.

Live checks are samples, not a guarantee over all language or future model changes. The reproducible runner uses temporary synthetic profiles, removes them afterward, and requires an explicit `--live` flag because it calls the configured paid provider. Cost totals are estimates for priced language-model calls, not complete provider billing; Expert totals are local to the browser, capped at 500 runs. No claim is made that earlier unmetered calls have been recovered.

Jake notification is deferred at the user's explicit request. Changes are on the local development branch and are not committed, pushed or published. Earlier Digital Twin changes remain a separate review scope as described above.
