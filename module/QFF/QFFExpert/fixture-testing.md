# Fixture matching and agent saving verification

Implemented and tested on 8 December 2026 (Australia/Brisbane).

## Scope and architecture

Keep Expert → Matcher → Identity Repository / QFF Repository unchanged. Matcher still makes one batched model call per search, validates quotations against the owning identity, then computes scores and mandatory gates in code. No hardcoded matching scores or second AI verification call were added. IDT follow-ups and Buddy retain their existing roles.

**Export is excluded:** the requester clarified that Jake's reference to Export was misheard. Research's search, expansion, narrowing, Ask twin, trail, versioned Save and reopen remain in place. No duplicate screen or download feature was added.

## Identity information

All seven current fixture identities were reviewed. Six existing synthetic identities received four clearly labelled `Synthetic scenario — ...` personal details each. Existing IDs, names, occupations, summaries, details, preferences and relationships were preserved. The pre-existing DM golf preference change was not modified.

| Identity | Property circumstances | Baby products | Car preference | Broadband |
| --- | --- | --- | --- | --- |
| AP — Aisha Patel | First-home apartment in Brisbane CBD; AUD 650k budget / 130k deposit; 3 months | Infant; fragrance-free, plant-based; AUD 120/month; subscription | New EV; AUD 55k; five seats; 6 months | 1,000 Mbps; AUD 120/month; monthly contract; unlimited |
| DM — Daniel Mercer | CBD investment apartment for university-aged child; 850k / 170k; 12 months | Older children; occasional gifts; no regular diapers | Used EV; 70k; five seats; 9 months | 500 Mbps; 150/month; monthly contract; unlimited |
| ET — Emma Thompson | Part-time student and freelance designer; first-home CBD apartment; 480k / 40k; 6 months; no pre-approval | Expecting first child; fragrance-free, plant-based; 80/month; no subscription | Used hybrid; 28k; five seats; 12 months | 100 Mbps; 70/month; monthly contract; unlimited |
| LO — Liam O'Connor | Melbourne resident buying CBD commercial office investment; 900k / 250k; 18 months; no residential apartment | Toddler; fragrance-free; 130/month; subscription; no plant-based preference | New diesel SUV; 65k; seven seats; 6 months | No intention to switch |
| MR — Marcus Reed | Sunshine Coast house; explicitly excludes CBD; 1.2m / 300k; 3 months | Child toilet-trained; no regular diapers | Used petrol coupe; 80k; two seats; 12 months | 250 Mbps; 100/month; 24-month contract; unlimited |
| SC — Sarah Chen | Relocating to CBD; first-home studio; 550k / 60k; 18 months | Stroller gift for niece; no recurring diapers | Used EV; 45k; five seats; 12 months | 100 Mbps; 70/month; 12-month contract; unlimited |
| JIO | Deliberately unrecorded | Unrecorded | Unrecorded | Unrecorded |

Property details also distinguish salaried versus variable income, existing mortgage commitments, investment versus own use, and mandatory versus optional requirements. Product/service details include realistic constraints such as child-seat anchors, service history, stroller budget and contract terms. These are synthetic test facts, not claims about real people. JIO is retained as the sparse-data control instead of inventing information for every identity.

## Actual live results

The [scenario definitions](../QFFMatcher/func/testing/fixture-scenarios.json) specify one mandatory condition and four optional preferences per scenario. Tests call the actual local Matcher HTTP API with the real configured model, current Identity Repository JSON and embedding index. Expected ID lists are test assertions only; they are never supplied to Matcher or stored as identity scores.

| Scenario | 50% matches | 80% matches | 100% matches |
| --- | --- | --- | --- |
| Property purchase | AP, DM, ET, LO | AP, DM | AP |
| Diapers | AP, ET, LO | AP, LO | AP |
| Cars | AP, DM, LO, SC | AP, DM, LO | AP |
| Broadband | AP, DM, ET, MR | AP, DM, MR | AP, DM |

Observed scores at the 80% threshold:

| Identity | Property | Diapers | Cars | Broadband |
| --- | --- | --- | --- | --- |
| AP | 100 | 100 | 100 | 100 |
| DM | 80 | 0, mandatory fails | 80 | 100 |
| ET | 60 | 60 | 40 | 60 |
| LO | 60 | 80 | 80 | 0, mandatory fails |
| MR | 60, mandatory fails | 0, mandatory fails | 40 | 80 |
| SC | 40 | 0, mandatory fails | 60 | 40 |
| JIO | Unknown | Unknown | Unknown | Unknown |

Examples: MR cannot match the property search even at 50% because the required CBD purchase intent fails. LO can match property at 50% despite living in Melbourne because purchase location, not residence, is required. Buying a stroller gift does not establish recurring diaper demand. JIO remains `insufficient_info`, with zero coverage, for every scenario. Every known condition assessment carries a source citation.

