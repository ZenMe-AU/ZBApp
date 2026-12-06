# QFF Architecture Diagrams

## 1. System Component Topology

```mermaid
graph TB
    subgraph Users["👥 Users & Stakeholders"]
        IdentityUser["Identity User<br/>(view/edit/approve own profile)"]
        Analyst["Data Analyst<br/>(authorized cross-identity access)"]
        Operator["Platform Operator<br/>(admin tooling)"]
    end

    subgraph UIs["🖥️ User Interfaces"]
        QFFIdentity["QFFIdentity<br/>(profile editor + AI Buddy)"]
        QFFMatcher["QFFMatcher<br/>(match requester)"]
        QFFViz["QFFViz<br/>(analyst analytics)"]
        QFFModeler["QFFModeler<br/>(model curation)"]
        QFFLineage["QFFLineage<br/>(lineage viewer)"]
    end

    subgraph Services["⚙️ Backend Services"]
        IdentityAPI["Identity Repository API<br/>(Node.js Azure Functions)"]
        QFFAPI["QFF Repository API<br/>(Node.js Azure Functions)"]
        MatcherService["Matcher Service<br/>(Phase 2)<br/>(Azure Functions)"]
        DerivationService["Semantic Derivation Service<br/>(Phase 2)<br/>(Node.js Azure Functions)"]
    end

    subgraph Data["💾 Data Storage"]
        IdentityJSON["Identity Repositories<br/>(JSON per identity)<br/>module/QFF/Identities/"]
        LanceDB["QFF Repository<br/>(LanceDB)<br/>QFF-owned derived data only"]
    end

    %% User to UI connections
    IdentityUser -->|interact| QFFIdentity
    IdentityUser -->|request matches| QFFMatcher
    Analyst -->|analyze + cleanse| QFFViz
    Analyst -->|curate model| QFFModeler
    Analyst -->|view lineage| QFFLineage
    Operator -->|admin| VSCode["VSCode/Tooling"]

    %% UI to Service connections
    QFFIdentity -->|profile ops| IdentityAPI
    QFFIdentity -->|reference| QFFAPI
    QFFMatcher -->|match request| MatcherService
    QFFViz -->|read/write identity| IdentityAPI
    QFFViz -->|read/write QFF data| QFFAPI
    QFFModeler -->|read preferences| IdentityAPI
    QFFModeler -->|read/write concepts| QFFAPI
    QFFModeler -->|trigger runs| DerivationService
    QFFLineage -->|read OpenLineage events| EventFiles["Event JSON files"]

    %% Service to Data connections
    IdentityAPI -->|read/write JSON| IdentityJSON
    QFFAPI -->|read/write| LanceDB
    MatcherService -->|read via API| IdentityAPI
    MatcherService -->|read/write via API| QFFAPI
    DerivationService -->|read via API| IdentityAPI
    DerivationService -->|write via API| QFFAPI

    %% Styling
    classDef user fill:#e1f5ff,stroke:#01579b,stroke-width:2px
    classDef ui fill:#fff3e0,stroke:#e65100,stroke-width:2px
    classDef service fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef data fill:#e8f5e9,stroke:#1b5e20,stroke-width:2px
    
    class IdentityUser,Analyst,Operator user
    class QFFIdentity,QFFMatcher,QFFViz,QFFModeler,QFFLineage ui
    class IdentityAPI,QFFAPI,MatcherService,DerivationService service
    class IdentityJSON,LanceDB data
```

---

## 2. Identity Repository API Boundaries

