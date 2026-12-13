# AGENT PLAYBOOK (Notes App)

## Product target

Build and maintain a **Figma/Milanote-like web app for visual note-making**.

## Engineering rules (non-negotiable)

1. **Modular by responsibility.** Do not pile unrelated logic into `src/scripts/canvas.ts` or one CSS file.
2. **Design for future features.** Prefer configurable constants/options over hardcoded behavior.
3. **Keep files small and focused.** If a file grows noticeably or mixes domains, extract a module.
4. **Propagate behavior across all layers.** For feature work, update:
   - DOM/component structure
   - Interaction/controller logic
   - Styles
   - This file (`AGENTS.md`)
5. **Preserve existing UX contracts** unless the task explicitly changes them.

## Current architecture map

- `src/components/Canvas.astro`
  - Canvas shell and static UI elements (layers, a separate non-native background gesture surface, responsive Home/breadcrumb + sharing rows, full collaborator roster/profile popovers, no-access empty state, context menu, scrollbars, and a responsive action/feedback/save/zoom footer).
- `src/scripts/canvas.ts`
  - Composition root: wires modules, board state, item rendering, top-level event plumbing, and startup auth-aware document hydration.
- `src/scripts/canvas/model.ts`
  - Shared types, constants, and core helpers.
- `src/scripts/canvas/interactions/*`
  - `camera-controls.ts`: camera/world/viewport pan mechanics, stable world-anchor zoom and frame-coalesced pinch rendering.
  - `camera-session.ts`: bounded tab-session position/zoom preferences, scoped by authenticated user, resolved owner, workspace, root and active board; coalesces user pan/zoom writes and flushes on pagehide, with existing zoom-only preferences as fallback.
  - `touch-gestures.ts`: configurable tap/long-press recognition, separate one-finger/pinch eligibility, native-default ownership, world anchors, contact rebasing and scope cancellation.
  - `touch-surfaces.ts`: DOM-identity/native-surface eligibility, existing-scrollbar-aware note drag/scroll ownership and separate item chrome sharing existing click actions.
  - `touch-controls.ts`: native touch pointer capture/lifecycle, title tap-away blur, owned-contact native-default prevention and bounded owned/native compatibility records; ordinary buttons, active text and mouse/pen remain separate.
  - `touch-structural.ts`: existing InteractJS touch initiation and provisional scalar-geometry restoration/history cancellation before camera takeover.
  - `selection-controls.ts`: marquee + snap guides + selection UI state.
  - `scrollbar-controls.ts`: custom vertical/horizontal scrollbar behavior.
  - `zoom-indicator-controls.ts`: zoom percentage HUD updates and visible-viewport-bounded reset-menu positioning.
- `src/scripts/canvas/items/*`
  - Item-specific rendering + editing interaction for note/group/organizer/image.
  - `presentation.ts`: in-place geometry/content/title/source updates using existing DOM/classes; active editor content is never replaced.
  - `inline-input.ts`: shared permission/edit-mode input gating, composition commit handling, and composition-key isolation from global shortcuts.
  - `note-scrollbar.ts`: note-internal custom vertical scrollbar controller (canvas-style thumb/track, drag, visibility, and native-scrollbar suppression support), with explicit observer/frame disposal on item removal.
- `src/scripts/canvas/item-rendering.ts`
  - Typed added/updated/removed item IDs and connection-refresh boundary. Compares scalar presentation, not descendant board bodies; retains unchanged DOM and captures imperative live geometry before undo/redo.
- `src/scripts/canvas/content-reconcile.ts`
  - Stable live board/item reconciliation by identity/type without sharing snapshot objects; existing interaction handlers keep their current mutable models. Also compares legacy editor content for safe deferral.
- `src/scripts/canvas/remote-content.ts`
  - Candidate-aware editor deferral and immediate observed target/subtree removal, with blur mutation suppression. Tracks only known board/item IDs after apply or a covering save acknowledgement; resets on authenticated scope cleanup.
- `src/scripts/canvas/connections.ts`
  - Permanent SVG hit/visible lines retain connection-ID identity; coordinates/markers update in place and obsolete edges are removed.
- `src/scripts/canvas/context-menu.ts`
  - Context menu state machine + action visibility, shared item/blank/Add opening and native active-editor/input menu bypass.
- `src/scripts/canvas/chrome-controls.ts`
  - Permission/history/selection-gated Add, Undo/Redo and selected-item Actions through existing helpers; preserves focus until intentional action commit and blocks canvas hit-through.
- `src/scripts/canvas/chrome-layout.ts` and `overlay-position.ts`
  - Coalesced chrome-only resize/visible-viewport layout, safe-area bounds, visible SVG/text gutter balancing and measured/scrollable overlays. Observe canvas/navigation/chrome and font completion, never item trees; dispose observers/listeners on actual page cleanup. Unavailable glyph measurement logs once and retains baseline spacing without blocking Notes.
- `src/scripts/canvas/item-actions.ts`
  - CRUD/duplicate/delete behavior for canvas items and dependent links.
- `src/scripts/canvas/history.ts`
  - Undo/redo snapshots with content-only transaction comparison, shared board-ID/path resolvers, and explicit scope cleanup. Genuine content entries retain navigation/selection for structural undo/redo; view-only transactions are not history entries.
- `src/scripts/canvas/document.ts`
  - Canonical version-2 `CanvasDocument` model and normalization/migrations, including stable image/background references and unchanged collaboration metadata. Recursive normalization owns isolated copies without redundant pre-cloning. Version 1 remains readable without uploading or removing legacy originals.
- `src/scripts/canvas/assets/contracts.ts`
  - Strict `notes-assets.v1` metadata, stable UUID, supported raster/size and authenticated owner/workspace/board scope contracts.
- `src/scripts/canvas/assets/client.ts`
  - Credentialed reserve/upload/finalize and bounded binary reads; immutable file/UUID/hash identity, phase-preserving retries, retained Retry-After cooldown and 30-second cancellable attempt deadlines.
- `src/scripts/canvas/assets/upload-controls.ts`
  - One in-memory upload job, phase-based progress, persistent explicit failure/Retry/Cancel and current scope/target guards. Commits only after finalization; no private-upload failure fallback.
- `src/scripts/canvas/assets/rendering.ts`
  - Current-board-only deduplicated reads (four concurrent), retained DOM bindings/loading/error/Retry feedback, Blob URL ownership and local-file preview until a covering document acknowledgement. Unchanged image URLs are not reassigned. Resets on navigation/access/scope cleanup; no persistent cache.
- `src/scripts/canvas/assets/files.ts`
  - Abortable native file selection, explicit legacy image reading/decoding and shared initial sizing. Asset UI styles live in `src/styles/canvas/assets.css`.
- `src/scripts/canvas/sharing/contracts.ts`
  - Typed sharing contract/parsing module for hierarchical scope (`scopeRootBoardId` descendants), effective access payloads, invitation lifecycle payloads, stage-3 share-grant API envelopes (create/list/revoke), generic API error envelopes, and optimistic concurrency conflict envelopes.
- `src/scripts/canvas/sharing/user-suggestions-client.ts`
  - Invite username autocomplete client for `GET /v1/notes/share/user-suggestions`, including response parsing and authenticated cloud-request handling.
- `src/scripts/canvas/sharing/share-grants-client.ts`
  - Share grants API client for `POST/GET/DELETE /v1/notes/share/grants`: cancellable, scope-checked `view=effective-v1` collaborator reads and unchanged create/revoke requests, with explicit auth/request errors and an own-document local-development mock store.
- `src/scripts/canvas/sharing/effective-collaborators-contracts.ts`
  - Strict versioned effective-collaborator parser with principal-ID identity, nullable legacy profiles, strongest-role/source consistency and owner-only management/redaction invariants. Invalid entries reject the whole envelope.
- `src/scripts/canvas/sharing/effective-collaborators-mock.ts`
  - Local-development effective-role/source aggregation over the actual board ancestry, retaining distinct direct/inherited grants and the newest profile.
- `src/scripts/canvas/sharing/board-link-resolver-client.ts`
  - Board-link resolver client for `GET /v1/notes/share/resolve-board-link`, including typed response parsing and explicit request error surfaces for not-found/ambiguous board ids.
- `src/scripts/canvas/realtime/*`
  - `contracts.ts`: typed realtime protocol session/event envelope parsers (`notes-realtime.v1`) for cursor/selection/caret/leave presence payload families.
  - `session-client.ts`: authenticated realtime session negotiation client for `GET /v1/notes/realtime/session` (foundation only; no live transport wiring yet).
- `src/scripts/canvas/autosave.ts`
  - Autosave coordinator with configurable 450 ms debounce/2-second maximum wait, deferred snapshot capture and revision/timestamp race guards. Owns typed current-scope save state and latest-local/acknowledged markers; `flush()` drains work, `retry(...)` serializes authorization and retry, and `reset()` cancels outgoing work/timers/feedback. Successful persistence also publishes committed-state tab invalidations.
- `src/scripts/canvas/save-status.ts`
  - Accessible bottom-right save feedback, retry/recovery action lifecycle, canvas hit-through isolation and dirty-page unload warnings, styled by `src/styles/canvas/save-status.css`.
- `src/scripts/canvas/recovery.ts`
  - Explicit authorized JSON recovery download, pruning unreadable board subtrees, dangling references and ACL metadata without adding browser draft storage.
- `src/scripts/canvas/persistence.ts`
  - Persistence adapter contract (`loadDocument`/`saveDocument`) plus the local-development document adapter, isolated in `notes.canvas.document.development` and round-tripped through document parsing/normalization (in-memory development fallback if storage is blocked).
- `src/scripts/canvas/development-origin.ts`
  - Shared hostname gate for development auth, persistence, sharing and asset isolation: loopback plus every valid `192.168.x.x` IPv4 address automatically, without an allowlist/build-time setting. Other private ranges and public hostnames retain cloud authentication; matching uses the URL hostname, not DNS resolution.
- `src/scripts/canvas/cloud-persistence.ts`
  - Cloud session probe, immutable save-attempt/reconciliation state, and auth-required persistence boundary (`api.darketomaly.com`) with no guest/cache fallback. Owns scope cancellation, verified-session caching, explicit conflicts and authorized committed-version adoption.
