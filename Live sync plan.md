# Goal

Collaborators can edit the same notes simultaneously without refreshing, see who is connected, and see each other's cursors without losing independent navigation or overwriting unrelated edits.

The order is **define the synchronization contract -> fix saving and optimize -> implement live collaboration**. A working connection is not proof of durable saving or correct conflict handling.

## Current status (authoritative)

- **Phase 1 technical planning and bounded local proof:** complete within the scope recorded in the readiness review.
- **Phase 1 sign-off:** approved by the user on 2026-12-10.
- **Phase 2 - Optimization:** in progress; 2A.1-2A.5, 2B.1, 2C.1-2C.2, 2D.1, 2E.1-2E.2 and the separate TypeScript/zoom-resize repairs are complete locally. Saving is content-only, tab views remain independent, and effective collaborators use scoped caching, indexed reads and actual source management. The user confirmed deployed collaborator caching/source management and private image/background uploads. **2E.3 legacy migration is superseded by an explicit fresh-start decision**. The user verified their cloud-note TXT download; its temporary feature and stale handoff documentation are now retired. Current snapshot/schema/auth behavior remains required until its live replacement is verified. No production content has been reset or migrated by this cleanup; dependency maintenance 2E.4, 2F and phase 3 remain unstarted.
- **Phase 3 - Live sync:** not started.
- **Live-collaboration production readiness:** not complete. Ticket/ACL integration, live-schema setup, deployment, fresh-scope activation and backup/restore verification remain outstanding. Existing authenticated cloud notes/private assets are not an unimplemented foundation.

This summary and each phase's task/readiness section describe the current state. Completed planning is not proof that production features have been implemented or verified.

## Cloned repos you can edit, locally, with no worktrees
- Notes (Where the notes live): C:\Development\notes
- Framework backend (Backend for the notes): C:\Development\framework-backend
- Main site (Is what stores the authentication and uses an iframe to display the notes repo): C:\Development\framework-site

## How to use this document

- This is a **living plan, not a chronological log**. Update the relevant sections in place throughout all three phases. Git preserves previous versions; do not append dated session reports or retain superseded status announcements.
- Each phase states its purpose, agreed decisions, completed work/evidence and remaining tasks. After each bounded task, update **Current status**, the relevant task checkbox or readiness row, and any affected requirements, dependencies or blockers.
- Keep important rationale, unresolved risks and reproducible verification results beside the relevant phase/task. Record fixture/environment details and distinguish measured evidence from assumptions or unverified production behavior. Replace obsolete conclusions rather than accumulating contradictory entries.
- If implementation requires an agreed deviation, update the affected design and dependent tasks in place and explain the current rationale there. Documentation cleanup alone must not change a task's completion status, waive verification gates or authorize the next phase.
- This is a target design, not a description of shipped functionality. `AGENTS.md` remains the current behavior reference and must be updated alongside later runtime changes.
- Work spans `darketomaly/notes` (canvas/editor/UX), `darketomaly/framework-backend` (authorization, database and APIs), and potentially a dedicated collaboration service. A frontend-only change cannot complete backend tasks.
- Phase 1A/1B's design decisions and bounded feasibility proof are complete, with user sign-off recorded above. The user selected Yjs + Tiptap, approved clean architectural/database refactoring and a collaboration service in the same Railway project, and subsequently chose fresh content rather than legacy-data conversion. Recovery covers durable saved edits and open-page reconnect, without persistent browser drafts. The proof lives only in `tests/collaboration-spike`; the application still has no live transport or deployed collaboration service. Existing snapshot save receipts and schema bootstrap remain active requirements until replaced.
- Do not silently advance phases, install collaboration dependencies into the application, deploy services, or migrate production data as part of planning. Phase 1B's separately locked test harness is the bounded exception, not production integration.

# Phase 1/3: Plan

**Purpose:** define what synchronizes, settle the architecture/recovery contracts, and validate the selected libraries in an isolated proof before changing the application.

**Status:** technical planning and bounded local proof complete; user review/sign-off approved on 2026-12-10. Completed work, evidence and remaining production gates are summarized in the readiness review below.

## 1A. Requirements and architecture contract

### Current implementation and reported incident

The source review on 2026-12-10 established the baseline below; implemented phase-2 fixes are reflected in place:

- `model.ts` embeds child boards in group items. `document.ts` snapshots the entire tree together with board path, selection and camera. Schema version 2 adds optional stable image/background references (2E.2), preserving version-1 originals through explicit migration; it is not an edit revision.
- `state.ts` separates lightweight navigation notifications from content changes (2B.1). Navigation/camera/selection/URL changes do not advance mutation timestamps or enter saving/publication; history compares board content only. Same-document remote updates retain this tab's readable view, while initial hydration still restores legacy view fields.
- Note input, toolbar formatting and group/organizer title edits now schedule saving while focused (2A.4). `state.ts` marks mutations without cloning; `autosave.ts` captures the newest snapshot per batch with a 450 ms debounce/2-second maximum wait, serializes requests and retains captured failures by identity. IME provisional text is excluded and blur flushes pending input. `cloud-requests.ts` bounds auth/document attempts to 15 seconds and retries transient failures (2A.3); typed acknowledgement-based feedback, explicit recovery and dirty-page warnings are implemented locally in 2A.5.
- `tab-sync.ts` now uses BroadcastChannel without localStorage access when it works (2A.2). Its fallback writes only a bounded after-save invalidation to `notes.canvas.tab-sync-event` and reloads authorized committed data; it no longer stores full document snapshots there. The pre-optimization quota reproduction is preserved as the comparison baseline in 2A.1, while executable regressions now enforce zero storage writes on the healthy primary path.
- The reported `QuotaExceededError` is a browser storage limit, not an API rate limit. It does not by itself explain the user's observed autosave interruption and recovery about a minute later: autosave is queued first and the storage exception is caught. Investigate both symptoms, not only the console error.
- Existing inline images/group backgrounds remain readable until deliberately removed by the user. New cloud content can use finalized stable references behind `PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=true` (2E.2); localhost retains its isolated data-URL experience. The 2E.3 bulk converter is discarded and the verified TXT export retired. Future live activation uses explicitly approved fresh content, not automatic conversion or deletion. Effective collaborator lists use a 100-entry in-memory LRU keyed by authenticated user/owner/workspace/board, with 30-second freshness and independent per-key requests (2C.1/2C.2). Cached/empty results render without an awaited request; stale visits revalidate in the background. The opt-in 2D.1 contract drives direct/inherited source UI, owner-only source revocation and descendant/hierarchy invalidation.
- The backend stores one versioned JSONB document per owner/workspace, separate grants/invitations, and a board index. 2A.3 adds one nullable latest-write identity per document for safe lost-response reconciliation; genuine conflicts explicitly fail instead of client-timestamp snapshot replay. The index trigger still deletes/rebuilds all indexed boards after document updates. Grant listing now uses indexed existence/ancestry, active grants and invitation status in one SQL snapshot without loading/projecting document bodies (2D.1); document/realtime access and sharing mutations retain their existing paths.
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

Stable board/item/note/connection IDs survive moves; duplicates get new IDs throughout the copied subtree. Fresh live scopes generate and enforce unique scoped IDs from creation; there is no historic-ID import or old-link alias layer. No shared change may depend on DOM position or array index alone.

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
- Preserve own-Home behavior, deep links/iframe URL bridging, viewer read-only behavior, custom scrollbars, drop animations, keyboard shortcuts and intentional empty note lines. Note/image resizing converts viewport measurements to canvas units before minimum-size constraints so the corner tracks the pointer at any zoom. Collaboration overlays/status need accessible names, non-color status cues, and reduced-motion handling.

### Saving, disconnects and recovery

Keep connection status separate from saving status. The existing timed toast is suitable for outcomes, not the only place to show an ongoing unsaved/error state.

**Implemented placement and appearance (2A.5, locally verified):** a small save-status indicator in the bottom-right toolbar, immediately to the left of the zoom button/display. It shows **Saving... | Do not close** with a subtle spinner while a save is in flight, then **Saved** only after the current local revision is durably acknowledged. Unsaved/retrying/offline/failed states remain visible in the same location, without replacing the separate tab-sync indicator or obscuring zoom/scrollbar controls. Reduced motion disables animation, and the label announces state changes accessibly. Localhost says **Saved locally**, not cloud Saved.

**Deployment observation (user-verified):** completed cloud saves reload correctly; refreshing while a PUT is still pending can lose unacknowledged edits. A pending request is not a Saved acknowledgement. This observation does not establish the cause of every earlier delay; request recovery, focused-input saving and status/unload-warning UX are now implemented locally in 2A.3-2A.5, not claimed as deployed here. Faster requests and warnings reduce risk but do not guarantee that an interrupted save completes.

| Save state | Meaning shown to the user |
| --- | --- |
| Unsaved changes | A local content change exists that is not durably acknowledged. Input, not just blur, enters this state. |
| Saving... \| Do not close | An attempt is in flight. Newer edits keep the document dirty even if an older attempt succeeds. |
| Saved | Every local change through the displayed revision/generation has a durable server acknowledgement. A sent message, peer echo, open socket or provider `synced` event is insufficient. |
| Reconnecting / unsaved changes | Connection is unavailable; pending work remains in this page's memory. Last acknowledged edits remain saved, but new work is not. |
| Save failed / action required | Retry budget, access or validation needs attention. Keep a persistent indication and an explicit retry/recovery action; never silently label discarded or server-winner edits as saved. |

- In phase 2, debounce text input and impose a maximum wait so continued typing cannot postpone saving forever. Keep blur/navigation flush behavior where appropriate.
- Bound cloud/auth request duration. Retry transient failures with bounded exponential backoff and jitter; respect `Retry-After`. Do not blindly retry invalid payloads or permission denials.
- A timeout may happen after a server commit. Retries must be idempotent or reconcile the already-committed result; do not generate duplicate items/assets or overwrite newer content.
- Retain pending edits across transient failures within the same authorized page/session. Reconnect fetches current access and missing server changes before rebasing/replaying pending work. A rejected stale structural command needs visible reconciliation.
- Confirmed user scope: unacknowledged edits do not need to survive closing/reloading/crashing the page or browser. Do not add a production localStorage/IndexedDB draft/document cache, persistent offline outbox, or background save guarantee. Show persistent saving/saved/failure feedback, warn on unload while dirty where browsers permit, and provide deliberate copy/export recovery while access remains authorized.
- Bound the in-memory pending queue by count/bytes using the selected limits below. At the limit, stop accepting additional edits with an explicit explanation and recovery action; do not silently drop old edits.
- Logout/account/owner-scope transitions must never send one scope's queued edits to another. Preserve existing fail-closed logout cleanup; do not expose private content after revocation. A transient reconnect is not an account switch.
- Remote updates apply to the active editor and affected items without replacing the editor DOM, losing composition/selection, or waiting indefinitely for blur.

#### Reconnecting without overwriting newer work

The user delegated conflict/reconnect implementation choices. Record timestamps for display, diagnostics and auditing, but never use a client's "newest timestamp" as permission to overwrite server state.

- **Rich text:** retain the pending Yjs updates and exchange engine state vectors/missing updates after reauthorization. Yjs's causal identities merge concurrent operations idempotently; do not resend an old HTML/JSON snapshot. This provides deterministic convergence, not an understanding of human intent: concurrent rewrites of the same sentence can combine contributions rather than pick the "better" wording.
- **Structural edits:** carry a stable operation ID plus expected revisions for affected properties/conflict groups, membership and target identities as appropriate. Reconcile already-committed retries by operation ID instead of executing them twice. Validate the remaining pending commands against current state; unrelated changes can proceed, but stale same-property/membership changes need explicit conflict feedback and deliberate reapplication.
- **Deleted/moved targets and permissions:** reconnect must check that the note/item still exists and that access still applies at its current membership. Reject or reconcile invalid work visibly; never recreate a deleted note or bypass a revocation merely because the client has a pending update.
- **Recovery generation:** ordinary reconnect uses the same durable history. After an intentional database rollback/restore, the operator must establish a new recovery epoch, invalidate existing subscriptions and fence updates/commands from the superseded history. Do not automatically replay old client queues into the restored database.

### Engine evaluation and preferred direction

**Current user decision:** use Yjs + Tiptap with clean refactoring, including the database. The operator verified their text export and accepts explicitly approved fresh content; do not build a legacy importer, old-ID adapter or parallel snapshot writer. Preserve intended UX and accepted live edits, not obsolete implementation details. Existing production data is not automatically cleared by this approval.

The evaluation below records the rationale. The isolated phase 1B proof now validates the selected editor/provider and PostgreSQL persistence hooks. It does not establish production authorization, deployment readiness or a large-board performance claim.

| Approach | Fit and tradeoff | Decision |
| --- | --- | --- |
| Yjs + Tiptap's ProseMirror-based editor/collaboration binding | Existing rich-text merge model, relative positions and origin-scoped undo; works without React/Vue. Requires replacing raw contenteditable/execCommand editing, validating new rich-text input, compatible versions and a durable server provider. | Selected and validated in the bounded phase 1B proof. Production integration belongs to phase 3D; use only the needed editor features and preserve the existing floating toolbar/UX. |
| Yjs + direct ProseMirror binding | Similar merge foundation with tighter low-level control, but more editor setup and behavior ownership. | Not selected. Revisit only if an evidenced Tiptap blocker requires a new decision. |
| ProseMirror's central-authority collaboration | Established step/version/rebase approach, but the server must process the editor model and implement persistence, retry and recovery correctly. | Not selected. Do not reopen the merge-model decision merely because application-specific storage/auth integration is required. |
| Whole-document snapshots over WebSocket or polling | Easy transport change but retains overwrite conflicts, expensive payloads and active-editor replacement. | Rejected as the live-editing architecture. Periodic refresh is not co-editing. |