```mermaid
graph LR
    subgraph Customer["👤 Customer Operations"]
        EditProfile["Edit Profile"]
        EditPrefs["Manage Preferences"]
        ApproveBuddy["Review/Approve Buddy Proposals"]
    end

    subgraph Analyst["👥 Analyst Operations"]
        ReadAll["Read All Profiles"]
        CleanseData["Cleanse Data"]
    end

    subgraph API["Identity Repository API"]
        ProfileEndpoints["GET/POST/DELETE /profiles<br/>GET/PATCH /profiles/{id}/identity"]
        PrefEndpoints["GET/POST/PUT/DELETE<br/>/profiles/{id}/preferences"]
        ContactEndpoints["GET/POST/PATCH<br/>/profiles/{id}/contacts"]
        BuddyEndpoints["GET/POST/DELETE<br/>/profiles/{id}/buddy/*<br/>/profiles/{id}/buddy/approvals"]
    end

    subgraph Storage["JSON File Storage"]
        IdentityJSON["{id}-identity.json<br/>biographical + personas"]
        PropsJSON["{id}-properties.json<br/>preferences + affinities"]
        RelJSON["{id}-relations.json<br/>contacts + topic sharing"]
        BuddyJSON["{id}-buddy.json<br/>conversations + pending"]
        BuddyArchive["{id}-buddy-archive.json<br/>approved/dismissed lifecycle"]
    end

    Customer -->|GET/PUT/DELETE| PrefEndpoints
    Customer -->|POST buddy/messages| BuddyEndpoints
    Customer -->|POST buddy/approvals| BuddyEndpoints
    Analyst -->|GET| ProfileEndpoints
    Analyst -->|GET/PUT| PrefEndpoints
    Analyst -->|GET/PUT| ContactEndpoints
    
    PrefEndpoints -->|atomic write<br/>with revision check| PropsJSON
    PrefEndpoints -->|reference| BuddyJSON
    ProfileEndpoints -->|read/write| IdentityJSON
    ContactEndpoints -->|read/write| ContactJSON["contacts/<contact-id>-*.json"]
    BuddyEndpoints -->|save conversations| BuddyJSON
    BuddyEndpoints -->|create approved pref| PropsJSON
    BuddyEndpoints -->|mark superseded| PropsJSON
    BuddyEndpoints -->|archive decision| BuddyArchive

    classDef customer fill:#c8e6c9,stroke:#2e7d32,stroke-width:2px
    classDef analyst fill:#bbdefb,stroke:#1565c0,stroke-width:2px
    classDef api fill:#ffe0b2,stroke:#e65100,stroke-width:2px
    classDef storage fill:#f8f9fa,stroke:#424242,stroke-width:2px

    class EditProfile,EditPrefs,ApproveBuddy customer
    class ReadAll,CleanseData analyst
    class ProfileEndpoints,PrefEndpoints,ContactEndpoints,BuddyEndpoints api
    class IdentityJSON,PropsJSON,RelJSON,BuddyJSON,BuddyArchive,ContactJSON storage
```

---

## 3. QFF Repository Architecture

