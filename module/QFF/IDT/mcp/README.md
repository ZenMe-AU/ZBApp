# IDT Repository MCP Client

IDT is now a **client** of [Identity Repository MCP](../../IdentityRepository/mcp/README.md).
The active MCP server and read tools live in IdentityRepository. IDT keeps the
Azure AI interaction loop, answer validation, and progress events.

[Architecture diagrams](../diagram.md)

## Flow

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}}}%%
flowchart TD
    A["User asks a question"] --> B["Load request metadata"]
    B --> C["AI selects read tools"]
    C --> D["Call Repository MCP"]
    D --> E["Return structured data"]
    E --> F["AI generates answer"]
    F --> G["Validate and review"]
    G --> H["Record and display"]
```

The host first reads minimal context metadata through MCP: name/profile metadata
for preview, or one preference page with limit 1 for research. It retains metadata
but does not preload that page into the model's evidence list. There is no REST
preload of the full source list in MCP mode.

The agent discovers the scope's tools with tools/list, supplies their schemas to
Azure AI, validates the model's arguments, and uses tools/call over Streamable
HTTP. The tools are `read_preferences`, `read_profile`, and `read_observations`;
research exposes preferences only. Each has stored-field filters and pagination.
For its first preference read, IDT exposes only offset/limit, so the model must
first discover actual records before using exact stored-field filters. Subsequent
calls expose the full filter schema. IDs must have appeared in previous reads.
This avoids narrowing to interests and overlooking an unclassified want. The
Repository tools themselves support filters from the first call. The model must
not treat a filtered page or partial retrieval as a complete search.

IDT accumulates the exact evidence returned by successful tool calls for citation
validation and the independent model reviewer. The reviewer also receives the
retrieval filters and page metadata. If source revision or scope changes during
the request, IDT fails the answer rather than mixing snapshots. The next user
retry can read the new revision. Evidence and model rounds have bounded budgets.

## Files

| File | Role |
|---|---|
| [repository-mcp-client.ts](repository-mcp-client.ts) | Connects to the Repository, validates structured outputs, and projects citation sources. |
| [agent.ts](agent.ts) | Tool discovery, model loop, argument checks, evidence accumulation and execution events. |
| [provider.ts](../func/src/provider.ts) | Azure model calls; review remains a separate call without tools. |
| [twin.ts](../func/src/twin.ts) | Context loading, source quotations, answer review. |
| [research.ts](../func/src/research.ts) | Existing preference-only research policy. |
| [idt-observation.ts](../func/src/idt-observation.ts) | Observation metadata checks on the direct path and citation attribution. MCP outputs have their own schemas. |

There is no active `server.ts` or tool registration in this package. The obsolete
standalone PoC has been removed; use the Repository MCP implementation.

## Local use

Run IdentityRepository on 7181, IDT on 7183, and Identity UI on 5181. Open
[Identity](http://127.0.0.1:5181), select a fixture profile, and choose
**View my digital twin**. Set `IDT_MCP_ENABLED=1` in IDT's local settings.
`QFF_IDENTITY_API_URL` identifies the Repository host; the client appends `/api/mcp`.
Disable MCP with `IDT_MCP_ENABLED=0` to retain the original REST-based model path.

This remains local fixture code. No authentication middleware was added. Identity
and scope are host connection parameters, not model tool arguments. Loopback and
existing fixture restrictions remain; do not treat this as production auth.

The UI shows friendly progress and expandable **Activity details** with actual
read-tool names. Progress is request-local, contains no model reasoning or source
payloads, and is not saved in browser history. The final answer is released only
after existing validation. A follow-up recording failure may return the verified
answer with its existing persistence notice. Fixed privacy refusals retain their
existing path. Disconnecting the browser stops delivery but may not stop the
server's remaining work.

## Verification

```sh
pnpm --dir module/QFF/IDT/func build
pnpm --dir module/QFF/IDT/mcp test
pnpm --dir module/QFF/IDT/func test
node --test module/QFF/QFFIdentity/src/digital-twin-stream.test.ts
QFF_TEST_MCP=1 node module/QFF/QFFIdentity/digital-twin-browser-check.mjs
```

HTTP tests cover strict inputs, output validation, missing data, pagination,
read-only discovery, scope restrictions, evidence review and revision changes.
They use a synthetic Repository HTTP fixture and a simulated model; the browser
check exercises the actual Azure Functions endpoint with temporary JSON files.
Live Azure verification is a separate check and uses synthetic data.
