# Synthetic identities for local testing

The repository currently includes 19 local profiles. The 12 profiles below were added on 13 December 2026 with 118 explicit preferences. All new names, biographies and preferences are synthetic. The six original commercial profiles now have reviewed, structured scenario data. JIO remains a sparse control.

Each directory uses the established format:

```text
NJ/
  NJ-identity.json     # Display name, biography and attributes
  NJ-properties.json   # Recorded interests, wants, values and signed affinities
  NJ-relations.json    # Empty relationship list for these new fixtures
```

The profiles were created and read back through Identity Repository's existing `POST /api/v1/profiles` and `GET /api/v1/profiles/{id}` APIs. Preference GUIDs were assigned by the repository. No Buddy conversation, contact note, observation or approval history was fabricated. The JSON files are the durable fixtures; there is no separate seed database or runtime scoring field.

| ID | Name | Main purchasing preferences | Other test coverage |
| --- | --- | --- | --- |
| NJ | Nora Jensen | Brisbane CBD apartment, within six months, walkable and pet-friendly | Walking, photography, coffee, wants new friends |
| OS | Oliver Santos | Brisbane CBD apartment, walkable and pet-friendly; waits at least twelve months | Hiking, live music, gardening, wants new friends; lives outside Brisbane |
| PN | Priya Nair | Brisbane CBD purchase, walkable and pet-friendly; house only, eighteen-month timeframe | Walking, coffee, reading; explicitly not seeking new friends |
| MT | Mei Tan | Disposable diapers, fragrance-free, plant-based, monthly delivery, compostable packaging | Walking, photography, studying, wants new friends |
| EB | Ethan Brooks | Disposable diapers, fragrance-free, monthly delivery, compostable packaging; rejects plant-based materials | Cycling, live music, coffee, wants new friends |
| HW | Hannah Wilson | Disposable diapers, fragrance-free, compostable packaging; rejects plant-based materials and subscriptions | Walking, coffee, gardening; student attribute but no study-interest or new-friendship preference |
| LM | Lucas Martin | Car within twelve months, battery-electric, five seats, new only, home charging | Golf, hiking, technology, wants new friends |
| SA | Sofia Alvarez | Car within twelve months, battery-electric, five seats, home charging; used only | Golf, walking, cooking, wants new friends |
| NW | Noah Williams | Car within twelve months, five seats, home charging; used plug-in hybrid instead of new battery-electric | Live music, strategy games; explicit dislike of golf |
| GP | Grace Park | Broadband switch within six months, 250+ Mbps, monthly contract, unlimited data, Australian phone support | Photography, walking, studying, coding; new-friendship intent unrecorded |
| AH | Amir Hassan | Broadband switch within six months, 250+ Mbps, unlimited data, Australian phone support; fixed contract | Live music, language study, cooking, wants new friends |
| ZB | Zoe Bennett | Broadband switch within six months, unlimited data, Australian phone support; 100 Mbps and fixed contract | Coffee, galleries, yoga; explicitly not seeking new friends |

## Matching policy and checks

Matcher reads these profiles through Identity Repository, using active preferences only. Names are display metadata. Residence, student status, occupation and other attributes cannot establish a match. For AP, DM, ET, LO, MR and SC, 24 mixed scenarios were reviewed with Buddy. Existing circumstances such as available deposits remain in `identity.details`. A standalone available budget is an attribute. A price limit or deadline attached to a purchase goal stays with that goal. Product characteristics and exceptions are recorded as interests with positive, negative or neutral affinity. A current purchase habit alone does not establish future intent. A missing preference remains unknown, and an explicit dislike is not positive evidence.

The commercial scenarios each request one required preference and four optional preferences. For the 12 benchmark profiles above, their recorded preferences support five, four or three conditions; the other conditions have explicit contrary preferences. The **expected** scores are therefore 100, 80 and 60 under the current equal-weight formula. These are test assertions, never inputs to the AI or stored identity scores. Actual AI results and any failures are recorded by the live check.

Run from the repository root with Identity Repository, QFF Repository and Matcher running:

```sh
pnpm --dir module/QFF/QFFMatcher/func test:fixtures
```

This performs 21 live requests across 11 scenarios covering four purchasing domains, conversational diaper wording, shared leisure interests, golf/dislike, friendship willingness, language-study interest, golf with an excluded wealth attribute and attribute-only exclusion. Commercial scenarios run at 50%, 80% and 100%. For sequential threshold changes with identical data, the test requires zero additional AI and embedding calls. The test checks exact matched IDs, expected scores, source evidence, stable interpretation across threshold changes and the sparse JIO control. It disables Missing Info recording and does not modify profiles. Calls use the configured AI provider and incur normal provider usage.

The full report defaults to `/tmp/qff-fixture-matching-results.json`. Set `MATCHER_TEST_REPORT` to retain another report or `MATCHER_TEST_SCENARIO` to run one named scenario. The scenarios are in [fixture-scenarios.json](../QFFMatcher/func/testing/fixture-scenarios.json). Edited profiles may legitimately invalidate their expectations. These cases are a regression/demo set, not a population-scale accuracy benchmark.

## View and try

- Identity UI: `http://127.0.0.1:5181` → open saved profile → choose a name → Preferences.
- Expert UI: `http://127.0.0.1:5191` → enter a question and run the search. Existing saved results must be rerun to include new profiles.
- Broad demo: `Find people who enjoy at least one of these activities: walking, moderate hiking, photography, or live music. Any one is enough.`
- Intent demo: `Find people who want to make new friends. Their willingness is required.`
- Negative-evidence demo: `Find people who enjoy playing golf. This interest is required.`

When fixture preferences change, use the existing minute reconciliation/embedding worker, or refresh immediately:

```sh
curl -X POST http://127.0.0.1:7181/api/v1/index/refresh
pnpm --dir module/QFF/SemanticDerivation refresh
```

Matcher still reads the latest preferences for final decisions even while the derived index is updating. This expansion does not change the matching algorithm, UI, storage architecture or Dashboard's configured active identities.