```mermaid
graph TB
    subgraph Sources["Data Sources"]
        IdentityAPI["Identity Repository API<br/>(preference IDs + revisions)"]
        CanonicalModels["CanonicalModels/<br/>(versioned schemas + seed)"]
    end

    subgraph API["QFF Repository API"]
        CatalogueRead["GET /api/v1/catalogue<br/>Read concepts, staleness"]
        CatalogueWrite["PUT/POST/DELETE concepts<br/>(Phase 2+)"]
        MappingOps["Mapping CRUD<br/>(Phase 2+)"]
        VectorOps["Vector storage<br/>(Phase 2+)"]
        RunOps["Derivation run persistence<br/>(Phase 2+)"]
        TransactionOps["Match transaction logging<br/>(Phase 2+)"]
    end

    subgraph LanceDB["LanceDB Dataset (.data/)"]
        Catalogue["concepts table<br/>labels, definitions, relationships<br/>lifecycle status"]
        PreferenceVectors["preference_vectors table<br/>identity_id, preference_id<br/>embedding, model/version"]
        ConceptVectors["concept_vectors table<br/>concept_id, embedding<br/>model/version"]
        Mappings["mappings table<br/>preference_id → concept_id<br/>score, provenance, lifecycle"]
        Runs["derivation_runs table<br/>run_id, status, versions"]
        Transactions["match_transactions table<br/>requester_id, run_id<br/>result (QFF data only)"]
        References["identity_preference_refs table<br/>identity_id, preference_id<br/>source_revision<br/>(index only, no copies)"]
    end

    subgraph Authority["Authority & Versioning"]
        SourceTruth["Identity JSON is authoritative<br/>Never copy full profiles"]
        VectorPolicy["Text changes invalidate vectors<br/>Refresh on change detection"]
        Staleness["Dataset-level staleness indicator<br/>Track whole-dataset freshness"]
        Versioning["Catalog version history<br/>Model/catalogue versions on all records"]
    end

    IdentityAPI -->|read pref IDs + revisions| References
    CanonicalModels -->|bootstrap on startup| Catalogue
    
    CatalogueRead --> Catalogue
    CatalogueWrite --> Catalogue
    MappingOps --> Mappings
    VectorOps --> PreferenceVectors
    VectorOps --> ConceptVectors
    RunOps --> Runs
    TransactionOps --> Transactions
    
    Catalogue -.->|reference| VectorPolicy
    Mappings --> Versioning
    PreferenceVectors --> Versioning
    Runs --> Versioning

    classDef source fill:#e3f2fd,stroke:#0d47a1,stroke-width:2px
    classDef api fill:#fff3e0,stroke:#e65100,stroke-width:2px
    classDef table fill:#f1f8e9,stroke:#33691e,stroke-width:2px
    classDef authority fill:#fce4ec,stroke:#880e4f,stroke-width:2px

    class IdentityAPI,CanonicalModels source
    class CatalogueRead,CatalogueWrite,MappingOps,VectorOps,RunOps,TransactionOps api
    class Catalogue,PreferenceVectors,ConceptVectors,Mappings,Runs,Transactions,References table
    class SourceTruth,VectorPolicy,Staleness,Versioning authority
```

---

## 4. Data Flow: Preference Approval (Customer)

```mermaid
sequenceDiagram
    participant Customer as 👤 Customer
    participant QFFIdentity as 🖥️ QFFIdentity
    participant IdentityAPI as ⚙️ Identity<br/>Repository API
    participant JSON as 💾 JSON Files<br/>(Identities/)
    participant Buddy as 🤖 Buddy<br/>Memory

    Customer->>QFFIdentity: 1. Chat with AI Buddy
    QFFIdentity->>IdentityAPI: POST /buddy/messages
    IdentityAPI->>Buddy: Load conversation context
    Buddy->>Buddy: Generate preference proposal
    IdentityAPI->>JSON: Save conversation
    IdentityAPI->>QFFIdentity: Return recommendation
    QFFIdentity->>Customer: Show "Review & Approve"

    Customer->>QFFIdentity: 2. Review proposal
    QFFIdentity->>IdentityAPI: POST /buddy/proposals/{id}/review
    IdentityAPI->>Buddy: Refresh source comparison
    IdentityAPI->>QFFIdentity: Return detailed proposal

    Customer->>QFFIdentity: 3. Click "Approve"
    QFFIdentity->>IdentityAPI: POST /buddy/approvals
    
    IdentityAPI->>IdentityAPI: Atomic transaction:
    IdentityAPI->>JSON: 1. Create new preference<br/>(approved wording)
    IdentityAPI->>JSON: 2. Link to source<br/>(inference reference)
    IdentityAPI->>JSON: 3. Mark source(s)<br/>superseded_by: [new_id]
    IdentityAPI->>Buddy: 4. Save approval decision
    IdentityAPI->>Buddy: 5. Archive proposal
    
    IdentityAPI->>QFFIdentity: Return 201 + idempotency receipt
    QFFIdentity->>Customer: ✅ Preference approved!

    Note over JSON: Original preference<br/>NEVER overwritten<br/>Preserved for audit

    classDef customer fill:#c8e6c9,stroke:#2e7d32,stroke-width:2px
    classDef ui fill:#fff3e0,stroke:#e65100,stroke-width:2px
    classDef api fill:#ffe0b2,stroke:#d84315,stroke-width:2px
    classDef storage fill:#f1f8e9,stroke:#33691e,stroke-width:2px

    class Customer customer
    class QFFIdentity ui
    class IdentityAPI api
    class JSON,Buddy storage
```