**Initial run: 11 of 12 requests completed without validation errors.** In the first diaper 100% request, AP matched correctly but DM, SC and MR failed model-output validation and remained explicit errors, not non-matches. A diagnostic model call and a complete repeat of the three diaper thresholds passed. The repeat's 100% request classified all seven identities without errors. The original failed response was retained; no validation was relaxed and no automatic AI retry was introduced. Its raw model response was unavailable, so the exact malformed field or citation is not established. Intermittent model-format/citation failures remain a limitation.

A separate live property search without any percentage confirmed the **80% default**, returning AP and DM. All recorded HTTP searches used one AI call; initial request timings ranged from 5.78 to 11.93 seconds with the enriched data. These are local measurements, not a latency guarantee or a general accuracy estimate.

Scores retain the existing meaning: fulfilled known conditions, with required gates and separate evidence coverage. Unknown optional conditions are not asserted true and are excluded from the score denominator. Thus a high score does not mean all information is known; inspect coverage and Missing info. Thresholds are not purchase probabilities.

## Agent saving and UI

- **Save Agent** is always next to **New**, aligned on the same toolbar row.
- The compact save dialog has **Agent name**, **Purpose**, and **Matching criteria**. There is no Type selector/badge or Draft Agent action.
- Purpose is stored separately and included as context before matching criteria on an Expert request. It is optional for compatibility with earlier saved definitions.
- Saving an edited purpose or criteria clears stale findings/progress and does not call AI. Failure keeps form input and prior findings. Save, retry, reload and reopen preserve configuration.
- Version 1 JSON gains optional `purpose`. Legacy `expert_type` remains readable and is preserved on editing old files, but new UI saves do not create it. No data migration is required.
- Existing revision conflict checks and atomic writes remain. Combined purpose/search text must fit the existing 6,000-character Matcher input limit.
- Existing condition-table wrapping, centered score/progress values and mobile controls are retained.

## Verification

Passed:

- Expert API build and 10 unit tests, including type-free saving, purpose persistence, unchanged legacy metadata, retries/conflicts and length validation.
- Matcher build, 17 unit tests and its HTTP integration check; default/explicit thresholds, mandatory/optional/unknown, AND/OR, fresh owned evidence and one-call behavior.
- Identity Repository's 81 unit tests, including Missing Info → Buddy → approval and ownership boundaries.
- Expert UI build and 2 unit tests: **110 unit tests total**.
- Full disposable-service browser check: UI → Expert → Matcher/IDT → repositories; Research search, expansion, narrowing, Ask twin, errors, versioned save/reopen; Expert save/reload, missing-question deduplication and fresh source changes; desktop/mobile.
- Progress/layout browser check, including reduced motion, retries and stable table placement.
- Live UI inspection at `http://127.0.0.1:5191`: Save Agent beside New, three save fields, Type absent; no user's saved agent was modified.
- Index refresh completed with no failures. Live tests use `record_missing_info:false` so benchmark questions do not fill users' queues. Existing disposable-service tests separately verify question registration.

The UI build still reports its existing large AG Grid bundle warning. This change does not address bundle splitting. Live model validation is not completely reliable, as recorded above; source quotation checks also cannot prove every semantic inference. Fixture tests are intentionally small, understandable scenarios rather than a production accuracy benchmark.

## Files changed in this refinement

- `Identities/{AP,DM,ET,LO,MR,SC}/{id}-identity.json`: four synthetic scenario details per identity.
- `QFFExpert/func/src/agents.ts`, `agents.test.ts`: optional purpose/type compatibility, persistence and focused checks.
- `QFFExpert/ui/src/experts.ts`, `main.ts`, `style.css`: simpler saving UI and purpose-aware search.
- `QFFExpert/ui/browser-check.mjs`: new fields, absence of Type, purpose reload/request checks; retained Research regressions.
- `QFFMatcher/func/testing/fixture-scenarios.json`, `fixture-check.mjs`, `package.json`: opt-in real-service scenario checks.
- `QFFExpert/conditional-matching.md`, this report: updated behavior, results and limitations.

## Reproduce

Run the local Identity Repository, QFF Repository, Matcher and their configured embedding/model providers. For fixture changes, dispatch `/api/v1/index/refresh` on Identity Repository and run `pnpm --dir module/QFF/SemanticDerivation refresh` (or wait for the existing worker). Then:

```sh
pnpm --dir module/QFF/QFFMatcher/func test:fixtures
```

This explicitly calls the configured live model and may incur usage. It reads the current fixtures without modifying identity or Missing Info files. A changed profile can legitimately change expected results. `MATCHER_TEST_SCENARIO=Diapers` restricts the run to that scenario; `MATCHER_TEST_REPORT` sets the output JSON path. The default report is `/tmp/qff-fixture-matching-results.json` and contains full plans, per-condition evidence, scores, timings and failures.

This session retained the initial report at that default path, the repeat at `/tmp/qff-fixture-diaper-recheck.json`, and the default-threshold response at `/tmp/qff-default-threshold.json`. These local artifacts are temporary; the result tables and limitations above are the durable record.