Chosen design direction: **server-authoritative structural commands plus isolated per-note Yjs/Tiptap rich-text collaboration**.

- Structure, hierarchy, connections, membership and ACL checks remain server-authoritative. The merge engine does not enforce business invariants or authorize cross-board moves.
- Each note has an isolated rich-text document keyed by owner/workspace/stable note identity; its current board membership determines access. Do not give a scoped collaborator an owner-wide CRDT that contains unreadable boards.
- A text update must not carry permission, placement or arbitrary structural changes. Validate room identity, access, size and supported content. A mergeable binary update is not automatically a valid/authorized update.
- Use a maintained provider where practical, but verify its authentication, read-only enforcement, persistence acknowledgements, storage fallback and deployment behavior. Do not assume a generic demo server satisfies these requirements.
- Keep Railway and the existing PostgreSQL database. The selected deployment design adds a Node/TypeScript collaboration service alongside the ASP.NET backend, rather than porting Yjs into C# or replacing the backend. The backend remains the authorization authority; follow the explicit service/session contract below.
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
- Both services can use the existing PostgreSQL deployment through appropriate server-side credentials. Define the new live schema and explicit table/write ownership without converting old note data. Never expose database credentials to the browser or keep production state only on the collaboration container filesystem.
- Hocuspocus runs on Node/TypeScript and documents a generic database extension that can store Yjs binary state in PostgreSQL. Restoring the same engine-native state is required; recreating a fresh Y.Doc from HTML on every load would duplicate content/history.
- Node 22+ is required by the documented Hocuspocus v4 hooks. Use the compatible pinned version set above, rechecking support before implementation/upgrades rather than installing independent "latest" versions.
- Keep authorization centralized: Hocuspocus must authenticate the session and obtain current scope/role from the backend using a defined trust mechanism, then handle renewal/revocation. A document name or a browser-supplied user ID is not authorization.
- The user approved an additional collaboration service in the same Railway project, keeping the existing backend/PostgreSQL arrangement. A new service does not require another repository. Exact placement/environment, region, cost and deployment access still need verification before provisioning; this approval does not mean anything has already been deployed.
- Use documented public APIs, compatible pinned versions and supported persistence/auth extension points. Do not force a C# Yjs port, fork a provider or rely on undocumented lifecycle behavior to preserve legacy architecture. Documentation establishes hosting fit, not a promise of zero bugs or 100% operational availability; the integration/restart/failure proof remains mandatory.
- A single collaboration instance is a possible initial deployment, not permission to assume multi-instance correctness. Verify restart/reconnect first; enable replicas only with proven shared event delivery, access invalidation and presence behavior.

**Important persistence distinction:** Hocuspocus documents `onStoreDocument` as debounced (currently 2 s debounce / 10 s maximum by default), while the provider's `synced` event describes initial Yjs synchronization. Neither initial sync nor an edit visible to peers proves that PostgreSQL has committed that edit.

Use the supported persistence/extension lifecycle to track exactly which changes are covered by a successful database commit and report a persistence acknowledgement to the client. A short documented "Saving" window is acceptable; premature "Saved" is not. The isolated proof covers failures, overlapping saves, retries and restart recovery; production integration must independently satisfy those gates. Changing a debounce setting alone does not create a durable-ack protocol.

**Confirmed durable-save/recovery scope, 2026-12-10:**

| Situation | Agreed scope |
| --- | --- |
| App service crashes/redeploys after "Saved" | Saved edits survive and are restored from committed PostgreSQL state. This is a core correctness requirement, not an optional optimization; it assumes the database's durable storage itself remains available/intact. |
| Network drops while the page stays open | Keep bounded pending edits in memory, show unsaved/reconnecting, and automatically merge/retry after reauthorization. Never require a new edit to wake the save queue. |
| Page/browser closes or crashes before "Saved" | No persistent recovery of unacknowledged changes is required. Clear saving/saved/failure feedback is required. Do not add durable browser drafts or a persistent offline edit queue. |
| Database is lost/corrupted or a schema change is faulty | User favors daily snapshots with bounded retention, subject to reasonable storage cost. Inspect actual Railway backup settings/size/change rate and rehearse a restore before production schema changes; do not assume snapshots already exist or promise zero data loss. |

Database disaster includes accidental deletion, an incorrect schema change, application bugs persisting logically invalid data, or loss/corruption of database storage. Backups are the safety net; input/schema validation and transactional correctness still prevent bad data in normal operation.

Daily snapshots are an appropriate initial recovery proposal, not something configured by editing this plan:

- Railway documents incremental copy-on-write volume backups and automatic daily-backup retention of six days. Verify the actual service's enabled schedule and available restores; do not assume the account plan enabled backups for this existing database.
- Inspect current volume usage and changed data over a representative week before estimating cost. Incremental storage avoids independent full copies each day, but heavy updates/deletes and compaction can still increase retained storage. No price or storage budget has been approved by this plan.
- Take a manual pre-change backup and restore/rehearse against an isolated copy. Recover affected notes selectively where possible; blindly rolling back a shared database would also roll back unrelated applications/users.
- A daily schedule can lose changes since the last successful backup, approximately 24 hours with healthy scheduling and potentially longer after failed/missed backups. State that limit explicitly; if it becomes unacceptable, evaluate PITR separately rather than implying ordinary "Saved" covers total database loss.
- Expire old **backup snapshots** under the configured retention policy. Do not delete live notes/grants or arbitrary Yjs updates by age. Collaboration-log compaction requires a durable checkpoint and a supported resync/replay floor; these are separate retention mechanisms.
- Database backups do not automatically back up external image bytes. Asset retention/recovery must remain compatible with retained database backups before unreferenced asset cleanup is enabled.

Product scope is settled for normal crashes/reconnect and browser closure. Remaining work is engineering validation and operational verification of deployment/backup settings, cost, recovery epoch handling and a restore rehearsal; no credentials should be pasted into this plan.

### Storage, transport and fresh-start boundaries

PostgreSQL remains the durable source of truth. These are logical responsibilities, not permission to alter production schemas or discard data:

| Responsibility | Target shape |
| --- | --- |
| Board metadata/structure | Normalized board/item/membership/connection rows, not board-wide mutable JSONB. Keep typed common fields, narrowly scoped JSONB for type-specific options, explicit property revisions and indexed ancestry; see the concrete contract below. |
| Rich-text state | Per-note engine-native checkpoint plus incremental updates, with stable identity across moves. Passive previews are derived read representations, not an independent competing writer. |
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
- Current document GET/PUT remains the active phase-2 implementation, not a data-import path. At live activation, reject old snapshot writers transactionally with a distinct capability error so an old tab cannot overwrite live updates. Retire the superseded snapshot path in the coordinated live release; do not maintain a permanent parallel writer or materialization bridge.
- Start live storage with new approved scopes, IDs and empty engine-native note state. No bulk HTML/data-URL import, resumable converter or checksum/archive machinery is planned. Schema definitions and fixtures are still required; deleting SQL needed by current services is not fresh-start cleanup.
- Roll out behind a server-enforced capability gate after fresh-scope/stale-client and restore rehearsals. Only explicitly approved owner/workspace content can be replaced; never reset the shared database, unrelated users, grants or bucket objects. Rollback stops/read-restricts the live service while retaining accepted updates, not reactivating an older destructive snapshot writer.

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
| Fresh live activation with an old client still open | Old snapshot writes are rejected; no dual writer, automatic content import, silent reset or loss of accepted live updates. |

Capture a baseline before changing performance behavior: edit-to-durable-ack, group-navigation-to-avatar-data and avatar-paint times, event-loop long tasks, snapshot/update bytes, save/query counts, board-index rows changed and conflict rate. Distinguish network/asset time from database execution; use query plans before adding indexes.

Selected engineering defaults and proof budgets are recorded below. They are configurable starting points, not production latency or capacity promises. Presence expiry must respect the selected provider rather than inventing a second contradictory per-note heartbeat.

Record a reproducible fixture size, client count, network latency and hardware before setting p95 latency/payload budgets. A cached board's collaborator data should render without awaiting a network request; navigation/presence alone should create zero content writes. Do not declare a performance win from a faster localhost mock alone.

## 1B. Validated choices and implementation contracts

**Purpose:** specify service/auth boundaries, storage/protocol/fresh-start contracts and initial limits, backed by an isolated editor/provider/PostgreSQL proof. The following sections contain the current decisions and evidence, not production implementation. The readiness review separates completed planning from outstanding verification.

### Service ownership and authentication

- Place the production Node/TypeScript service in a dedicated `collaboration/` package in `framework-backend`, deployed as a separate Railway service/root directory in the same project/environment. The ASP.NET API owns identity, grants, structure, schema setup and fresh-scope activation. Node owns Yjs validation, text transport/persistence, text-derived previews, subscriptions and presence. PostgreSQL is shared durable infrastructure, not a browser API.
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
| Document scopes / API | Unique owner/workspace, new internal scope UUID, negotiated live schema, recovery epoch and transactional event cursor. Generate unique entity IDs within each fresh scope; no legacy-ID conversion, old-link aliases or mixed writer modes. |
| Boards and ancestry / API | Parent group relation, canonical title/background reference, access/structure revisions and indexed ancestor-descendant closure. The group's displayed title derives from its child board's title, not a second independent field. Update ancestry only for structural changes. |
| Items / API | Scoped stable ID, board, kind, typed geometry and independent geometry/appearance/membership revisions. Use narrow type-specific options where needed; no rich-text HTML or asset bytes here. |
| Organizer membership / API | Unique child membership, same-board/type checks, integer sibling order and organizer order revision. Serialize a reorder under that organizer's lock; array indices never identify children. Preserve canvas stacking order separately. |
| Connections / API | Scoped ID and same-board endpoint references, enforced transactionally; only supported endpoint kinds. Moves remove crossing edges and transfer internal edges atomically. |
| Note streams and updates / Node | Stable note identity, editor schema, binary checkpoint at an explicit note sequence, append-only missing Yjs updates and committed text preview. Deduplicate identical update bytes by server-computed digest; Yjs causal identities handle semantically repeated updates with different encodings. |
| Command/save receipts / accepting service | Accepted operation/barrier ID, actor/session, epoch, payload digest, committed cursor and result reference. A retry returns the original receipt, not another mutation. Never use a state vector alone as a save receipt: delete-only updates can leave it unchanged. |
| Durable event outbox / both through SQL functions | Canonical event cursor, transaction ID, affected scopes/boards and versioned payload committed with state/receipt. Assign cursor order under the scope transaction lock; a bare PostgreSQL sequence is not commit order. |
| Assets / API | Authorized metadata and external storage key, upload state and deferred deletion eligibility. No base64 image payloads in edit/presence streams. |

- Keep grants authoritative in existing sharing storage, adapting indexed inheritance queries. Node gets a least-privilege database role with execution rights on required access/text functions, not unrestricted structural/grant writes. The API owns all schema definitions and approved changes.
- Structural commands carry `operationId`, epoch/schema, stable IDs and expected property/membership/order revisions. Lock the scope cursor and affected records in a consistent order, check permissions/preconditions, mutate, record receipt/outbox and commit. Cross-board transfers share that transaction. Return explicit conflicts and current permitted canonical state; deliberate reapplication gets a new operation ID.
- Use a negotiated **`notes-realtime.v2`** contract for structural events/presence/relative anchors and persistence receipts. Do not reinterpret v1 integer carets. Structural commands remain authenticated HTTPS API calls; committed events reach Node through the outbox. Native Hocuspocus frames carry note text, not structural/ACL data.
- For text, the supported async **`beforeSync`** hook validates missing binary updates before apply/broadcast. The production SQL append function atomically checks current access/generations/fence and journals the accepted update. Only after commit may the hook return and Hocuspocus apply/fan out. A transport acceptance must not precede authorization/durability.
- Validate the supported editor schema, shared fragment names and bounded decoded state before acceptance; valid Yjs binary is not enough. Empty/already-covered sync messages create no content write. Cache/previews are derived from accepted text; HTML is not another writer.
- A client saves with a stable **save-barrier ID and local generation**, after flushing its provider batch. Prior frames on that connection must already be durably appended. Commit the receipt against the covered note cursor, then acknowledge that exact generation. A newer local generation stays dirty; duplicate acknowledgements are idempotent. Explicit failure keeps pending work. The proof exercises these supported hooks and also checkpoints at barriers; production barriers should reference the journal cursor instead of serializing the full note per acknowledgement.
- Use PostgreSQL outbox polling with `LISTEN/NOTIFY` as a wake-up optimization, not as the durable queue; poll at least every second to recover a missed notification. Publish after commit and replay by committed cursor. Filter projections for each subscriber; source-only readers do not receive destination content/names after a move.
- Bootstrap a board snapshot at cursor S, replay permitted events after S, then deliver live without a gap. Below the replay floor, resnapshot. Text reconnect uses checkpoint plus updates and Yjs missing-state exchange after current authorization. Navigation, local selection, camera and presence never enter a content transaction.
- Checkpoint a note after 256 journal updates or 1 MiB of accumulated update bytes, whichever comes first, and on orderly idle maintenance where useful. These are configurable compaction triggers, not note-size limits. Build from the complete accepted stream through a locked cursor; never overwrite a newer checkpoint with an older room's state. Prune only updates covered by the committed checkpoint/replay policy.
- Keep minimal accepted-operation identities for the recovery epoch's lifetime so an old in-memory retry cannot recreate content. Verbose event/receipt payloads can compact after seven days behind a recorded replay floor; retain the identity/digest/result cursor. Intentional database restore establishes a new epoch before reopening writes.