---

## 5. Data Flow: Semantic Matching (Customer Match Request)

```mermaid
sequenceDiagram
    participant Customer as 👤 Customer
    participant QFFMatcher as 🖥️ QFFMatcher
    participant MatcherService as ⚙️ Matcher<br/>Service
    participant IdentityAPI as ⚙️ Identity<br/>Repository API
    participant QFFAPI as ⚙️ QFF<br/>Repository API
    participant LanceDB as 💾 LanceDB<br/>(vectors,<br/>concepts)

    Customer->>QFFMatcher: 1. Submit match request<br/>(optional: current intent)
    QFFMatcher->>MatcherService: POST /match<br/>(requester_id, intent)

    MatcherService->>IdentityAPI: 2. GET /profiles/{requester_id}<br/>(read own preferences)
    IdentityAPI->>MatcherService: Return preferences only
    
    MatcherService->>QFFAPI: 3. GET /vectors/{requester_id}<br/>(read own embeddings)
    QFFAPI->>LanceDB: Vector similarity search<br/>across all identities
    LanceDB->>QFFAPI: Return candidates<br/>(only concept IDs, not names)
    QFFAPI->>MatcherService: Return similarity results

    MatcherService->>MatcherService: 4. Compute concept matches<br/>Filter by intent<br/>Build explanation<br/>(using REQUESTER's data only)
    
    MatcherService->>QFFAPI: 5. POST /transactions<br/>(persist match record)
    QFFAPI->>LanceDB: Store match metadata<br/>(no identity profiles copied)
    
    MatcherService->>QFFMatcher: 6. Return result<br/>(requester-scoped only)
    QFFMatcher->>Customer: Display explanation<br/>(NEVER counterpart details)

    Note over MatcherService: ⚠️ Privacy Enforcement:<br/>• Never copy other profiles<br/>• Explanation uses requester's data<br/>• De-identified aggregates only<br/>• No counterpart preferences exposed

    classDef customer fill:#c8e6c9,stroke:#2e7d32,stroke-width:2px
    classDef ui fill:#fff3e0,stroke:#e65100,stroke-width:2px
    classDef service fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef storage fill:#f1f8e9,stroke:#33691e,stroke-width:2px

    class Customer customer
    class QFFMatcher ui
    class MatcherService,IdentityAPI,QFFAPI service
    class LanceDB storage
```

---

## 6. Semantic Derivation Pipeline (Analyst Triggers)

```mermaid
graph TB
    subgraph Start["Analyst Action"]
        Trigger["Analyst clicks<br/>'Start Derivation Run'<br/>in QFFModeler"]
    end

    subgraph Config["Run Configuration"]
        SelectVersions["Select:<br/>• Identity source revision<br/>• Model version<br/>• Catalogue version<br/>• Model parameters"]
    end

    subgraph Service["Semantic Derivation Service"]
        ReadPrefs["1. Read all preferences<br/>via Identity Repository API"]
        GenerateVectors["2. Generate embeddings<br/>for each preference<br/>(Azure AI Foundry)"]
        MapConcepts["3. Retrieve concept<br/>candidates via similarity<br/>4. Score with heuristic<br/>confidence"]
        BuildMappings["5. Build mapping records<br/>with provenance<br/>+ version metadata"]
    end

    subgraph Persist["Persist via QFF Repository API"]
        SaveVectors["Save preference vectors<br/>+ metadata"]
        SaveMappings["Save inferred mappings<br/>(lifecycle: inferred)"]
        SaveRun["Save run record<br/>+ status (success/failed)"]
        UpdateStaleness["Mark staleness resolved"]
    end

    subgraph Review["Analyst Review"]
        QFFModeler2["QFFModeler shows:<br/>• Mapping review grid<br/>• Score distributions<br/>• Confidence ranges"]
        ApproveOrReject["Analyst approves/<br/>rejects/overrides<br/>mappings<br/>(lifecycle: review→approved/rejected)"]
    end

    subgraph Identity["⚠️ Customer NOT Involved"]
        Note["Analyst actions do NOT<br/>confirm customer<br/>preferences.<br/><br/>Customer approval<br/>only via QFFIdentity"]
    end

    Trigger --> SelectVersions
    SelectVersions --> ReadPrefs
    ReadPrefs --> GenerateVectors
    GenerateVectors --> MapConcepts
    MapConcepts --> BuildMappings
    BuildMappings --> SaveVectors
    SaveVectors --> SaveMappings
    SaveMappings --> SaveRun
    SaveRun --> UpdateStaleness
    UpdateStaleness --> QFFModeler2
    QFFModeler2 --> ApproveOrReject
    ApproveOrReject -.->|never| Note

    classDef analyst fill:#bbdefb,stroke:#1565c0,stroke-width:2px
    classDef service fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef persist fill:#ffe0b2,stroke:#d84315,stroke-width:2px
    classDef review fill:#fff9c4,stroke:#f57f17,stroke-width:2px
    classDef warning fill:#ffebee,stroke:#c62828,stroke-width:2px

    class Trigger analyst
    class ReadPrefs,GenerateVectors,MapConcepts,BuildMappings service
    class SaveVectors,SaveMappings,SaveRun,UpdateStaleness persist
    class QFFModeler2,ApproveOrReject review
    class Note warning
```

