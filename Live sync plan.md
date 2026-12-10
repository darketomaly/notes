# Goal

Collaborators can edit the same notes simultaneously without refreshing, see who is connected, and see each other's cursors without losing independent navigation or overwriting unrelated edits.

The order is **define the synchronization contract -> fix saving and optimize -> implement live collaboration**. A working connection is not proof of durable saving or correct conflict handling.

## Cloned repos you can edit, locally, with no worktrees
- Notes (Where the notes live): C:\Development\notes
- Framework backend (Backend for the notes): C:\Development\framework-backend
- Main site (Is what stores the authentication and uses an iframe to display the notes repo): C:\Development\framework-site

## How to use this document

- Each phase contains prompt-sized tasks. Finish one bounded task, record its result under **Progress output**, and leave explicit dependencies/blockers for the next prompt.
- During phase 1, edit the plan itself. During phases 2 and 3, leave the plan unchanged and append results, measurements, decisions and necessary deviations only under **Progress output**.
- This is a target design, not a description of shipped functionality. `AGENTS.md` remains the current behavior reference and must be updated alongside later runtime changes.
- Work spans `darketomaly/notes` (canvas/editor/UX), `darketomaly/framework-backend` (authorization, database and APIs), and potentially a dedicated collaboration service. A frontend-only change cannot complete backend tasks.
- Phase 1A/1B's design decisions and bounded feasibility proof are complete. The user selected Yjs + Tiptap, approved clean architectural/database refactoring with data-preserving migrations, and accepted a collaboration service in the same Railway project. Recovery covers durable saved edits and open-page reconnect, without persistent browser drafts. The proof lives only in `tests/collaboration-spike`; the application still has no live transport, new production schema or deployed collaboration service.
- Do not silently advance phases, install collaboration dependencies into the application, deploy services, or migrate production data as part of planning. Phase 1B's separately locked test harness is the bounded exception, not production integration.

# Phase 1/3: Plan

## 1A. Requirements and architecture contract

### Current implementation and reported incident

Source review on 2026-12-10 established:

- `model.ts` embeds child boards in group items. `document.ts` snapshots the entire tree together with board path, selection and camera. Schema version 1 is not an edit revision.
- `state.ts` marks navigation as a document change. `canvas.ts` sends editable changes into autosave and same-origin tab sync.
- `items/note.ts` updates text in memory on input but notifies persistence on blur. `autosave.ts` debounces queued saves by 450 ms, serializes requests, retains failed work, and has no independent scheduled failure retry. The cloud fetches have no explicit application request deadline.
- `tab-sync.ts` broadcasts full documents and also writes them to `notes.canvas.tab-sync-event` in localStorage. This happens even with one tab and even when BroadcastChannel succeeds. The existing test explicitly expects both writes.
- The reported `QuotaExceededError` is a browser storage limit, not an API rate limit. It does not by itself explain the user's observed autosave interruption and recovery about a minute later: autosave is queued first and the storage exception is caught. Investigate both symptoms, not only the console error.
- Images and group backgrounds are stored as data URLs. Grant lists are fetched per board without a multi-board result cache; requests are globally serialized.
- The backend stores one versioned JSONB document per owner/workspace, separate grants/invitations, and a board index. The index trigger deletes/rebuilds all indexed boards after document updates. Grant-list validation loads/projects the document rather than relying on indexed board metadata.
- Realtime session negotiation exists, but `realtimeDocumentOps` is false. Frontend contracts currently cover cursor/selection/caret/leave presence, not durable editing. Integer caret offsets are not a sufficient future concurrent-text protocol.
- `history.ts` restores whole snapshots. Remote apply rerenders a board and can defer updates until inline editing ends. Neither is the final collaborative editing mechanism.

Relevant frontend ownership is in `src/scripts/canvas/` and `src/scripts/canvas.ts`. Backend references are `src/Notes/NotesDocumentApi.cs`, `NotesShareGrantsApi.cs`, `NotesRealtimeSessionApi.cs`, and `src/Database/Migrations/`. Backend source was reviewed at commit `025b98944423da3e0f64eb9d57137616270b8e81`; recheck its checkout before implementation. This was source review, not production database inspection or latency measurement.

### What synchronizes

| Data | Ownership and synchronization contract |
| --- | --- |
| Note text and formatting | Durable per-note rich-text operations; concurrent insert/delete/formatting merges through an established engine, never whole-HTML last-writer-wins. Preserve bold, pasted supported content, line breaks and intentional empty lines. |
| Items | Durable IDs, types, creation/deletion, final world position and user-controlled dimensions. Different properties can change independently. Draft item creation/duplication includes its initial content as one logical operation. |
| Groups | Durable group/board title, background asset reference, parent placement and hierarchy. Group title and board title are one logical rename, not competing sources of truth. Moving a group preserves its subtree. |
| Organizers | Durable membership, ordering, title and user-controlled sizing. Derived auto-layout is deterministic, not a stream of competing saves from every observer. |
| Connections | Durable IDs and same-board endpoints. Connection drafts are local; committed edges synchronize. |
| Images | Durable authorized asset reference and dimensions. Upload bytes through the asset API once, not through every edit or presence message. |
| Sharing grants | Server-authoritative roles and inherited scopes. Grant changes invalidate collaborator data and active access. Clients cannot grant themselves access through an edit document. |
| Cursor, remote selection, caret and gesture previews | Ephemeral, scoped presence. Selection is local UI state with an optional presence copy, not durable shared selection. Preview movement does not create database/history entries per pointer event. |
| Camera, active board/path, URL/title, menus, hover, local focus and formatting intent | Local to each tab. Existing per-board camera memory and independent navigation remain. A collapsed caret's future bold-typing intent is local; applied formatting is shared. |
| Undo/redo | Local history of this session's own actions. Undo issues new authorized changes; it does not restore an old shared document or undo other people's intervening edits. |

Stable board/item/note/connection IDs survive moves; duplicates get new IDs throughout the copied subtree. Audit legacy ID uniqueness before choosing update stream keys. No shared change may depend on DOM position or array index alone.

### Concurrent changes and transaction rules

| Situation | Required result |
| --- | --- |
| Two people type in one note | Merge character and formatting operations; preserve both contributions, caret position and IME composition. Do not wait for either editor to blur. |
| Two people edit different notes or properties | Both changes survive; no owner-document replacement or unnecessary cross-board conflict. |
| Two changes to the same scalar property | Commands identify the property/conflict group and expected server revision. The first valid command against that revision commits; an incompatible stale command is rejected with current canonical state, not silently replayed over a newer value. A subsequent edit based on the new revision may replace it deliberately. Unrelated properties remain independent; client wall clocks never choose a winner. |
| Two drags/resizes of the same item | Show both users' gesture presence; each completed gesture is a validated geometry command with a revision precondition. An incompatible stale gesture reconciles to canonical geometry with feedback instead of jumping over a newer committed move. Pointer previews never overwrite committed state. |
| Rename, group/organizer reorder or membership change | Use stable target IDs and explicit placement/preconditions. Serialize conflicting membership/order commands and return canonical order; reject invalid stale targets explicitly. |
| Delete versus edit/move | Deleted targets reject later commands/updates. Accepted text edits preceding deletion remain in recovery/history storage but do not resurrect the item. Reject stale queued updates after deletion. |
| Delete a group | Remove its subtree and dependent connections atomically; terminate affected subscriptions. Other clients navigate locally to the nearest readable surviving ancestor, or the access screen. |
| Delete an organizer | Preserve the existing contract: release its children onto the board rather than deleting them. |
| Move items between boards | One server transaction checks edit access to source and destination, updates membership, and retains IDs. Organizers carry their contained children. Preserve only connections whose endpoints both move; remove crossing edges, matching current behavior. |
| Move a group into its descendant | Reject the cycle, including races with another hierarchy change. |
| Permission changes during an operation | Validate current access at acceptance. A transaction either commits before revocation or is rejected afterward; queued work cannot bypass a changed role. Re-evaluate inherited access after hierarchy changes. |
| Collaborative undo | Text undo tracks local transaction origins. Structural undo uses a conditional inverse and current authorization; if the target changed incompatibly, explain that undo is unavailable rather than overwriting another user's work. |