### Fresh-scope activation and client integration

- Define/test the live schema directly and activate new empty owner/workspace scopes only after explicit approval for that exact content boundary. The operator's verified text export permits their deliberate fresh start, not automatic reset of other accounts or a database-wide wipe.
- Create empty editor-native Yjs state for new notes. Supported pasted paragraphs, bold and intentional blank lines still need input/schema validation, but no historical HTML corpus importer or data-URL migration package is required.
- Establish the capability fence **inside** snapshot write transactions before exposing live editing. Stale clients receive a distinct `409 collaboration_required` and cannot replay old snapshots into the fresh scope. Verify fresh initialization, concurrent stale writes and repeated activation without duplicate scopes or reset of newly accepted updates; never add dual writers.
- Fresh IDs, hierarchy, organizer ordering and private asset references obey the new schema from creation. Existing bucket metadata/bytes remain retained and authorized, not converted or automatically purged. This is a new storage model, not an arbitrary bump to the old snapshot schema number.
- Split frontend ownership into transport/session, pending-save state, structural command/apply, editor/schema, presence and local view-state modules. `canvas.ts` remains composition. Preserve current toolbar, scrollbar, navigation, iframe and gesture UX.
- Lazy-load the editor/provider bundle. Render passive note previews without mounting a full editable Tiptap instance for every canvas item; mount editor surfaces for local editing and visible remotely active text. Preserve local per-note undo and relative selection when changing surfaces; validate that lifecycle in 3D.
- Remove superseded snapshot/editor/tab-sync code once the coordinated live path is verified. Rollback retains accepted journal updates with the service stopped or read-only; no reverse materialization or re-enabled old PUT writer. Actual production backup configuration, isolated restore and fresh-activation/stale-client rehearsals remain rollout gates.

### Selected limits and measured proof

Keep limits in focused shared configuration/negotiated capabilities so they can be tuned without scattering constants through controllers.

| Area | Initial setting / response |
| --- | --- |
| Current snapshot saver, phase 2A | 450 ms input debounce, 2 s maximum wait, immediate appropriate blur/navigation flush; no input-to-blur dependency. |
| Requests and retry | 15 s cloud/auth deadline; full-jitter exponential delays starting at 1 s, generated delays capped at 30 s. Honor longer `Retry-After`. After eight consecutive transient failures show persistent failure/retry UI; online/reconnect or explicit retry can start another cycle without another edit. Never retry permission/schema/stale-command failures blindly. |
| Pending memory per tab/scope | At most 512 pending logical batches/commands or 4 MiB encoded pending payload, whichever comes first. Losslessly merge adjacent text updates where possible. At the limit block further mutations with recovery/retry UI; retain existing pending data, never drop oldest edits. No persistent browser outbox. |
| Text transport | 50 ms fixed batching window, flushed before barriers; 256 KiB incremental frame, 1 MiB full text bootstrap/decoded note-state ceiling initially. Larger new paste/update is rejected visibly, not truncated; no historic-note import exemption. |
| Commands and presence | 256 KiB structural command envelope; cursor/gesture previews at most 20/s/session and 2 KiB/presence message. Reject malformed/nonfinite coordinates; coalesce/drop stale previews, not durable operations. |
| Sessions and presence expiry | Five-minute delegation ticket, one-minute-early renewal, 10 s unauthenticated join deadline. Reuse provider/awareness liveness: native awareness refresh/expiry is approximately 15/30 s; configure/document Hocuspocus's transport timeout at 60 s rather than adding a second competing per-note heartbeat. Disconnected roster is unknown immediately. |
| Collaborator cache, phase 2C | 100 scoped board entries with 30 s stale-while-revalidate freshness; cache empty results, deduplicate per key, invalidate on grant/hierarchy/auth changes. Cache data never authorizes editing. Cached avatars render without awaiting HTTP. |
| Proof regression gates | Minimal fixture bundle at most 150 KiB gzip; two-client 5,120-character note with 20 edits, loopback durable-ack + peer-apply p95 under 500 ms. This is a coarse local regression gate, not a product SLA. |

**Executed evidence:** `tests/collaboration-spike` runs isolated real PostgreSQL **17.12** with `fsync` and `synchronous_commit` on, plus Node/Hocuspocus and independent Edge contexts. It passes imported supported HTML/empty lines, concurrent text/bold, relative-caret displacement, local-only undo, Chromium composition during a remote edit, viewer write rejection and deliberately full localStorage. Database locks prove no text broadcast before journal acceptance; blocked/failed saves do not falsely acknowledge, newer edits stay dirty, delete-only updates persist despite an unchanged state vector, and duplicate/lost acknowledgements retry safely. Abruptly killing/restarting Node recovers committed content and open-page pending edits without reseeding.

On Windows / AMD Ryzen 9 5900HS / Node 24.22.1, the recorded smoke run took 13.696 s including fault scenarios; the separate two-client 5,120-character/20-edit sample measured **33 ms p95** for durable acknowledgement plus peer apply, including Playwright coordination/10 ms polling, without simulated network latency. Vite reported **456.87 kB raw / 139.49 kB gzip** for the isolated editor/provider fixture, not the incremental production app cost. The 150 KiB gzip gate passed. These small-fixture results do not explain or measure the production collaborator delay.

Phase 2 captures the real app baseline before optimizations using seeded fixtures: 100 boards, 1,000 items including 2,000-character notes, 10 effective collaborators with inherited grants, and cold/warm avatar loads; also a large single board with 200 visible items and image references. Measure standalone/iframe with realistic network latency and database query plans. Required invariants are zero content writes for navigation/presence and zero awaited collaborator requests on a warm cache hit. Do not turn the local proof's 33 ms into a production p95 promise.

### Phase 1 completed work and readiness

The table records completed planning/feasibility work and user sign-off. Production implementation and verification are separate gates.

| Exit item | Current status |
| --- | --- |
| Sync ownership, UX, reconnect/conflict rules, no browser drafts and same-project Railway approval | Decided and documented. |
| Platform/library fit | Exact MIT collaboration versions resolved and ran together; test/build license inventory and bounded bundle cost recorded. No paid collaboration service required. |
| Auth/service boundary | Decided above: existing cookie authority, short ES256 delegation, authoritative SQL access checks, generation-based rooms and renewal/revocation/fencing. Production integration remains 3A/3B, not something the fixture claims to implement. |
| Storage/protocol/fresh-start design | Decided above: normalized structure, per-note binary journal/checkpoints, versioned events/receipts, transactional outbox/cursors, epoch fencing, explicitly approved fresh scopes and transactional stale-client rejection. Production schema/activation remains implementation work; no legacy import. |
| Bounded executable proof | Passed against real PostgreSQL and independent Edge contexts, including supported HTML, composition, relative carets, concurrent formatting/local undo, persist-before-broadcast, failures, delete-only/lost/duplicate acknowledgements and crash/reconnect. |
| Limits and measurable gates | Concrete initial bounds, measured small-fixture/bundle gates and representative phase 2 baseline fixtures recorded. No production latency/capacity claim. |
| User review/sign-off | Approved by the user on 2026-12-10; phase 2 optimization is in progress. |

The bounded phase 1B proof and technical decision record above complete this planning gate, not the live product. Actual Railway provisioning, backup enablement/cost verification and production restore rehearsal remain rollout prerequisites.

**Phase 1's technical planning/feasibility work and user sign-off are complete; phase 2 optimization is in progress.** The deliberately bounded proof does not cover real account/ASP.NET ticket exchange, transactional production ACL races, hierarchy commands, large-scale load, multi-instance failover, all OS/browser IMEs or production backup/restore. Their explicit phase 3/rollout gates remain mandatory; none is marked shipped or verified by this planning review.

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

**Purpose:** fix saving reliability and optimize the existing application before introducing live collaboration.

**Status:** in progress; 2A.1-2A.5, 2B.1, 2C.1-2C.2, 2D.1, 2E.1-2E.2 and the separate TypeScript/zoom-resize repairs complete locally. 2E.3 is superseded, its TXT export verified by the user and the temporary feature retired. Dead helper/type surfaces and the obsolete saving handoff are removed; active schema/auth/snapshot code remains until live replacement. Dependency maintenance is a separate bounded 2E.4 prompt; 2F and phase 3 are unstarted. Checkboxes track verified local completion or explicit supersession, not permission to reset production data or proof of deployment.

**Planning prerequisite:** satisfied by the user's approval of phase 1's technical review, including the engine/provider proof and hosting design, on 2026-12-10. Actual service provisioning, backup/restore verification and other production gates remain required before deploying/enabling the affected changes; they are not claims made by the local proof. Optimization must keep the current app functional before live transport exists.

**Interaction compatibility (separate zoom-resize repair complete locally):** the note/image handlers now divide Interact resize rectangles by current camera zoom before applying existing canvas-space minimum sizes. This corrects a pre-existing viewport/world mismatch without changing DOM/styles, document schema, persistence or history contracts. Native regressions in `tests\item-resize.e2e.ts` reproduced four non-100% failures before the fix while both 100% cases passed. `npm.cmd run build`; `npm.cmd exec -- playwright test item-resize.e2e.ts content-view-state.e2e.ts board-camera.e2e.ts --workers=2 --reporter=dot` passes **20 cases**, including six note/image cases at 50%, 100% and 200% with camera pan, first/continued pointer movement, fixed anchors, minimum sizes, undo/redo acknowledgements and reload. The standalone TypeScript check passes with zero diagnostics. No later prompt or live transport was started.

## How to run the prompt checklist

- Each checkbox is one bounded implementation prompt, not permission to execute the whole phase. A request such as **"Implement phase 2 prompt 2A.1 only"** identifies the task; read its scope, dependencies and completion gate before changing code.
- Follow the default order below unless a different order is requested and all explicit dependencies are satisfied. Dependency lists are authoritative; adjacent prompts are not automatically prerequisites.
- Mark a prompt complete only after its deliverable and completion gate are verified. Update this phase's status and **Current status**, and put concise results, exact validation commands, measurements and any blocker beside that prompt, updating them in place. An unavailable environment or missing deployment approval is a blocker, not a passing result.
- Use the existing test runners and smallest relevant unit/browser/backend checks. Browser regressions must exercise the actual application with isolated accounts/API mocks; database behavior needs isolated PostgreSQL, not a mocked query result. Never use production notes or credentials as fixtures.
- Keep modules focused and `canvas.ts` as composition. Update applicable DOM/controller/styles and `AGENTS.md` for runtime changes. Preserve authentication, permissions, own-Home/iframe navigation, editor/undo behavior and the localhost-only development adapter.
- Phase 2 does not install Yjs/Tiptap into the app, deploy the collaboration service, introduce a second shared-state protocol or add persistent browser drafts. Future incremental-message limits are not caps on the entire legacy JSON document; preserve existing image-heavy documents while snapshot persistence is still in use.
- Production provisioning, fresh-scope activation and destructive cleanup require their stated operational approvals and recovery checks. Finishing a local prompt does not waive them or automatically begin phase 3.

**Default order:** `2A.1 -> 2A.2 -> 2A.3 -> 2A.4 -> 2A.5 -> 2B.1 -> 2C.1 -> 2D.1 -> 2C.2 -> 2E.1 -> 2E.2 -> 2E.4 -> 2F.1 -> 2F.2 -> 2F.3`. 2E.3 is superseded, not a pending conversion step. Dependency lists remain authoritative.

### 2A - Saving reliability and observability