---

## 7. Score Terminology & Versioning

```mermaid
graph LR
    subgraph Retrieval["Retrieval & Ranking"]
        Similarity["embedding_similarity<br/>(0.0 - 1.0)<br/>Vector cosine distance"]
    end

    subgraph Heuristic["Uncalibrated Heuristic"]
        Confidence["confidence_score<br/>(0.0 - 1.0)<br/>Multi-signal heuristic"]
        Version1["Versioned:<br/>model_version<br/>score_method_version"]
        Purpose1["Use for:<br/>• Thresholds<br/>• Prioritization<br/>• Review ranking"]
        Never1["❌ Never implies<br/>probability or<br/>correctness"]
    end

    subgraph Calibration["Phase 5: Calibrated Estimate"]
        Probability["probability<br/>(0.0 - 1.0)<br/>Held-out evaluation"]
        Version2["Versioned:<br/>calibration_model_id<br/>labelled_dataset_id<br/>test_set_id"]
        Validation["Validated with:<br/>• Reliability curves<br/>• Brier score<br/>• Calibration measure"]
        Requires["Requires:<br/>• Minimum labeled samples<br/>• Held-out test set<br/>• Approval workflow"]
    end

    subgraph Storage["Storage & Metadata"]
        Stored["All scores stored<br/>separately with<br/>version metadata"]
        Never2["❌ Never mix scores<br/>❌ Never imply<br/>upgrade from one to other"]
    end

    Similarity -->|distinct from| Confidence
    Confidence --> Version1
    Version1 --> Purpose1
    Purpose1 --> Never1
    Confidence -->|NOT prior to| Probability
    Probability --> Version2
    Version2 --> Validation
    Validation --> Requires
    Confidence --> Stored
    Probability --> Stored
    Stored --> Never2

    classDef retrieval fill:#c8e6c9,stroke:#2e7d32,stroke-width:2px
    classDef heuristic fill:#fff3e0,stroke:#e65100,stroke-width:2px
    classDef calibrated fill:#bbdefb,stroke:#1565c0,stroke-width:2px
    classDef storage fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef warning fill:#ffebee,stroke:#c62828,stroke-width:2px

    class Similarity retrieval
    class Confidence,Version1,Purpose1,Never1 heuristic
    class Probability,Version2,Validation,Requires calibrated
    class Stored storage
    class Never2 warning
```

---

## 8. Implementation Phases Timeline