Cross-board moves are not two independent client saves. Lock/serialize affected structural records consistently. A server transaction must also emit durable events for all affected boards; subscribers see a canonical transfer, not duplicated or permanently missing items.

Moving a note must preserve its rich-text identity and accepted updates while changing who may subscribe. Events sent to source-only readers must not reveal inaccessible destination board names, contents or presence. Already-downloaded content cannot be retroactively erased from another person's device.

### Collaboration UX

- The avatar cluster means **people with access to the current board**, including inherited access. Distinguish direct/inherited grants in the profile popover. Removing an inherited grant targets its actual granting scope with clear copy, or directs the owner to that scope; never pretend to revoke only one child board.
- A green outline means that person has a live authorized notes session in this owner/workspace, visible within the viewer's readable scope. It does not mean merely logged into the main site, typing, or "saved." No green outline means not connected only when the presence roster is current; before that, status is unknown.
- Tooltips/popovers explicitly say "Online in this board", "Online in another shared board", "Offline", or "Status unavailable". Never disclose an inaccessible board's name or a person's unrelated browsing activity.
- Aggregate multiple tabs/devices into one avatar per authenticated user. Keep separate session identities internally; one tab leaving must not make another session disappear. Show online owners too, even though owners have no self-grant. Identify the current user as "You".
- Draw remote cursors with a stable user color and username in world coordinates, only for the same board. Give pointer overlays `pointer-events: none`; camera/zoom changes must not misplace them. Hide a cursor when it leaves the canvas, switches boards or expires.
- Remote item selections use colored outlines; remote text carets/ranges use editor-relative anchors, not raw HTML/string offsets. These overlays do not change local selection or steal focus.
- Throttle cursor/gesture previews, interpolate only visually, and send final committed geometry reliably. Presence cannot block durable edits. On reconnect discard old cursor/gesture packets instead of replaying them.
- Do not follow another user's camera or board. Follow-user mode, global account presence, comments, public anonymous editing and persistent offline-first editing are outside the first release.
- Preserve own-Home behavior, deep links/iframe URL bridging, viewer read-only behavior, custom scrollbars, drop animations, keyboard shortcuts and intentional empty note lines. Collaboration overlays/status need accessible names, non-color status cues, and reduced-motion handling.

### Saving, disconnects and recovery

Keep connection status separate from saving status. The existing timed toast is suitable for outcomes, not the only place to show an ongoing unsaved/error state.

| Save state | Meaning shown to the user |
| --- | --- |
| Unsaved changes | A local content change exists that is not durably acknowledged. Input, not just blur, enters this state. |
| Saving | An attempt is in flight. Newer edits keep the document dirty even if an older attempt succeeds. |
| Saved | Every local change through the displayed revision/generation has a durable server acknowledgement. A sent message, peer echo, open socket or provider `synced` event is insufficient. |
| Reconnecting / unsaved changes | Connection is unavailable; pending work remains in this page's memory. Last acknowledged edits remain saved, but new work is not. |
| Save failed / action required | Retry budget, access or validation needs attention. Keep a persistent indication and an explicit retry/recovery action; never silently label discarded or server-winner edits as saved. |

- In phase 2, debounce text input and impose a maximum wait so continued typing cannot postpone saving forever. Keep blur/navigation flush behavior where appropriate.
- Bound cloud/auth request duration. Retry transient failures with bounded exponential backoff and jitter; respect `Retry-After`. Do not blindly retry invalid payloads or permission denials.
- A timeout may happen after a server commit. Retries must be idempotent or reconcile the already-committed result; do not generate duplicate items/assets or overwrite newer content.
- Retain pending edits across transient failures within the same authorized page/session. Reconnect fetches current access and missing server changes before rebasing/replaying pending work. A rejected stale structural command needs visible reconciliation.
- Confirmed user scope: unacknowledged edits do not need to survive closing/reloading/crashing the page or browser. Do not add a production localStorage/IndexedDB draft/document cache, persistent offline outbox, or background save guarantee. Show persistent saving/saved/failure feedback, warn on unload while dirty where browsers permit, and provide deliberate copy/export recovery while access remains authorized.
- Bound the in-memory pending queue by count/bytes. At the limit, stop accepting additional edits with an explicit explanation and recovery action; do not silently drop old edits. Exact limits are a phase 1B decision.
- Logout/account/owner-scope transitions must never send one scope's queued edits to another. Preserve existing fail-closed logout cleanup; do not expose private content after revocation. A transient reconnect is not an account switch.
- Remote updates apply to the active editor and affected items without replacing the editor DOM, losing composition/selection, or waiting indefinitely for blur.

#### Reconnecting without overwriting newer work

The user delegated conflict/reconnect implementation choices. Record timestamps for display, diagnostics and auditing, but never use a client's "newest timestamp" as permission to overwrite server state.

- **Rich text:** retain the pending Yjs updates and exchange engine state vectors/missing updates after reauthorization. Yjs's causal identities merge concurrent operations idempotently; do not resend an old HTML/JSON snapshot. This provides deterministic convergence, not an understanding of human intent: concurrent rewrites of the same sentence can combine contributions rather than pick the "better" wording.
- **Structural edits:** carry a stable operation ID plus expected revisions for affected properties/conflict groups, membership and target identities as appropriate. Reconcile already-committed retries by operation ID instead of executing them twice. Validate the remaining pending commands against current state; unrelated changes can proceed, but stale same-property/membership changes need explicit conflict feedback and deliberate reapplication.
- **Deleted/moved targets and permissions:** reconnect must check that the note/item still exists and that access still applies at its current membership. Reject or reconcile invalid work visibly; never recreate a deleted note or bypass a revocation merely because the client has a pending update.
- **Recovery generation:** ordinary reconnect uses the same durable history. After an intentional database rollback/restore, the operator must establish a new recovery epoch, invalidate existing subscriptions and fence updates/commands from the superseded history. Do not automatically replay old client queues into the restored database.

### Engine evaluation and preferred direction

**User decision, 2026-12-10:** use Yjs + Tiptap. Clean refactoring, including the database, is allowed; do not retain the legacy snapshot architecture through hacks merely to avoid migration. Preserve existing user content through verified migrations and preserve intended UX, not obsolete implementation details.

The evaluation below records the rationale. The isolated phase 1B proof now validates the selected editor/provider and PostgreSQL persistence hooks. It does not establish production authorization, deployment readiness or a large-board performance claim.

