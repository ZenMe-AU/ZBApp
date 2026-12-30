# QFF handoff — macOS

Updated 2026-12-30. Working branch: **`josh_mcp`**.
Repository: `https://github.com/ZenMe-AU/ZBApp.git`.
Use the GitHub account **JK76761** with access to this repository.

## 1. What is implemented

- IdentityRepository owns the read-only MCP server at `/api/mcp` on port 7181.
- IDT is a Streamable HTTP client, with Azure AI generation and independent review.
- Read tools: `read_profile`, `read_preferences`, `read_observations`. Typed inputs
  and outputs, stored-field filters, pagination, revision checks and source citations.
- Existing REST APIs and the direct IDT path remain. `IDT_MCP_ENABLED=0` selects
  direct mode; the current configuration and new template use `1`.
- Digital Twin shows actual tool activity. Its development-only **View test code**
  dialog displays mock tests, live comparison code, schemas and the benchmark report.
- Old `QFF/McpTools` was removed. Active files are under `IdentityRepository/mcp`
  and `IDT/mcp`.
- No Matcher/Buddy MCP migration, write tools, new authentication middleware,
  database redesign or semantic search was added. This remains local fixture code.

Start with [architecture diagrams](IDT/diagram.md),
[Repository MCP](IdentityRepository/mcp/README.md),
[IDT client](IDT/mcp/README.md), and
[testing guide](IDT/mcp/testing/README.md).

## 2. What transfers through Git and what does not

Git carries source code, schemas, tests, documentation, templates, and the synthetic
benchmark report. It does not carry `local.settings.json`, installed dependencies,
build output, the current ignored local database, or browser localStorage.

A separate **private local-state archive** was prepared on the old Mac outside the
repository. It contains current settings, the full local `Identities` directory
(including changed/ignored files), the local QFF Repository `.data` database when
present, and local `.claude` settings. It is a plain archive, not encrypted, and may
contain personal data or credentials. Transfer it directly between your own Macs;
do not commit or attach it to a public issue. See its companion manifest/checksum.

Azure and GitHub login sessions are not copied. Sign in again on the new Mac.
The source machine's running processes are not transferred.

## 3. Install tools on the new Mac

Tested development versions: Node **24.20.0**, pnpm **11.22.0**, Azure Functions Core
Tools **4.15.1**. Use Node 24 for direct TypeScript test execution. Do not copy
`node_modules` from another machine or CPU architecture.

With Homebrew already installed:

```sh
brew install git gh node@24 azure-cli
brew tap azure/functions
brew install azure-functions-core-tools@4
export PATH="$(brew --prefix node@24)/bin:$PATH"
npm install -g pnpm@11.22.0
node --version
pnpm --version
func --version
az version
```

Add the Node PATH line to your shell configuration if Node 24 is not already your
default. These commands do not require replacing your HOME or old worktree paths.
Install Chrome if you want to run the browser checks (they use the Chrome channel).