- `src/scripts/canvas/cloud-requests.ts`
  - Shared JSON/binary request execution boundary: cancellable header/body deadlines, bounded transient retries, full-jitter backoff, Retry-After cooldowns and optional requesting/retrying progress notifications. Auth/document reads and small saves use 15-second deadlines; large document PUTs have a UTF-8-size-aware upload budget capped at 120 seconds; private assets use 30 seconds.
- `src/scripts/canvas/permissions.ts`
  - Client-side hierarchical read/edit gatekeeper that maps scope-root access to board-descendant permissions and centralizes mutation guards.
- `src/scripts/canvas/cloud-conflict-apply.ts`
  - Candidate-aware remote-apply controller for cloud conflict snapshots; observed removal precedes editor/unsaved-work deferral, older deferred candidates are rejected, and auth scope changes reset outgoing work.
- `src/scripts/canvas/tab-sync.ts`
  - BroadcastChannel-first multi-tab coordinator with scope/freshness/duplicate/editor guards. The storage fallback carries only bounded after-save invalidations, coalesces authenticated committed-document reloads, and reports transport degradation separately from cloud saving.
- `src/scripts/canvas/tab-sync-protocol.ts`
  - Snapshot/invalidation wire parsing, the 2 KiB UTF-8 notice bound, and deterministic freshness markers; legacy full-document storage events are rejected.
- `src/scripts/canvas/tab-sync-status.ts`
  - Readable-scope-only status controller for persistent "Tab sync after saving" / "Tab sync unavailable" feedback, styled by `src/styles/canvas/tab-sync-status.css`.
- `src/scripts/canvas/state.ts`
  - Canonical content/view boundary, per-board camera memory and history plumbing. Lightweight `onDidNavigate` notifications do not clone documents or advance mutation revision/timestamps; content/input changes retain their save contracts. Snapshot application distinguishes legacy initial hydration from same-document, readable local-view preservation.
- `src/scripts/canvas/url-state.ts`
  - Canvas URL-state controller for board deep-link parsing/sync (`?board=<id>` with hash fallback), title query sync (`?title=<board-or-group-title>`), canonical public share-link shaping (`board` + `title` only), iframe parent message bridging (`notes-canvas-url-sync.v1`), and embed host board/title sync updates.
- `src/lib/notes-seo.ts`
  - Server-rendered notes metadata resolver that derives page/social title from URL query (`title`) while preserving the fixed notes description copy.
- `src/scripts/canvas/group-drop.ts`
  - Group drop-target resolution and cross-board item transfer helpers.
- `src/scripts/canvas/organizer-layout.ts`
  - Organizer containment, layout, insert positioning, reorder logic.
- `src/scripts/canvas/text-toolbar.ts`
  - Rich-text bold toolbar behavior for note editing; updates caret-bold intent before emitting the synthetic input notification.
- `src/scripts/canvas/share-invite-controls.ts`
  - Share header invite-button/popover orchestrator (open/close interactions, submit lifecycle, and routing between invite chips + suggestion controllers).
- `src/scripts/canvas/share-link-controls.ts`
  - Current-board URL clipboard action using the existing readable sharing scope and status pill, with explicit failures and latest-request/scope/disposal guards.
- `src/scripts/canvas/share-invite-chips.ts`
  - Invite-chip token model + DOM renderer for GitHub username normalization, dedupe/merge, append/remove, and removable chip rendering.
- `src/scripts/canvas/share-invite-suggestions.ts`
  - Invite suggestion query + request controller (debounced lookup, selected-user filtering, suggestion list rendering, click/Tab acceptance, and abort/hide lifecycle).
- `src/scripts/canvas/share-collaborators.ts`
  - Principal-ID-keyed effective collaborator avatars with nullable-profile placeholders, five desktop avatars, actionable overflow and a compact truthful People count opening every scoped profile. Roster DOM exists only while open and clears on scope/access changes.
- `src/scripts/canvas/share-collaborators-data.ts`
  - Bounded in-memory effective collaborator cache/request controller: authenticated user/owner/workspace/board keys, 100-entry LRU, 30-second freshness, per-key deduplication, stale-scope guards and descendant invalidation. Pending local hierarchy changes block affected reads until their save acknowledgement.
- `src/scripts/canvas/share-collaborators-hierarchy.ts`
  - Board parent/title metadata traversal and old/new descendant resolution for move, deletion, rename and grant-source cache invalidation; no document clone or browser storage.
- `src/scripts/canvas/share-collaborator-popover-controls.ts`
  - Effective-role/source profile UI with explicit inherited-removal scope, live permission gating and generation-safe asynchronous callbacks. Navigation/auth can close in-flight UI; late results cannot alter a newly opened profile. Focused styles live in `src/styles/canvas/share-collaborator-popover.css`.
- `src/scripts/canvas/access-state-ui.ts`
  - Shared access screen controller for loading, login-required, cloud-load failure, and no-access messaging; Home actions are only available for authenticated permission denials, never as a login bypass.
- `src/scripts/canvas/status-pill.ts`
  - Reusable top-right status pill controller (show/hide lifecycle, timed fade-out, and tone/icon variants used by persistence-source, share-invite and copy-link outcomes).
- `src/scripts/canvas/keyboard-shortcuts.ts`
  - Keyboard bindings and routing.
- `src/styles/canvas/*.css`
  - Split styles by concern (`layout`, `selection`, `scrollbars`, `items/*`, etc.); `chrome.css` owns responsive navigation/actions/roster/feedback and touch-sized controls. `touch.css` scopes gesture ownership to background/chrome/handles without restricting native editor ancestors.
- `tests/collaboration-spike/`
  - Separately locked phase-1 Yjs/Tiptap/Hocuspocus feasibility harness with disposable real PostgreSQL and independent browser clients. Test-only; not application transport, production authentication, or deployment code. Technical target contracts live in `Live sync plan.md`.
- Companion repository `framework-backend`, `src\Notes\Assets\*`
  - Private asset contracts/configuration, raster validation and request leases, S3 object I/O, PostgreSQL reservation/quota/state storage, current-reference authorization, attachment validation, service and API. Document saves propagate scoped schema upgrades and reject older-client downgrades of schema-2 documents.
- Companion repository `framework-backend`, `src\Database\Migrations\20261207_notes_board_index_foundation.sql` and `src\Notes\NotesBoardLinkRepository.cs`
  - Authoritative, targeted board-index maintenance in the document transaction, with shared maintenance for locked/idempotent installation repair. Board-link reads use index metadata plus current document identity/timestamp columns, never document bodies.
- Companion repository `framework-backend`, `src\Integrations\SpriteGlyphs.cs`
  - Sprite-sheet loading, managed glyph rectangles and PNG encoding for the retained Word generator using documented SkiaSharp drawing/sampling APIs. ImageSharp and the unused WT generator/sprite are removed. Private Notes asset validation and configuration are unchanged.

## Current feature mechanics (source of truth)

### Canvas + camera

- Infinite-style dark grid canvas with world/viewport transforms.
- Wheel panning uses smoothing/easing; middle mouse supports drag-panning.
- Ctrl/Cmd + wheel performs cursor-anchored zoom in/out.
- Zoom snaps back to exactly 100% when near 1.0.
- Connections layer and items layer are transformed together by camera state.
- Camera/item-layer transforms use 2D translate+scale (no forced 3D compositor promotion) to keep zoomed content from sticking in low-quality raster states.
- Each board, including Home, remembers its own pan position and zoom while its document is open. First visits start at the origin at 100% unless this tab already has a camera preference for that scoped board; group, breadcrumb, Home, deep-link, and undo/redo navigation restore the destination board's latest view and cancel outgoing pan animations.
- Per-board in-page camera memory is retained across same-document snapshot updates and cleared when the root board, owner, or workspace changes. Position and zoom also survive refresh through `notes.canvas.camera.session.v1` sessionStorage, retaining the 100 most recently changed scoped boards. User pan/zoom updates memory immediately; storage writes coalesce within 100 ms and pagehide flushes the latest view before normal or bfcache departure. Existing zoom-only session preferences remain a fallback until a full view is known. Records contain only x/y/zoom and scope identities, never note text, images or document snapshots. Selection is not newly persisted; the existing zoom HUD and canonical document shape remain unchanged.

### Touch activation + camera ownership

- 3B.1 implements single-tap item selection/blank clearing, double-tap blank-note creation, inactive-note editing, group opening and organizer-header renaming through existing actions. Organizer body double taps do not rename; group rename remains explicit. Defaults are 300 ms double tap, 20 CSS-pixel same-target proximity, 500 ms long press and 8 CSS-pixel movement slop, configurable in the recognition module.
- Blank one-finger drag pans rather than starting marquee. Two eligible contacts pinch and pan with a stable world anchor, existing 25%-400% limits and 100% snap; contact changes rebase, and a remaining finger stays camera-owned until release. Touch camera ownership stops outgoing pan animation and excludes simultaneous wheel/middle-pan updates; normal mouse/trackpad/pen behavior remains active outside that gesture.
- Native active editors, enabled inputs, buttons, control scrollers and custom scrollbars are not camera/drag surfaces. Inactive note text is directly draggable regardless of overflow or a visible scrollbar, and permits two-finger canvas pinch. Native text swipes scroll only while the note editor is focused/editing; inactive height-locked editors clip overflow without resetting scroll position. Explicit custom scrollbar controls retain their existing behavior, including read-only access. Owned non-native contacts cancel cancellable touchstart/move defaults from contact start through item dragging, not only after camera pan/pinch begins; focused native scrolling, active editors/controls and blocked mixed contacts do not. This closes a browser-default cancellation path without disabling genuine pointer cancellation or camera takeover. Active text and browser/accessibility zoom outside owned gestures remain native; no global viewport-zoom lock is added.
- Background, all inactive note text and separate item chrome own `touch-action: none`; native editor ancestors do not. Item chrome shares existing click actions. No separate note Move/Resize grips are added. Note/image resize keeps the existing lower-right corner icon; on coarse-pointer devices its invisible hit area grows outward to at least 44 x 44 screen-space pixels using the camera zoom and shared corner size/inset variables, without covering the note body or changing saved geometry/desktop handles. Selected inactive notes allow that hit area outside their border; selected images retain their rounded image corners.
- A first canvas-owned touch outside a focused group/organizer title explicitly blurs it before capturing the gesture, including first-time naming; existing normalization/saving handles the commit. A second contact cannot blur or steal an already-active native input gesture.
- Long press opens existing editable-scope item/blank/connection menus once; movement, second contact or cancellation prevents a follow-up click, drag or creation. Native active-text context menus bypass custom suppression. At most 32 in-memory ID/point records distinguish consumed gestures from native starts within an 800 ms matching window. Native control activation does not erase outgoing gesture evidence: a delayed context menu cannot close newly opened zoom/sharing UI, while real native buttons/editors and mouse/pen/keyboard actions remain usable.
- Existing InteractJS owns structural manipulation. Touch starts it only after recognized movement on eligible inactive text/chrome/handles; camera takeover stops the interaction, restores still-present provisional item/organizer geometry and aborts history before any end commit. Removed items are not resurrected, editor content is not restored, and drop/snap previews clear. Capture/timers/actions reset on cancellation/lost capture, navigation, access/account changes, blur, hidden state and pagehide; actual non-bfcache cleanup also disposes listeners.
- Pinch updates the camera model and scoped session memory immediately, but coalesces item/SVG/grid transforms to one animation frame with combined anchored zoom/translation. Wheel/pan/restoration stay immediate; restoration cancels an outgoing pinch frame. Pan/pinch/selection remain view-only, with no content revision/timestamp/history/PUT/broadcast change, schema bump, new draft storage or transport.
- 3C.1 adds responsive chrome and 44 x 44 screen-space chrome controls. Explicit Select/full manipulation, remaining precision handles, native keyboard/editor work and iOS/Android sign-off remain 3D.1-3F.1. Chromium touch regressions and LAN access are not complete mobile parity.

