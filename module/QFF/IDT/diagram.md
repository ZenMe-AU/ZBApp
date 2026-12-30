# IDT and Identity Repository MCP

The active MCP server and read tools live in **IdentityRepository**. IDT owns an
HTTP MCP client and the Azure AI loop. Diagram labels are short to avoid clipping;
implementation details and file links appear below.

## 1. Current ownership

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}}}%%
flowchart TD
    A["Digital Twin UI"] --> B["IDT agent"]
    B --> C["Repository MCP client"]
    C --> D["Repository MCP endpoint"]
    D --> E["Read tools"]
    E --> F["Internal reader"]
    F --> G["User JSON files"]
```

The client connects over Streamable HTTP to the existing Repository host on port
7181, path `/api/mcp`. Tool handlers call internal functions directly. They do not
make HTTP calls back to the Repository's own REST endpoints. REST remains available
with its previous routes and response shapes.

## 2. Original flow — no MCP

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}}}%%
flowchart TD
    A["User asks a question"] --> B["IDT loads REST sources"]
    B --> C["Send question and sources"]
    C --> D["AI generates answer"]
    D --> E["Validate and review"]
    E --> F["Record and display"]
```

This path remains available with `IDT_MCP_ENABLED=0`. The host supplies all permitted
sources in the initial model request. Repository filtering is based on identity
and scope, not semantic question matching.

## 3. Previous PoC — MCP inside IDT

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}}}%%
flowchart TD
    A["IDT loads REST sources"] --> B["Store local snapshot"]
    B --> C["AI requests tool"]
    C --> D["Local MCP returns data"]
    D --> E["AI generates answer"]
```

The previous IDT in-memory server only returned a preloaded snapshot through
`get_twin_sources`. It had no network endpoint. That server is no longer the active
IDT implementation. The obsolete standalone demo has been removed.

## 4. Current flow — Repository MCP

```mermaid
%%{init: {"flowchart": {"htmlLabels": false}}}%%
flowchart TD
    A["User asks a question"] --> B["Read context metadata"]
    B --> C["AI selects read tools"]
    C --> D["IDT calls Repository MCP"]
    D --> E["Filter stored records"]
    E --> F["Return typed results"]
    F --> G["AI generates answer"]
    G --> H["Validate and review"]
    H --> I["Record and display"]
```

IDT first reads minimal metadata through MCP to establish identity, settings,
revision, and coverage counts. It then lists the available tools and sends their
schemas with the question to Azure AI. IDT initially exposes only pagination for
preferences; stored-field filters become available after the first successful
preference read, and ID filters use previously returned IDs. The model requests reads; IDT validates
arguments and executes them over HTTP. The Repository selects fields and records
using existing data, returning structured records and pagination metadata.

The initial preview read asks for name only; research reads at most one preference
to obtain metadata and does not preload that evidence into the model. Subsequent
model tool calls perform the evidence retrieval. There is no full REST preload in
MCP mode. Internal Repository reads may still load full files before filtering.

IDT accumulates the exact tool-returned evidence for citation checks and independent
AI review. A changed revision aborts the response rather than mixing old and new
sources. Retrieval filters and page information are also available to the reviewer.

## 5. Read tools and filters

| Tool | Supported filters |
|---|---|
| `read_profile` | Requested stored fields; detailed fields require the existing profile setting. |
| `read_preferences` | Stored kind, want_type, exact persona, previously retrieved preference IDs. |
| `read_observations` | Exact source_type, input_type and active status. |

All tools support offset and limit (default 25, maximum 100). Results report total,
excluded_by_filters, has_more and next_offset. No food/sports category or new fact
is inferred. Missing want_type, empty personas, zero and negative affinities remain
unchanged. A filtered or partial result cannot prove absence from the whole profile.

## 6. What changed?

| Responsibility | Previous IDT MCP | Repository MCP |
|---|---|---|
| Server ownership | IDT process | IdentityRepository process |
| Transport | In-memory | Stateless Streamable HTTP with JSON responses |
| Tool behavior | Return prepared snapshot | Call internal reader and filter structured results |
| IDT role | Client and server | Client and AI orchestration |
| REST API | Used for preload | Preserved; direct mode still uses it |
| Evidence verification | Preloaded context | Exact tool-returned evidence at one revision |

This remains read-only local fixture functionality. No new authentication
middleware, Matcher/Buddy migration, write tools, database redesign, or semantic
search is included. Existing fixture restrictions and answer review remain. MCP
itself does not guarantee reasoning accuracy; limited retrieval still requires
careful model interpretation and review.

## 7. Code map

| File | Role |
|---|---|
| [IDT index.ts](func/src/index.ts) | User requests, response progress, recording lifecycle. |
| [IDT twin.ts](func/src/twin.ts) | Context loading and answer/citation verification. |
| [IDT provider.ts](func/src/provider.ts) | Azure AI calls and direct/MCP selection. |
| [IDT client](mcp/repository-mcp-client.ts) | HTTP connection, output schemas and evidence projection. |
| [IDT agent](mcp/agent.ts) | Discovery, model tool loop, evidence collection. |
| [Repository endpoint adapter](../IdentityRepository/src/mcp-endpoint.ts) | Azure Functions to Web Request/Response adapter. |
| [Repository MCP transport](../IdentityRepository/mcp/endpoint.ts) | Stateless SDK transport and cleanup. |
| [Repository MCP server](../IdentityRepository/mcp/server.ts) | Read-tool registration. |
| [MCP schemas](../IdentityRepository/mcp/schemas.ts) | Typed inputs, outputs and pagination. |
| [MCP data projection](../IdentityRepository/src/mcp-data.ts) | Structured projection from the shared snapshot. |
| [Shared reader](../IdentityRepository/src/twin-source.ts) | Existing read/selection logic; REST wrapper preserved. |

Failed validation does not release an answer. Existing fixed privacy refusals
retain their separate path. A follow-up recording failure can return an already
verified answer with the existing persistence warning.