- [x] **2A.1 - Establish the application baseline and reproduce save failures**

  **Repositories:** `notes`; inspect `framework-backend` where necessary. **Depends on:** approved phase 1.

  **Prompt:** build reproducible fixtures and browser fault controls around the current saver. Separate full/blocked localStorage from a delayed document PUT, transient failure and a lost response after a commit. Exercise single-tab editing, continuous typing without blur, navigation and collaborator loading before changing behavior. Capture browser timings, payload/request counts and cold/warm avatar-data versus actual image-paint time using the phase 1 fixture sizes. Keep any diagnostics opt-in and free of note text, tokens or personal data. Collect database baselines in the relevant backend prompts before optimizing their queries.

  **Done when:** the observed quota error and stalled-save scenarios are independently reproducible, with evidence of which stage stopped or continued; baseline fixtures, sample counts, network conditions and measurements are recorded here. Do not infer the reported one-minute recovery's cause from the console exception alone or leave the suite failing merely to document a reproduction.

  **Deliverable:** `tests\save-baseline.e2e.ts` and `tests\performance-baseline.e2e.ts` exercise the built application; `tests\fixtures\baseline-document.ts`, `baseline-environment.ts` and `baseline-probe.ts` own synthetic documents, versioned mock API/fault controls and opt-in browser measurements respectively. 2A.1 itself changed no application/database/deployment behavior. The measurements below remain the **pre-2A.2 comparison baseline**, not a claim about the current transport. Executable characterizations are updated by their fixing prompts: healthy-BroadcastChannel storage regressions assert zero writes, focused typing asserts a save start within two seconds without blur, and workspace navigation now requires zero PUTs/content broadcasts.

  **Reproduction evidence:**

  | Independent scenario | Observed stage behavior |
  | --- | --- |
  | One tab, genuinely full localStorage | Filling the isolated test origin to 5,242,848 code units caused native `QuotaExceededError` on tab-sync's 621-byte envelope. BroadcastChannel still published; the separate 491-byte cloud PUT committed and returned 200, with no cloud-save error. |
  | One tab, blocked storage writes | Injected `SecurityError` only for the tab-sync key; the same cloud-save success and isolated tab-sync error occurred. |
  | Focused continuous typing | Six input events over 2,063 ms, followed by another 5,000 ms without blur, produced zero PUTs. Blur enqueued the first save. |
  | Delayed PUT, otherwise healthy storage/network | Holding the first request before mock commit blocked a newer queued edit for 65,000 ms: one pending PUT, no commit and no timeout/error. Releasing it drained both snapshots in order and saved the newest text. |
  | Transient 503 | The failed request did not commit and had no autonomous retry for 65,000 ms. A later edit restarted saving and committed the newer snapshot. |
  | Commit followed by lost response | The mock committed version 2, then aborted the response. The client reported a save failure and did not retry/reconcile for 65,000 ms; reloading recovered the committed edit. This tests acknowledgement ambiguity, not PostgreSQL crash durability. |
  | Cross-board collaborator request | A held Board 1 grant request prevented any Board 2 grant request for 5,000 ms after navigating there. Releasing Board 1 allowed Board 2 to load. |

  Fault observation intervals use Playwright's browser clock, not a minute-long real network outage. The API state/commit point is deliberately controlled in memory; no production API/database is contacted. The quota scenario uses the browser's real storage limit; blocked storage, delayed requests, 503s and lost responses are separate controls. These reproductions **do not establish the cause of the reported production one-minute recovery**.

  **Measurement conditions:** shared Windows machine, AMD Ryzen 9 5900HS, Node 24.22.1, installed Edge 158.0.4370.61, one browser worker, 1440 x 1000 viewport, no intentional CPU/bandwidth throttling. Real app assets are bridged from the built loopback server to isolated test origins; API replies have controlled delays of **40 ms/document, 120 ms/grant list, 80 ms/image request**. These are injected reply delays, not a measured Railway/network RTT. Browser instrumentation, serialization, routing and action coordination are included.

  Each standalone/iframe workspace run uses **100 boards / 1,000 items**, including **901 notes of 2,000 characters**, and a 1,927,674-byte JSON document. Ten synthetic collaborators are distributed as five Home grants and five Board 1 grants. The original 2A.1 measurements used the then-direct-only contract and returned five per visited board. Executable fixtures now return five effective Home collaborators and ten on Board 1, with five visible avatars plus overflow; current effective UI measurements are in 2C.2. Browser fixtures do not prove database inheritance; separate 2D.1 evidence covers the real backend.

  Each mode samples **20 alternating board navigations** (one first visit, 19 revisits) and **10 separate blur saves**. Image timestamps come from Chromium **Element Timing `renderTime`**, not image response completion, `load`, or a guessed animation-frame delay. HTTP caching is disabled by Playwright routing; decoded-image reuse remains browser-managed. Here **warm means a previously visited board in the same page**, not a controlled production HTTP-cache hit. p95 uses nearest-rank samples; these small local samples are a reproducible baseline, not an SLA.

  | Measurement | Standalone | Iframe |
  | --- | ---: | ---: |
  | First board visit: grant-response / all-avatar paint, ms (one sample) | 189.9 / 330.9 | 191.4 / 298.1 |
  | Revisited board: grant-response p50 / p95, ms (19 samples) | 199.9 / 301.2 | 230.3 / 318.9 |
  | Revisited board: avatar DOM insertion p50 / p95, ms | 200.9 / 302.3 | 231.5 / 319.8 |
  | Revisited board: all-avatar paint p50 / p95, ms | 257.1 / 421.6 | 294.8 / 438.8 |
  | Grant requests during startup + 20 navigations | 21 | 21 |
  | Image requests during startup + 20 navigations | 35 | 35 |
  | Navigation-only PUTs / total request-body bytes | 20 / 38,555,071 | 20 / 38,555,071 |
  | Blur to PUT dispatch p50 / p95, ms (10 saves) | 463.2 / 472.8 | 461.7 / 472.5 |
  | Blur to PUT response headers p50 / p95, ms | 642.5 / 791.0 | 655.0 / 793.3 |
  | Full-document PUT payload, bytes | 1,927,744 | 1,927,744 |
  | Broadcasts / localStorage writes over navigation + editing | 30 / 30 | 30 / 30 |
  | 200-item board: item DOM ready, ms from frame navigation | 276.4 | 228.4 |
  | 200-item board: observed main-thread long task, ms | 129 | 124 |

  Board content was deep-compared unchanged after navigation: its PUTs were not text edits. Debounce/coalescing and browser scheduling affect the exact navigation write count. Response-header timings are **not a final Saved acknowledgement**. Both large-board runs independently verified **all 200 items in the viewport at 25% zoom**, with 180 x 2,000-character notes, 20 loaded image references and a 384,578-byte document; each generated zero PUTs during startup. DOM-ready timestamps are not paint timings or isolated render-only costs.

  **Original baseline validation:** `npm.cmd run build`, then `npm.cmd exec -- playwright test save-baseline.e2e.ts performance-baseline.e2e.ts --workers=1 --reporter=line` (**11 passed, approximately one minute**, before later prompts updated/extended the regressions). Persistence checks: `npm.cmd test -- autosave.test.ts tab-sync.test.ts cloud-persistence.test.ts` (**41 passed** at baseline). Each measured save is matched to its actual mock commit before its corresponding request timing is selected. Raw numeric samples persist in ignored `test-results\...\notes-baseline.json` files and Playwright attachments; no note text, identities, tokens or document payloads are included in those diagnostics. The runner stops its loopback server afterward. Sharing SQL plans/row counts are recorded in 2D.1; board-index write measurements remain for 2F.1. Real deployment latency and warm HTTP-asset-cache measurements remain separate from this controlled browser baseline.

- [x] **2A.2 - Remove mandatory storage writes from same-origin tab sync**

  **Repository:** `notes`. **Depends on:** 2A.1.

  **Prompt:** make BroadcastChannel the primary path in `tab-sync.ts`, removing redundant full-document localStorage writes when it works. Implement a bounded, real fallback without turning browser storage into a document cache; if using invalidation notices, reload only authorized committed data. Keep scope/freshness/deferred-apply guards and prevent remote-apply rebroadcast loops. Isolate tab-sync failures from cloud saving and report degraded tab sync explicitly without repeated error spam.

  **Done when:** blocked/full storage cannot prevent cloud persistence; successful BroadcastChannel delivery makes no tab-sync storage write; the no-BroadcastChannel fallback works between two tabs. When both transports are unavailable, cloud saving still succeeds and degraded tab sync is visible. Cover one tab, two tabs, scope changes, duplicate/stale delivery and editor-active deferral.

  **Implemented:** BroadcastChannel is the primary snapshot transport, with no storage getter or write on successful publication or save completion. Missing/throwing constructors and send failures switch to a real storage-event fallback: the persistence-success boundary publishes a version-2 `document-saved` notice, never a document. Failed saves and completions discarded by an auth-scope reset publish nothing. 2A.3 adds safe ambiguous-commit reconciliation without changing this notice contract.

  **Bounded fallback and safety:** one storage key, notices at most **2,048 UTF-8 bytes**, no text/image payload or persistent draft, one in-flight authenticated reload plus one newest pending notice, and the existing 256-entry event dedupe bound. The notice bound does not limit legacy document size. Only a fresh session and the receiver's internally captured owner/workspace/board context select the read; notices do not grant access or supply request scope. Loading cannot change the writer's version; 2A.3 permits adoption only after authorized snapshot application in the current idle writer scope. Scope/freshness/local-mutation checks run again before apply; editor/unsaved-work/hydration/Home transitions defer work. Legacy full-document storage events are rejected, scope changes reset freshness, and remote apply is still excluded from autosave/rebroadcast.

  **UX/module ownership:** `tab-sync.ts` coordinates transports and reloads; `tab-sync-protocol.ts` owns parsing/bounds/freshness. `tab-sync-status.ts`, the Canvas shell and `styles\canvas\tab-sync-status.css` provide a separate subtle persistent status: healthy primary is hidden, fallback says **Tab sync after saving**, and failures say **Tab sync unavailable**, with cloud-saving independence explained. It is hidden on unavailable access screens, blocks canvas hit-through, and logs one error per degraded episode rather than per edit. Existing cloud/source/invite status feedback is unchanged.

  **Verified outcomes:** one tab with native full storage, blocked writes or an inaccessible storage getter still saves with zero tab-sync storage access/errors when BroadcastChannel works. Real two-page tests cover immediate primary delivery before a held cloud acknowledgement, committed-only fallback of a >1 MiB document, editor-idle deferral, bidirectional fallback, revoked-access denial and outgoing reloads after logout. 2A.3 now adopts authorized versions after apply, avoiding the previous conflict/replay round trip, and cancels outgoing reads. Both transports unavailable still allows successive cloud commits; the distinct warning stays visible after ten seconds of browser-clock advancement and emits one console error. Unit cases cover duplicate/stale/foreign/oversized events, primary constructor/send failures, coalesced loads, local-edit races, scope changes, and failure recovery without retry loops.

  **Comparison:** the pre-2B.1 standalone 100-board/1,000-item comparison (1,927,674-byte document, 20 navigations + 10 blur edits) recorded **30 BroadcastChannel messages / 0 storage writes / 0 storage failures**, versus the original **30 / 30 / 0**. Its 200-visible-item companion also passed. That comparison still had 15 navigation PUTs; 2B.1 now removes navigation writes and records only ten real-edit broadcasts in both standalone/iframe modes. Startup/navigation still makes 21 grant requests: collaborator caching remains unimplemented. These are isolated mocked-API counts, not Railway/database latency claims.

  **Validation at 2A.2 completion:** `npm.cmd test -- autosave.test.ts tab-sync.test.ts tab-sync-storage.test.ts cloud-persistence.test.ts` (**57 passed**); `npm.cmd run build`; `npm.cmd exec -- playwright test tab-sync.e2e.ts save-baseline.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts no-access-home.e2e.ts --workers=1 --reporter=line` (**37 passed**); `npm.cmd exec -- playwright test performance-baseline.e2e.ts --grep standalone --workers=1 --reporter=line` (**2 passed**). The loopback server stopped after each runner. 2A.2 made no dependency, backend, database schema, deployment, live-editing transport or document-schema version change. Deadlines/recovery are delivered by 2A.3, input-triggered saving by 2A.4 and acknowledgement-based feedback by 2A.5.