### Local view state + remote content

- Board navigation, camera pan/zoom, selection and URL synchronization are tab-local view changes: they do not dirty notes, touch content timestamps, enqueue saves or publish content. Navigation uses a lightweight state callback so deep links/iframe URL sync continue without full-tree snapshots.
- Navigation updates board/title URLs without an edit or save; standalone and embedded refreshes restore the readable URL board after legacy hydration. A URL request is fulfilled when its readable board is already active, not only when navigation changes boards. Clear fulfilled requests so later navigation can update both canvas and host URLs; unresolved or denied links retain their existing guards.
- History commits compare board content, not navigation or selection. Selection-only clicks and navigation-only transactions create no content write or undo entry; real structural undo/redo retains its existing board-path and selection restoration.
- Same-document peer/committed updates keep this tab's readable active board, camera and surviving selection instead of adopting the sender's view. Moved boards retain their identity with a rebuilt path; deleted/unreadable boards fall back to a surviving readable ancestor and its remembered camera.
- Applying content to the same active board does not reset the camera controller or interrupt its pan animation. Stable live models keep retained interaction handlers current; unchanged items, native editor DOM/selection/focus/composition/scroll position, note scrollbars, private-image bindings and SVG edges are not recreated. Geometry, titles, HTML outside active editing and legacy sources update in place; new/deleted/type-replaced identities alone need item creation/removal. Board/account/editability changes may reset interactions, and actual removal disposes InteractJS handlers and note observers.
- With no unsaved work or active structural gesture, an unrelated snapshot can apply while a note/title editor remains open if its modeled HTML/bold/title is unchanged. Changed editor content still waits until blur/idle; this is not rich-text merging. Gesture commit/cancel and save completion resume eligible deferred content. Undo/redo captures current imperative presentation before restoring models, preserving resize dimensions and pointer/anchor contracts.
- Fresh, scope-checked observed removal of a known edited item or its board closes editing immediately, suppresses blur mutations, removes that target/edges and returns a deleted-board editor to a surviving ancestor. Pending saves are not silently discarded: real version conflicts still expose recovery. Known identities contain only board/item IDs, refreshed on application or an acknowledgement covering the latest local revision; new unacknowledged items are not mistaken for remote deletions. Observed access denial/edit demotion also closes editors immediately rather than waiting behind them.
- Initial hydration still restores legacy board path, selection and camera, with a readable board's tab-session camera taking precedence over legacy position/zoom. Preferences are isolated by authenticated user, resolved owner, workspace, document root and board; they never authorize access or enter shared URLs. Only user pan/zoom changes update them: camera restoration, hydration, navigation and incoming snapshots do not write preferences or dirty content. Root/owner/workspace changes clear old in-page camera memory; same-document updates retain the local view. Unavailable/corrupt camera storage logs once and leaves in-page pan/zoom usable, without cloud fallback or a browser document draft/outbox. Legacy view fields remain in real content-save snapshots without a schema bump.

### Boards + items

- Root board with nested boards via **Group** items.
- Breadcrumb navigation reflects board stack. Breadcrumb links have no underline; hover/focus and drop-target glow feedback remain unchanged.
- An always-visible house button sits to the left of the breadcrumbs, above the no-access overlay, with a **Go to your Home** tooltip/accessible name. It returns to the current user's own Home, not the shared document's root; breadcrumb links retain their existing within-document navigation.
- Both Home controls reuse the same in-place navigation. Within the user's own document, Home uses live state (preserving unsaved edits and undo history). Leaving a shared scope finishes inline editing, flushes pending/in-flight saves to the original owner scope, and clears that scope's undo/redo history before hydrating the user's own notes. Save failures keep the user in the current scope and show an error.
- During the Home scope transition, new edits are blocked; once the persistence context switches, outgoing autosave/tab-sync snapshots from the previously rendered document are suppressed until the user's own Home has loaded.
- Shared-to-own Home navigation hydrates directly using the latest verified session (subject to the existing auth-cache expiry), without forcing another auth check or waiting behind background auth-refresh requests. Authenticated Home still loads fresh cloud notes; shared saves finish in their original scope before the switch.
- Canvas navigation now deep-links by board ID: the active board is mirrored to URL state (`?board=<id>`, with hash fallback support), and startup applies a requested board ID when present/readable.
- Canvas URL state now also mirrors the active page title into `?title=<board-or-group-title>` so copied links can preserve group/home-aware preview titles.
- Startup now resolves board-only links (`?board=<id>`) through the backend board-link resolver before hydration and applies the resolved owner/workspace scope internally.
- Shared board links now keep the pasted board/title URL stable while scoped hydration/no-access resolution runs, so auth transitions can continue from the same link.
- In-flight board-link resolver responses are ignored if the requested board ID changes/clears before the response returns, preventing stale scoped context from re-applying after users leave a shared-link URL.
- Embedded mode now emits/consumes `postMessage` URL-sync events (`notes-canvas-url-sync.v1`) so host pages (for example `darketomaly.com/tools/note`) can mirror and drive board deep-links.
- Embedded mode now publishes current canvas page titles to the same URL-sync channel so host pages can mirror group-aware bookmark titles.
- URL sync now mirrors board/title only; owner/workspace scope is resolved server-side from board links instead of being propagated in URL-sync payloads.
- `src/pages/index.astro` is runtime-rendered (`prerender = false`) so notes social/page metadata can resolve from URL query state instead of always emitting a static `Notes` title.
- Item types: **note, group, organizer, image**.
- Item creation:
  - Double-click canvas creates a note.
  - Context menu supports creating note/group/organizer/image.

### Editing + manipulation

- Notes support rich-text content editing and bold formatting via floating toolbar.
- Scoped access enforcement now blocks client-side mutations (create/edit/resize/drag/delete/duplicate/paste/connect, undo/redo, and rename) when the active board is not editable for the resolved access context.
- Fully unreadable scopes now render a centered no-access empty state instead of exposing stale local fallback content.
- Production notes always require authentication. Logged-out users (including shared-link visitors and expired document sessions) see **Please log in to view your cloud notes** in the existing access screen, with no canvas editing or Home escape; the same screen also distinguishes loading and cloud-load errors. Sharing controls stay hidden until readable access resolves.
- When a shared board link resolves, the no-access empty state title now targets that board by name (for example, **No access to "Company"**) instead of only generic copy.
- The authenticated no-access empty state's **Go to Home** action clears shared-link context (`board`/`title` in query/hash, direct hash board tokens, and legacy owner/workspace params) in place, hydrates the user's own cloud document, and opens its Home board (or a new empty Home when there is no cloud document).
- **Go to Home must not reload the iframe**: a reload's `ready` handshake can make the host replay the denied shared board before its URL is updated. The existing canvas instead publishes its own Home ID/title through normal URL sync after hydration; explicit later navigation back to a shared board remains allowed.
- Forced Home hydration survives an already-running auth refresh; queued refreshes preserve the force-hydrate flag. Browser regressions in `tests/no-access-home.e2e.ts` cover the actual click, host handshake, cloud persistence, and delayed auth refresh rather than only URL helpers.
- Pressing Enter on an empty note is allowed; intentional blank lines persist after blur, while untouched single-line empty markup is normalized back to empty.
- Groups and organizers support inline title renaming.
- Note input, toolbar formatting (including caret-only bold intent), and group/organizer title renames schedule saving while focused, without adding history transactions. Group title and child-board title remain one rename.
- Provisional IME text stays out of the item model and save snapshots until composition commits. Composing keys retain native browser handling without reaching global shortcuts. Permission-denied or inactive/disabled editors do not enqueue input saves.
- Blur normalizes final content and flushes pending input immediately; blurring unchanged, acknowledged content does not create another write.
- Notes/images are resizable. Resize rectangles are converted from viewport pixels to canvas units using the current zoom before applying minimum dimensions (notes: 170 x 46; images: 100 x 80). The dragged corner follows the pointer at non-100% zoom without changing the item's anchor; existing height locking, organizer reflow, undo/redo and saving remain intact.
- Items are draggable; magnetic center snapping uses absolute drag displacement with separate snap-entry/snap-release distances so slow drags can unsnap naturally, and guides are shown during alignment.
- Dragging any item onto a group card moves it into that group board.
- Board drops (group cards and ancestor breadcrumb links) animate with a shrink/fly-in for moved items.
- Group drops add a short group "punch" response on top of the shared drop animation.
- Group drops carry organizer-contained children with their organizer; only connections whose endpoints both move are preserved in the destination board.
- Dragging an item onto an ancestor breadcrumb link (including **Home**) moves it back to that board level.
- Group open/navigation now requires readable target boards, and drag-drop transfer targets are permission-gated so cross-board moves only apply into editable destinations.
- Toolbar/breadcrumb interactions block canvas hit-through (e.g., double-clicking breadcrumbs does not create notes on the canvas).
- Marquee selection supports multi-select.
- Selection actions include duplicate/delete (context menu + shortcuts).
- Keyboard copy/paste supports selected single or multi-item sets (Ctrl/Cmd+C, Ctrl/Cmd+V), and paste positions copied content near the current mouse location.
- Undo/redo (Ctrl/Cmd+Z, Ctrl+Shift+Z/Ctrl+Y) restores structural canvas actions including create/delete/duplicate, note/image resize, connection create/delete, drag moves, organizer containment reordering, and group/ancestor breadcrumb board transfers.