Official installation references:
[Azure CLI for macOS](https://learn.microsoft.com/en-us/cli/azure/install-azure-cli-macos)
and [Azure Functions Core Tools](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local).

## 4. Clone and install

```sh
gh auth login --hostname github.com --git-protocol https --web
gh auth status
# If multiple accounts exist, select the repository-authorized account:
gh auth switch --hostname github.com --user JK76761
gh auth setup-git
git clone --branch josh_mcp https://github.com/ZenMe-AU/ZBApp.git
cd ZBApp
pnpm install --frozen-lockfile
```

Confirm `git branch --show-current` prints `josh_mcp`. A normal clone is enough;
you do not need to reproduce the old Mac's worktree folder name. For an existing
checkout, inspect local changes before switching/pulling; do not reset them.

## 5. Restore local data and settings

Before starting services on a **fresh clone**, copy the private archive to your
new Mac and extract it from the repository root:

```sh
# Replace this example with the actual archive location.
tar -xzf "$HOME/Downloads/private-local-state.tar.gz" -C "$PWD"
node module/QFF/scripts/setup-local.mjs
```

Extraction restores files at their original relative paths, including tracked
fixture changes. It therefore makes the working tree dirty in `Identities`, as on
the old Mac. Use a fresh clone or back up any new-machine changes first. The setup
script creates only missing settings files; it never overwrites restored files.

If you do not transfer the archive, run the setup script anyway. You will use the
tracked/demo data rather than the old machine's latest local data. A missing QFF
Repository `.data` is initialized from the existing demo by its start command.

The settings examples now point Buddy, IDT and Matcher inference at Azure
`gpt-4.1-mini`; embeddings use `text-embedding-3-small`. Existing Azure access is
required. An empty API key selects the normal Azure credential path.

```sh
az login
az account list --output table
# Select the subscription with access to qff-embed-dev-er04l if needed:
az account set --subscription "<subscription-name-or-id>"
```

The restored settings were checked for old `/Users/...` and `/tmp/...` paths;
none were found. Custom future paths still need to be updated manually.

## 6. Start services

Run each long-running command in a separate terminal, from the repository root.
First start local Azure storage:

```sh
pnpm exec azurite --silent --location "$HOME/.qff/azurite"
```

Then start the backends:

| Command | Port | Role |
|---|---:|---|
| `pnpm --dir module/QFF/QFFRepository start` | 7182 | Local index and result storage |
| `pnpm --dir module/QFF/IdentityRepository start` | 7181 | Profiles, Buddy and MCP server |
| `pnpm --dir module/QFF/IDT/func start` | 7183 | Digital Twin and MCP client |
| `pnpm --dir module/QFF/QFFMatcher/func start` | 7192 | Existing Matcher |
| `pnpm --dir module/QFF/QFFExpert/func start` | 7191 | Existing Expert |

Start the screens you need:

| Command | URL |
|---|---|
| `pnpm --dir module/QFF/QFFIdentity dev` | http://127.0.0.1:5181 |
| `pnpm --dir module/QFF/QFFExpert/ui dev` | http://127.0.0.1:5191 |
| `pnpm --dir module/QFF/QFFViz dev --host 127.0.0.1` | http://127.0.0.1:5180 |
| `pnpm --dir module/QFF/QFFModeler dev --host 127.0.0.1` | http://127.0.0.1:5182 |
| `pnpm --dir module/QFF/QFFLineage dev` | http://127.0.0.1:5188 |

For just Digital Twin: Azurite, IdentityRepository, IDT, Identity UI are the core
components. QFF Repository is also needed when the restored index-sync setting is
on. All backend start commands build their required workspace packages.

Open Identity, select a profile, then **View my digital twin**. **Activity details**
shows real read-tool calls; **View test code** opens the read-only developer viewer.
The developer viewer is absent from production builds.

## 7. Verify without paid model calls

```sh
pnpm --dir module/QFF/IdentityRepository build
pnpm --dir module/QFF/IDT/func build
pnpm --dir module/QFF/IdentityRepository test
pnpm --dir module/QFF/IDT/func test
pnpm --dir module/QFF/IDT/mcp test
node --test module/QFF/QFFIdentity/src/digital-twin-history.test.ts module/QFF/QFFIdentity/src/digital-twin-stream.test.ts
pnpm --dir module/QFF/QFFIdentity build
QFF_TEST_MCP=1 node module/QFF/QFFIdentity/digital-twin-browser-check.mjs
```

The automated suites last passed **130 tests** (103 Repository, 14 IDT, 7 HTTP MCP,
6 browser-history/stream unit tests). Browser checks also passed in direct and MCP
modes. Tests create temporary data; they do not edit existing profiles.

For a basic service check:

```sh
curl http://127.0.0.1:7181/api/v1/health
curl http://127.0.0.1:7183/api/v1/health
```

MCP is a protocol endpoint requiring initialization and fixture context; simply
opening `/api/mcp` in a browser is not an adequate MCP test.

## 8. Optional live Azure tests — paid usage

```sh
node module/QFF/IDT/mcp/testing/live-check.ts
node module/QFF/IDT/mcp/testing/compare-flows.ts
```

The comparison runs five turns per mode with synthetic data. It overwrites the raw
JSON report, but the Markdown analysis is a manual snapshot and is not regenerated.
Previous run: direct 16,977 total tokens / 4.19 s average; MCP 33,594 / 6.10 s.
MCP had 13,312 cached input tokens, so token ratio is not a price ratio.
See [the report](IDT/mcp/reports/flow-comparison.md).

## 9. Browser-only chat history

Digital Twin chat history is stored in localStorage under `qff-twin-chats-v1:*`.
It is **not in Git or the private file archive**. If you need it, export it from the
old browser while the Identity app is open at the exact origin you normally use
(e.g. `http://127.0.0.1:5181`; `localhost` is a different origin).

In that page's DevTools Console, this downloads only Twin chat history:

```js
const historyExport = Object.fromEntries(Object.keys(localStorage)
  .filter(key => key.startsWith('qff-twin-chats-v1:'))
  .map(key => [key, localStorage.getItem(key)]));
const exportUrl = URL.createObjectURL(new Blob([JSON.stringify(historyExport)], { type: 'application/json' }));
const exportLink = document.createElement('a');
exportLink.href = exportUrl;
exportLink.download = 'digital-twin-chats.json';
exportLink.click();
setTimeout(() => URL.revokeObjectURL(exportUrl), 1000);
```

Copy that personal JSON directly to the new Mac. On the new Identity page, use this
Console snippet to select the export. It skips keys that already exist:

```js
const historyPicker = document.createElement('input');
historyPicker.type = 'file';
historyPicker.accept = '.json';
historyPicker.onchange = async () => {
  const imported = JSON.parse(await historyPicker.files[0].text());
  for (const [key, value] of Object.entries(imported)) {
    if (key.startsWith('qff-twin-chats-v1:') && typeof value === 'string' && localStorage.getItem(key) === null) {
      localStorage.setItem(key, value);
    }
  }
  location.reload();
};
historyPicker.click();
```

## 10. Known limits / next work

- Observation has a reader and typed tools but no real input files or external
  ingestion pipeline in this fixture. Empty results are expected.
- Tool schema validation is not semantic verification. The benchmark found
  unsupported outdoor-mini-golf elaboration and missing per-claim citations even
  though the independent reviewer approved. Do not claim perfect accuracy.
- First IDT preference read discovers actual records before narrowing filters.
  Some requests therefore still read all small-profile preferences; MCP is not a
  semantic search engine or a guaranteed token optimization.
- Large-profile performance has not been benchmarked. Matcher/Buddy MCP clients
  and write tools are future scope, not already implemented features.
- Keep fixture data, private settings and credentials out of incidental code commits.

Suggested context for the next coding session:

> Read module/QFF/HANDOFF.md and module/QFF/IDT/diagram.md. Work on josh_mcp.
> Repository owns the read-only HTTP MCP server; IDT owns the client. Preserve
> existing REST and fixture data. Keep docs in English. Check the benchmark's
> known reasoning/citation limitations before proposing accuracy improvements.