```mermaid
timeline
    title QFF Implementation Roadmap
    
    section Phase 1
        Q4 2024 - Q1 2025: Identity Repository API ✅
                           : QFF Repository + LanceDB ✅
                           : Fixture migration ✅
                           : Repository boundaries ✅
                           : Phase 1 COMPLETE
    
    section Phase 2
        Q2 2025: Design semantic derivation on fixtures
                : Build Matcher service (privacy-scoped)
                : Extend QFF Repository APIs
                : Wire preference approval (QFFIdentity → atomicity)
                : Validate on all 6 fixtures + edge cases
                : Embedding similarity/confidence separation
    
    section Phase 3
        Q3 2025: QFFModeler MVP SPA
                : Concept editor (AG Grid)
                : Mapping review grid
                : Derivation run submission
                : Score distribution visualization (Plotly)
    
    section Phase 4
        Q4 2025: Version history + reversible decisions
                : Clustering proposals
                : Concept merge/split workflows
                : Calibration diagnostics prep
    
    section Phase 5
        Q1 2026: Held-out evaluation datasets
                : Calibration model generation
                : Reliability curves + Brier score
                : Probability versioning + approval
    
    section Phase 6
        Q2 2026: QFFViz redesign (analyst only)
                : Remove obsolete pages
                : Support identity-wide preferences
                : Backend-driven refresh
                : Production readiness prep
    
    section Post-Launch
        2026+: Multi-region DR
               : Hosted file storage + encryption
               : Pub/Sub + horizontal scaling
               : Audit logging
               : Operational hardening
```

---

## 9. Access Control Matrix

```mermaid
graph TB
    subgraph Caller["Caller Type"]
        Customer["👤 Customer<br/>(logged-in<br/>identity user)"]
        Analyst["👥 Analyst<br/>(with cross-identity<br/>authorization)"]
        Service["⚙️ Backend Service<br/>(Matcher, Derivation)"]
        Public["🌐 Public<br/>(unauthenticated)"]
    end

    subgraph Identity["Identity Repository API"]
        OwnProfile["GET/PUT/DELETE<br/>own profile<br/>own preferences"]
        AllProfiles["GET all profiles<br/>read/write all<br/>preferences"]
        InvalidOp1["❌ REJECTED:<br/>other's profile"]
    end

    subgraph QFF["QFF Repository API"]
        ReadCatalog["GET catalogue<br/>READ vectors<br/>READ mappings"]
        WriteDerived["WRITE vectors<br/>WRITE mappings<br/>WRITE runs"]
        InvalidOp2["❌ REJECTED:<br/>identity copy"]
    end

    subgraph LanceDB["LanceDB Access"]
        DirectAccess["❌ Direct access<br/>DENIED to all"]
        ViaAPI["✅ Read/write<br/>via QFF API only"]
    end

    Customer -->|✅| OwnProfile
    Customer -->|❌| AllProfiles
    Customer -->|❌| InvalidOp1
    Customer -->|✅| ReadCatalog
    
    Analyst -->|❌| OwnProfile
    Analyst -->|✅| AllProfiles
    Analyst -->|✅| ReadCatalog
    
    Service -->|via API| OwnProfile
    Service -->|via API| ReadCatalog
    Service -->|via API| WriteDerived
    
    Public -->|❌| AllProfiles
    Public -->|❌| ReadCatalog
    Public -->|❌| WriteDerived

    InvalidOp1 -->|prevents| DirectAccess
    InvalidOp2 -->|prevents| DirectAccess
    ViaAPI --> LanceDB

    classDef customer fill:#c8e6c9,stroke:#2e7d32,stroke-width:2px
    classDef analyst fill:#bbdefb,stroke:#1565c0,stroke-width:2px
    classDef service fill:#f3e5f5,stroke:#4a148c,stroke-width:2px
    classDef public fill:#ffccbc,stroke:#d84315,stroke-width:2px
    classDef allowed fill:#a5d6a7,stroke:#1b5e20,stroke-width:2px
    classDef denied fill:#ef9a9a,stroke:#b71c1c,stroke-width:2px
    classDef api fill:#fff9c4,stroke:#f57f17,stroke-width:2px

    class Customer customer
    class Analyst analyst
    class Service service
    class Public public
    class OwnProfile,AllProfiles,ReadCatalog,ViaAPI allowed
    class InvalidOp1,InvalidOp2,DirectAccess denied
    class Identity,QFF,LanceDB api
```

---

**End of Architecture Diagrams**