- [x] **2A.3 - Bound requests and recover the save queue safely**

  **Repositories:** `notes`; `framework-backend` only if a required retry/acknowledgement contract is missing. **Depends on:** 2A.1.

  **Prompt:** add cancellable 15-second auth/document request deadlines and automatic transient-failure retry using the selected jitter/backoff and retry budget. Keep one in-flight save and coalesce to the newest pending snapshot; retries must work without another edit. Preserve `flush()` and auth/owner-scope cancellation semantics. Prove ambiguous-commit reconciliation before retrying a timed-out PUT: distinguish this client's already-committed attempt from a genuinely newer remote document using authoritative versions/identity. If the current API cannot establish that safely, implement the narrowly required typed backend acknowledgement/deduplication contract first rather than relying on client timestamps or blind snapshot replay.

  **Done when:** a hung request cannot indefinitely block the queue; retry exhaustion is explicit; longer `Retry-After` is respected; auth/validation/real conflicts are not blindly retried. Lost responses, overlapping edits and scope switches cannot duplicate effects, mark newer changes saved, discard unresolved edits silently or write to an outgoing account. Retry of an acknowledged attempt reconciles without overwriting newer server content. Test these with controlled clocks/request barriers rather than long sleeps.

  **Implemented request/queue contract:** `cloud-requests.ts` owns a **15,000 ms deadline per auth/document attempt**, covering headers and JSON consumption even when a test transport ignores abort. Timeout/network failures and HTTP **408/429/500/502/503/504** retry automatically with **eight total attempts per cycle**, full-jitter exponential delay starting at 1 second and capped at 30 seconds. Longer Retry-After seconds/HTTP-dates are honored, including the last cooldown after exhaustion/online resume; backend CORS exposes that header. Authentication, validation, malformed successful envelopes and genuine conflicts are not automatically replayed. The existing single save/newest queued snapshot and `flush()` remain; scope reset cancels requests/backoff, and exhaustion retains open-page work for explicit flush/new edits or online/same-account auth recovery.

  **Required backend contract:** PUT accepts optional UUID `saveId`. The frontend freezes its bytes, identity and base version across retries, retaining an unresolved attempt even across exhaustion and reconciling it before a newer queued snapshot. The backend writes a latest `save_id`/`save_actor_user_id`/SHA-256 `save_fingerprint` atomically with the conditional document/version mutation. The fingerprint binds the submitted document and normalized owner/workspace/scope/base; authorization precedes replay detection. Only the identical actor/payload-bound attempt at **current version = base + 1** returns the existing acknowledgement. A later write, changed payload or different actor returns genuine 409; revoked access returns 403. There is one latest receipt per document, not an unbounded dedupe log or browser outbox.

  **Conflict/access safeguards:** success must acknowledge the attempted version and match an echoed identity. Ordinary legacy-backend 200s remain compatible, but they cannot prove a lost response; such ambiguity fails safely rather than using timestamps to overwrite remote content. Genuine conflicts remain explicit unsaved failures, do not advance the writer version or publish a save invalidation, and cannot apply a server snapshot over pending edits. A transient auth failure expires trust while retaining the observed identity solely to recognize same-account recovery; with pending edits, a fresh isolated authorized read restores access without rehydrating over them. With no pending work, a failed initial/cloud load recovers through normal hydration so existing cloud notes are actually rendered, not merely access-unlocked. Logout/account changes still discard outgoing work. Storage-fallback reads advance the writer version only after actual authorized apply, in the same scope with no pending attempt/downgrade; bidirectional fallback now commits twice without a conflict/replay write.

  **Verified recovery cases:** controlled request/body stalls hit the deadline; transient failures recover without another edit; eight-attempt exhaustion retains work and online recovery resumes it; longer Retry-After survives a restarted cycle. A committed lost response deduplicates before the newest queued edit, whereas a subsequent remote writer causes an explicit conflict with no overwrite or false save. Session/owner changes cancel outgoing retries, stale auth probes cannot save old content as a new user, and same-account recovery preserves queued edits. A focused regression reproduced the empty-content bug on initial-load recovery before correction: without pending edits, recovery must hydrate the committed notes. Browser mocks now reject late unauthenticated document requests with 401, matching the real service instead of treating an in-flight logout race as a fixture assertion failure.

  **Validation:** `npm.cmd test -- cloud-requests.test.ts cloud-save-recovery.test.ts cloud-persistence.test.ts autosave.test.ts tab-sync.test.ts tab-sync-storage.test.ts cloud-conflict-apply.test.ts` (**85 passed**); `npm.cmd run build`; `npm.cmd exec -- playwright test save-baseline.e2e.ts tab-sync.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts no-access-home.e2e.ts performance-baseline.e2e.ts --grep-invert 'baseline:.*iframe' --workers=1 --reporter=line` (**44 passed**: 41 affected regressions, two standalone large-fixture cases and the collaborator-blocking baseline; installed Edge, one worker, isolated mocked accounts/API). The persisted Playwright result reports success with no failed tests; whitespace checks pass in both repositories, the test-server listener is gone and the temporary database helper was removed. In `framework-backend`, `dotnet test 'tests\framework-backend.Tests\framework-backend.Tests.csproj' --no-restore --filter 'FullyQualifiedName~NotesDocumentApiTests|FullyQualifiedName~NotesShareGrantsApiTests' --verbosity quiet` ran with `DATABASE_URL` and `NOTES_TEST_DATABASE_URL` pointing to the same newly created disposable database on `127.0.0.1`, with a `notes_save_test_` name prefix: **29 passed, zero skipped**. The real PostgreSQL case verifies additive migration/reapplication, unchanged legacy data, eight racing identical PUTs committing once, a subsequent writer and rollback preserving document/version. Without that explicit disposable database the PostgreSQL case skips; ordinary API mocks are not SQL proof. Existing phase-1 test dependencies provisioned the disposable cluster, which was stopped/removed afterward; no production database/service was used.

  **Type-check readiness (separate pre-2A.4 cleanup complete):** all 12 baseline diagnostics are resolved, without unsafe casts, suppressions or relaxed compiler settings. The focused fixes import the sharing type from its contracts module, preserve SVG DOM types through the shared namespace, remove redundant HTML-only SVG properties, narrow nullable selection/draft values, distinguish required versus nullable mock-field normalization and use a native deferred promise in the autosave test. Collaborator removal now awaits both synchronous and asynchronous callbacks; throws/rejections log explicitly and restore the retryable open-profile state. No dependency manifests, persisted document shape, backend code or 2A.4 input/save behavior changed.

  **Cleanup verification:** `npm.cmd exec --yes --package typescript@5.9.3 -- tsc --noEmit --project tsconfig.json --pretty false` passes with **zero diagnostics**; `npm.cmd test -- autosave.test.ts share-grants-client.test.ts share-collaborators.test.ts share-invite-controls.test.ts` (**39 passed**); `npm.cmd run build`; `npm.cmd exec -- playwright test share-collaborator-popover.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts --workers=1 --reporter=line` (**21 passed**, four native-DOM callback regressions plus 17 existing auth/Home regressions). The synchronous-callback regression reproduced the stuck-popover failure before the fix. Existing backend ImageSharp advisories/nullable warnings are unrelated to this frontend cleanup.

  **Rollout/remaining scope:** apply `framework-backend\src\Database\Migrations\20261211_notes_save_identity.sql` after existing Notes migrations and **deploy the backend before Notes** to enable lost-response reconciliation. It adds nullable receipt columns only, preserves existing documents and canonical schema version 1, and has a matching rollback script; prefer retaining the additive columns during app rollback. No deployment/production migration was performed. This does not establish the cause of the earlier reported production delay, accelerate all large uploads, implement cross-user live sync or recover unacknowledged edits after refresh/close. Input/max-wait saving is delivered by 2A.4 and the small animated **Saving... | Do not close** / acknowledged **Saved** label immediately left of bottom-right zoom by 2A.5.

- [x] **2A.4 - Save content on input with a maximum wait**

  **Repository:** `notes`. **Depends on:** 2A.3.

  **Prompt:** connect note input and group/organizer title edits to explicit content-mutation/save scheduling, not blur alone. Use the 450 ms debounce with a 2-second maximum wait, and retain appropriate blur/navigation flush behavior. Coalesce snapshot work instead of introducing an extra full-tree clone per input event. Preserve rich text, IME composition, intentional empty lines, existing history transactions and read-only guards.

  **Done when:** a focused edited note/title persists without blur; with a responsive API, continuous typing starts a save within 2 seconds of the first pending change. Newer edits during a save remain pending, formatting-only changes save, and permission-denied editors never enqueue writes. Browser regressions cover composition, blank lines, blur and scope navigation.

  **Implemented:** note input, toolbar formatting and group/organizer title input enqueue lightweight revision/timestamp markers immediately. `state.ts` preserves existing canonical snapshot events and structural history; `autosave.ts` captures only the newest input document when draining a batch, with configurable **450 ms debounce / 2,000 ms maximum wait**. The same captured snapshot goes to healthy BroadcastChannel and persistence. Newer input during an active save remains queued, failed captured documents retain their identity for safe 2A.3 reconciliation, and scope reset discards deferred work and both timers.

  **Editor/UX safeguards:** `items\inline-input.ts` gates actual editable input and keeps provisional IME text out of item models, including when another pending snapshot saves during composition. Composition-end/final input deduplicate by content; composing keys do not reach global shortcuts. A native-IME regression exposed global Escape ending note editing before composition committed; shared key isolation fixes it without preventing native composition handling. Blur normalizes final content and flushes immediately without another write for unchanged acknowledged content. Group and child-board titles stay synchronized. Bold formatting and caret-only bold intent save without blur; the existing legacy `typingBold` field/UX remain compatible, while phase 3's local formatting-intent contract is unchanged.

  **Verified outcomes:** all three editors start their first PUT at exactly **2,000 ms** after the first input in a ten-input/200 ms cadence; idle note input makes no PUT at 449 ms and saves at 450 ms. Ten lightweight state inputs produce **zero document captures before draining and one newest capture at the deadline**. Native Chromium IME excludes provisional text, preserves focus through composing Escape/Enter and saves the committed value; an already-pending note save captures only pre-composition content. Intentional blank lines survive acknowledgement, blur and reload. Formatting-only/caret-intent saves, immediate blur flushing, newest in-flight input, read-only rejection, same-account recovery, original-owner Home flushing, logout isolation, iframe/deep-link navigation, camera memory and tab-sync guards pass.

  **Validation:** `npm.cmd exec --yes --package typescript@5.9.3 -- tsc --noEmit --project tsconfig.json --pretty false` (**zero diagnostics**); `npm.cmd run test -- autosave.test.ts state.test.ts cloud-save-recovery.test.ts cloud-persistence.test.ts tab-sync.test.ts tab-sync-storage.test.ts cloud-requests.test.ts cloud-conflict-apply.test.ts` (**127 passed**, including the related URL-state suite matched by the selector); `npm.cmd run build`; `npm.cmd exec -- playwright test input-saving.e2e.ts save-baseline.e2e.ts tab-sync.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts no-access-home.e2e.ts board-camera.e2e.ts --workers=2 --reporter=line` (**56 passed**, 12 focused input regressions plus 44 existing/updated cases, installed Edge, isolated mocked accounts/API). The obsolete blur-only baseline now verifies bounded focused saving. The runner stops its loopback server; whitespace checks pass.

  **Remaining boundaries:** this is locally verified scheduling, not a production acknowledgement/latency SLA or a guarantee against background-tab timer throttling. Saving still uploads legacy full-document snapshots, with navigation-only writes removed by 2B.1; no database/dependency/schema/deployment changes were made in this input-saving prompt. Unacknowledged refresh/close recovery is still not provided. Save status/animation and unload warnings are delivered by 2A.5; collaborator work and the backend asset foundation are delivered below. Live transport remains unstarted.

- [x] **2A.5 - Add persistent, acknowledgement-based save feedback**

  **Repository:** `notes`. **Depends on:** 2A.2, 2A.3, 2A.4.

  **Prompt:** expose a typed saver state and a focused UI controller for unsaved, saving, saved, retrying/disconnected and failed states. Implement the small bottom-right indicator specified under **Saving, disconnects and recovery**, immediately beside and to the left of the zoom button/display, including the subtle **Saving... | Do not close** animation and reduced-motion behavior. Wire the Canvas shell and subtle accessible styling without overloading `canvas.ts` or replacing existing source/invite outcome toasts. Only a server persistence acknowledgement covering the current local revision may clear dirty state. Add explicit retry and authorized recovery/unload-warning behavior without a browser draft store; refreshing during an unacknowledged save still has no recovery guarantee.

  **Done when:** a held save visibly shows **Saving... | Do not close** beside zoom, with animation disabled for reduced motion; zoom remains usable. Status remains visible while work is pending/failed; an older acknowledgement, timeout or discarded/conflicting snapshot never produces false "Saved". Storage-sync degradation is distinguishable from cloud-save failure. Retry and browser-permitted dirty-page unload warnings work, read-only/loading/access screens do not show misleading state, and shared-to-own Home still flushes the original scope or stays put with an error.

  **Implemented:** `autosave.ts` exposes typed idle/unsaved/saving/saved/retrying/disconnected/failed state, latest-local and acknowledged revisions, current-scope errors and serialized explicit retry. Auth/document request progress distinguishes real retry backoff from a request in flight without changing 2A.3's limits or immutable save identities. Only current-scope persistence success covering the newest marker clears dirty state; old acknowledgements remain pending, reset discards outgoing feedback, and applied peer snapshots clear previous Saved rather than treating delivery as durability. Initial hydration is idle/hidden; development acknowledgements explicitly say **Saved locally**.

  **UI and recovery:** `save-status.ts`, the Canvas shell and focused `styles\canvas\save-status.css` own the compact indicator immediately left of zoom, subtle spinner, reduced motion, polite live label and isolated Retry/Download interactions. Errors/offline feedback persist; offline disables Retry, and genuine conflicts offer Download rather than blind overwrite. Retry performs an isolated fresh authorized read and rechecks the same account/document scope before draining the retained attempt; it neither applies that read over pending edits nor blindly adopts its version. `recovery.ts` downloads an explicit `notes-unsaved-recovery.json` containing readable current content, excluding unreadable subtrees, dangling connections/selections and ACL metadata. Recovery failures remain explicit, and unchanged failed/offline editor blur does not implicitly restart saving.

  **Scope/unload safeguards:** status/actions stay hidden during hydration and in logged-out, denied or viewer scopes. Shared-to-own Home shows the original-owner save until acknowledgement, clears outgoing feedback before loading own Home, and stays in the original scope with persistent failure if flushing fails. Browser-permitted dirty-page warnings use native `beforeunload`; cleanup moved to actual non-bfcache `pagehide`, so dismissing a warning preserves editor/auth/URL behavior. Online/offline events update dirty feedback without requiring another edit.

  **Validation:** `npm.cmd exec --yes --package typescript@5.9.3 -- tsc --noEmit --project tsconfig.json --pretty false` (**zero diagnostics**); `npm.cmd run test -- autosave.test.ts recovery.test.ts cloud-save-recovery.test.ts cloud-persistence.test.ts cloud-requests.test.ts state.test.ts tab-sync.test.ts tab-sync-storage.test.ts cloud-conflict-apply.test.ts` (**134 passed in 10 suites**, including related URL-state tests matched by the selector); `npm.cmd run build`; `npm.cmd exec -- playwright test save-status.e2e.ts input-saving.e2e.ts save-baseline.e2e.ts tab-sync.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts no-access-home.e2e.ts board-camera.e2e.ts --workers=2 --reporter=dot` (**71 passed**, 15 save-status cases plus 56 coupled regressions, approximately 2.3 minutes, installed Edge on Windows, isolated mocked accounts/API). Controlled clocks and held requests verify latest acknowledgement, backoff/exhaustion, offline transitions without input, actual JSON downloads, denied retry, conflict/peer safety, original-owner Home and hidden incoming-load status. The native unload case dismisses the real Edge dialog, continues editing and auth checks/zoom, then reloads acknowledged content without another warning. The runner stops its loopback server; no production service/account/database is used.

  **Remaining boundaries:** this is locally verified legacy snapshot saving, not a deployment, live collaboration or production latency claim. Unacknowledged refresh/close/crash recovery is still not guaranteed; warnings/downloads are deliberate safeguards, not a persistent draft/outbox or automatic restore. No dependency, backend, database or canonical document-schema changes were made in 2A.5; the earlier 2A.3 backend-first migration/deployment prerequisite remains. Navigation-only writes are removed by 2B.1; collaborator work is implemented in 2C.1/2D.1/2C.2 and the backend asset foundation in 2E.1. Frontend asset integration is complete in 2E.2, legacy migration is superseded by the explicit fresh-start decision in 2E.3, and phase 3 remains unstarted.