| Approach | Fit and tradeoff | Decision |
| --- | --- | --- |
| Yjs + Tiptap's ProseMirror-based editor/collaboration binding | Existing rich-text merge model, relative positions and origin-scoped undo; works without React/Vue. Requires replacing raw contenteditable/execCommand editing, checking imported HTML, compatible versions and a durable server provider. | Selected by the user. Validate the integration in phase 1B; use only the needed editor features and preserve the existing floating toolbar/UX. |
| Yjs + direct ProseMirror binding | Similar merge foundation with tighter low-level control, but more editor setup and behavior ownership. | Not selected. Revisit only if an evidenced Tiptap blocker requires a new decision. |
| ProseMirror's central-authority collaboration | Established step/version/rebase approach, but the server must process the editor model and implement persistence, retry and recovery correctly. | Not selected. Do not reopen the merge-model decision merely because application-specific storage/auth integration is required. |
| Whole-document snapshots over WebSocket or polling | Easy transport change but retains overwrite conflicts, expensive payloads and active-editor replacement. | Rejected as the live-editing architecture. Periodic refresh is not co-editing. |

Chosen design direction: **server-authoritative structural commands plus isolated per-note Yjs/Tiptap rich-text collaboration**.

- Structure, hierarchy, connections, membership and ACL checks remain server-authoritative. The merge engine does not enforce business invariants or authorize cross-board moves.
- Each note has an isolated rich-text document keyed by owner/workspace/stable note identity; its current board membership determines access. Do not give a scoped collaborator an owner-wide CRDT that contains unreadable boards.
- A text update must not carry permission, placement or arbitrary structural changes. Validate room identity, access, size and supported content. A mergeable binary update is not automatically a valid/authorized update.
- Use a maintained provider where practical, but verify its authentication, read-only enforcement, persistence acknowledgements, storage fallback and deployment behavior. Do not assume a generic demo server satisfies these requirements.
- Keep Railway and the existing PostgreSQL database. The recommended deployment adds a Node/TypeScript collaboration service alongside the ASP.NET backend, rather than porting Yjs into C# or replacing the backend. The backend remains the authorization authority; any service-to-service credential/session mechanism needs an explicit contract.
- Hocuspocus is the selected self-hosted provider/server, validated in the isolated phase 1B proof. Its documented auth and database extension hooks are intended integration points, not a reason to maintain a custom merge algorithm or fork the library. The isolated proof is not production integration/deployment. No paid hosted service or replacement of the current application framework is assumed.
- Do not run competing editor history systems, reseed initial note HTML on every reconnect, or let mixed editor schema versions silently delete unsupported content. The editor integration must fail visibly on incompatible schema and preserve the canonical data.

#### Version and licensing decision

Registry metadata, tagged upstream licenses and an actual isolated dependency resolution were checked on 2026-12-10:

| Component | Exact selected version | License / compatibility |
| --- | --- | --- |
| Yjs | `13.6.33` | MIT; shared by the editor and provider. |
| Tiptap core, PM, document/paragraph/text/bold/hard-break, collaboration and collaboration-caret | `3.35.2` | MIT; keep the release train aligned, including exact PM/core peers. |
| `@tiptap/y-tiptap` | `3.3.2` | MIT; compatible with the selected Yjs and Tiptap collaboration peers. |
| `y-protocols` | `1.0.7` | MIT; satisfies both server/provider and binding requirements. |
| Hocuspocus server, provider and database extension | `4.10.0` | MIT; Node 22+ required. |
| `pg` | `8.23.1` | MIT; Node PostgreSQL driver. |
| Vite / Playwright, test harness only | `8.4.2` / `1.65.2` | MIT / Apache-2.0; Vite needs Node 20.19+ or 22.12+. |
| `embedded-postgres`, test harness only | `17.12.0-beta.19` | MIT launcher around actual PostgreSQL 17.12 binaries. Prerelease wrapper is not a production dependency; Railway retains its managed PostgreSQL. |

The proof resolved without forced peer overrides on Node `24.22.1`. Its manifest and lockfile are isolated from the app. Preserve notices for MIT/permissive dependencies. The resolved test/build tree also includes ISC, BSD-3-Clause, 0BSD and MPL-2.0 code; MPL's file-level redistribution obligations are not permission to remove notices, nor a requirement to relicense the whole app. Binary/tool notices need retaining if redistributed. This is a package inventory, not legal advice.