### Organizers

- Organizers contain note/group/image items.
- Contained items auto-layout vertically and organizer size expands as needed.
- Drag/drop supports organizer targeting and insert-position preview.
- Organizer visual style is minimal solid: note-like container, darker header with bold title, and slightly darker body for item contrast.
- Organizer insert preview line is rendered as a dedicated canvas overlay layer so it remains visible above dragged items.

### Connections

- Directed connections with arrowheads between connectable items (notes/images).
- Connection preview during draft and context-menu deletion for edges.
- SVG connection previews use `display`/`visibility`, not the HTML-only `hidden` property; connection rendering keeps the shared SVG namespace's literal type so generated lines retain their SVG DOM types.
- Connection right-click hit-testing resolves by pointer position so edge context actions work even when overlay layers sit above the SVG connection layer.
- Hovering a connection edge switches the canvas cursor to a hand (`pointer`) to make edge interactivity obvious.

### Scrollbars (custom, Figma-like)

- Vertical + horizontal custom scrollbars are overlays (not native browser scrollbars).
- Hidden when no offscreen content exists on that axis.
- Visible only when content is outside viewport bounds.
- Thumb size reflects viewport/content range; farther range => smaller thumb.
- Scrollbar track click + thumb drag pans camera on matching axis.
- During thumb drag, size/range metrics are frozen; recomputed on release.
- Scrollbar events block canvas hit-through (no accidental canvas double-click creation).
- Notes use the same custom vertical scrollbar classes/visuals as canvas (DOM overlay + custom thumb), not native browser scrollbar rendering.
- Native note editor scrollbars are hidden to guarantee cross-browser visual parity with canvas scrollbars.

### Zoom HUD

- Bottom-right zoom indicator displays current zoom percent.
- Indicator is updated from camera transforms (single source of truth: camera state).
- Clicking the zoom indicator opens a context-style menu with **Reset to 100%**.
- The existing zoom button/reset action have at least 44 x 44 touch targets on coarse-pointer devices. Canvas height follows `100dvh` with a percentage-height fallback, and the bottom toolbar respects bottom/right safe areas. The reset menu clamps to the visible viewport and repositions on window resize/rotation. Native browser-bar, keyboard/focus autozoom and device-specific visibility still require physical checks; no global browser zoom lock is introduced.

### Sharing UX (invite surface)

- A top-right share header renders effective direct/inherited collaborators for readable scopes, while the circular **+ invite** button is shown only when the current user can manage sharing for that board scope. This is an access roster, not online presence.
- A matching paperclip **Copy board link** button sits immediately left of Invite. It copies the current canvas URL (the Notes frame URL when embedded), including the active board/title, and uses the existing success pill: **Board {title} URL copied to clipboard**. Readable viewers can copy without sharing-management permission; unavailable access cannot copy. Clipboard denial/unavailability logs and shows an explicit error in the same pill, without claiming success. Late results after navigation/account/access changes or a newer copy request cannot replace the current scope's feedback. The shared toolbar retains canvas hit-through isolation; copying creates no content/save/history change.
- The companion site's two Notes routes explicitly delegate `clipboard-write 'src'` through `ToolEmbed`; rebuild/deploy the site alongside Notes for cross-origin copying. Clipboard read is not granted and other embeds remain unchanged. Actual host tests check native browser policy separately from their write mock.
- Clicking the invite button opens an anchored popover that prompts **GitHub usernames** only, with **Invite** and **Cancel** actions.
- Selecting an autocomplete suggestion now inserts a removable username chip inside the invite input field; chip remove buttons support quick de-selection.
- Typed usernames are normalized/filtered client-side (trimmed, optional `@` prefix handling, invalid-token rejection, case-insensitive dedupe) and emitted on submit for future API integration.
- While typing a username token in the invite input, the client now queries backend-proxied GitHub suggestions and displays autocomplete candidates in the popover.
- On local-development origins (loopback and any `192.168.x.x` IPv4 host), invite autocomplete uses deterministic local mock GitHub-style suggestions so local builds stay testable without authenticated cloud sessions.
- On local-development origins, share-grant add/list/remove calls use a local mock store with actual board ancestry, case-insensitive principal identity, strongest effective roles and individual-source revocation. Unsupported explicit owner contexts are rejected rather than exposing the own-document mock as another owner's data.
- Pressing **Tab** while suggestions are visible accepts the latest suggestion (top candidate) into the invite chip list.
- Pressing **Arrow Up/Down** while suggestions are visible now cycles the highlighted suggestion, and **Enter** accepts the highlighted suggestion into the invite chip list.
- Successful invite submits now call share-grant APIs (`POST /v1/notes/share/grants`) with `editor` role, forwarding internally resolved owner scope when available, and then rehydrate collaborator avatars from backend grant state for the active board scope.
- Share header collaborators load through `GET /v1/notes/share/grants?view=effective-v1`, requiring `notes-effective-collaborators.v1` and matching board/workspace/owner scope. Principals deduplicate by user ID, not login; their strongest role and all granting sources remain distinct. Null legacy logins use a truthful `GitHub user <id>` label and, when no avatar exists, a generic placeholder rather than a fabricated GitHub identity.
- Effective collaborator results, including empty lists, are cached only in memory for up to 100 scoped boards. Fresh revisits within 30 seconds render without fetching; stale revisits render cached avatars first and revalidate in the background. Requests deduplicate per board without blocking unrelated boards; cold/empty destinations clear the previous board's avatars immediately. Five desktop toolbar avatars load eagerly with asynchronous decoding; the remaining count is an actionable overflow button. Compact layouts use a truthful People count instead, opening the full current access roster without another API request. Every principal can open the same effective-role/source profile; these are access members, not presence.
- Cache keys include authenticated user, resolved owner/self context, workspace and board. Logout, denied access, owner/workspace/account transitions and non-bfcache page cleanup clear entries and abort outgoing list requests; eviction and grant invalidation also cancel superseded reads. Late successes/errors cannot replace another scope's avatars or show its error toast. Failed reads do not become successful cache hits and remain retryable on refresh/revisit.
- Invite/revoke invalidates the actual granting board and its descendants. An affected active descendant refreshes quietly even if the initiating board was left; unrelated warm entries remain intact. Missing relationships clear only the matching authenticated owner/workspace namespace, without querying hidden boards. Late outcomes cannot show another scope's feedback, and leaving a scope clears its busy pill. Cached profiles never grant edit/share permissions.
- Group moves, deletions and renames invalidate affected old/new descendants. Metadata is checked on structural/snapshot changes, coalesced input snapshot capture and save completion, never by scanning the tree per keystroke or navigation. Affected local hierarchy reads wait for a covering save acknowledgement so the old committed board index cannot refill the cache; an older acknowledgement cannot release a newer hierarchy change.
- Backend grant listing now validates existence/ancestry and read access through the transactionally maintained board index in one SQL snapshot, without loading/projecting note bodies. The existing board-index migration/backfill and trigger are prerequisites; no new schema/index migration is needed. Grant mutations and document/realtime authorization retain their existing paths.
- Backend document saves compare authoritative board IDs, normalized titles, ancestry and depth, never browser change-kind hints. Content/geometry-only edits change zero index rows; rename, subtree move, deletion and creation touch only required metadata rows in the same transaction. Unchanged index timestamps stay unchanged; board-link freshness/order still uses the current document timestamp without reading its body. Reapply the updated existing board-index SQL through the authorized deployment process before backend deployment; it repairs metadata without rewriting/resetting documents, but can briefly block saves while locking them. Snapshot saving and its full-document hierarchy traversal remain until live phase 4.
- The backend keeps its default direct-only envelope for legacy clients. Notes explicitly consumes the opt-in effective contract; deploy backend 2D.1 before this frontend. Non-owners have null management IDs, and unreadable ancestors have null scopes with no hidden names/links. The API-verified backend fixture is copied into `tests/fixtures/notes-effective-collaborators.v1.json` for independent frontend contract checks.
- Automatic collaborator list refresh now waits until initial persistence hydration completes, then performs a forced post-hydration refresh for the active board scope; transient scope bootstrap errors (`invalid_board_id`/`document_not_initialized`) are suppressed from status-pill error toasts.
- Hovering or keyboard-focusing a collaborator avatar now shows a canvas-styled tooltip with that collaborator’s GitHub username.
- Clicking an avatar shows the effective role and each direct/inherited source. Removal requires live owner permission plus an actionable source and targets that source's real grant ID. Inherited actions explicitly name the readable granting board and warn that its subboards are affected; redacted sources show generic inherited access with no actions or links.
- Successful removal awaits a fresh effective read and reports when other access remains, rather than optimistically deleting the whole collaborator. If DELETE succeeds but that read fails, feedback explicitly says the grant was removed but remaining access could not be checked; the already-completed DELETE is not offered for retry.
- Remove-access callbacks may complete synchronously or asynchronously. Genuine failures log, keep the current profile open and re-enable its action. Outside click/navigation/auth can close even during a request; generation guards prevent late success/failure from closing, reopening or changing a newly opened profile.
- The share header and invite popover are offset slightly left to avoid overlapping the dynamic right-edge canvas scrollbar.
- Invite submit outcomes now reuse the top-right status pill: successful submits show a green-check success message, while failed submits show a red-cross failure message.
- Share toolbar/popover interactions block canvas hit-through and close on outside click/Escape to match existing canvas overlay behavior.
- Stage-3 share-grant client wiring is now active for owner-managed board scopes (add/list/revoke) using internally resolved board-owner context (not URL owner query hints); no pending invitation acceptance UX is used.

### Persistence source HUD

