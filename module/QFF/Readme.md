# QFF Quest Friend Finder

See the [business context](./business-context.md) for the ecosystem's users and information flows, and the [system architecture](./ARCHITECTURE_DIAGRAM.md) for component dependencies.

## Run the QFF demo

Open `ZbReact.code-workspace` in VS Code. In **Run and Debug**, select **Start QFF Demo (ROOT)** and press F5. The launcher starts Azurite and the five APIs, then opens [Identity](http://127.0.0.1:5181) and [Expert](http://127.0.0.1:5191). Stop the session with Shift+F5 or Ctrl+C in its terminal. Services already running stay open. The terminal equivalent from the repository root is `node module/QFF/start-demo.mjs`.

### Individual workspace launchers

Select **Start** for the application's own workspace folder. Each Start task first restores that package's dependencies with `pnpm --filter <package> install --frozen-lockfile`. Node, pnpm and Azure Functions Core Tools must already be installed. Configure the APIs' ignored local settings from their adjacent examples; these tasks do not copy credentials or start dependent APIs.

| Functions workspace | HTTP port | Node debugger port |
| --- | --- | --- |
| IdentityRepository | 7181 | 7180 |
| QFFRepository | 7182 | 7185 |
| IDT Func | 7183 | 7184 |
| QFF Expert Func | 7191 | 7190 |

The Functions Start tasks enable inspection on loopback without changing normal `pnpm start` behavior. IdentityRepository also starts Azurite through the VS Code Azurite extension. Stop an existing instance before launching another on the same port.

UI launchers open Viz on 5180, Identity on 5181, Modeler on 5182, Matcher on 5183, Lineage on 5188 and Expert on 5191. Their servers keep these fixed ports rather than silently selecting another when a port is occupied.

### Reproduce the shared demo

Use a clean checkout of the same Git revision. The reference workstation uses Node 24.20.0, pnpm 11.22.0 and Azure Functions Core Tools 4.15.1. From the repository root, run

```sh
pnpm install --frozen-lockfile
node module/QFF/check-demo.mjs --init
```

The check creates only missing local settings in the five API folders and `SemanticDerivation`. Missing keys on a first run are expected. For existing files, compare any reported differences with the adjacent `local.settings.json.example`. Keep local files private. Use your own DeepSeek credentials in these three files under `module/QFF/`.

| File | Key in Values |
| --- | --- |
| `IdentityRepository/local.settings.json` | `LLM_API_KEY` |
| `IDT/func/local.settings.json` | `IDT_LLM_API_KEY` |
| `QFFMatcher/func/local.settings.json` | `MATCHER_LLM_API_KEY` |

For embeddings, use `az login` with an account that can invoke the configured Azure deployment. Matcher and SemanticDerivation both use Azure credentials when `EMBEDDING_API_KEY` is empty. Run `node module/QFF/check-demo.mjs --live` to test provider access with three short chat calls and two embedding calls. These may incur charges. Omit `--live` for an offline settings check.

Start the demo with F5 or `node module/QFF/start-demo.mjs`. Stop older services first to pick up changed settings. When starting the repository with index sync enabled, the launcher also starts SemanticDerivation. If reusing a running repository, ensure one worker is running. Start it separately with `pnpm --dir module/QFF/SemanticDerivation start` if needed.

The shared demo includes 19 fixture profiles. On first startup the repository copies `QFFRepository/demo-lancedb` into an empty `QFFRepository/.data`. Open the latter folder in DBCode for the running database. Existing databases, private conversations and browser state stay local. Use a fresh checkout for the shared baseline without overwriting previous work.

## Scenario

You are on a two-hour flight with about 100 passengers. Among them are likely to be people you would enjoy meeting, people who share your interests or goals, and people who may also want to meet you.

The simulator explores how people discover these potentially valuable connections when communication is restricted, time is limited and trust must be earned.

## Mission

Identify compatible people, build enough mutual trust to exchange contact details, and create an opportunity to meet again after the flight.

A successful connection requires more than a high compatibility score. Both people must:

- recognise a reason to connect
- feel safe sharing progressively more information
- maintain mutual interest throughout the interaction
- voluntarily agree to continue the relationship after the flight

## Friendship goals

Before matching begins, each person must clarify what friendship means to them. This includes:

- the type of relationship they want
- why they want it
- what they can contribute
- what they expect from the other person
- which values or interests matter most
- their preferred communication style
- their boundaries and deal-breakers
- how much personal information they are initially willing to disclose

A person can pursue multiple connection goals without creating personas first. Goals might include:

- career contact
- business partner
- sporting or hobby friend
- family friend
- community connection
- political ally
- potential customer
- potential supplier
- potential investor
- romantic connection

An optional current intent tells QFF what the person wants from this encounter. A connection opportunity is a concrete, tentative suggestion, not a label for either person. Over time, the person may choose to save or name a recurring way they like to connect as a persona. See [social-context and persona discovery](socialContextPersonaDiscovery.md).

## Environmental constraints

The flight environment imposes the following rules:

- There is no internet access. Devices can communicate only through local Wi-Fi network provided services
- Verbal and face-to-face communication is not practical
- The flight lasts two hours which is too short for direct chatting to be effective. During the fight there are disruptions (meal service, announcements, toilet breaks) that cause people to lose focus and delay responses
- There are too many possible connections for each person to investigate manually
- Individuals are infective at choosing which questions they answer leading to wasted effort
- Contact details are easily exchanged for business contacts but not for personal contacts or once mutual interests are identified and the other person is judged as safe

## Social constraints

### Limited information

Compatibility depends on the quality and completeness of each profile. Sparse, vague or misleading answers reduce the Matcher's ability to identify useful connections.

### Multiple personas

A person may be compatible with someone for one purpose but incompatible for another. For example, two people may align professionally while having little social compatibility.

### First impressions and path dependence

The questions a person asks, answers or avoids shape how others perceive them. Starting with an overly personal, divisive or transactional topic may close off other forms of connection later.

### Similarity, alignment and complementarity

Different relationship types use different compatibility patterns:

- friendships often grow from shared interests, values and mutual trust
- professional relationships depend on aligned goals, complementary skills and reliability
- commercial relationships depend on compatible needs, capabilities and incentives
- some relationships may benefit from complementary personalities rather than simple similarity

### Reciprocity and progressive disclosure

People are cautious because shared information may be misunderstood, exposed or used against them. Trust therefore develops in stages (the layered or onion model described in [psychology.md](psychology.md)):

1. Public information, such as interests or professional topics
2. Low-risk preferences and personal experiences
3. Values, motivations and more sensitive opinions
4. Private information shared only after reciprocal trust develops
5. Contact details, exchanged only when both people want to continue the relationship

Disclosure should be mutual but not mechanically equal. Each person retains control over their boundaries.

## Available tools

### Quest app

The Quest app allows passengers to create profiles by answering questions and to send questions to other passengers.

Questions may be directed to:

- everyone on board
- people within selected matching categories
- people who match particular interests or goals
- a specific person after an initial match

Everyone may selectively answer, skip or defer a question. Both the questions someone asks and the answers they provide become signals that other people may use when deciding whether to engage.

The Quest app should support:

- multiple personas and connection goals
- visibility controls for individual answers
- staged disclosure levels
- anonymous or pseudonymous early interaction
- blocking, reporting and withdrawal of information previously shared
- mutual consent before revealing identity or contact details
- an audit trail showing what information has been shared with whom

### Matcher

Matcher compares a person’s profile with the profiles of other passengers. It can use only the information voluntarily provided.

For each potential connection opportunity, the matcher should evaluate:

- shared interests
- aligned goals
- compatible values
- complementary skills or needs
- communication preferences
- boundaries and deal-breakers
- desired relationship type
- willingness to disclose information at the same stage

The matcher present potential matches.

For example:

**Person A**

- Career: High school teacher
- Recreation: walking
- Religion: Christian

**Person B**

- Career: College professor
- Recreation: Hiking
- Religion: Spiritual

The matcher NEVER return any information from one person to another. It only ever returns a person's own or generic information back to a person.

Person A and B are matched on career topic of "teacher" and recreation interest of "hiking". When presenting the match to person A, the matcher returns person A's own interests that matched, not those of person B.

## Simulation fixtures

The [Identities](Identities) directory contains six fictional identities, with three scripted personas each for the comparison baseline:

| ID | Identity | Personas |
| --- | --- | --- |
| DM | Daniel Mercer | Technology peer; Christian friend; outdoor activity friend |
| LO | Liam O'Connor | Melbourne sport friend; Melbourne culture friend; outdoor activity friend |
| AP | Aisha Patel | Technology peer; outdoor activity friend; community volunteer |
| SC | Sarah Chen | Christian friend; Melbourne culture friend; outdoor activity friend |
| MR | Marcus Reed | Melbourne sport friend; community volunteer; outdoor activity friend |
| ET | Emma Thompson | Technology peer; Christian friend; culture and photography friend |

Each fixture directory is named after its internal `identity_id` (for example, [`Identities/AP`](Identities/AP)). The Identity Repository resolves that ID directly to the directory without scanning files. The three source files and optional test context use the same ID prefix:

- `XX-identity.json`: biographical details and approved `personas`. Each entry has a `name` matching a named preference affinity and one AI-generated `description` inferred from preferences. The synthetic profiles assume approval for the persona names in their legacy test context.
- `XX-test-context.json` (optional, legacy): scripted persona narratives kept for existing consumers and baseline comparisons, outside the identity lineage model. They are not required input or evidence for matching or semantic derivation.
- `XX-properties.json`: identity-owned preferences (kinds `interest`, `want`, `value`, `boundary`). An affinity entry with `"persona": ""` applies to the identity as a whole; named entries preserve context-specific affinities and the scripted baseline. An empty `personas` array records no scoped affinity. Derived embeddings and model metadata belong to the QFF Repository, not identity source files.
- `XX-relations.json`: known contacts referenced by their identity IDs, with `topics_shared` and `topics_private` lists.

Initials are readable fixture identifiers used consistently across files and references. Production identifiers remain opaque. Concept and kind embeddings are generated with Azure AI Foundry `text-embedding-3-small`; see [persona_preference_embedding_model.md](persona_preference_embedding_model.md).

Known-contact links are reciprocal, while topic choices belong to each owner and can differ by direction. `topics_shared` represents simulated disclosures; `topics_private` represents explicit preferences to keep a topic private from that contact. Unlisted topics are unknown. These lists provide inputs for [social-context and persona discovery](socialContextPersonaDiscovery.md), separate from the soft conversation-fit scores proposed in [relationPreferences.md](relationPreferences.md).

## Interaction loop

The simulation proceeds through the following stages:

1. **Build profile:** Capture stated preferences, boundaries, questions and answers without requiring a persona.
2. **Set current intent (optional):** Say what kind of conversation or connection would be welcome now. Skip this step if there is no particular goal.
3. **Discover:** In the proposed flow, the Matcher suggests concrete connection opportunities using eligible evidence and explains them using only the requester's own data or permitted de-identified aggregates. A suggestion grants no permission to disclose.
4. **Send clarification question:** If interested, write or re-use a question and send it to a match or set of matches
5. **Exchange questions:** Both people choose questions that test compatibility without exceeding their current trust level
6. **Build trust:** Reciprocal answers unlock deeper question categories or additional profile details
7. **Reassess:** Either person can continue, change the connection goal, pause or end the interaction
8. **Save connection:** Connections save on Quest can be re-used without knowing personal contact details
9. **Disclose Details:** Before landing, each person may choose to enable contact details disclosure. This then sends it to the other person's saved contact
10. **Sync:** After landing each person may tell their Quest app to synchronise online the information it received. Continuing communication is possible if both parties synchronised online

## Suggested simulation mechanics

### Time and attention

Each interaction consumes a portion of the two-hour flight. People cannot deeply explore every match, so poor choices have an opportunity cost.

### Trust state

Each pair has a private trust state that changes according to reciprocity, consistency, respect for boundaries and mutually useful exchanges. Trust should not be exposed as a simplistic public score.

### Question cost

Questions can vary by:

- time required to answer
- sensitivity
- information value
- persona relevance
- risk of reducing trust

### Match confidence

Matcher can show confidence as low, medium or high, accompanied by the reasons for the match without sharing information from one person to another.

### Consent gates

Identity, private answers and contact details remain protected behind separate mutual-consent gates. Agreeing to chat does not imply agreement to disclose everything.

## Success conditions

A connection is successful when:

- both people independently choose to meet in person
- contact details are exchanged by mutual consent

Secondary measures may include:

- quality of the final connection rather than number of contacts
- accuracy of the initial match explanation
- balanced participation in the exchange
- respect for privacy and consent
- whether the connection remains mutually valuable after more information is shared

## Design decisions

### Test locations

- Put Vitest tests in the owning workspace's `vitest/` folder, or `QFF/vitest/` for tests owned by QFF itself. Use `*.test.ts` (or `*.test.mts`), as matched by the [root Vitest config](../../vitest.config.ts). The folder name follows the other workspaces; Vitest discovers tests by filename.
- Put Playwright browser tests in the component's `pwtests/` folder and name them `*.spec.ts`. The [root Playwright config](../../playwright.config.ts) matches `*.spec.ts` and `*.setup.ts` (and their `.mts` equivalents) under `pwtests/`.
- Existing QFFViz browser checks in `tests/` use `node:test` to launch Playwright and are not discovered by the root Playwright runner. Follow the folder convention when replacing those checks during the redesign.

### Phase 1 repository checks

Run the repository tests and save the Vitest JSON result:

```powershell
pnpm exec vitest run module/QFF/vitest --reporter=default --reporter=json --outputFile="$env:TEMP\qff-vitest-results.json"
```

The bulk-load test writes performance metrics to `%TEMP%\qff-repository-performance.json` by default. Generate a combined test and performance summary with:

```powershell
node module/QFF/vitest/report.mjs "$env:TEMP\qff-vitest-results.json" "$env:TEMP\qff-repository-performance.json"
```

The QFF integration test indexes only identity/preference IDs and source revisions; full source profiles remain owned by Identity Repository.

### Embedding text changes invalidate vectors

The standard practice for every text-derived embedding is to clear its vector whenever its source text changes. A vector must not continue to represent text that has been edited.

Whenever embeddings are refreshed, all current embedding input texts are compared against the cache to verify that they still match their vectors, including changes made outside the normal editing workflow. All stale embeddings are then refreshed, reusing a matching cached vector where available or generating a new embedding otherwise.

Changing submode weights does not invalidate the submode embeddings because their text is unchanged; it requires recalculating the parent mode's weighted average.

### Single interest-mode document

[interest-modes.json](interest-modes.json) holds mode display descriptions, calculated mode vectors, and arrays of submodes with editable text and weights, embedded vectors, and their exact embedding input text. Submodes are embedded from their exact text only, without a parent-mode prefix. Refresh invalidates legacy prefixed inputs, updates submode vectors, then automatically calculates and persists all parent averages offline. The separate offline `calculate-mode-vectors.ts` script remains available for weight-only changes. Existing scoring views continue to consume mode descriptions and vectors through the same API.

## Core design question

What design optimally help many compatible strangers discover one another and build authentic, reciprocal trust within two hours, without pressuring either person to surrender privacy, identity or control?