No paid Tiptap Cloud/Pro feature or hosted synchronization subscription is selected. Tagged license evidence: [Yjs](https://github.com/yjs/yjs/blob/v13.6.33/LICENSE), [Tiptap](https://github.com/ueberdosis/tiptap/blob/v3.35.2/LICENSE.md), [Hocuspocus](https://github.com/ueberdosis/hocuspocus/blob/v4.10.0/LICENSE.md). Recheck exact versions, advisories and notices when implementing/upgrading; "latest" is not a deployment pin.

### Railway hosting and durable-save clarification

The user currently deploys the repositories on Railway, with PostgreSQL linked to the backend, and wants to retain that arrangement. Official documentation supports the following direction:

```text
Notes browser: Tiptap + Yjs
    | HTTPS                         | WSS
Existing ASP.NET API <----------> Node/Hocuspocus collaboration service
    |                               |
    +------- Existing PostgreSQL ---+
```

- Railway public networking supports WebSockets over HTTP/1.1. Browsers connect to a public TLS/WSS endpoint; only server-to-server/database connections use the private network.
- Railway private networking is scoped to the same project/environment. Deploy the collaboration service beside the backend/database there; do not assume repositories deployed into different projects already share a private network.
- Both services can use the existing PostgreSQL deployment through appropriate server-side credentials. Add versioned schema/data migrations and explicit table/write ownership. Never expose database credentials to the browser or keep production state only on the collaboration container filesystem.
- Hocuspocus runs on Node/TypeScript and documents a generic database extension that can store Yjs binary state in PostgreSQL. Restoring the same engine-native state is required; recreating a fresh Y.Doc from HTML on every load would duplicate content/history.
- Node 22+ is required by the documented Hocuspocus v4 hooks. Pin a compatible, supported version set after the spike, not whichever package versions happen to install independently.
- Keep authorization centralized: Hocuspocus must authenticate the session and obtain current scope/role from the backend using a defined trust mechanism, then handle renewal/revocation. A document name or a browser-supplied user ID is not authorization.
- The user approved an additional collaboration service in the same Railway project, keeping the existing backend/PostgreSQL arrangement. A new service does not require another repository. Exact placement/environment, region, cost and deployment access still need verification before provisioning; this approval does not mean anything has already been deployed.
- Use documented public APIs, compatible pinned versions and supported persistence/auth extension points. Do not force a C# Yjs port, fork a provider or rely on undocumented lifecycle behavior to preserve legacy architecture. Documentation establishes hosting fit, not a promise of zero bugs or 100% operational availability; the integration/restart/failure proof remains mandatory.
- A single collaboration instance is a possible initial deployment, not permission to assume multi-instance correctness. Verify restart/reconnect first; enable replicas only with proven shared event delivery, access invalidation and presence behavior.

**Important persistence distinction:** Hocuspocus documents `onStoreDocument` as debounced (currently 2 s debounce / 10 s maximum by default), while the provider's `synced` event describes initial Yjs synchronization. Neither initial sync nor an edit visible to peers proves that PostgreSQL has committed that edit.

Use the supported persistence/extension lifecycle to track exactly which changes are covered by a successful database commit and report a persistence acknowledgement to the client. A short documented "Saving" window is acceptable; premature "Saved" is not. The executable spike must validate failures, overlapping stores, retries and restart recovery before this is considered solved. Do not assume changing a debounce setting alone creates a durable-ack protocol.

**Confirmed durable-save/recovery scope, 2026-12-10:**

| Situation | Agreed scope |
| --- | --- |
| App service crashes/redeploys after "Saved" | Saved edits survive and are restored from committed PostgreSQL state. This is a core correctness requirement, not an optional optimization; it assumes the database's durable storage itself remains available/intact. |
| Network drops while the page stays open | Keep bounded pending edits in memory, show unsaved/reconnecting, and automatically merge/retry after reauthorization. Never require a new edit to wake the save queue. |
| Page/browser closes or crashes before "Saved" | No persistent recovery of unacknowledged changes is required. Clear saving/saved/failure feedback is required. Do not add durable browser drafts or a persistent offline edit queue. |
| Database is lost/corrupted or a migration is faulty | User favors daily snapshots with bounded retention, subject to reasonable storage cost. Inspect actual Railway backup settings/size/change rate and rehearse a restore before production migration; do not assume snapshots already exist or promise zero data loss. |

Database disaster includes accidental deletion, an incorrect migration/import, application bugs persisting logically invalid data, or loss/corruption of database storage. Backups are the safety net; input/schema validation and transactional correctness still prevent bad data in normal operation.

Daily snapshots are an appropriate initial recovery proposal, not something configured by editing this plan:

- Railway documents incremental copy-on-write volume backups and automatic daily-backup retention of six days. Verify the actual service's enabled schedule and available restores; do not assume the account plan enabled backups for this existing database.
- Inspect current volume usage and changed data over a representative week before estimating cost. Incremental storage avoids independent full copies each day, but heavy updates/deletes and compaction can still increase retained storage. No price or storage budget has been approved by this plan.
- Take a manual pre-migration backup and restore/rehearse against an isolated copy. Recover affected notes selectively where possible; blindly rolling back a shared database would also roll back unrelated applications/users.
- A daily schedule can lose changes since the last successful backup, approximately 24 hours with healthy scheduling and potentially longer after failed/missed backups. State that limit explicitly; if it becomes unacceptable, evaluate PITR separately rather than implying ordinary "Saved" covers total database loss.
- Expire old **backup snapshots** under the configured retention policy. Do not delete live notes/grants or arbitrary Yjs updates by age. Collaboration-log compaction requires a durable checkpoint and a supported resync/replay floor; these are separate retention mechanisms.
- Database backups do not automatically back up external image bytes. Asset retention/recovery must remain compatible with retained database backups before unreferenced asset cleanup is enabled.

Product scope is settled for normal crashes/reconnect and browser closure. Remaining work is engineering validation and operational verification of deployment/backup settings, cost, recovery epoch handling and a restore rehearsal; no credentials should be pasted into this plan.

### Storage, transport and migration boundaries

PostgreSQL remains the durable source of truth. These are logical responsibilities, not approved SQL migrations:

| Responsibility | Target shape |
| --- | --- |
| Board metadata/structure | Normalized board/item/membership/connection rows, not board-wide mutable JSONB. Keep typed common fields, narrowly scoped JSONB for type-specific options, explicit property revisions and indexed ancestry; see the concrete contract below. |
| Rich-text state | Per-note engine-native checkpoint plus incremental updates, with stable identity across moves. HTML/JSON exports are derived compatibility/read representations, not an independent competing writer. |
| Durable update stream | Operation/update identity, authenticated actor/session, scope, committed ordering cursor, schema version and payload. Commit state, deduplication record and publishable event atomically. |
| Read snapshots/checkpoints | Board-scoped recovery/bootstrap representations at an explicit stream boundary. Compact history with a safe replay floor; clients older than the floor resynchronize. |
| Assets | Authorized asset metadata/reference plus external byte storage. Control upload/read permissions, retries, size/type limits and deferred cleanup of unreferenced assets. |
| Grants | Existing authoritative sharing storage, with inherited roles resolved per board. Presence or editor documents cannot modify grants. |
| Presence | Expiring session state in the transport/shared ephemeral store. Do not write every cursor or heartbeat into PostgreSQL or the content history. |

- Use server ordering for structural commands and engine state vectors for text merging, not `metadata.updatedAt` or another client's clock to choose a whole-document winner.
- A join returns a snapshot at a known committed boundary and replays the gap before entering live delivery. Deduplicate retries/replays by stable IDs; no lost interval between initial GET and socket subscription.
- Acknowledge durable changes only after storage commit. If publication fails afterward, a transactional outbox or equivalent replayable mechanism delivers the committed event later.
- Multiple backend/service instances must share authorization invalidation, event delivery and presence expiry. Sticky sessions alone do not provide durable recovery or correct cross-instance collaboration.
- Authenticate every subscription, validate edits against current role/membership, and terminate/downgrade subscriptions on revocation. Independently validate WebSocket origin/session renewal in embedded and standalone use.
- Adapt the existing `notes-realtime.v1` capability/protocol boundary explicitly. Current integer caret payloads require a negotiated compatible extension or a version bump for relative anchors; old clients must not misinterpret new messages.
- Existing document GET/PUT continues only as a controlled, temporary migration path, not a permanently preserved architecture. A live-enabled scope must have one authoritative write model: fence incompatible snapshot PUTs so an old tab cannot overwrite newer collaborative updates. Retire obsolete writers after verified cutover instead of adding ongoing compatibility workarounds.
- Import legacy HTML and data URLs once, preserve IDs/formatting, and make migration resumable/idempotent. Exact schema changes require versioned migrations and fixtures; do not bump `CANVAS_DOCUMENT_VERSION` for this plan or behavior-only changes.
- Roll out behind a server-enforced capability/feature gate after backups and migration rehearsals. Rollback must preserve accepted updates, using compatible materialization or read-only recovery, never reactivate an older destructive snapshot writer.

### Acceptance scenarios and measurements

Use independent authenticated browser contexts for two different users, not only same-origin tabs. Also cover one user in two tabs, localhost mocks, standalone notes and the iframe host.

| Scenario | Required outcome |
| --- | --- |
| Single-tab storage quota failure | Cloud saving and its status remain correct even with full/blocked localStorage; no repeated mandatory full-document storage writes. |
| Input without blur and continuous typing | Saves start within the configured maximum wait and show pending/saved accurately without focus loss. |
| Slow request, timeout, lost acknowledgement and transient failure | No indefinitely blocked queue, duplicate commit, silent loss, false saved status or account-scope crossover; retries recover without requiring another edit. |
| Simultaneous text edits/formatting, including IME and empty lines | Both clients converge with preserved formatting/carets; text undo removes only the local user's contribution. |
| Different items/properties and competing gestures | Independent changes survive; same-property winners are deterministic and gesture previews create no durable per-frame writes. |
| Move/delete/reorder race and hierarchy cycle attempt | Valid state converges atomically; no duplicate placement, dangling connection, cycle or resurrection. |
| Permission inheritance, viewers and mid-session revocation | No unauthorized reads/writes/presence; list/manage access reflects direct versus inherited grants and loss of access takes effect on active sessions. |
| Disconnect, reconnect, service restart and replay past compaction | Authorized clients recover all acknowledged updates and safely reconcile pending changes without a manual page refresh. |
| Reconnect after another user's rename/move/delete or lost acknowledgement | Missing text changes merge through Yjs; structural retries deduplicate; incompatible stale commands cannot silently overwrite newer values or resurrect deleted items. Timestamps alone are not a conflict policy. |
| Browser closes while dirty, or operator restores a database backup | No persistent browser draft is promised. A restore fences the superseded recovery epoch so old sessions cannot replay discarded history into the restored database; document the backup recovery point. |
| Presence across tabs/devices/boards | One roster entry per user, correct per-session expiry, same-board cursor visibility and no stale green state when the local roster is unknown. |
| Independent navigation and remote apply | Other users/tabs keep their board/camera/focus; own-Home, deep links and current interaction contracts remain intact. |
| Mixed old/new clients and migration retry | No dual-writer corruption, duplicate HTML import or silent schema-driven deletion. |

Capture a baseline before changing performance behavior: edit-to-durable-ack, group-navigation-to-avatar-data and avatar-paint times, event-loop long tasks, snapshot/update bytes, save/query counts, board-index rows changed and conflict rate. Distinguish network/asset time from database execution; use query plans before adding indexes.

Selected engineering defaults and proof budgets are recorded below. They are configurable starting points, not production latency or capacity promises. Presence expiry must respect the selected provider rather than inventing a second contradictory per-note heartbeat.

Record a reproducible fixture size, client count, network latency and hardware before setting p95 latency/payload budgets. A cached board's collaborator data should render without awaiting a network request; navigation/presence alone should create zero content writes. Do not declare a performance win from a faster localhost mock alone.

## 1B. Validated choices and implementation contracts

**Objective:** resolve the remaining technical gates before optimization implementation. Keep production behavior unchanged; any executable spike must be isolated, bounded and kept only as an intentional test/harness, not loose scratch files.

1. Retain the approved Yjs/Tiptap direction and Railway/PostgreSQL hosting. Validate Hocuspocus as the self-hosted Node service candidate, including exact package versions/licenses, current auth integration, service placement and database ownership; do not reopen the engine decision without a concrete blocker.
2. Validate a minimal editor/provider proof with two independent clients: concurrent rich text/formatting, imported legacy HTML/empty lines, IME, relative carets, local-only undo, read-only access and reconnect without duplicated initial content. Measure integration/bundle cost and lock the provider/version set.
3. Prove what event represents durable acknowledgement, including a lost-ack retry and server restart. Verify the provider's cross-tab implementation does not reproduce the storage quota bug.
4. Lock stream/room boundaries, structural preconditions, cross-board transaction strategy, mixed-client write fence, read-model/storage approach and compaction/replay recovery. Note how a moved/deleted note invalidates active text access.
5. Select bounded queue/timeout/retry/presence settings and measurable regression budgets using representative fixtures. Apply the confirmed no-persistent-browser-drafts scope and same-project service approval. Specify revision-aware reconnect and recovery-epoch fencing; verify actual daily backup availability/retention, expected cost and restore procedure before production rollout rather than inventing guarantees from documentation alone.
6. Finalize phase 2/3 prompt contracts and mark phase 1 complete only when these decisions have evidence. If a gate is blocked, record it; do not guess an unsupported server implementation or claim the spike passed.

### Service ownership and authentication

- Place the production Node/TypeScript service in a dedicated `collaboration/` package in `framework-backend`, deployed as a separate Railway service/root directory in the same project/environment. The ASP.NET API owns identity, grants, structure, SQL migrations and import/cutover. Node owns Yjs validation, text transport/persistence, text-derived previews, subscriptions and presence. PostgreSQL is shared durable infrastructure, not a browser API.
- Keep the existing `darketomaly_session` cookie and its ASP.NET authenticator. It is a custom two-part HMAC token, **not JWT**. Do not copy its signing secret to Node or send the cookie token as a supposed JWT.
- Add an authenticated, CSRF/origin-checked `POST /v2/notes/collaboration/session`. The API resolves the requested board's real owner/workspace and current read access, then returns a WSS URL, opaque scope/session IDs, recovery epoch, schema/capabilities and a **five-minute ES256 JWT**. Claims bind issuer, collaboration audience, principal, session, scope, epoch, schema, expiry and unique token ID; a ticket is identity/scope delegation, not a permanent ACL grant.
- ASP.NET holds the signing key; Node receives only verification keys through JWKS. Pin the algorithm/issuer/audience, allow at most 30 seconds of clock tolerance, rotate using `kid`, and renew one minute before expiry through the authenticated API. `jose@6.3.1` was checked as the MIT-licensed Node verifier candidate; its actual ASP.NET integration remains a phase 3 task. The local proof intentionally uses fixture identities, not real authentication.
- Authenticate in Hocuspocus's supported hooks; bind verified identity to the connection. For each subscription and accepted update, PostgreSQL functions recheck current role, note membership/deletion, recovery epoch, room access generation and service fencing token. Both services reuse that authoritative access logic; do not make a backend HTTP request per keystroke or trust a client-supplied role.
- A room descriptor includes stable note identity plus **access generation**. Grant/inheritance changes rotate affected descendant boards' access generations; a note move also changes its membership generation. Old rooms cannot accept new content/presence after the transaction. Remaining authorized clients rejoin using the **same Yjs binary history**, not a new text document. This prevents a delayed invalidation from broadcasting new content into an obsolete audience. Delete terminates the stream; restore changes the recovery epoch.
- Validate standalone/iframe WebSocket origins explicitly. Scrub browser-provided awareness identities using authenticated principal data; presence cannot impersonate another user or select an unauthorized board. Logout/account transitions close connections and discard outgoing in-memory scope state; expired renewal fails closed.
- Start with one active text-service writer. Use a PostgreSQL-backed lease/fencing token checked inside every text-commit transaction so rolling-deploy overlap cannot create competing checkpoint writers. Renew every 5 seconds with a 15-second lease; a lost/expired lease stops acceptance and closes sockets. Multiple active replicas require the separate phase 3B/3F delivery/presence proof, not merely a Railway replica setting.

### Concrete PostgreSQL model and write protocol

Choose normalized structural rows because commands must atomically validate/move individual entities and authorize indexed board ancestry. Do not serialize a whole board JSON value for each unrelated property edit.

| Logical table / owner | Required shape and invariants |
| --- | --- |
| Document scopes / API | Unique owner/workspace, internal scope UUID, `legacy/live` writer mode, recovery epoch and transactional event cursor. Qualify existing entity IDs by scope; preserve legacy string IDs and public board links. |
| Boards and ancestry / API | Parent group relation, canonical title/background reference, access/structure revisions and indexed ancestor-descendant closure. The group's displayed title derives from its child board's title, not a second independent field. Update ancestry only for structural changes. |
| Items / API | Scoped stable ID, board, kind, typed geometry and independent geometry/appearance/membership revisions. Use narrow type-specific options where needed; no rich-text HTML or asset bytes here. |
| Organizer membership / API | Unique child membership, same-board/type checks, integer sibling order and organizer order revision. Serialize a reorder under that organizer's lock; array indices never identify children. Preserve canvas stacking order separately. |
| Connections / API | Scoped ID and same-board endpoint references, enforced transactionally; only supported endpoint kinds. Moves remove crossing edges and transfer internal edges atomically. |
| Note streams and updates / Node | Stable note identity, editor schema, binary checkpoint at an explicit note sequence, append-only missing Yjs updates and committed text preview. Deduplicate identical update bytes by server-computed digest; Yjs causal identities handle semantically repeated updates with different encodings. |
| Command/save receipts / accepting service | Accepted operation/barrier ID, actor/session, epoch, payload digest, committed cursor and result reference. A retry returns the original receipt, not another mutation. Never use a state vector alone as a save receipt: delete-only updates can leave it unchanged. |
| Durable event outbox / both through SQL functions | Canonical event cursor, transaction ID, affected scopes/boards and versioned payload committed with state/receipt. Assign cursor order under the scope transaction lock; a bare PostgreSQL sequence is not commit order. |
| Assets / API | Authorized metadata and external storage key, upload state and deferred deletion eligibility. No base64 image payloads in edit/presence streams. |

- Keep grants authoritative in existing sharing storage, adapting indexed inheritance queries. Node gets a least-privilege database role with execution rights on required access/text functions, not unrestricted structural/grant writes. API migrations own all schema changes.
- Structural commands carry `operationId`, epoch/schema, stable IDs and expected property/membership/order revisions. Lock the scope cursor and affected records in a consistent order, check permissions/preconditions, mutate, record receipt/outbox and commit. Cross-board transfers share that transaction. Return explicit conflicts and current permitted canonical state; deliberate reapplication gets a new operation ID.
- Use a negotiated **`notes-realtime.v2`** contract for structural events/presence/relative anchors and persistence receipts. Do not reinterpret v1 integer carets. Structural commands remain authenticated HTTPS API calls; committed events reach Node through the outbox. Native Hocuspocus frames carry note text, not structural/ACL data.
- For text, the supported async **`beforeSync`** hook validates missing binary updates before apply/broadcast. The production SQL append function atomically checks current access/generations/fence and journals the accepted update. Only after commit may the hook return and Hocuspocus apply/fan out. A transport acceptance must not precede authorization/durability.
- Validate the supported editor schema, shared fragment names and bounded decoded state before acceptance; valid Yjs binary is not enough. Empty/already-covered sync messages create no content write. Cache/previews are derived from accepted text; HTML is not another writer.
- A client saves with a stable **save-barrier ID and local generation**, after flushing its provider batch. Prior frames on that connection must already be durably appended. Commit the receipt against the covered note cursor, then acknowledge that exact generation. A newer local generation stays dirty; duplicate acknowledgements are idempotent. Explicit failure keeps pending work. The proof exercises these supported hooks and also checkpoints at barriers; production barriers should reference the journal cursor instead of serializing the full note per acknowledgement.
- Use PostgreSQL outbox polling with `LISTEN/NOTIFY` as a wake-up optimization, not as the durable queue; poll at least every second to recover a missed notification. Publish after commit and replay by committed cursor. Filter projections for each subscriber; source-only readers do not receive destination content/names after a move.
- Bootstrap a board snapshot at cursor S, replay permitted events after S, then deliver live without a gap. Below the replay floor, resnapshot. Text reconnect uses checkpoint plus updates and Yjs missing-state exchange after current authorization. Navigation, local selection, camera and presence never enter a content transaction.
- Checkpoint a note after 256 journal updates or 1 MiB of accumulated update bytes, whichever comes first, and on orderly idle maintenance where useful. These are configurable compaction triggers, not note-size limits. Build from the complete accepted stream through a locked cursor; never overwrite a newer checkpoint with an older room's state. Prune only updates covered by the committed checkpoint/replay policy.
- Keep minimal accepted-operation identities for the recovery epoch's lifetime so an old in-memory retry cannot recreate content. Verbose event/receipt payloads can compact after seven days behind a recorded replay floor; retain the identity/digest/result cursor. Intentional database restore establishes a new epoch before reopening writes.

### Migration and client integration

- Add versioned SQL migrations and a resumable **per-scope** import. Audit IDs/links, supported legacy HTML and data URLs before transforming anything. Keep the original document/checksum until verification and backup/retention gates pass; inventory unsupported markup instead of silently stripping it. An unsupported document remains recoverable/read-only with explicit diagnostics.
- Import supported HTML once into engine-native Yjs state; persist that binary state and schema version. The browser proof covers paragraphs, bold, line breaks and intentional empty paragraphs, not every possible historic pasted HTML tag. The official `@tiptap/html@3.35.2` server importer has aligned core/PM peers and MIT metadata; validate its DOM peer and real legacy corpus during 3A, before selecting/installing it.
- Lock the scope during final import/cutover and atomically set `writer_mode = live`. Every legacy PUT checks that mode **inside its write transaction** and returns a distinct `409 collaboration_required`, never a retryable snapshot version-conflict. A PUT accepted before the fence must be included in the imported state. Do not support dual writers.
- Verify IDs, hierarchy, item/connection counts, organizer order, text/formatting/blank lines and asset references before enabling the scope. Migrate data URLs through the phase 2E asset path without deleting originals early. This is a new persistence model, not an arbitrary bump to the old document's schema number.
- Split frontend ownership into transport/session, pending-save state, structural command/apply, editor/schema, presence and local view-state modules. `canvas.ts` remains composition. Preserve current toolbar, scrollbar, navigation, iframe and gesture UX.
- Lazy-load the editor/provider bundle. Render passive note previews without mounting a full editable Tiptap instance for every canvas item; mount editor surfaces for local editing and visible remotely active text. Preserve local per-note undo and relative selection when changing surfaces; validate that lifecycle in 3D.
- Rollback preserves accepted journal updates and serves compatible/read-only recovery. It must not reactivate whole-document PUTs over live data. Actual production backup configuration, isolated restore rehearsal and migration rehearsal remain rollout gates.

### Selected limits and measured proof

Keep limits in focused shared configuration/negotiated capabilities so they can be tuned without scattering constants through controllers.

| Area | Initial setting / response |
| --- | --- |
| Current snapshot saver, phase 2A | 450 ms input debounce, 2 s maximum wait, immediate appropriate blur/navigation flush; no input-to-blur dependency. |
| Requests and retry | 15 s cloud/auth deadline; full-jitter exponential delays starting at 1 s, generated delays capped at 30 s. Honor longer `Retry-After`. After eight consecutive transient failures show persistent failure/retry UI; online/reconnect or explicit retry can start another cycle without another edit. Never retry permission/schema/stale-command failures blindly. |
| Pending memory per tab/scope | At most 512 pending logical batches/commands or 4 MiB encoded pending payload, whichever comes first. Losslessly merge adjacent text updates where possible. At the limit block further mutations with recovery/retry UI; retain existing pending data, never drop oldest edits. No persistent browser outbox. |
| Text transport | 50 ms fixed batching window, flushed before barriers; 256 KiB incremental frame, 1 MiB full text bootstrap/decoded note-state ceiling initially. Larger paste/update is rejected visibly, not truncated. Inventory existing notes before enforcing migration limits. |
| Commands and presence | 256 KiB structural command envelope; cursor/gesture previews at most 20/s/session and 2 KiB/presence message. Reject malformed/nonfinite coordinates; coalesce/drop stale previews, not durable operations. |
| Sessions and presence expiry | Five-minute delegation ticket, one-minute-early renewal, 10 s unauthenticated join deadline. Reuse provider/awareness liveness: native awareness refresh/expiry is approximately 15/30 s; configure/document Hocuspocus's transport timeout at 60 s rather than adding a second competing per-note heartbeat. Disconnected roster is unknown immediately. |
| Collaborator cache, phase 2C | 100 scoped board entries with 30 s stale-while-revalidate freshness; cache empty results, deduplicate per key, invalidate on grant/hierarchy/auth changes. Cache data never authorizes editing. Cached avatars render without awaiting HTTP. |
| Proof regression gates | Minimal fixture bundle at most 150 KiB gzip; two-client 5,120-character note with 20 edits, loopback durable-ack + peer-apply p95 under 500 ms. This is a coarse local regression gate, not a product SLA. |

**Executed evidence:** `tests/collaboration-spike` runs isolated real PostgreSQL **17.12** with `fsync` and `synchronous_commit` on, plus Node/Hocuspocus and independent Edge contexts. It passes imported supported HTML/empty lines, concurrent text/bold, relative-caret displacement, local-only undo, Chromium composition during a remote edit, viewer write rejection and deliberately full localStorage. Database locks prove no text broadcast before journal acceptance; blocked/failed saves do not falsely acknowledge, newer edits stay dirty, delete-only updates persist despite an unchanged state vector, and duplicate/lost acknowledgements retry safely. Abruptly killing/restarting Node recovers committed content and open-page pending edits without reseeding.

On Windows / AMD Ryzen 9 5900HS / Node 24.22.1, the recorded smoke run took 13.696 s including fault scenarios; the separate two-client 5,120-character/20-edit sample measured **33 ms p95** for durable acknowledgement plus peer apply, including Playwright coordination/10 ms polling, without simulated network latency. Vite reported **456.87 kB raw / 139.49 kB gzip** for the isolated editor/provider fixture, not the incremental production app cost. The 150 KiB gzip gate passed. These small-fixture results do not explain or measure the production collaborator delay.

Phase 2 captures the real app baseline before optimizations using seeded fixtures: 100 boards, 1,000 items including 2,000-character notes, 10 effective collaborators with inherited grants, and cold/warm avatar loads; also a large single board with 200 visible items and image references. Measure standalone/iframe with realistic network latency and database query plans. Required invariants are zero content writes for navigation/presence and zero awaited collaborator requests on a warm cache hit. Do not turn the local proof's 33 ms into a production p95 promise.

### Phase 1 readiness review

Product scope and the following phase 1 engineering decisions are settled.

| Exit item | Current status |
| --- | --- |
| Sync ownership, UX, reconnect/conflict rules, no browser drafts and same-project Railway approval | Decided and documented. |
| Platform/library fit | Exact MIT collaboration versions resolved and ran together; test/build license inventory and bounded bundle cost recorded. No paid collaboration service required. |
| Auth/service boundary | Decided above: existing cookie authority, short ES256 delegation, authoritative SQL access checks, generation-based rooms and renewal/revocation/fencing. Production integration remains 3A/3B, not something the fixture claims to implement. |
| Storage/protocol/migration design | Decided above: normalized structure, per-note binary journal/checkpoints, versioned events/receipts, transactional outbox/cursors, epoch fencing and atomic legacy-writer cutover. Production SQL/import remains implementation work. |
| Bounded executable proof | Passed against real PostgreSQL and independent Edge contexts, including supported HTML, composition, relative carets, concurrent formatting/local undo, persist-before-broadcast, failures, delete-only/lost/duplicate acknowledgements and crash/reconnect. |
| Limits and measurable gates | Concrete initial bounds, measured small-fixture/bundle gates and representative phase 2 baseline fixtures recorded. No production latency/capacity claim. |

The bounded phase 1B proof and technical decision record above complete this planning gate, not the live product. Actual Railway provisioning, backup enablement/cost verification and production restore rehearsal remain rollout prerequisites.

**Phase 1 is complete for planning/feasibility; phase 2A is the next implementation prompt.** The deliberately bounded proof does not cover real account/ASP.NET ticket exchange, transactional production ACL races, hierarchy commands, large-scale load, multi-instance failover, all OS/browser IMEs or production backup/restore. Their explicit phase 3/rollout gates remain mandatory; none is silently marked shipped by this sign-off.

### Phase 1 reference material

Official documentation reviewed on 2026-12-10; recheck selected package versions before implementation:

- [Yjs incremental updates and state vectors](https://docs.yjs.dev/api/document-updates)
- [Tiptap without a frontend framework](https://tiptap.dev/docs/editor/getting-started/install/vanilla-javascript)
- [Tiptap collaboration, schema handling and history](https://tiptap.dev/docs/editor/extensions/functionality/collaboration)
- [Direct ProseMirror/Yjs binding](https://docs.yjs.dev/ecosystem/editor-bindings/prosemirror)
- [Yjs relative positions](https://docs.yjs.dev/api/relative-positions) and [origin-scoped undo](https://docs.yjs.dev/api/undo-manager)
- [Yjs awareness](https://docs.yjs.dev/api/about-awareness) and [WebSocket provider behavior](https://docs.yjs.dev/ecosystem/connection-provider/y-websocket)
- [ProseMirror central-authority collaboration example](https://prosemirror.net/examples/collab/)
- [Railway WebSocket networking support/limits](https://docs.railway.com/networking/public-networking/specs-and-limits), [private networking boundaries](https://docs.railway.com/networking/private-networking), and [connecting services to PostgreSQL](https://docs.railway.com/databases/postgresql)
- [Hocuspocus self-hosted server](https://tiptap.dev/docs/hocuspocus/getting-started/overview), [PostgreSQL-compatible database adapter](https://tiptap.dev/docs/hocuspocus/server/extensions/database), and [authentication/storage hooks](https://tiptap.dev/docs/hocuspocus/server/hooks)
- [Hocuspocus persistence debounce settings](https://tiptap.dev/docs/hocuspocus/server/configuration) and [provider event meanings](https://tiptap.dev/docs/hocuspocus/provider/events)
- [Railway backups](https://docs.railway.com/volumes/backups) and [point-in-time recovery](https://docs.railway.com/volumes/point-in-time-recovery)

# Phase 2/3: Optimization

Prerequisite: phase 1 is signed off, including the engine/provider and deployment gates. Optimization must keep the current app functional before live transport exists.

| Prompt | Bounded deliverable and completion gate |
| --- | --- |
| 2A - Saving reliability and observability | Reproduce the reported single-tab quota case independently of cloud stalls. Make BroadcastChannel primary with a real, bounded fallback and explicit degraded-state reporting. Add input-driven debounced/max-wait saves, bounded requests, safe automatic retry and persistent acknowledgement-based save status. Regressions cover stalled requests, quota, no-blur typing, newer queued edits and auth changes. Do not report quota cleanup alone as an autosave fix. |
| 2B - Content/view-state separation | Navigation, camera and local selection no longer dirty, timestamp, save or broadcast shared content. Applying updates preserves each tab's current readable board/camera. Retain deep links and own-Home semantics; explicitly handle legacy saved view fields without an unnecessary schema bump. |
| 2C - Collaborator cache and request lifecycle | Bounded in-memory results keyed by authenticated user/owner/workspace/board, including empty results. Render cached data immediately, deduplicate per key, avoid global request blocking, and guard success AND error paths against stale scopes. Failed loads remain retryable. Invalidate affected descendant results after inherited grant changes and clear on auth/scope changes; never cache authorization as permission to edit. |
| 2D - Backend sharing/query work | Use authoritative indexed board existence/ancestry for grant queries and inherited collaborator/access resolution without projecting note bodies. Match indexes to actual active-grant queries, validate query plans and avoid new blanket JSONB indexes. Deliver backend contracts before dependent frontend changes; preserve fail-closed behavior. |
| 2E - Asset storage | Implement authorized upload/read/reference lifecycle in the backend/storage deployment, then integrate image/background creation in notes. Preserve old data URLs during a resumable verified migration; never delete originals before replacement is durable. Bound uploads and make retries safe. |
| 2F - Bounded persistence and rendering work | Avoid full board-index rebuilds for nonstructural edits; keep index changes atomic with structure. Establish focused content-change/apply boundaries and affected-item rendering without installing a second competing sync model. Reduce redundant whole-tree cloning/serialization only where measurements justify it. Preserve active editor/selection and existing gesture behavior. |

Dependencies: 2A precedes later runtime changes; 2B precedes 2F. 2C can proceed independently of 2D for current direct-grant caching, but inherited-list UX waits for 2D's backend contract. 2E is backend-first. Record baselines/results in Progress output; update `AGENTS.md` with each shipped behavior change.

# Phase 3/3: Live sync implementation

Prerequisites: phase 2 reliability gates pass and phase 1's chosen architecture is deployable. Reuse the chosen libraries; do not invent a rich-text merge algorithm.

| Prompt | Bounded deliverable and completion gate |
| --- | --- |
| 3A - Durable protocol and storage | Implement versioned edit/ack/rejection/replay contracts, durable deduplication, checkpoints/update storage, migrations and publish-after-commit recovery. Prepare the server-enforced single-writer capability fence and verified legacy import. |
| 3B - Authorized transport and recovery | Implement authenticated subscriptions, snapshot-plus-gap replay, session renewal, permission invalidation and cross-instance delivery. Persist-before-ack, reconnect and restart behavior must work before presenting a green live/saved state. |
| 3C - Structural editing | Wire item/group/organizer/connection commands, atomic cross-board transfers, concurrent geometry/property rules, targeted rendering and conditional local structural undo. Preserve source/destination authorization and independent navigation. |
| 3D - Rich-text editing | Integrate the validated editor/engine/provider, per-note identity, input updates, relative carets, local-origin undo and migration of legacy content. Remove whole-HTML replacement and blur-only sync from the collaborative path. Validate note move/delete access races. |
| 3E - Presence UX | Add scoped roster, online avatar outlines/tooltips, world-coordinate cursors, remote item/text selections and expiring gesture previews. Aggregate sessions, handle unknown/disconnected status, and keep presence off durable save/history queues. |
| 3F - Integration and rollout | Exercise the acceptance matrix across accounts/tabs/iframe, network faults, revoked access, large fixtures, compaction, restart and multiple instances. Rehearse migration and non-destructive rollback; enable capabilities gradually only after the data-safety gates pass. |

Dependencies: 3A -> 3B; 3C and 3D require 3A/3B and their shared identity/membership contracts. 3E requires 3B plus the editor-relative position contract for text carets. 3F requires all previous deliverables. Text or structural work may be developed independently behind disabled capabilities, but incomplete co-editing must not be presented as ready.

# Progress output

## 2026-12-10 - Phase 1A: synchronization contract and implementation roadmap

- Completed the first planning prompt: mapped current code/backend foundations; defined durable/local/presence ownership, conflict rules, cross-board transactions, access-aware online/cursor UX, acknowledgement-based saving, reconnect/undo, migration and rollout constraints.
- Corrected "tab-sync rate limit" to browser storage quota and retained the actual autosave interruption as a separate unresolved incident. Prioritized saving reliability ahead of performance and live transport.
- Reviewed official editor/Yjs documentation. Preferred candidate is Yjs with a Tiptap adapter for isolated note text, plus server-authoritative structural commands. This is a recommendation, not an installed stack or proven provider/deployment.
- Split phases 2 and 3 into bounded prompts with dependencies and acceptance gates. No runtime, package, schema or deployment changes were made. The existing `img.png` was left untouched.
- **Phase 1 remains in progress. Next prompt: 1B**, validate the editor/provider/backend fit, durable acknowledgement/recovery, exact storage/protocol choices and measured limits. Do not start phase 2 or claim live collaboration works before that gate is resolved.

## 2026-12-10 - Phase 1B: approved engine and hosting/recovery documentation

- User selected Yjs + Tiptap and explicitly allowed clean refactoring/database changes with data-preserving migrations; do not preserve legacy writers through permanent workarounds.
- Checked official Railway and Hocuspocus documentation. Railway can host WebSockets and a Node collaboration service using the existing PostgreSQL deployment. Hocuspocus is the recommended self-hosted provider candidate; no move to another platform or paid collaboration cloud is required by this direction.
- Documented that private networking needs the same Railway project/environment, a new service is not the same as a new repository, and actual service provisioning/cost/access remains to be confirmed rather than assumed.
- Explained committed-edit durability versus open-page reconnect recovery, unacknowledged browser-crash drafts and database disaster recovery. Hocuspocus's debounced store and initial `synced` event are not durable acknowledgements.
- **Phase 1B is still in progress.** The executable editor/provider/durable-ack/restart proof, exact schema/protocol/version choices and measured limits remain open. Product/operator confirmations are device-local draft recovery scope, backup/PITR objectives and additional Railway service provisioning. No dependencies, runtime code, schema, credentials or deployments were changed.

## 2026-12-10 - Phase 1B: service approval and recovery/conflict policy

- User approved a supported collaboration service in the same Railway project and confirmed saved-edit durability, automatic open-page reconnect synchronization, and no recovery of unacknowledged edits after browser/page closure or crash. Clear saving/saved feedback is mandatory; persistent browser drafts/offline outboxes are out of scope.
- Defined reconnect ordering: Yjs causal updates/state vectors for note text, stable operation IDs and expected property/membership revisions for structural changes, current authorization/deletion checks, and explicit stale-command conflicts rather than timestamp-driven overwrites.
- Recorded conditional preference for daily backups and bounded old-backup retention. Railway documents incremental backups and six-day daily retention; actual settings, cost and restore availability are unverified. Distinguish backup expiry from deleting live data or unsafe collaboration-log pruning.
- Added restore-epoch fencing so existing client queues cannot undo an intentional database rollback, and noted that external image recovery needs its own retention alignment.
- **Phase 1B remains in progress:** integration/durable-ack/restart proof, pinned versions, schema/protocol/storage details and measurements are still pending. Product scope is no longer blocked on local drafts or same-project hosting approval. No runtime, dependencies, database/deployment settings or unrelated files were changed.

## 2026-12-10 - Phase 1 readiness review

- Reviewed the current plan against the user's confirmed decisions. No additional product requirement decisions are blocking phase 1.
- Added an exit checklist distinguishing settled requirements/documentation from pending version/provider validation, concrete auth and storage/protocol contracts, bounded executable proof and measurable limits.
- **Phase 1 is not complete yet. Next work is the bounded 1B proof plus final technical decisions**, not phase 2 or production provisioning. Backup configuration/restore rehearsal remains a rollout gate, not a reason to block local planning. No runtime or deployment changes were made.

## 2026-12-10 - Phase 1B: stack proof and final engineering decisions

- Completed the version/license check with exact compatible Yjs/Tiptap/Hocuspocus pins and a separately locked, intentional harness in `tests/collaboration-spike`. MIT collaboration libraries require no paid cloud product; documented transitive/tool notice obligations separately.
- Ran the bounded two-user editor/persistence proof against disposable real PostgreSQL 17.12. Covered concurrent formatting/text, supported HTML/empty lines, relative caret movement, local undo, browser composition during a remote edit, read-only rejection, quota-blocked storage, pre-broadcast commit gating, failed/overlapping saves, unchanged-vector deletion, lost/duplicate acknowledgements and abrupt Node restart with open-page reconnect.
- Found that retry/reconnect can duplicate a valid acknowledgement; the proof now treats matching duplicate receipts idempotently rather than as an error. Provider `synced` remains distinct from durable save feedback.
- Locked the delegated technical direction: scoped ES256 tickets without sharing the existing cookie secret; current transactional access checks and access-generation rooms; normalized structural rows; stable note binary journals/checkpoints; explicit save barriers, revisions/outbox/replay, restore/service fencing and atomic legacy-writer migration.
- Selected bounded memory/payload/cache/retry/presence defaults and recorded a reproducible smoke measurement: 33 ms p95 for two-client 5,120-character/20-edit durable ack + apply on loopback; 139.49 kB fixture gzip bundle. These are not production collaborator-performance measurements.
- **Phase 1 planning/feasibility is complete. Next: phase 2A**, first reproducing and fixing actual save reliability/quota symptoms with baseline instrumentation. No production application/dependency, backend/database, credential or Railway changes were made; only the plan, architecture/testing documentation and isolated harness changed. `img.png` remains untouched.