- Top-right source status pill reports **Loaded cloud notes**, or **Loaded development notes** on local-development origins. No production local-notes mode exists.
- The same status pill surface is shared with invite and copy-link outcomes, rather than duplicating toast/message UI.

### Responsive canvas chrome + host (3C.1)

- Home/breadcrumbs and sharing stay on one row whenever their actual contents fit with the normal gap, regardless of viewport width/height. Sharing wraps only when the measured content would collide; long breadcrumb paths remain horizontally scrollable. On phone/tablet/desktop, the final title's visible right gutter matches the visible Home SVG's left gutter, accounting for the button's internal space, path stroke and font/ellipsis bearings rather than just equal CSS padding. Font completion, navigation and resize refresh that balance; touch targets, left placement and native scrolling are unchanged. Ancestors retain navigation/transfer handlers and full title/accessible names. Compact layouts use the full-roster People button; wider desktop layouts retain five visible avatars and overflow.
- Coarse-pointer or compact layouts expose functional Add, Undo, Redo and selected-item Actions at the bottom-left. Their position stays fixed when Saving/Saved appears; wide-layout save feedback remains beside bottom-right Zoom, while compact feedback stacks above the action/zoom row. Add opens existing creation actions at the visible canvas center, including trusted native file selection; Actions opens the existing selected-item menu. History availability and live scope gate buttons. New explicit Select/Move/Connect alternatives remain 3E.1, not decorative placeholders.
- Chrome buttons, breadcrumb links, invite suggestions/chip removal, profile actions, recovery/upload actions and Bold have at least 44 x 44 screen-space targets in touch/compact layouts. Formatting taps preserve native selection/focus; their touch entrance animation does not shrink hit targets. Item geometry and existing resize handles are unchanged.
- Menus, invitation/roster/profile popovers and formatting/zoom controls use measured safe-area/visible-viewport bounds and native overflow scrolling. Chrome retains clearance from both custom scrollbar tracks. Bottom feedback stacks in a bounded scrollable strip above actions/zoom on compact screens; desktop Saved remains beside zoom. Native controls are never canvas gesture surfaces. Orientation/reflow changes do not mutate notes, navigate, clear selection, reset camera, change scope or write preferences.
- Notes and the companion site's two Notes routes opt into `viewport-fit=cover`, without disabling browser/accessibility zoom. The site's Notes-only flex layout gives `ToolEmbed` the space remaining after its actual, possibly wrapped, touch-sized header; no fixed 68-pixel subtraction or iframe reload is used for Notes. Other tools, URL/title messages, authentication and Notes-only `clipboard-write 'src'` delegation remain unchanged. Deploy/rebuild both repositories for the host behavior.
- These are local Chromium/actual-built-host checks, not physical Safari/Android keyboard or authenticated production sign-off. Native keyboard reveal/IME/autocorrect and full touch structural parity remain 3D.1/3E.1; 3F.1 still requires devices.

### Cleanup and fresh-start policy

- The operator verified their cloud-note TXT download; the temporary control, controller, stylesheet and browser tests are retired. The stale standalone local-saving handoff is removed; `Live sync plan.md` owns the roadmap and this file owns active behavior.
- 2E.3 legacy conversion is superseded. Future live sync starts with explicitly approved fresh owner/workspace content, without bulk HTML/data-URL imports, dual writers or permanent old-format adapters. Cleanup itself does not reset data or authorize deleting shared tables, grants or bucket objects.
- Current snapshot saving, authentication/access, tab sync, schema parsing and local-development image support are still used. Remove a current subsystem only when its replacement and stale-client rejection are verified. Backend schema bootstrap SQL is an active dependency, not a disposable converter.
- Phase 2 is locally verified through 2F.3; `Live sync plan.md` owns comparable browser/database measurements and the exact live replacement/retirement map. No runtime/dependency/schema change or deployment is made by that verification. Dependency advisories and actual provider/coordinated object-restore evidence remain rollout gates. Schema-2 downgrade rejection is not the future transactional `409 collaboration_required` fence; fresh activation and live phase 4 remain unimplemented.
- Phase 3 **3A.1 audit/planning, 3B.1 touch activation/camera and 3C.1 responsive chrome/actual host are complete locally**; `Live sync plan.md` owns the parity/ownership matrix, browser policy, historical/current measurements and physical-device gaps. **3D.1-3F.1 are not started**: full native keyboard/manipulation support and device sign-off are not newly shipped. Implement one approved prompt at a time; live phase 4 remains unstarted.
- 3B.1 fixes the audit's restrictive native-editor ancestry and premature context-menu suppression, and adds explicit provisional geometry restoration before InteractJS history cancellation. Preserve these ownership/cancellation boundaries in later editing and structural work.
- The user verified most mobile/PC interaction cases, confirmed title tap-away/inactive-text canvas pinch, and rejected the unrequested note grips, which are removed. They confirmed zoom visibility, note/image resize and image/group/organizer moving without regressions, then confirmed note moving after the native-default correction except when a scrollbar was present. The follow-up removes that inactive overflowing-body scroll exception: text drags until focused, then swipes scroll natively; blur restores dragging and preserves scroll position. This last ownership change awaits physical retest. Authentication/deployed shared access remains unverified and unchanged; exact device/browser and standalone/iframe coverage were not supplied.
- The minimum outer layout is 320 x 480 (480 x 320 landscape). The historical fixed host left 288 x 396 / 448 x 236 for Notes; responsive sizing now measures the actual header remainder. Both outer and real-frame layouts are checked with 44 x 44 chrome targets. Explicit Select marquee and full precision-handle/touch parity remain future acceptance contracts, not current capability claims.
- Backend cleanup removes only unreferenced historical rollback scripts and the HTTP scratch file. Current schema resources and save-identity/asset rollback regression fixtures remain; the backend README identifies their consumers. No SQL operation is required on existing deployments.
- Unused organizer reorder wrappers, the unused selection wrapper and menu-height constant are removed; active insertion/reorder and selection controllers remain. TypeScript rejects unused locals/parameters, and current snapshots use the single `CanvasDocument` type rather than a misleading version-1 alias.
- 2E.4 uses existing MIT-licensed SkiaSharp 4.159.0 for the retained Word generator and removes ImageSharp, rather than bypassing vendor licensing. On the user's confirmation, the unused WT implementation, endpoints, sprite and test cases are retired. The public `/tools/word-generator` page, glyph detection/spacing, transparent PNG output and Discord dimensions are unchanged. No new package, Railway variable, database/bucket operation or Notes data migration is introduced.

### Saving feedback + recovery

- A compact save indicator sits immediately left of the bottom-right zoom display on desktop, or in the bounded feedback strip above compact actions/zoom. It shows **Unsaved changes**, animated **Saving... | Do not close**, **Retrying...**, **Offline - unsaved**, **Save failed** or **Save conflict**; reduced motion disables the spinner. The label is a polite live region, and toolbar interactions block canvas hit-through while preserving editor focus for recovery actions.
- **Saved** requires a current-scope persistence acknowledgement covering the latest local revision. Older acknowledgements cannot clear newer dirty work; failed/conflicting/discarded work never claims success. Localhost development acknowledgements explicitly say **Saved locally**. Initial hydration is idle/hidden, and an applied peer snapshot clears previous Saved feedback rather than treating peer delivery as durability.
- Failed/offline feedback remains visible with an explicit authorized JSON **Download** recovery action. **Retry** verifies the same authenticated document scope through an isolated committed read before draining the existing save queue; it does not apply that read over pending edits or blindly adopt its version. Offline disables Retry, and genuine conflicts offer recovery rather than overwrite. Unchanged failed/offline editor blur does not implicitly retry.
- Save status/actions are hidden during hydration and in logged-out, denied or read-only scopes. Shared-to-own Home displays the outgoing save until acknowledgement, then resets its feedback before own-Home hydration; failures keep the original scope and pending work visible.
- Dirty pages request the browser's native unload warning where permitted. Cancelling it leaves editing, auth refresh and URL sync alive: cleanup runs only on actual non-bfcache `pagehide`, not `beforeunload`. Warning and recovery download do not guarantee that unacknowledged changes survive refresh, close or crash; no persistent browser draft/outbox is added.

### Realtime collaboration foundation (pre-UX transport)

- The client now has typed parsers for realtime session negotiation and presence event envelopes (`notes-realtime.v1`), aligned to backend response/event wire contracts.
- The client now includes a dedicated realtime session negotiation client (`/v1/notes/realtime/session`) that can request owner/scoped collaboration session metadata for future transport wiring.
- No live websocket/broadcast transport or remote cursor/caret rendering is enabled yet.
- The isolated collaboration proof covers editor convergence, relative carets/local undo, supported HTML/blank lines, browser composition, read-only rejection, commit-before-broadcast, save acknowledgements and crash/reconnect. It does not enable these features in the application or prove production ACL/migration/multi-instance behavior.

### Private images and group backgrounds