### 2B - Content/view-state separation

- [x] **2B.1 - Stop navigation and view changes from writing shared content**

  **Repository:** `notes`. **Depends on:** 2A.5.

  **Prompt:** separate local board/path, camera, selection and URL changes from content mutations at the state boundary. Only content changes dirty/timestamp/enqueue/broadcast content. Preserve existing startup handling of legacy view fields while snapshot persistence exists; do not remove persisted fields or bump schema for behavior-only changes. Remote content apply must retain this tab's readable board, camera, selection and focus instead of adopting another tab's view.

  **Done when:** pan, zoom, selection and board navigation alone cause zero content saves, content timestamp changes or content broadcasts. Real edits still save. Board/title URLs update without edits, and repeated standalone/iframe refreshes restore the readable URL board, including when initial hydration already has that board active. Browser tests preserve per-board camera memory, undo/redo navigation, group/breadcrumb/own-Home behavior, deep links, iframe URL messages and fail-closed auth/scope transitions.

  **Implemented content/view boundary:** `state.ts` emits lightweight `onDidNavigate` notifications without full-tree snapshots or mutation revision/timestamp changes; `canvas.ts` uses them for the existing URL/iframe bridge, not autosave/tab publication. History commits compare canonical board content only, eliminating selection/navigation-only saves and undo entries while retaining path/selection in genuine structural history. Pan/zoom/selection remain local interaction state; actual content/input changes use the existing bounded saver and acknowledgement UX.

  **Remote-view preservation:** same-document BroadcastChannel, committed-fallback and remote-conflict application retains this tab's readable board, live camera and surviving selection. The shared `history.ts` board-ID resolver also rebuilds paths for moved boards; removed/unreadable boards fall back to a surviving readable ancestor and its camera, including when that ancestor moved. Same-board content does not reset the camera controller/interrupt pan. Active editors still defer incoming snapshots until blur/idle, and static toolbar focus remains intact. Initial hydration restores legacy view fields, new document scopes clear old camera memory, and same-document refreshes preserve the local view.

  **URL/refresh contract:** board navigation immediately updates canvas and embedded host URLs without saving shared content. Startup restores the readable URL board after legacy snapshot hydration; no cloud navigation write or browser view-state store is needed. A requested board already active and readable counts as fulfilled: its pending request is cleared so later group/breadcrumb/Home navigation can publish new board/title URLs. Unresolved/denied links remain guarded rather than being cleared by an unreadable-board match.

  **Measured fixture comparison:** both modes used the same **100-board / 1,000-item, 1,927,674-byte document**, twenty alternating group/Home navigations and ten separate blur edits, at **1440 x 1000**, installed Edge **158.0.4370.61** on the shared Windows machine, with two workers. API/image replies retain injected **40 ms/document, 120 ms/grants, 80 ms/image** delays and routed HTTP-cache disabling. These are controlled request/byte counts, not production RTT, database or latency improvements.

  | Per-mode measurement | Pre-optimization 2A.1 | 2B.1 standalone | 2B.1 iframe |
  | --- | ---: | ---: | ---: |
  | Navigation-only PUTs / request-body bytes | 20 / 38,555,071 | 0 / 0 | 0 / 0 |
  | Broadcasts over navigation + ten edits | 30 | 10 | 10 |
  | Successful real-edit saves | 10 | 10 | 10 |
  | Tab-sync storage writes / failures | 30 / 0 | 0 / 0 | 0 / 0 |
  | Startup + navigation grant requests | 21 | 21 | 21 |

  Both modes deep-compare unchanged board content after navigation and require zero navigation broadcasts; all ten subsequent content edits still commit. The 200-visible-item/image-reference fixtures pass in both modes. Collaborator counts above describe the content/view-boundary measurement; 2C.1 below reduces them and changes the blocked-request regression to require independent requests. Numeric artifacts are generated under ignored `test-results\...\notes-baseline.json`; no production probes are added.

  **Validation:** `npm.cmd exec --yes --package typescript@5.9.3 -- tsc --noEmit --project tsconfig.json --pretty false` (**zero diagnostics**); `npm.cmd run test -- autosave.test.ts recovery.test.ts cloud-save-recovery.test.ts cloud-persistence.test.ts cloud-requests.test.ts state.test.ts tab-sync.test.ts tab-sync-storage.test.ts cloud-conflict-apply.test.ts` (**141 passed in ten suites**, including URL-state tests). Seven state failures reproduced the navigation/view-history/remote-view defects before implementation. `npm.cmd run build`; the combined content/view, performance, save-status, input-saving, save-baseline, tab-sync, cloud-auth, home-navigation, no-access-home and board-camera browser selection passed **82 cases** with two workers. The native structural case also passed separately: create/undo/redo each saves once while intervening Home navigation/pan writes nothing and restores the destination board's latest camera. Four already-active Home/child URL regressions reproduced blocked navigation URL updates in both standalone and iframe modes before the fix. `npm.cmd exec -- playwright test content-view-state.e2e.ts board-camera.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts no-access-home.e2e.ts --workers=2 --reporter=dot` passes **37 cases**, including all eleven content/view cases and repeated refresh with zero writes/broadcasts; `npm.cmd run test -- state.test.ts url-state.test.ts permissions.test.ts` passes **48 cases**. **87 distinct browser cases are verified across these selections**, not one 87-case run. Actual-app coverage includes URL messages/refresh, primary/fallback independent camera/selection/focus, pending-content navigation, editor deferral, per-board cameras, auth/no-access/own-Home transitions, input/IME and save-state recovery. The loopback runner stops afterward; no real accounts/database/services are used.

  **Remaining boundaries:** legacy content saves/broadcasts still contain the existing view fields for compatibility, but view-only changes no longer persist them; this view-state prompt makes no canonical schema bump, browser view-state store/draft, dependency, backend, database or deployment change. This does not implement cross-user live editing or merge concurrent legacy snapshots. Collaborator caching, indexed reads and effective-source UI are implemented in 2C.1/2D.1/2C.2 below; phase 3 remains unstarted.

### 2C - Collaborator cache and request lifecycle

- [x] **2C.1 - Cache collaborator results and remove global request blocking**

  **Repository:** `notes`. **Depends on:** 2A.5.

  **Prompt:** extract a bounded in-memory collaborator/request controller keyed by authenticated user, owner, workspace and board. Use the selected 100-entry/30-second freshness settings, cache empty results and deduplicate per key without globally serializing unrelated boards. Render cached data immediately and revalidate stale entries in the background. Preserve forced post-hydration refresh and invalidate/refresh the current board after direct grant changes. Guard both success and error paths against stale navigation/auth scopes, keep failures retryable, and inspect avatar loading/decoding so avoidable lazy-image delay does not hide ready data.

  **Done when:** a fresh warm-board visit renders cached collaborators without an awaited request or duplicate fetch; a stale cached visit renders before revalidation settles. A slow old-board request cannot hold up the active board or show its avatars/errors there. Empty results, direct invite/revoke, failed retry, eviction, account/owner/workspace changes and image paint are covered. Cache contents never authorize edit/share actions. The effective contract is layered onto this cache in 2C.2.

  **Implemented:** `share-collaborators-data.ts` owns a configurable **100-entry LRU / 30,000 ms freshness** cache, including empty lists, keyed by authenticated user, resolved owner/self context, workspace and board. Fresh hits render synchronously without HTTP; stale hits render before their background read settles. Only identical keys deduplicate; a held old-board read cannot block a different board. Scope/entry identity guards protect success and failure paths, failed lists remain retryable, and abortable list requests are cancelled on reset, eviction or invalidation. Auth/access/owner/workspace transitions clear the cache. Forced post-hydration refresh remains. Sharing busy feedback clears when leaving its scope, and late mutation outcomes do not replace the new board's feedback. Toolbar avatars use eager loading with asynchronous decoding. The initial board-only mutation invalidation and direct presentation are extended by 2C.2 below; cache entries still never authorize actions.

  **Controlled measurements:** same shared Windows/Ryzen 9 5900HS machine, installed Edge **158.0.4370.61**, **one worker**, **1440 x 1000**, **100 boards / 1,000 items / 1,927,674 document bytes**, twenty alternating group/Home visits and ten real edits. Injected replies remain **40 ms/document, 120 ms/grants, 80 ms/image**; routing disables HTTP caching and decoded-image reuse remains browser-managed. Each mode has one cold-board sample and nineteen warm-board samples; timings include native action coordination, not just cache lookup. Actual paint uses Chromium Element Timing, not response completion.

  | Measurement | 2A.1 standalone / iframe | 2C.1 standalone | 2C.1 iframe |
  | --- | ---: | ---: | ---: |
  | Startup + twenty visits: grant requests | 21 / 21 | 2 | 2 |
  | Warm visits awaiting a grant response | 19 / 19 | 0 | 0 |
  | Warm avatar DOM p50 / p95, ms | 200.9 / 302.3; 231.5 / 319.8 | 40.2 / 52.5 | 42.7 / 61.2 |
  | Warm all-avatar paint p50 / p95, ms | 257.1 / 421.6; 294.8 / 438.8 | 72.6 / 170.2 | 65.1 / 169.2 |
  | Cold grant response / all-avatar paint, ms | 189.9 / 330.9; 191.4 / 298.1 | 179.1 / 293.6 | 203.9 / 315.1 |
  | Observed avatar image requests | 35 / 35 | 15 | 15 |

  Each 2C.1 measurement mode has **nineteen warm cache hits**, zero navigation PUTs/bytes, ten successful real-edit saves/broadcasts and zero tab-sync storage writes/failures. The cross-board gate holds one request for five virtual seconds while a different board's request completes independently. Numeric artifacts are generated under ignored `test-results\...\notes-baseline.json`. These measurements demonstrate removed warm requests and controlled browser latency, not Railway/SQL speed, a production p95 guarantee or an HTTP-cache benchmark. Cold network/image work remains; separate backend query evidence is in 2D.1 below.

  **Validation:** `npm.cmd run test -- share-collaborators-data.test.ts share-collaborators.test.ts share-grants-client.test.ts share-invite-controls.test.ts state.test.ts permissions.test.ts` (**87 passed in seven suites**, including URL-state tests). Twelve cache cases cover exact freshness/bounds, empty results, per-key concurrency, forced refresh, failed retry, invalidation, abort and user/owner/workspace isolation. The standalone TypeScript command passes with zero diagnostics; `npm.cmd run build` passes. `npm.cmd exec -- playwright test collaborator-cache.e2e.ts content-view-state.e2e.ts share-collaborator-popover.e2e.ts cloud-auth.e2e.ts home-navigation.e2e.ts no-access-home.e2e.ts board-camera.e2e.ts save-status.e2e.ts --workers=2 --reporter=dot` (**65 passed**); `npm.cmd exec -- playwright test performance-baseline.e2e.ts --workers=1 --reporter=dot` (**five passed**). The **70 browser cases** include nine new actual-app cache cases, stale data while a response is held, late failure/retry, logout/account changes, direct invite/revoke and late mutation success/failure, read-only management guards, localhost mocks, independent tab views, auth/Home transitions and save-status recovery. The loopback server stops afterward.

  **Remaining boundaries:** this is page-memory presentation caching, never an authorization source, persisted cache/draft or presence roster. The caching prompt itself changes no backend/API contract, database, schema, dependency or deployment. Effective-source presentation and descendant/hierarchy invalidation are implemented in **2C.2** using **2D.1**; its current measurements appear below. The backend asset foundation and frontend integration are complete in **2E.1-2E.2**, legacy migration is superseded by the explicit fresh-start decision in **2E.3**, and subsequent optimizations/live transport remain unstarted.

