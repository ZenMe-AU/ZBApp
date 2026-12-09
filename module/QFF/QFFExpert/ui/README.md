# QFF Expert UI

The fixture research UI is implemented with TypeScript, Vite and AG Grid, following existing QFF UI conventions. The browser calls only Expert Func.

- Enter natural-language criteria and start a new search.
- Choose **Find more people** to add candidates or **Narrow current candidates** to ask current twins about new criteria.
- Inspect matching explanations, exact evidence, source revisions and information gaps in the detail panel.
- Select rows and **Ask selected twins** to enrich the table without filtering it.
- Review excluded rows and failures through the table filter. Earlier findings are retained after failed follow-ups.

Choose **Save** to name and persist the current research. **Saved research** lets you select an earlier version, reopen it after reload, and continue. Save again to add a version. Opening saved results does not rerun AI; new search/query actions read current information. Unsaved changes are not recovered after reload. See the [precise update and failure rules](../func/api-specification.md).

Search, expansion, narrowing and twin questions show a fixed progress row. Its percentage is explicitly **estimated**, rising from 1% to at most 90% while waiting; only a completed response reaches 100%. A failed request stops below 100%, and a completed response with failed identity checks is labelled accordingly. This is elapsed-time feedback, not actual completed-identity counts or remaining-time prediction. Reduced-motion settings are respected.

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

With the UI running, `node module/QFF/QFFExpert/ui/progress-check.mjs` checks loading, long waits, completion, retry, errors, stable layout and reduced motion on desktop/mobile using intercepted synthetic responses (no AI calls). Set `QFF_EXPERT_UI_URL` to test another local UI URL.