- 2E.2 uses finalized stable `assetId` / `backgroundAssetId` references for new cloud content when the **build-time** Notes variable `PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=true`. It defaults off, retaining legacy creation behind the readiness gate; local-development origins always use the isolated data-URL experience and never call the real asset API. Existing private references render even when new private uploads are disabled.
- A single upload job retains the selected File, UUID, exact SHA-256/size and current phase only in memory. Preparing/reserving/uploading/finalizing/retrying feedback is indeterminate phase progress, not a byte percentage. Transient attempts use bounded retries and retained server cooldowns; genuine failures persist with appropriate Retry/Cancel. Authentication, permission, type/size and expiry failures do not fall back to embedded bytes or blindly retry.
- No item/reference changes until finalization succeeds. Group replacement keeps its old background until then; an intentional successful replacement may remove that old source, and undo restores it. Board/account/logout/access/Home/target-deletion changes cancel stale jobs so late results cannot attach elsewhere. Creation, clipboard duplication, native transfers, resize and undo/redo preserve references without reuploading on document saves.
- Rendering reads only through the authenticated asset endpoint with the current readable board, deduplicates IDs within that board, and bounds each object to 10 MiB plus four concurrent reads. Temporary Blob URLs/File previews are never model fields or persisted URLs; a covering local save acknowledgement replaces the preview with an authorized committed read. Navigation/access/scope cleanup aborts reads and revokes URLs. Failed reads show explicit Retry and never display a retained legacy original as an authorization fallback.
- Finalization is not a document-save acknowledgement: reads require a committed reference. A tab receiving a new unsaved reference through existing BroadcastChannel delivery can see unavailable feedback until the sender saves, then use Retry/revisit. No new cross-user live transport or browser draft/outbox is added. Recovery JSON preserves references, not an independent copy of private image bytes.
- 2E.1 implements disabled-by-default, authenticated private Railway S3 storage with stable `notes-assets.v1` UUID identities, exact size/SHA-256/type binding, safe upload/finalize replay and explicit configuration/provider/integrity failures. The operator reports the Railway bucket provisioned, asset migration applied and basic production testing successful; credentials, enabled setting and provider/Linux behavior are not independently verified by the isolated automated suites. No production filesystem/data-URL fallback exists.
- Upload/finalize requires the reserving actor and current original-board edit access, rechecked after object I/O so mid-request revocation/demotion cannot acknowledge an uploaded/finalized state; authorized same-identity retry remains possible after edit access is restored. Owners may stage first-Home content before a document exists. Finalized byte reads require an actual current committed reference and current read permission in the requested board, rechecked after object fetch so held reads cannot outlive an observed move/removal/revocation.
- New/moved/copied image `assetId` and group `backgroundAssetId` references require finalized same-owner/workspace assets and an editable destination. Shared actors need an authorized currently unreferenced staged asset or a currently readable source; guessing a private ID is not sufficient. An original uploader's old board permission cannot bypass an asset's current unreadable references after a private move. Unchanged unreadable references outside the edited scope are preserved without granting access.
- Default bounds are 10 MiB/object, 8192/dimension, 16,777,216 total frame pixels and 64 frames, with encoded GIF extents checked before allocation because decoder metadata clips frame bounds. HTTP delivery remains inside nonqueued per-process/per-actor leases and the deadline. Retained reservations count toward a 1 GiB owner/workspace quota; pending uploads expire after 24 hours without deleting retained bytes.
- Objects/metadata are never automatically pruned: retained database backups need corresponding external bytes. The reported daily PostgreSQL backups with six-day snapshot retention do not include bucket objects; expiring backup snapshots is distinct from deleting application images. Railway has no automatic bucket backups: independently managed object copies and coordinated restore verification, plus recorded real-provider/deployed-Linux verification, remain production rollout gates. Do not apply bucket expiration rules to `notes/v1/` objects.
- Canonical schema 2 adds optional stable references; the explicit 1-to-2 migration preserves all legacy originals, IDs, dimensions, hierarchy and view/metadata fields without uploading anything. Invalid references reject the whole document rather than silently dropping images. Backend scoped saves carry the schema upgrade to the owner document; older schema-1/missing-version writes cannot overwrite a schema-2 document. Deploy that backend safeguard first. Rollback means disabling new uploads in a schema-2-capable build, not deploying an old reader or rewriting documents to version 1.
- 2E.3 legacy migration is superseded by the user's deliberate fresh-start decision. Existing legacy images/backgrounds stay readable until explicitly removed by the user; the verified temporary TXT export is now retired. No bulk production migration, data cleanup, new SQL migration, bucket provisioning or deployment is performed by this source cleanup.

### Persistence

- Canvas local state is autosaved through the state boundary with a 450 ms debounce and a 2-second maximum pending-batch wait. With a responsive API and no outstanding save, continuous input starts saving within two seconds; this is a scheduling bound, not an acknowledgement deadline.
- Input marks revision/metadata immediately but captures only the newest document when the batch drains, avoiding a full-tree clone per keystroke. That same captured snapshot is published to healthy BroadcastChannel and saved; newer in-flight edits stay pending. Failed captures remain pending, and failed captured saves retain their immutable document identity for safe reconciliation.
- Snapshot normalization copies once instead of pre-cloning recursively; history compares already-normalized root snapshots directly, document-apply reuses its isolated normalized event snapshot, and cloud PUT construction no longer stringifies/parses an inner document before serializing the final immutable body. Whole-tree normalization/history comparison, permissions/hierarchy traversal and whole-document upload remain; these are not per-note writes.
- View-only actions never reach autosave/tab-sync publication in any role. Content mutations still require edit access, so scoped viewers cannot write through state churn.
- Access starts denied while the session is checked. Production hydration and saves require a verified authenticated session; logged-out users never load or save guest-local notes.
- On loopback origins (`localhost`, `127.0.0.1`, `::1`) and every valid `192.168.x.x` IPv4 host, the client simulates an authenticated development account and uses a separate development document store plus existing share mocks, with no real auth/document/asset API requests. This applies automatically in dev and built previews, with no per-IP configuration. Other private ranges and all public hostnames still require cloud authentication; DNS resolution and URL parameters cannot enable development. This is the only browser-backed document adapter.
- Cloud document requests now honor active scoped context (`ownerUserId`, `workspaceId`, `boardId/scopeRootBoardId`), including server-resolved board-link context for board-only URLs.
- When a resolved shared-link owner scope matches the authenticated user, hydration drops owner-scoped board projection and loads the full owner document before deep-link navigation, preserving Home-level breadcrumbs for owners.
- Shared-link board/title URLs remain intact while logged out and resolve normally after login.
- Legacy guest documents, account mirrors, and the old unscoped local bucket are ignored, never imported or used as cloud fallbacks.
- Authenticated mode now treats cloud as strict source-of-truth; if cloud workspace is empty, the canvas starts empty rather than auto-bootstrapping from local cache.
- Runtime auth/session changes (for example login/logout in another tab while notes stays open, including embedded iframe usage) now trigger periodic + focus/visibility auth-context checks; canvas re-hydration runs only when auth context actually changes, so camera pan/scroll state is not repeatedly reset.
- Cloud load/session failures fail closed with explicit error messaging. Save failures reject and show an error rather than reporting local success; pending edits remain in memory for retry within the same auth scope.
- Auth/document reads and document PUTs up to 1 MiB have a 15-second deadline covering upload, response headers and JSON body. Larger PUTs receive an additional upload allowance at 256 KiB/s beyond the first MiB, capped at 120 seconds total; actual UTF-8 bytes are measured once and the deadline stays with the immutable save attempt. This prevents slow whole-document uploads, including retained legacy data URLs, from being cancelled before the backend can read them; it does not introduce granular saving. Timeout/network failures and HTTP 408/429/500/502/503/504 retry automatically, with eight total attempts per cycle, full-jitter exponential delay starting at 1 second and capped at 30 seconds, and longer Retry-After honored. Exhaustion preserves pending work and the last cooldown; online/same-account auth recovery can resume it without another edit. Authentication, validation, malformed success payloads and genuine conflicts are not blindly retried.
- Logout/account transitions clear queued autosaves, undo/redo, deferred conflict snapshots, and rendered private content; stale-session loads/conflict retries cannot revive or save the previous account's notes.
- Scope changes abort in-flight requests and backoff. A transient auth-probe failure expires trust without forgetting the last observed identity; recovery of the same account reauthorizes through an isolated document read instead of rehydrating over pending edits. With no pending work, failed initial/cloud loads recover through normal hydration, not an empty access-only state. Denials still fail closed, and expired sessions are never a fallback.
- Cloud `403 forbidden` hydration now fails closed as an explicit no-access state (no fallback to local guest/cache snapshots).
- Cloud save retries retain identical request bytes, size-derived deadline, UUID `saveId` and `baseVersion` until acknowledged or definitively rejected. The backend atomically stores one latest actor/payload-bound save identity per owner/workspace document; an identical replay at `baseVersion + 1` returns the existing acknowledgement without another write. A subsequent remote write is a genuine conflict, not permission to replay the old snapshot.
- Cloud `409 version_conflict` explicitly fails and retains unresolved local work. Client timestamps never select a cloud winner or authorize snapshot replay; a server conflict snapshot cannot silently replace pending edits. This is safe legacy snapshot persistence, not cross-user live editing or automatic merge.
- Unacknowledged work exists only in the open page; refresh/close can still lose it. Input-triggered saving and acknowledgement-based feedback reduce ambiguity, but unload warnings and explicit recovery downloads are not automatic refresh/crash recovery.
- Invalid persisted payloads fail closed (ignored load) while parseable-but-messy payloads are normalized through migration/normalization helpers before apply.
- Same-origin tabs use BroadcastChannel for immediate snapshot delivery. If it is unavailable or sending fails, other tabs reload committed changes after a successful save through authenticated persistence; this fallback is not immediate unsaved-edit transport.
- Tab-sync envelopes are scoped by workspace, authenticated user, and owner/self context; deferred snapshots are rechecked against that scope before apply.
- A subtle bottom-left tab-sync indicator stays hidden for healthy BroadcastChannel. It shows "Tab sync after saving" for the fallback and "Tab sync unavailable" when transport/reload fails, without replacing cloud/source/invite feedback. It is hidden on loading/login/no-access screens, blocks canvas hit-through, and does not fade while degraded. Cloud saving remains independent; errors log once per degraded episode rather than per edit.

### Persistence contract

