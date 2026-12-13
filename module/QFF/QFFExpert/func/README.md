# QFF Expert Func

The fixture research coordinator is implemented: natural-language criteria → Matcher, and selected identity questions → IDT. It returns grounded findings for the Expert AG Grid UI. See the [API and dataset rules](./api-specification.md) and [agreed architecture](../design-architecture.md).

Expert accesses neither Identity Repository nor identity files directly. Research does not modify identity sources. Explicit Save persists definition JSON and versioned result snapshots through QFF Repository; see [storage and failure rules](../saved-research.md).

## Run

Copy `local.settings.json.example` to the ignored `local.settings.json`. Start Azurite, Identity Repository (7181), QFF Repository (7182), IDT (7183) and Matcher (7192), configuring the existing AI providers in IDT and Matcher. Expert has no provider key of its own.

```sh
pnpm --dir module/QFF/QFFExpert/func start
```

Expert listens on `http://127.0.0.1:7191`. Health: `/api/v1/health`.

```sh
pnpm --dir module/QFF/QFFExpert/func build
pnpm --dir module/QFF/QFFExpert/func test
```

One synchronous research operation per process, two concurrent IDT workers, explicit partial failures, no automatic paid retries. Health does not test downstream provider availability. See the API specification for prototype limits and the browser verification command in the UI README.

Expert configurations are stored through QFF Repository in its existing LanceDB dataset. Legacy agent JSON files are migration inputs/backups only. See [configuration CRUD, migration and verification](../expert-storage.md).
