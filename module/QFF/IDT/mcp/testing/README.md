# Digital Twin testing guide

Run commands from the repository workspace root. Tests below use synthetic data;
none should write a conversation into an existing user's profile.

## 1. Mock tests — no Azure calls

```sh
pnpm --dir module/QFF/IDT/func build
pnpm --dir module/QFF/IDT/mcp test
```

`tests/http-fixture.ts` starts a temporary HTTP Repository with synthetic records.
`tests/flow.test.ts` supplies a fake AI response function: it asks for a tool, reads
the real MCP result, then returns a predetermined answer/review. The MCP SDK and
HTTP transport are real, but AI responses are simulated. These tests verify
wiring, filters, paging, revision checks, invalid calls and answer verification;
they do not measure real-model understanding. No Azure credentials or running app
servers are required. The test services close automatically.

## 2. Browser mock test — no Azure calls

With Azure Functions Core Tools, dependencies, a supported Chrome installation,
and local storage emulator configured as in the app:

```sh
pnpm --dir module/QFF/IdentityRepository build
pnpm --dir module/QFF/IDT/func build
QFF_TEST_MCP=1 node module/QFF/QFFIdentity/digital-twin-browser-check.mjs
```

The test creates temporary JSON files and starts its own Repository, IDT, and UI
on test ports. A fake model returns controlled answers. It exercises the browser,
real read tools, activity display, citations, retries and profile switching. It
closes its processes and removes the temporary data afterward. Without
`QFF_TEST_MCP=1`, the same check exercises the direct REST path.

## 3. Live Azure comparison — paid model calls

```sh
node module/QFF/IDT/mcp/testing/compare-flows.ts
```

This uses the existing Azure configuration in IDT's local settings and your normal
Azure credentials. It creates a temporary profile with eight preferences and
starts a real Repository on an unused local port.

The script asks the same five questions in each mode:

1. Mini golf versus screen golf.
2. Wanting to try hiking versus already enjoying it.
3. Morning versus evening coffee preferences.
4. Whether mini-golf enjoyment establishes outdoor-golf enjoyment.
5. A weekend recommendation based on the conversation.

The direct mode sets `IDT_MCP_ENABLED=0`; MCP mode sets it to `1` only in the script's
request configuration. Your app settings file is not edited. Each mode keeps its
own five-turn conversation history in memory. The order alternates between modes.

The script measures each Azure response's usage, call count, cache usage and
elapsed time, including independent review. It calls the IDT functions directly,
so browser rendering and history persistence are not timed. There is no automatic
paid retry. It checks that fixture files were unchanged and cleans up afterward.

Results are written to:

```text
module/QFF/IDT/mcp/reports/flow-comparison.json
```

Rerunning overwrites this JSON. The Markdown report is a manually reviewed snapshot
of the previous run; it does not update automatically. Inspect every response for
meaning and citation quality: a successful API response is not an accuracy score.

## Viewing the code

In the local Identity UI, select a profile and open **View my digital twin**.
Choose **View test code**, then select a file. This is a read-only development
viewer. It cannot edit files or run tests and is not included as a production UI
feature. Local settings, credentials, and user JSON files are not viewer options.