- Canonical document snapshots now include collaboration-ready metadata (`ownerId`, `workspaceId`, `updatedAt`) and an optional ACL shared-with list shape for future auth + sharing integration.
- This metadata is normalized at the document boundary and has no current UI/auth behavior change yet.
- Document parsing now routes through explicit migration hooks before normalization, so future schema upgrades can add version-step migrations without touching UI modules.
- The async persistence contract remains `loadDocument`/`saveDocument`, with optional caller AbortSignals, save progress options and `cancelPending()`. Requesting/retrying progress is not an acknowledgement. Only the local-development adapter serializes documents into browser storage, using the same `parseCanvasDocument(...)` boundary as cloud documents.
- Cloud persistence uses `GET/PUT https://api.darketomaly.com/v1/notes/document` with optimistic base-version writes and `GET https://api.darketomaly.com/v1/auth/session` for credentialed auth-state routing.
- PUT success must acknowledge the attempted `baseVersion + 1` and match an echoed `saveId` when present. Ordinary acknowledgements from legacy backends remain compatible, but lost-response reconciliation requires deploying the backend/save-identity migration before Notes. The nullable receipt columns do not change canonical schema; optional private asset references independently advance it to version 2.
- Auth-aware persistence has no local-document/cache dependencies. Auth checks and document `401` responses revoke read/edit access; `403` responses retain the authenticated no-access UX.
- Empty-cloud responses hydrate a fresh empty Home, never previously rendered content or a browser cache.
- Cloud conflict server snapshots use the same candidate-aware remote apply path: changed editor content, unsaved work, gestures and unreadable access defer application, not observed target removal or access changes. A conflict failure does not advance the writer's known version or publish a successful-save invalidation.
- Canvas startup now attempts document hydration via the auth-aware persistence adapter and applies loaded documents through `canvasState.applyDocumentSnapshot(...)`.
- Initial hydration restores legacy board path, selection, metadata and camera through the state boundary. Same-document remote application preserves this tab's readable view and still accepts authoritative content/metadata without rebroadcast.
- Autosave accepts canonical `onDidChange` snapshots and lightweight `markDocumentMutation()` input markers with a scope-checked capture callback. Both use the same bounded queue; document-apply remains excluded.
- Navigation uses separate `onDidNavigate` notifications with no content snapshot, revision or timestamp change. History transaction equality ignores view fields, but actual content entries preserve their legacy navigation/selection snapshots for undo/redo.
- Autosave race handling keeps only the newest pending change and compares revision first, then `metadata.updatedAt`, so stale queued/in-flight writes do not win over newer snapshots.
- Autosave exposes current local and acknowledged revisions separately; only current-scope persistence success advances acknowledgement. Scope reset clears both markers, errors and Saved feedback, and stale completion/progress cannot restore them. Connectivity updates immediately on online/offline events, including without another edit.
- Successful BroadcastChannel publication never resolves or writes localStorage, including after cloud saves. Constructor/send/storage-getter failures cannot escape into the save queue.
- Without a working broadcaster, a current-scope persistence success writes one version-2 `document-saved` notice (at most 2,048 UTF-8 bytes) to `notes.canvas.tab-sync-event`. Notices contain identity/scope only, never document text/images; the bound is on the notice, not the legacy document. Failed saves and outgoing-scope completions publish no invalidation. The storage key is bounded to one notice, not a document cache or persistent draft/outbox; old version-1 full-document storage events are ignored.
- The receiver captures its own internally resolved request scope, verifies the session, and reads only authorized committed data using an isolated auth-aware adapter. Notices never choose the request's owner/board or authorize access. Loading alone cannot change the writer's version; only actual permitted snapshot application adopts that read's authoritative version, in the same scope with no pending attempt and no version downgrade. Access denials still fail closed.
- Fallback reloads have at most one in-flight request plus one newest pending notice. Scope changes discard old deferred work; local mutations during a read force a fresh idle read. An otherwise idle active editor permits one authorized read so deletion/access loss can be observed; changed editor content then retains that parsed candidate until safe application, without repeated re-fetches or adopting its version early.
- Tab sync applies only fresher remote snapshots (ordered by `updatedAt`, then deterministic tie-breakers), ignores self-originated events, and de-duplicates repeated deliveries.
- Deterministic tie-break for same-timestamp snapshots uses sync envelope identity (`tabId`, then per-tab `sequence`/`eventId`) so ordering is stable across tabs.
- Changed note/title editor content, current-scope unsaved work, active structural gestures, hydration and Home transition defer remote application; unchanged active editor content does not block unrelated updates. Idle/blur/save-completion/hydration/gesture completion resumes eligible work; snapshots older than hydrated content are rejected and freshness tracking resets across document scopes. Scope-verified target removal and authoritative access loss are handled before editor deferral.
- Remote-applied snapshots flow through `applyDocumentSnapshot(...)`; `document-apply` changes are excluded from autosave/rebroadcast to prevent sync ping-pong loops.
- Sharing/invitation now uses a dedicated typed contract parser surface (`src/scripts/canvas/sharing/contracts.ts`) aligned with backend payload shapes and active invitation/access enforcement wiring.
- Sharing contracts now also include a typed board-link resolver response envelope (`workspaceId`, `ownerUserId`, `boardId`, `boardTitle`) so board-only public links can be resolved without exposing owner context in copied URLs.
- Backend now exposes a board-link resolver endpoint (`GET /v1/notes/share/resolve-board-link?boardId=<id>`) backed by a board index table, and frontend startup/navigation consumes it for board-driven scoped hydration without URL owner/workspace context.
- Cloud document envelopes parse optional effective-access/scope payloads and propagate a normalized access state into the client permission controller during hydration.
- Auth-aware cloud hydration now treats `403 forbidden` as authoritative denied access and emits a cloud-source denied access state (`canRead/canEdit = false`) for no-access UX handling.
- Realtime protocol envelopes are validated fail-closed at the contract boundary; malformed session/event payloads are rejected before reaching canvas interaction layers.
- `CANVAS_DOCUMENT_VERSION` in `src/scripts/canvas/document.ts` is a **schema** version, not an edit/version-history counter.
- Bump `CANVAS_DOCUMENT_VERSION` **only** when the persisted document shape changes (field add/remove/rename/move, payload restructure, semantics requiring data rewrite).
- When bumping, add a migration step in `CANVAS_DOCUMENT_MIGRATIONS` from previous version to the new version and add/update migration tests.
- Do **not** bump document version for UI-only or behavior-only patches when persisted shape is unchanged.

## Required maintenance rule for agents

**On every feature addition, update, or behavior change, update this file in the same change set.**

At minimum, update:
1. `Current feature mechanics` if behavior changed.
2. `Current architecture map` if file/module ownership changed.
3. Any new invariant/contract needed to avoid regressions.

Do not leave `AGENTS.md` stale.

## Development