- [x] **2C.2 - Wire effective collaborators and correct grant-scope actions**

  **Repository:** `notes`. **Depends on:** 2C.1, 2D.1.

  **Prompt:** integrate the backend effective-collaborator contract into typed parsing, client requests, avatars and profile/manage-access UI. Distinguish direct/inherited access and act on the real granting scope, or direct an authorized owner there with clear copy. Invalidate affected descendant cache entries after invite/revoke/hierarchy changes; if relationships are unavailable, clear the matching scope cache rather than querying hidden boards. Update localhost mocks consistently. Do not invent online status before phase 3 presence exists.

  **Available contract:** request `view=effective-v1` and require `contractVersion: "notes-effective-collaborators.v1"`. C# DTOs and API-verified owner/restricted-reader/empty/error fixtures are in `framework-backend\src\Notes\NotesSharingContracts.cs` and `framework-backend\tests\framework-backend.Tests\Fixtures\notes-effective-collaborators.v1.json`. Sources retain their individual roles and actual owner-actionable grant IDs; non-owners have null grant IDs, and unreadable granting scopes are null rather than hidden-board links. Profiles may be null for legacy grants. Revoking one source may leave other direct/inherited access: refresh and explain remaining access rather than claiming the entire collaborator was removed.

  **Done when:** inherited collaborators display correctly, removal cannot pretend to revoke one child or target the wrong grant, and restricted users never receive management controls or inaccessible ancestor names/links. Tests cover owner/viewer behavior, inherited invalidation, auth changes and late responses; unchanged boards retain the immediate cached path.

  **Implemented:** the cancellable list client explicitly requests `effective-v1`; a dedicated strict parser requires the exact contract version, matching document scope, unique principal/actionable IDs, consistent effective/source roles and valid management/redaction fields. Malformed envelopes fail explicitly instead of becoming successful empty lists. The checked-in frontend golden fixture is copied from the backend API-verified fixture. Avatars use principal-ID identity, so separate principals are not merged by stale/shared login text; nullable legacy profiles receive a truthful ID label and generic placeholder without a fabricated GitHub username/avatar URL.

  The profile popover shows the strongest role and every direct/inherited source. Owner actions use each source's actual grant ID and explicitly disclose the granting board/subboard effect; unreadable ancestors have generic copy, no names/links and no actions. After DELETE, the effective roster is reloaded before reporting whether other access remains. An acknowledged deletion followed by a failed read reports that distinction and does not offer a duplicate DELETE retry. Current failures remain retryable; navigation/auth can close in-flight UI, and generation guards keep late results from altering a newer profile. Localhost mocks follow actual ancestry, effective roles, case-insensitive/collision-safe principal identity and individual-source revocation.

  Grant changes invalidate the actual source plus descendants, retaining unrelated warm entries. Missing/deleted relationships clear only the matching user/owner/workspace cache, never hidden-board queries. Parent/title metadata comparisons invalidate old/new descendants after moves, deletion, rename or incoming snapshots. Local hierarchy changes block affected reads until a covering save acknowledgement, including title edits detected at coalesced snapshot capture; older acknowledgements cannot release newer hierarchy changes. This avoids refilling from the old committed board index without scanning or cloning the document per keystroke/navigation. Late successful mutations refresh an affected destination quietly but cannot leak the old scope's feedback.

  **Controlled effective-contract measurements:** same Edge **158.0.4370.61**, one worker, **1440 x 1000**, **100 boards / 1,000 items / 1,927,674 document bytes**, twenty alternating visits and ten real edits. Injected document/grant/image replies remain **40/120/80 ms**. Home has five effective principals; Board 1 has ten, with five visible avatars and `+5` overflow. Routing still disables HTTP caching; timings include native action coordination and Chromium Element Timing.

  | Measurement | Standalone | Iframe |
  | --- | ---: | ---: |
  | Startup + twenty visits: grant requests | 2 | 2 |
  | Warm cache hits / awaited warm requests | 19 / 0 | 19 / 0 |
  | Warm avatar DOM p50 / p95, ms | 52.4 / 65.9 | 61.1 / 73.0 |
  | Warm all-avatar paint p50 / p95, ms | 88.3 / 205.0 | 92.4 / 191.5 |
  | Cold grant response / all-avatar paint, ms | 218.8 / 395.1 | 209.4 / 332.1 |
  | Observed avatar image requests | 15 | 15 |

  Both modes retain zero navigation PUTs/bytes/broadcasts and unchanged board content; all ten subsequent edits commit with ten broadcasts and zero tab-sync storage writes/failures. The cross-board gate still proves independent requests. This preserves the warm no-request contract with real effective payloads; sample timing variation is not a production latency guarantee or proof of a performance regression/improvement against an earlier run.

  **Verification:** the focused collaborator/contracts/invite/state/permissions/autosave unit selection passes **155 cases in eleven suites**, including URL-state/realtime-contract dependencies; the standalone TypeScript command has zero diagnostics and the application builds. The coupled collaborator-cache, profile, content/view, cloud-auth, Home/no-access, board-camera, save-status and focused-input browser selection passes **83 cases** with two workers. The single-worker performance selection passes **five**, for **88 distinct browser cases**. Coverage includes actual inherited-source DELETE IDs and remaining viewer access, successful DELETE/failed read, restricted/nullable/duplicate-login profiles, descendant invalidation, rename while its save is held, older acknowledgement barriers, stale success/error and late removal after navigation/account changes. The rename browser case reproduced a stale-index refill before input-capture observation was added. Services are loopback-only and the runner stops afterward.

  **Remaining boundaries:** backend **2D.1** is required before Notes; there is deliberately no silent direct-only compatibility fallback for an old server. The user has deployed 2C.2 and confirmed inherited collaborators and instant cached revisits; a brief first-visit load remains to measure in 2F.3. The existing board-index migration/backfill/trigger prerequisites still apply. This prompt changes no backend, database, canonical document schema, dependency, production service or persisted client cache/draft. Collaborators describe access, not connection/presence; cross-user live updates, realtime grant invalidation and collaborative merging remain phase 3. **2E.1-2E.2 are implemented below; 2E.3 is superseded by the explicit fresh-start decision, and 2F/phase 3 remain unstarted.**

### 2D - Backend sharing/query work

- [x] **2D.1 - Use indexed board metadata and define effective collaborator results**

  **Repository:** `framework-backend`; consult `notes` for the consumer contract. **Depends on:** 2A.5.

  **Prompt:** measure the existing sharing queries against isolated PostgreSQL, then replace full note-body document loading/subtree projection for grant-list board validation with authoritative indexed existence/ancestry checks. Resolve effective direct/inherited collaborators using active grants, preserve role/manage-scope semantics and add only indexes supported by query plans. Deliver typed response/error fixtures for 2C.2. Use a versioned/capability-gated contract if necessary so existing clients do not misinterpret inherited grants before the new UI lands.

  **Done when:** query-plan/query-count and row-access evidence is recorded before/after; listing collaborators does not deserialize/project note bodies; revoked rows cannot influence active access. Isolated database/API tests cover owners, shared readers, nested inheritance, denied/missing boards and grant changes. No unreadable ancestor content/names leak, and any schema/index migration preserves existing data and old-client safety.

  **Implemented:** a focused collaborator read repository and response mapper replace grant-list document loading, JSON parsing and subtree projection. One SQL snapshot resolves authoritative indexed existence/ancestry, accepted/direct active grants and actor read access. Default listing keeps the legacy direct-only envelope. Opt-in `view=effective-v1` returns `notes-effective-collaborators.v1`, deduplicated by principal ID with strongest role, newest active profile and distinct granting sources. Owners receive real grant IDs/scopes; non-owners receive no management IDs and no unreadable ancestor IDs/titles. Missing legacy profile data remains nullable, never a fabricated GitHub identity. Notes consumes the typed DTO/error contract and API-verified fixtures in 2C.2.

  **Before/after PostgreSQL evidence:** measured the original backend at `fcc7876` before changing the read path, then the indexed implementation, using a new owned loopback PostgreSQL 17 cluster and actual authenticated API requests. The synthetic fixture has **100 boards / 1,000 items** (901 notes of 2,048 characters), **ten effective grants**, **5,000 revoked rows** for the shared actor and **20,000 unrelated active grants**. PostgreSQL's selected document text is **1,903,091 bytes**; one-time schema initialization is excluded.

  | Per listing | Original owner | Original shared reader | Indexed owner / shared reader |
  | --- | --- | --- | --- |
  | SQL statements | 2 | 3 | 1 / 1 |
  | Document-body reads / bytes | 1 / 1,903,091 | 1 / 1,903,091 | 0 / 0 |
  | Grant rows returned by database statements | 5 direct | 5,001 authorization + 5 direct | 10 active ancestor/direct rows |
  | Summed root-plan shared buffer hits | 10 | 420 | 17 / 17 |

  Actual `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` showed the old principal lookup sequentially scanning **25,010 grant rows**, returning **5,001**, including revoked history. The indexed query uses existing `uq_notes_share_grants_active_scope_principal` for **ten active rows** and `idx_notes_board_index_board_id` for the target. On this small fixture the planner also scans **100 board-metadata rows** for source scopes and **one document identity row**; there is no document/TOAST body access. All sampled data buffers were warm with zero physical reads. These are isolated SQL/row-access measurements, not production RTT or a p95 guarantee. Existing indexes suffice: **no speculative index or new migration** was added.

  **Verification:** **60 distinct backend cases passed** across the coupled Notes run and the two real-PostgreSQL tests, plus **33 Notes client contract/cache cases**. Real SQL is captured from API execution, not a fake repository. A transactional probe role can execute the listing with permission only on document identity columns, while `SELECT document` is explicitly denied. Database/API fixtures cover strongest roles and profile selection, direct/inherited/readable/hidden sources, owner/shared/denied/missing/empty scopes, revoked and pending/expired/revoked-invitation grants, accepted invitations, nullable legacy profiles, cross-owner/workspace isolation, actual invite/revoke/role changes, and hierarchy move/deletion. Existing Notes parsers/client/cache remain compatible. Backend README documents reproduction commands and full response/error semantics.

  **Remaining boundaries:** the already-required board-index migration/backfill must precede deployment and its atomic trigger must remain enabled. Document/realtime authorization, sharing mutations, canonical document schema and index rebuild-on-save behavior are unchanged; write-side index optimization remains 2F.1. No production query, migration, deployment or new dependency was performed in 2D.1. Its owned disposable cluster was stopped/removed after verification. Frontend consumption is complete in **2C.2**; no live sync is enabled by this contract. **2E.1-2E.2 are implemented below; 2E.3 is superseded by the explicit fresh-start decision, and 2F/phase 3 remain unstarted**.

### 2E - Asset storage

