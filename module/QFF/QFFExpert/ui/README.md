# QFF Expert UI

The fixture research UI is implemented with TypeScript, Vite and AG Grid, following existing QFF UI conventions. The browser calls only Expert Func.

- Enter natural-language criteria and start a new search.
- Choose **Find more people** to add candidates or **Narrow current candidates** to ask current twins about new criteria.
- Inspect required/preferred criteria, matched/unmatched/unknown assessments and information gaps in the detail panel. Exact evidence expands on demand; internal source IDs and revisions stay out of the customer interface.
- Select rows and **Ask selected twins** to enrich the table without filtering it.
- Normal results show confirmed matches only. Technical diagnostics are available in the browser developer console under **[QFF Expert]**, not in the application controls. A failed follow-up retains the earlier confirmed match; a failed narrowing is not presented as a confirmed match for the new criteria.
- **Save Expert** persists the name, matching criteria and minimum match percentage in QFF Repository’s existing LanceDB. Selecting an Expert restores these values, including in a different browser. Reset starts a new unsaved configuration at 80%; Delete Expert is available in the save dialog. See [Expert storage](../expert-storage.md). The full-width question grows with its content and can be resized vertically.

Choose **Save** to name and persist the current research. **Saved research** lets you select an earlier version, reopen it after reload, and continue. Save again to add a version. Opening saved results does not rerun AI; new search/query actions read current information. Unsaved changes are not recovered after reload. See the [precise update and failure rules](../func/api-specification.md).

Search, expansion and narrowing show compact progress while a request runs. In Expert it sits immediately after Save Expert on desktop; controls wrap on small screens. Its percentage is explicitly **estimated**, rising from 1% to at most 90% while waiting. Progress disappears when the request finishes; the confirmed match count occupies that space. This is elapsed-time feedback, not completed-identity counts or a remaining-time prediction. Reduced-motion settings are respected.

Ask twin follows QFF Identity's Twin chat layout: right-aligned question bubbles, named twin replies, collapsed sources and information gaps, and an anchored composer below the scrolling conversation. Pending replies show animated dots instead of a percentage. Enter sends, Shift+Enter adds a line, and IME confirmation does not send. Failed replies offer an explicit retry without removing previous matches. Group replies remain attributed to each twin; selecting one person shows only that person's conversation. Completed turns are reconstructed from the existing Research steps, so Save/reopen restores them without another AI call. Expert conversations remain in the current workspace until reset/reload; no additional browser or database chat store was added.

This is a presentation change. Requests still send the current criteria, question and selected IDs through Expert's existing research API to IDT; earlier displayed turns are not sent as conversational context. It does not import the owner's private Twin API or Buddy memory, change matching, or enable streaming.

Developer console groups retain the returned interpretation, metrics (including token usage only when supplied), candidate IDs/statuses, warnings and failure reasons. Browser request duration is recorded for live calls; reopened research logs its saved API metrics. Full profiles and source evidence are not copied into console logs. Ordinary users receive short recovery guidance, and an incomplete search with no confirmed rows is distinct from a completed search with no matches. Save/load errors use the same separation. Research snapshots still retain all returned findings, including unknowns and failures; display filtering does not change backend matching or Missing Info registration.

Access remains the existing local fixture-only API restriction. Moving diagnostics to developer tools is presentation separation, **not role-based authorization**. Production diagnostic permissions remain deferred; no new security or persistence architecture is introduced here.

## Run

Start the [Expert backend and its dependencies](../func/README.md), then:

```sh
pnpm --dir module/QFF/QFFExpert/ui dev
```

Open `http://127.0.0.1:5191`. `QFF_EXPERT_API_URL` optionally overrides the default Expert URL `http://127.0.0.1:7191` for Vite.

## Verification

```sh
pnpm --dir module/QFF/QFFExpert/ui build
pnpm --dir module/QFF/QFFExpert/ui test
pnpm --dir module/QFF/QFFRepository build
pnpm --dir module/QFF/IdentityRepository build
pnpm --dir module/QFF/IDT/func build
pnpm --dir module/QFF/QFFMatcher/func build
pnpm --dir module/QFF/QFFExpert/func build
pnpm --dir module/QFF/QFFExpert/ui test:browser
```

Browser verification requires existing Azure Functions Core Tools, Azurite and Playwright Chrome. It runs disposable synthetic identities with a synthetic provider: no real user files or paid AI calls. Versioned save/reopen, lost-response retry deduplication and source isolation use a disposable real LanceDB dataset. Ports 17281/17282/17283/17291/17292/15291 must be free. Desktop/mobile screenshots are written to `/tmp/qff-expert-desktop.png` and `/tmp/qff-expert-mobile.png`.

With the UI running, `node module/QFF/QFFExpert/ui/progress-check.mjs` checks loading, long waits, completion, retry, errors, stable layout and reduced motion on desktop/mobile using intercepted synthetic responses (no AI calls). It also covers accumulated chat turns, recipient isolation, keyboard/IME input, collapsed evidence and long replies with a stationary composer. Set `QFF_EXPERT_UI_URL` to test another local UI URL.

The customer-facing results table shows name, match percentage (Expert) and why the person matched, without a redundant status column. Search fields have visible question labels; the results area keeps its available viewport height regardless of result count, with long lists scrolling inside the grid. The detail panel keeps information coverage beside the score to avoid implying that unknown criteria were confirmed. Evidence and interpretation expand on demand. Digital-twin follow-up is available from the Ask twin tab.

For alternative audiences, the detail table initially shows only criteria used for the selected match. Other alternatives remain expandable. Coverage is explicitly scoped to that match, not every condition from every audience; original findings remain in API responses and saved snapshots.

### Preference-only matching

Searches use interests, wants, values and boundaries. An attribute-only Expert search such as “Who lives in Brisbane?” shows “Search by preferences” with no confirmed rows; “Who wants to live in Brisbane?” is an eligible preference question. The UI does not score residence or student status. Existing saved Experts remain selectable; rerun searches to apply the new policy. Old Research snapshots retain their historical results.