- Open the dev or preview server at `localhost`, `127.0.0.1`, `[::1]`, or any valid `192.168.x.x` address to edit notes as a simulated signed-in account without deploying or logging in. Expose the server with `npm.cmd run dev -- --host 0.0.0.0` or `npm.cmd run bph` (build, then preview with `--host 0.0.0.0`) and open `http://<PC-192.168-IPv4>:4321` on a phone on the same network. No environment setting or allowlist update is needed when the PC changes to another address in this subnet; only the phone's URL changes. Other private ranges and public hostnames remain authenticated.
- Development notes survive reloads in their own browser/origin bucket and never sync to a real account or another device; the phone does not load the PC's localhost notes. HTTP LAN testing does not grant secure-context clipboard access or prove authenticated iframe/mobile parity; trusted HTTPS and real-device evidence remain phase-3 gates.
- The user confirmed mobile access via `npm run bph`. 3A.1's unchanged-camera results are historical; 3B.1 implements touch pan/pinch and 3C.1 resolves narrow/deep chrome overlap, bounded short-frame panels and 44-pixel chrome controls. Existing 100-board/1,000-item and 200-item fixtures still require retained DOM and zero view-only writes; remaining precision-handle targets/full parity belong to 3E.1. `Live sync plan.md` records exact conditions, startup variance and trusted LAN HTTPS versus authenticated cross-origin testing; real iOS/Android editing, clipboard/file picker and iframe evidence is still required.
- `development-origin.test.ts` covers the full `192.168.0.0/16` range, loopback compatibility and malformed/public/other-private host rejection. `tests\development-origin.e2e.ts` verifies two unconfigured `192.168` hosts and loopback editing, local Saved/reload, sharing/autocomplete and legacy image isolation with zero cloud API calls, plus public/other-private-host denial. Browser routes isolate these tests from real accounts and network hosts.
- `npm run test` runs unit tests. `npm run test:e2e` builds in Vite test mode (`.env.test` enables private creation only for mocked browser tests) and runs isolated Playwright regressions against a local server, without real accounts/database. Normal production builds remain flag-gated. Windows uses installed Edge; other platforms require `npx playwright install chromium`. Use `npm.cmd run test:e2e -- --workers=1` for deterministic performance fixtures.
- `npm.cmd exec --yes --package typescript@5.9.3 -- tsc --noEmit --project tsconfig.json --pretty false` runs the standalone semantic TypeScript check without changing dependency manifests; it must remain free of diagnostics, not bypassed with suppressions or unsafe casts.
- `touch-gestures.test.ts` / `touch-structural.test.ts` cover exact recognition boundaries, identity/scope/contact changes, native-default ownership/isolation, anchored limits/snap, native one-finger versus opted-in pinch ownership, frame coalescing/restoration and geometry cancellation without restoring text or deleted items. `tests\touch-camera.e2e.ts` has 29 native Chromium cases, including sustained note/image/group/organizer drags with native touch-default assertions and rendered frames between movements, first-name/rename tap-away, direct note-text drag/existing-corner resize at 25/50/100/200/400%, and overflowing-note resize/inactive drag/focused native scroll/blur-to-drag with retained scroll position, unchanged camera and acknowledged geometry. Scrolling alone adds no save. Phone/tablet portrait/landscape zoom bounds/rotation/reset remain covered. Delayed context-menu delivery remains a deterministic browser regression, not a required manual fault injection. After a test-mode build, run `npm.cmd exec -- playwright test touch-camera.e2e.ts --repeat-each=3 --workers=1`; advance frames explicitly in controlled-clock tests rather than weakening timers.
- `tests\touch-performance.e2e.ts` uses unpaused time and browser-only probes on the unchanged 3A.1 phone/tablet/DPR/delay fixtures. Set `NOTES_TEST_HOST_ORIGIN` to the owned built host, then run `npm.cmd exec -- playwright test touch-performance.e2e.ts framework-host.e2e.ts --repeat-each=3 --workers=1`. Preserve sanitized `test-results` attachments before another runner replaces them. Require per-run selection/applied-camera rAF p95 <= 50 ms, retained item DOM and zero view writes; compare three-run startup medians against the historical gates and report maxima. 3B.1's tablet/large/standalone startup-task median initially missed 224.4 ms by 1.6 ms; a bounded recheck measured 185 ms, with a 403 ms outlier retained. These are local comparative results, not native-device latency guarantees.
- After the grip-removal/zoom corrections, all standalone frame gates passed; phone/workspace startup initially exceeded its unchanged median limit and passed one bounded three-run recheck, with both sets and large outliers retained. That comparison precedes the native-default and focused-scroll ownership fixes and was not rerun for them; the original actual-host comparison also remains historical. `Live sync plan.md` records the measurements and physical checks. Rebuild with `npm.cmd run bph` and retest an overflowing note: inactive text moves the card, double tap focuses it for native scrolling, then blur restores dragging without resetting its scroll position. The user has confirmed zoom visibility and the usual resize corner. No separate grips or manually injected delayed events are needed.
- Phase-2 baseline scenarios live in `tests\save-baseline.e2e.ts` and `tests\performance-baseline.e2e.ts`, with synthetic documents, API faults and browser-only probes split across `tests\fixtures\baseline-*.ts`. After building, run `npm.cmd exec -- playwright test save-baseline.e2e.ts performance-baseline.e2e.ts --workers=1`; use `--repeat-each=3` on the performance selector for the 2F.3 comparison. Sanitized measurements persist as ignored `test-results\...\notes-baseline.json` files/attachments; preserve them before another Playwright run replaces that directory. Image paint uses Chromium Element Timing, not response completion; routed tests disable HTTP caching, so warm means a previously visited board, not a warm image cache. Input/blur-to-Saved measures actual feedback after matching mock commit/response parsing, separately from response headers; deliberately blurred edits do not measure focused-input maximum wait or production durability. Save-failure characterizations describe the pre-optimization defects: update their expectations as the corresponding prompts fix behavior, rather than treating those defects as UX contracts. No probes or persistent draft storage are added to the application.
- `tests\responsive-chrome.e2e.ts` has 22 cases covering 320/360/390 and 768/1024 widths plus rotation, six long ancestors, safe areas, 44-pixel bounds, native roster scrolling, full-roster identity, actions, upload, recovery and Bold. Operator-feedback cases require fixed bottom-left actions, content-driven wrap/rejoin and breadcrumb end clearance without view writes. Native toolbar screenshots at phone/tablet/desktop DPR 3/2/1 require visible SVG/text-to-border gutters within one CSS pixel for short, punctuation and scrolled/clipped titles; actual painted borders avoid rounded screenshot-box artifacts. Blocked glyph measurement must log once while navigation/editing/acknowledged saving remain usable. `tests\fixtures\responsive-chrome.ts` contains browser-only geometry/pixel probes. After a test-mode build, use `npm.cmd exec -- playwright test responsive-chrome.e2e.ts framework-host.e2e.ts --repeat-each=3 --workers=1` with the actual host enabled.
- `tests\framework-host.e2e.ts` runs seven opt-in regressions against the actual built companion site's `ToolEmbed`: the existing URL/title/deep-link, focused saving/refresh, popstate and denied-link in-place Home cases plus five width/rotation cases with native host/Notes targets, retained camera/selection/iframe identity and zero view-only writes. Build/start the site on an owned `127.0.0.1:4388` server as described in its `AGENTS.md`, set `NOTES_TEST_HOST_ORIGIN=http://127.0.0.1:4388`, build Notes in test mode and run `npm.cmd exec -- playwright test framework-host.e2e.ts --workers=1` (or the full suite). Without the variable they explicitly skip. No extra iframe document request and stable `performance.timeOrigin` prove no reload; history navigation events do not. Host auth/Notes APIs are mocked, not production OAuth/cookie verification; stop only the owned helper afterward.
- `tests\share-link.e2e.ts` covers current-URL copying after standalone/iframe navigation, keyboard/double-click activation without canvas creation/writes, readable-viewer access, explicit clipboard failure/retry and late completion after board/logout changes. Its browser-only clipboard mock never overwrites the shared machine's system clipboard.
- `tests\tab-sync.e2e.ts` covers real two-page BroadcastChannel/storage delivery, committed-only fallback with large documents, blocked/full/inaccessible storage, persistent non-spamming degradation, revoked access, and stale reloads after logout. Tab-sync unit coverage is split between `tab-sync.test.ts` (primary/freshness) and `tab-sync-storage.test.ts` (bounded invalidation/reload lifecycle).
- `cloud-requests.test.ts` and `cloud-save-recovery.test.ts` cover small-request deadlines, large-upload/header/body budgets, UTF-8 sizing, the 120-second cap, eight-attempt exhaustion/cooldowns, immutable lost-response reconciliation, genuine conflicts and scope cancellation. `tests\save-baseline.e2e.ts` exercises large snapshots held past fifteen seconds without retry, queue recovery, overlapping edits, online resume and same-account auth recovery through the actual application with controlled clocks/request barriers.
- `tests\input-saving.e2e.ts` covers focused note/group/organizer saving at the exact debounce/maximum-wait boundaries, formatting and caret-bold intent, native Chromium IME (including another pending save), blank-line reloads, blur, in-flight input and read-only guards. Autosave unit tests verify coalesced capture counts, immutable retry identity and scope-reset timer cancellation.
- `tests\save-status.e2e.ts` covers held/latest acknowledgements, spinner placement and reduced motion, persistent retry/exhaustion/conflict feedback, authorized recovery downloads, offline transitions without further input, denied retry, peer feedback clearing, Home scope/loading/failure and hidden unavailable-access status. Its native Edge unload regression dismisses the real warning, verifies continued editing/auth checks/zoom, and reloads acknowledged content without a warning. Autosave state and recovery-pruning unit tests cover the corresponding revision/scope boundaries.
- `tests\content-view-state.e2e.ts` covers zero view-only writes/broadcasts in standalone and iframe modes, immediate board/title URL updates and full per-board camera views through repeated Home/child refreshes, independent tabs, shared-viewer/own-Home/account isolation and blocked camera storage. `tests\camera-session.e2e.ts` verifies native middle-pan refresh before the 100 ms write timer, pagehide flushing, zero hydration writes and existing zoom-only preferences. Content/view tests also cover independent board/camera/selection/focus under primary and committed-fallback delivery, pending-content navigation, active-editor deferral and native structural undo/redo with the destination board's latest view. `camera-session.test.ts` checks bounded scoped retention, coalesced writes, scope changes during pending writes and corruption/storage failures; state tests verify unchanged navigation revisions/timestamps, content-only history and moved/deleted/unreadable board fallback. Workspace performance fixtures require zero navigation PUTs/broadcasts before measuring real edits.
- `tests\render-updates.e2e.ts` requires zero item additions/removals and all 10/200 original nodes retained for one-note snapshot edits on workspace/large-board fixtures. It exercises retained native selection/scroll/focus and subsequent model-backed saving, changed-editor deferral, mixed item/SVG presentation/removal, dirty-editor/subtree deletion with explicit conflict recovery, and observed shared-editor demotion. `item-rendering.test.ts`, `content-reconcile.test.ts` and `remote-content.test.ts` cover affected IDs, source isolation, moved board identities, imperative geometry restoration, and acknowledged versus new-unsaved target knowledge. Storage units/browser tests require one deferred committed read without a re-fetch loop. `Live sync plan.md` records module-level CPU measurements and remaining whole-document costs.
- `tests\item-resize.e2e.ts` exercises native note/image resize handles at 50%, 100% and 200% zoom with nonzero camera pan, checking the first movement and continued pointer tracking, fixed anchors, canvas-space minimum sizes, undo/redo save boundaries and saved dimensions after reload.
- `tests\private-assets.e2e.ts` covers finalize-before-commit, reload/shared reads, duplication/resize, native group transfer and undo/redo, background replacement, held acknowledgements, lost-finalize retry identity, board/account/logout/Home/cancel/target-deletion races, denied reads without legacy fallback and localhost isolation. For the separate gate-disabled case, build with `PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=false`, set `NOTES_TEST_ASSET_CREATION_DISABLED=true`, and run `npm.cmd exec -- playwright test private-assets.e2e.ts --grep "disabling private uploads" --workers=1`; it is intentionally skipped in the flag-enabled suite. Client units cover identity/scope rejection, exact cooldown/deadline behavior and bounded streamed bytes; document fixtures preserve version-1 originals.
- `tests\share-collaborator-popover.e2e.ts` exercises native DOM sync/async completion, throws/rejections/retry and late completion after closing/reopening another profile, without a new DOM-test dependency.
- `effective-collaborators-contracts.test.ts` checks API-verified owner/restricted/empty/error fixtures, nullable profiles, malformed/version/scope rejection and management/redaction invariants. `share-collaborators-data.test.ts` covers exact freshness/LRU/concurrency plus descendant invalidation, move/deletion metadata, acknowledgement barriers, fallback namespace clearing and auth isolation. `tests\collaborator-cache.e2e.ts` covers standalone/iframe caches, inherited/direct source removal and remaining access, failed post-delete reads, restricted/legacy/duplicate-login profiles, rename-before-save and late invite/revoke across navigation/account changes, plus localhost mocks. Single-worker performance fixtures require two requests for startup plus twenty visits, nineteen cache hits with zero awaited warm requests, five visible avatars with ten effective child principals, and Chromium Element Timing for paint.
- Backend `NotesBoardIndexPostgresTests.cs` covers exact zero/targeted index row changes, ancestry/access/link updates, unchanged tuple timestamps, rollback/failed saves, CAS races, owner/workspace isolation, metadata-only link queries and non-rewriting SQL reapplication. Run its `PostgresBoardIndex` cases with `PostgresCollaborators` and `NotesBoardLinksApiTests` only against a new disposable `127.0.0.1` `notes_save_test_...` database, with both test connection variables identical in Npgsql connection-string format. Use separately created databases for sharing/index, receipt-migration and asset groups to avoid independent parallel DDL fixture collisions. The backend README records the safe selectors and 100-board row/query measurements; the eliminated writes are demonstrated, not a large latency or granular-saving claim.
- The optional phase-1 proof has separate dependencies: `npm.cmd ci --prefix 'tests\collaboration-spike'`, then `npm.cmd test --prefix 'tests\collaboration-spike'`. It starts/stops loopback-only services and a disposable PostgreSQL cluster; never point it at Railway or pass production credentials. See its README for platform requirements and limitations.

When starting the dev server, use background mode:

```sh
astro dev --background
```

Manage the background server with:

- `astro dev stop`
- `astro dev status`
- `astro dev logs`

## Astro documentation

- Full docs: https://docs.astro.build
- Routing: https://docs.astro.build/en/guides/routing/
- Astro components: https://docs.astro.build/en/basics/astro-components/
- Framework components: https://docs.astro.build/en/guides/framework-components/
- Content collections: https://docs.astro.build/en/guides/content-collections/
- Styling: https://docs.astro.build/en/guides/styling/
- i18n: https://docs.astro.build/en/guides/internationalization/