- [x] **2E.1 - Implement the authorized asset/storage boundary**

  **Repository:** `framework-backend`. **Depends on:** 2D.1.

  **Prompt:** verify a supported object-storage fit for the Railway deployment and document required configuration, credentials/ownership and costs before provisioning. Implement focused upload/finalize/read/reference lifecycle contracts with stable asset IDs, safe idempotent retry, bounded size/type/concurrency settings and appropriate validation. Authorization must follow current readable/editable document references, including shared boards and moves; neither opaque IDs nor permanent public URLs are access control. Use isolated storage/DB fixtures and retain backup-compatible cleanup rules.

  **Done when:** the chosen provider path and explicit limits are documented; upload/read denial and retry behavior are tested; a finalized asset is durably readable only through authorized access. Expiring URLs are not canonical persisted references. Missing infrastructure/approval is recorded as a blocker, not replaced with a production local-filesystem or data-URL success fallback.

  **Implemented:** focused `framework-backend\src\Notes\Assets` modules and additive `20261212_notes_assets.sql` implement `notes-assets.v1` authenticated reservation, raw upload, finalize, metadata and current-board byte-read endpoints. Client UUIDs bind owner/workspace/creator/original board/type/size/SHA-256; identical retries retain identity, and finalized uploads cannot overwrite objects. Finalization verifies private retained bytes before metadata acknowledgement. Owner first-Home staging works without an existing document; shared actors require current original-board edit access and only the reserving actor can upload/finalize.

  Byte reads require finalized metadata, an actual current committed reference and current board read permission, checked before and after object I/O. Both document save paths validate new/moved/copied image `assetId` and group `backgroundAssetId` references against finalized same-owner/workspace metadata, editable destinations and readable source references or authorized currently unreferenced staging. An original uploader cannot bypass current unreadable references after a private move using old upload-board permission. A guessed private ID cannot be attached to an editable shared board; unchanged hidden references outside the scope are preserved without granting access. Legacy no-asset saves have no new asset-service/storage dependency. Existing document CAS/save identities and frontend canonical version remain unchanged.

  **Provider/limits:** official Railway bucket, billing and plan documentation verifies a private S3-compatible bucket with backend-only credentials, public-network access and bucket-specific virtual-hosted/path-style configuration. Default limits: **10 MiB/object**, **4 KiB manifests**, **8192/dimension**, **16,777,216 total frame pixels**, **64 frames**, global/per-actor **2/2 writes** and **8/4 reads**, **1 GiB retained owner/workspace quota**, **32 unexpired pending reservations/actor/scope**, **30-second request deadline** and **24-hour pending lifetime**. Limits are configurable and validated; per-process leases include HTTP delivery, with nonqueued 429/Retry-After, and DB quota reservations serialize across replicas. MIME/digest/exact size and every detected frame's full decoding are verified, with pixel budgets checked before allocation. Encoded GIF extents/container completeness are checked directly because decoder metadata clips oversized frame bounds. SkiaSharp 4.159.0 and its Linux native package handle untrusted images; AWS SDK 4.0.104.12 preserves .NET 8 compatibility without license/TFM suppressions. Existing unrelated ImageSharp advisories remain unchanged.

  Backend README records endpoint/error examples, configuration and secret/project ownership, rollout/rollback requirements, and verified costs: **$0.015/GB-month bucket storage** (aggregate rounding), free bucket operations/egress, but **$0.05/GB backend service egress** for upload/proxy delivery, plus compute and independent backups. No public/presigned canonical URLs or production local fallback exist. No object deletion, refcount/orphan GC or bucket expiry is enabled; all retained reservations count toward quota. Rollback retains metadata/bytes, and database backups alone cannot restore external images.

  **Verification:** **42 asset cases passed**, including actual AWS SDK signed requests to a restartable loopback S3 fixture, lost-response replay, malformed/pixel/frame/encoded-GIF-bound/size limits, creator-to-viewer metadata transitions, creator/viewer/shared denial, private-reference guessing (including an original uploader's private-move bypass) and cross-owner/workspace rejection, held-read moves/revocations and slow HTTP-delivery leases. Seven additional cases cover revocation/demotion during held upload/finalization, same-identity retry after restored access, exact single-write lease release and credentialed upload preflight for allowed/untrusted origins. Two actual disposable PostgreSQL cases verify simultaneous same-ID reservation/quota isolation, retention after expiry/rollback, and finalized metadata/document/bytes across service restarts, with denial after reference removal while the object remains intact. The complete backend suite passed **110 with five database skips**; every skipped case passed separately against its own fresh database, for **115 distinct verified cases**. The recheck also passed **260 Notes unit tests**, **112 single-worker Edge browser cases**, the isolated collaboration proof and 150 KiB gzip bundle gate, the standalone TypeScript check and both Notes/site Astro builds. Linux Release publishing previously succeeded with native decoder/S3 dependencies. Synthetic-only test services and their exact owned directories are stopped/removed afterward; no production service/data was accessed by automated tests.

  **Operational status / next gate:** the user reports the private Railway bucket setup, `20261212_notes_assets.sql` application, 2E.2 deployment and its authenticated production checklist successful, without a staging environment. Those reported operations are not independently inspected or repeated by automated tests. Daily PostgreSQL backups retained six days protect database snapshots, not bucket images; deleting expired backup snapshots is expected and must not be confused with bucket object expiration. Railway provides no automatic bucket backups/versioning/object locks; its 52-hour bucket-deletion restoration is not a backup strategy. Independently managed object copies to separate private storage or an encrypted backup on another machine, plus coordinated database/object restore verification and secret/billing ownership, remain operational gates. Do not expire `notes/v1/` objects or propagate deletions into historical backups. The filesystem-backed fixture is isolated test infrastructure, not production durability proof or a production adapter. Legacy originals remain intact; **2E.3 is superseded by the explicit fresh-start decision, while 2F and phase 3 remain unstarted**. Temporary TXT export is not an image backup or implicit production migration/cleanup approval.

- [x] **2E.2 - Use asset references for new images and group backgrounds**

  **Repositories:** `notes`, with the backend contract from 2E.1 and coupled `framework-backend` document-schema guards. **Depends on:** 2E.1.

  **Prompt:** integrate bounded upload/progress/failure/retry behavior into image and group-background creation. Commit a stable asset reference only after successful finalization; do not reupload bytes on each save or persist expiring signed URLs. Keep existing data URLs readable until the user explicitly removes that content; no bulk conversion is required. Update canonical types, parsing and document-version migrations only where the persisted shape actually changes. Gate rollout on real storage readiness and preserve the explicit localhost development experience without weakening production authentication.

  **Done when:** new cloud content saves references rather than embedded image bytes; reload/shared read, duplication, move, resize and background rendering work. Failures are explicit and retry does not duplicate items/uploads or attach results to a stale board/account. Legacy images remain intact, and any required document-version migration has fixtures.

  **Implemented:** focused `assets/contracts`, `client`, `files`, `upload-controls` and `rendering` modules replace inline file handlers in the composition root. A single in-memory job retains immutable File/UUID/hash/owner/workspace/board identity and current phase, with phase-based indeterminate progress, explicit failure/Retry/Cancel, 30-second attempt deadlines and bounded transient retries honoring server cooldowns even after exhaustion. New items/backgrounds commit only after strict finalized acknowledgements; later document saves, clipboard duplication, native moves and resize reuse stable references. Group replacement preserves its old source until successful finalization, with structural undo/redo retaining both forms.

  **Schema/rendering safety:** canonical schema **2** adds optional image `assetId` and group `backgroundAssetId`; explicit version-1 migration preserves originals, IDs, dimensions, hierarchy and view/metadata without uploading/removing legacy content. Malformed references reject the document, not individual originals. Backend shared saves carry the new schema to the full owner document without replacing outside content; owner/scoped schema-1 or missing-version overwrites of schema-2 documents fail with `400 unsupported_document_version`, preserving CAS/replay behavior. Credentialed current-board byte reads deduplicate IDs with four concurrent reads and a 10 MiB/object bound. Temporary Blob/File previews remain renderer-only until a covering local save acknowledgement; navigation/access/account/Home/page cleanup aborts reads and revokes URLs. Failed reads show Retry and never use retained legacy originals as permission fallback. Late uploads cannot attach after board/account/logout/Home/cancel or target deletion.

  **Verification:** standalone TypeScript and **284 unit cases** pass. **128 distinct Edge browser cases** pass: all **112 existing regressions**, **15 new native private-asset scenarios**, and the separate flag-disabled creation/reference-rendering case. Tests cover real picker/DOM behavior, finalized reference saves/reloads/shared owner scope/viewer guards, duplicate/resize/native group transfer/undo/redo, URL revocation, exact four-request concurrency and same-ID read deduplication, background replacement, held save previews, lost finalize acknowledgement identity, stale jobs, denied reads and localhost isolation. Enabled test-mode and ordinary flag-disabled builds pass; the normal `test:e2e` entrypoint uses committed `.env.test` only for mocked test-mode builds. The backend suite passes **115 cases with five explicit PostgreSQL skips**, including five new API schema-upgrade/downgrade cases and existing asset authorization/replay/lease tests. PostgreSQL scenarios were not reprovisioned/rerun in 2E.2; their prior 2E.1 evidence remains separate. Existing unrelated backend warnings are unchanged. No production account/object/document was used.

  **Deployment/readiness handoff:** deploy the coupled backend safeguard first, retaining the already-applied asset SQL and valid private S3 configuration/`NotesAssets__Enabled=true`. Set **`PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=true` on the Notes service before rebuilding/deploying**. Default-off creation remains legacy; localhost always stays isolated. Existing asset references still render when the creation flag is disabled, so rollback uses a schema-2-capable build with new uploads off, never the old reader or a schema downgrade. Backend README gives the operator-run disposable-board upload/background/Saved/reload/shared-permission/retry/move smoke and backup checks. Finalization alone does not commit a reference; a BroadcastChannel peer receiving unsaved content may need Retry/revisit after the sender saves. Recovery JSON contains references, not an independent byte backup. Actual authenticated Railway/provider/Linux verification and independent object/DB restore readiness remain explicit operational gates, not passing local-test claims. No new SQL migration, provisioning, deployment, automatic cleanup, persistent draft/outbox, cross-user live transport or 2E.3 legacy migration is performed.

- [x] **2E.3 - Superseded: verified text export and deliberate fresh start**

  **Decision:** the user does not need legacy image conversion or structural recovery and explicitly chose to export note text and start fresh instead. All uncommitted 2E.3 maintenance changes were discarded before any production migration. Keep 2E.1/2E.2 private storage and schema 2; this checkbox records explicit supersession, not implemented or executed migration.

  **Completion / retirement:** the user confirmed downloading their cloud notes correctly. The temporary TXT control, formatter/controller, stylesheet, wiring and its browser cases are deleted; Git retains the completed export implementation. The stale standalone saving handoff is also removed. No converter, archive machinery, automatic reset or production data deletion exists. The export did not back up private image bytes; current bucket storage and retention rules remain.

  **Current-code cleanup:** remove genuinely unused helper/import/type surfaces, use the single `CanvasDocument` type and enforce TypeScript unused-local/parameter checks. Current schema readers, authenticated snapshot saving, tab sync, inline-image development behavior and backend schema bootstrap are still exercised; do not delete them before the live replacement and stale-client fence are verified.

  **Backend cleanup:** remove the unused HTTP scratch file and three README-only historical sharing/board-index rollback scripts. Retain the six current schema scripts and the two save-identity/asset rollback fixtures still used by regression tests. The backend README identifies each consumer and safe isolated verification; filenames alone do not make active bootstrap obsolete. No new schema conversion utility is added.

  **Cleanup verification:** `npm.cmd test -- --reporter=dot` passes 284 unit cases, and the standalone TypeScript check passes with unused-local/parameter guards. `npm.cmd run build -- --mode test`, then `npm.cmd exec -- playwright test save-status.e2e.ts no-access-home.e2e.ts private-assets.e2e.ts item-resize.e2e.ts content-view-state.e2e.ts --workers=2 --reporter=dot` passes 53 browser cases with the creation-disabled case intentionally skipped. The normal build with `PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=false` and that single browser case with `NOTES_TEST_ASSET_CREATION_DISABLED=true` also pass. Backend Notes-filtered tests pass 103 with five explicit PostgreSQL skips; Release build/reference checks pass. Its README gives exact isolated commands. No database scenario or production workflow was rerun by cleanup.

- [ ] **2E.4 - Resolve active backend dependency advisories**

  **Repository:** `framework-backend`. **Depends on:** none; recommended maintenance before more backend work, not a dependency of 2F.1.

  **Prompt:** identify current consumers of the existing ImageSharp dependency and resolve its reported advisories by removing it if genuinely unused or selecting a supported patched release compatible with those consumers. Keep private-asset decoding on its current bounded SkiaSharp boundary. Do not introduce replacement migration tools, unrelated features, package suppressions or production operations.

  **Done when:** the selected dependency tree has no outstanding advisories for that package, affected image/profile consumers and existing asset contracts pass targeted tests/builds, and the dependency/license decision is recorded. This is permanent dependency hygiene, not a schema/data migration or a fresh-start utility.

### 2F - Bounded persistence and rendering work

- [ ] **2F.1 - Stop rebuilding the entire board index on content-only saves**

  **Repository:** `framework-backend`. **Depends on:** 2B.1, 2D.1.

  **Prompt:** baseline board-index work and replace blanket delete/rebuild maintenance with server-verified board-metadata comparison and targeted transactional changes. Note content/geometry saves must not churn unchanged index rows. Keep IDs, titles, ancestry and deletions correct for structural changes; do not trust a browser-supplied change-kind hint to skip authoritative maintenance. Keep the solution focused enough to retire cleanly when phase 3 adopts normalized structural rows.

  **Done when:** nonstructural edits change zero board-index rows; rename, nested move, deletion and fresh-board creation produce exactly the required index changes atomically. PostgreSQL tests, query/row-change measurements, share access and board-link resolution demonstrate correctness with no stale or missing indexed boards.

- [ ] **2F.2 - Narrow content apply/render and redundant snapshot work**

  **Repository:** `notes`. **Depends on:** 2B.1, 2E.2.

  **Prompt:** profile snapshot construction, history/cloning, serialization and board rendering after the earlier changes. Establish typed content-change/affected-item boundaries and narrow DOM updates where measurements show unnecessary whole-board work. Preserve active editor DOM/selection/focus, note scrollbars and current undo/gesture contracts. Retain safe deferred content apply where the legacy editor requires it, but do not defer handling an observed access revocation or target deletion behind editor activity. Do not introduce a custom rich-text merge engine or competing persistence model.

  **Done when:** measured redundant whole-tree work is reduced on the agreed fixtures; unchanged items/editors are not recreated on unrelated updates. Note/group/organizer/image/connection actions, new asset references, drag/drop, clipboard, undo/redo and auth/scope changes remain correct. Record remaining measured costs honestly rather than treating an internal refactor as a demonstrated performance win.

- [ ] **2F.3 - Verify phase 2 end to end and prepare the live-sync handoff**

  **Repositories:** `notes`, `framework-backend`; verify `framework-site` iframe behavior. **Depends on:** all other phase 2 prompts.

  **Prompt:** rerun the applicable reliability/permission/iframe regressions and compare browser/database results against 2A.1 and the per-backend baselines using the same fixtures and stated network conditions. Verify input-to-save maximum wait, timeout/retry behavior, quota independence, zero navigation-only content writes and immediate cached collaborator rendering. Review current asset backup/restore readiness, explicit fresh-scope/stale-client gates and the focused interfaces phase 3 will reuse. List the exact current snapshot/editor/tab-sync/schema components to retire with their live replacements, without building compatibility bridges. Update this plan and each changed repository's behavior documentation in place.

  **Done when:** every required phase 2 prompt and its evidence is complete, no required infrastructure/schema/dependency blocker is hidden, and regressions preserve existing UX/auth contracts. Record cold/warm collaborator data/paint latency, durable-save timing, payload sizes, save/query/index-row counts and remaining bottlenecks without claiming localhost numbers are production performance. Confirm the application has no new live-editing transport or persistent browser drafts; leave phase 3 not started until explicitly requested.

# Phase 3/3: Live sync implementation

**Purpose:** implement and safely roll out the agreed collaboration architecture, reusing the validated libraries rather than inventing a rich-text merge algorithm.

**Status:** not started.

**Prerequisites:** phase 2 reliability gates pass and phase 1's chosen architecture is deployable.

| Prompt | Status | Bounded deliverable and completion gate |
| --- | --- | --- |
| 3A - Durable protocol and storage | Not started | Define/bootstrap the fresh live schema, versioned edit/ack/rejection/replay contracts, durable deduplication, checkpoints/update storage and publish-after-commit recovery. Implement idempotent approved empty-scope activation and transactional stale-snapshot rejection; no legacy import. |
| 3B - Authorized transport and recovery | Not started | Implement authenticated subscriptions, snapshot-plus-gap replay, session renewal, permission invalidation and cross-instance delivery. Persist-before-ack, reconnect and restart behavior must work before presenting a green live/saved state. |
| 3C - Structural editing | Not started | Wire item/group/organizer/connection commands, atomic cross-board transfers, concurrent geometry/property rules, targeted rendering and conditional local structural undo. Preserve source/destination authorization and independent navigation. |
| 3D - Rich-text editing | Not started | Integrate the validated editor/engine/provider with empty new-note state, per-note identity, validated input, relative carets and local-origin undo. Remove superseded contenteditable/whole-HTML replacement paths; no legacy importer. Validate note move/delete access races. |
| 3E - Presence UX | Not started | Add scoped roster, online avatar outlines/tooltips, world-coordinate cursors, remote item/text selections and expiring gesture previews. Aggregate sessions, handle unknown/disconnected status, and keep presence off durable save/history queues. |
| 3F - Integration and rollout | Not started | Exercise the acceptance matrix across accounts/tabs/iframe, network faults, revoked access, large fixtures, compaction, restart and multiple instances. Rehearse approved fresh activation, rejection of old clients and retained live-data restore/read-only rollback. Retire superseded writers/schema adapters in the coordinated release; no data conversion or reverse materialization. |

Dependencies: 3A -> 3B; 3C and 3D require 3A/3B and their shared identity/membership contracts. 3E requires 3B plus the editor-relative position contract for text carets. 3F requires all previous deliverables. Text or structural work may be developed independently behind disabled capabilities, but incomplete co-editing must not be presented as ready.