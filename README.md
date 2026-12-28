# notes

Visual note-making canvas app for `notes.darketomaly.com`, with authenticated cloud persistence and multi-tab sync.

## Optional note and image titles

Untitled notes/images offer **Add title** in their item menu. Once titled, they offer **Edit title** and **Delete title**; double-click or double-tap the header to edit. Empty titles disappear. Native Enter/Escape/blur or mobile Done finishes editing, and title input saves while focused just like organizer names.

All three item types reuse `items/item-title.ts` and `items/item-title.css` for organizer-style headers. Optional headers add 38 canvas units without replacing note text, shrinking image bodies or changing stored body dimensions; resizing, scrollbars, organizers and connections include that extra height. Adding, editing or clearing a note/image title records one Undo/Redo entry when editing finishes, including pushed items; Delete title remains a separate action. Toolbar Undo can finish a pending title edit, while Ctrl/Cmd+Z inside the focused title retains native text undo. Unchanged edits preserve redo and create no entry or extra save.

Opening **Add title** immediately pushes overlapping items below the original bottom using the same cascading 12-unit-clearance reflow as note auto-height, even before typing. Containing organizers grow and push external items; moved organizers carry their children. Actual geometry changes save while the title is still empty, without persisting placeholder text. An unfilled title disappears when editing finishes; renaming does not push again, and removing a title does not pull external items upward. Unchanged layout creates no extra save.

Checklist checkboxes realign with their existing rows when a title appears or disappears, including empty headers and Undo/Redo, without waiting for another list edit. Native list HTML, checked state, control identity and note scrolling remain intact.

Document schema **3** adds optional title strings through a non-destructive version-2 migration. Existing documents and asset references remain readable. Deploy a schema-3-capable Notes build and keep that capability on rollback; older schema-2 frontends cannot read the new documents. Existing backend JSON persistence is reused, with no database migration or new storage.

## Sharing model and contracts

- The client includes a typed sharing contract module at `src/scripts/canvas/sharing/contracts.ts`.
- It defines wire-shape types and parsers for:
  - hierarchical share scopes (`scopeRootBoardId` + descendant inheritance),
  - effective access resolution payloads (`canRead`/`canEdit`, role, owner flag),
  - invitation lifecycle payloads (`pending`, `accepted`, `revoked`, `expired`),
  - share-grant API payloads (create/list/revoke) using GitHub-login invite targets,
  - generic notes API error envelopes (`error`, `message`) for explicit failure handling,
  - optimistic-concurrency conflict envelopes (`error: "version_conflict"`).
- Scoped access payloads drive internal client-side mutation guards (read-only viewers cannot mutate canvas state).

## Highlight and cursor themes

`src/scripts/canvas/themes.ts` is the single typed theme registry. Each `defineCanvasTheme(...)` entry supplies its label, highlight colors and cursor images/size/hotspots; add a future theme there and place its PNGs in `public\cursors\`, without changing feature styles or preload markup. Roles inherit the declared square size unless they supply their own `size`; hover/held hand pairs share their size and hotspot and should retain registered wrists.

The palette-shaped **Themes** button beside **Boards** opens checked **Frost** (blue), **Barbie** (pink) and **Demon** (red) choices. Frost is the startup default; the choice lasts only in the open page and refresh resets it. Space no longer switches themes and retains native editing/control behavior. Frost/Barbie retain 24-pixel cursors. Demon's normal/resize/move images remain 31 pixels; only its four hand images use 37-pixel files with artwork 20% larger than their previous 31-pixel versions.

Glow, selected/hovered borders, connection lines, scrollbar gradients, focus rings, active-mode accents, progress and darker checklist completion follow the theme. Backgrounds and gray surfaces, native text-color choices/saved text, and success/error/warning colors remain fixed.

`Canvas.astro` and the page head use the same default definition for initial styles and held-image preloads; menu labels/swatches also come from the registry. `theme-picker-controls.ts` owns native pointer/touch and keyboard selection, current-choice checks, outside/Escape/Tab dismissal and access/navigation/lifecycle cleanup. Choices reuse `CanvasActionButton.astro`; the trigger uses the existing header button style and modern shared tooltip. Compact/coarse-pointer targets remain 44 pixels, and existing chrome layout bounds/repositions the scrollable menu. Pointer selection preserves focused note text and its native selection. `theme-controls.ts` applies `setTheme(theme)`, updating only scoped CSS properties and preload URLs while requesting existing chrome reflow. DPR-safe scrollbar spacing is shared across themes, independent of cursor image dimensions. No stored preference, content mutation or new dependency is introduced. Derived tokens live in `src/styles/canvas/themes.css`; interaction cursor rules remain in `cursors.css`.

## Custom cursors

The Blue source is retained in `assets/cursors/spritesheet.png`; `public/cursors/` contains seven transparent 24 x 24 crops, uniformly reduced directly from the registered 32-pixel artwork to 75% of its original displayed size, between the earlier 16- and 32-pixel sizes. Hotspots scale proportionally to whole pixels. The theme registry defines their hotspots and native CSS fallbacks. Reuse `--canvas-cursor-default`, `--canvas-cursor-click`, `--canvas-cursor-scrollbar`, `--canvas-cursor-resize` and `--canvas-cursor-move` for matching UI; `cursor-controls.ts` keeps primary mouse holds stable until release/cancellation without taking over interaction behavior. Text editing, touch, Select and loading cursors remain native. Browser-native scrollbars may ignore custom cursor styling.

Pink's supplied source is preserved in `assets/cursors/pink-spritesheet.png`, with seven transparent 24 x 24 images in `public/cursors/pink/` using the same role order. Its hand pairs retain aligned, pixel-identical bracelets between hover and hold. Theme switching updates cursor URLs/hotspots and the two existing held-image preload links automatically.

Red's exact two-row source is preserved in `assets/cursors/red-spritesheet.png`. Its transparent PNGs in `public/cursors/red/` are sampled directly from that source rather than enlarging earlier PNGs: normal/resize/move stay byte-identical at 31 x 31, while clickable and scrollbar hover/held images are 37 x 37 with 20% larger artwork. This changes actual image pixels, not CSS scaling or layout. The top row supplies normal, clickable hover/hold and scrollbar hover; the bottom row supplies scrollbar hold, resize and move. Hand pairs share a source scale and studded-cuff anchor, retaining identical cuff/tail pixels on hold. Blue/Pink artwork, highlight colors, gray surfaces, native text colors and semantic feedback remain unchanged by resizing.

Hover/held hand pairs share their scale, wrist baseline, cuff pixels and hotspot. Pressing bends the fingers without shifting the wrist; held hotspots retain the hover anchor rather than following the curled fingertip. Do not independently resize or reposition the shorter held artwork.

The page head preloads both held PNGs so their downloads start before the first press. Controls are not blocked while images load; slow or failed delivery retains the native cursor fallback.

Canvas scrollbar drags explicitly capture the pointer on their track, matching note scrollbars. This retains native iframe ownership even though pointer-down defaults are prevented to preserve editor focus. Release, cancellation, lost capture and navigation/access/lifecycle cleanup release ownership and restore the hover cursor; artwork, sizes, layout and saving are unchanged. Automated native-pointer/CSS checks do not certify the OS-rendered cursor in embedded Opera.

Native capture alone did not fix the embedded Opera fallback. A Chromium probe reproduces style-driven cursor updates using the wrong frame coordinates when Notes shares the host renderer, rejecting valid images on press/release even though hover works. Notes HTML requests `Origin-Agent-Cluster: ?1`; actual-build Chromium 159 checks retain all 96 expected native cursor bitmaps across themes, both axes and native DPR 1/2, while the no-header control reproduces 12 embedded failures. This header is a browser hint, not a guarantee of separate renderer processes or correct OS cursor display. Artwork, sizes and layout are unchanged. This does not enable COOP/COEP, change cookies/authentication, bypass cursor boundary protection or require host changes.

**Deployed cursor fix confirmed by the operator:** on December 26 the embedded Opera scrollbar cursor worked after closing Opera completely and reopening it. A force refresh had not been sufficient. This is operator-reported deployed confirmation, separate from the earlier 38 Opera cursor/theme cases, complete 71-case standard-browser preservation suite and 24 corrected gesture/retained-DOM/zero-write cases. Startup measurements remain unresolved: seven of eight historical profiles miss nine individual unchanged limits, without a comparable no-header startup baseline. This does not establish a regression from the cursor change or a new performance acceptance. Broader Opera automation remains incomplete; one wheel failure reproduces in the no-header control. `AGENTS.md` records the evidence and limits.

The live Notes response includes `Origin-Agent-Cluster: ?1`. A fresh, anonymous headless Opera session using Chromium 159.0.8154.59 sees an origin-keyed Notes document and an independent iframe target on the real host; authentication requests are mocked and no account data is read. This is renderer metadata, not a native-cursor visual check. Existing browsing groups can retain an earlier agent-cluster choice across refreshes, consistent with the operator's restart result. For existing Opera sessions after this deployment, save pending edits before closing Opera completely and reopening the embedded page; do not assume force refresh, iframe reload or a new tab resets that choice. No further cursor/runtime change was needed for the reported deployed fix.

Chromium-based browsers also reject a custom cursor whose full image would extend outside the visual viewport, despite its computed CSS value. Fine-pointer canvas scrollbars use one fixed 24-pixel DPR-scaled cursor-safe inset for every theme, with chrome clearance measured from their actual tracks. Switching themes never resizes or repositions scrollbar tracks, thumbs or footer controls; future artwork/hotspots must fit the shared clearance. Coarse-only and note-internal scrollbar layouts are unchanged. The outermost viewport edges still use the browser's fallback; no overlay or browser-boundary bypass is added.

## Reusable action buttons

Use `src/components/CanvasActionButton.astro` for the approved action-button style rather than copying feature CSS. It imports `src/styles/canvas/action-button.css` automatically, defaults to `type="button"`, accepts native button attributes and layout classes, and supports slotted text/icons and `variant="primary"`. Invite footer actions, Boards Close/Retry/Load more and Zoom Reset share it; compact/coarse-pointer targets remain at least 44 x 44. Imperative Boards rows reuse its generated class/styles, with directory typography/layout kept in `board-picker.css`. Use `data-tooltip=""` for accessible-label fallback on Astro components, not a bare boolean marker.

```astro
---
import CanvasActionButton from "./CanvasActionButton.astro";
---
<CanvasActionButton id="close-action" aria-label="Close panel" data-tooltip="">Close</CanvasActionButton>
<CanvasActionButton variant="primary">Invite</CanvasActionButton>
```

Zoom Reset shows only the shared button, without an enclosing background, border, shadow or padding. Its existing menu positioning, touch targets and native reset behavior are unchanged.

## Sharing UX (invite surface)

- Added a top-right share header with a circular **+** invite button and invited-collaborator avatar cluster.
- Added an invite popover with GitHub-username invite input plus **Invite**/**Cancel** actions.
- The Boards popover matches the collaboration menu's gray panel and shared button appearance, with neutral row backgrounds and theme-aware hover/focus glow instead of fixed blue-gray tints. Close/Retry/Load more use the reusable action component; directory rows retain their existing text size, indentation and compact 44-pixel targets.
- Boards lists show only titles, with no result count or row subtitles. **Your boards** appears first, followed by one **&lt;username&gt;'s boards** section per owner. The existing directory response supplies nullable `ownerLogin`; unavailable/legacy names use **GitHub user &lt;id&gt;'s boards**, never an invented username. Names wrap within compact bounds, while roles, workspaces, hierarchy levels and full owner/workspace/board navigation identities remain intact. Desktop rows are shorter; compact targets remain 44 pixels, and loading/error/empty feedback and pagination are unchanged.
- **Copy board link** sits on the left of the popover's bottom row, with **Cancel**/**Invite** grouped on the right, using the same button style, not a separate top-right toolbar button. Owners retain the invite form; readable shared viewers/editors open the same menu as **Share board** with Copy on the left and Close on the right, without invitation permissions. Copy retains the shared modern tooltip, trusted clipboard activation and current-board success/error feedback. Feedback paints above open popovers without intercepting clicks and stays hidden on loading/login/no-access screens.
- Clicking an autocomplete suggestion inserts a removable username chip inside the input field.
- Invite input now provides username autocomplete suggestions from backend-proxied public GitHub user search while typing.
- On local-development origins (loopback and any `192.168.x.x` IPv4 host), invite autocomplete uses local mock GitHub-style suggestions so local builds still show typeahead without cloud auth.
- On local-development origins, share-grant add/list/remove calls also use a local mock store so invite/remove UX remains testable without authenticated backend sessions.
- Pressing **Tab** accepts the latest (top) suggestion into the invite chip list.
- Pressing **Arrow Up/Down** cycles the highlighted suggestion, and **Enter** accepts the highlighted suggestion into the invite chip list.
- Successful invite submits now call `POST /v1/notes/share/grants` with role `editor`, forwarding resolved internal owner scope when available, and then rehydrate collaborator avatars from backend grant state for the active board scope.
- Collaborator avatars are now hydrated from backend grant payloads (`principalLogin`, `principalAvatarUrl`) via `GET /v1/notes/share/grants` for readable cloud scopes (owners and shared collaborators).
- Hovering a collaborator avatar shows the shared custom modern tooltip; all future UI tooltips must use that same component (see the tooltip policy below).
- Clicking a collaborator avatar opens a share-style profile popover with expanded avatar and username; **Remove access** is shown only when the current user can manage sharing for that scope.
- Share grant management is owner-scoped in the client (invite/revoke), and invite/list/revoke requests all derive owner scope from internally resolved board context (not URL owner query params).
- Invite submit outcomes reuse the existing top-right status pill: success shows a green-check message and failures show a red-cross message.
- Fully denied scopes now show a centered no-access state so permission failures are explicit.

### Board owner usernames and rollout

Apply the companion backend's additive `src\Database\Migrations\20261221_notes_board_owner_profiles.sql` before deploying the updated backend, then rebuild/deploy Notes. It creates only public username metadata and seeds valid names already saved in sharing records; documents, grants, contacts, assets and document schema versions are unchanged. No main-site change, new variable, new browser request or per-owner GitHub lookup is needed.

Existing valid sessions already carry a signed GitHub login. Opening **Boards** records that user's own name in the same SQL statement used to list boards; it does not require signing in again. Owners who have neither a stored name nor opened Boards retain the ID fallback until their profile is observed. Renames need a newer sign-in cookie and a subsequent Boards visit; stale sessions cannot overwrite newer observations. Known sharing snapshots can be stale until superseded by an observed session. Normal auth probes remain read-only, and profile metadata never grants access or enters copied URLs. The picker retains names only while open, updates them from successful search/pages and clears them on closing/account changes; malformed names fail explicitly through the existing Retry surface.

## URL deep-linking (board navigation)

- Active board navigation now syncs into URL state as `?board=<boardId>`, and the active canvas title syncs as `?title=<boardOrGroupTitle>` (with hash fallback parsing for board compatibility).
- Canonical public share-link contract is board/title only (`?board=<id>&title=<boardTitle>`); owner/workspace params are transport context and not part of copied public link shape.
- Backend resolver `GET /v1/notes/share/resolve-board-link?boardId=<id>` is now consumed for board-driven startup/navigation hydration, so board-only links can hydrate scoped owner documents without exposing owner context in the URL.
- On startup, the canvas applies a requested board ID when the board exists and is readable.
- Embedded mode publishes/consumes `postMessage` URL-sync events under `notes-canvas-url-sync.v1` so host pages (like `darketomaly.com/tools/note`) can mirror and drive board links.
- Embedded mode publishes page-title updates over the same channel; board/title sync strips legacy `workspaceId`/`ownerUserId` query params from canonical URLs.
- Notes route metadata now resolves server-side from URL query state: `title` drives preview/page title while description remains fixed as `A visual notes canvas for organizing ideas into connected groups.`.

## Realtime protocol foundation (pre-transport UX)

- Added typed realtime contract parsing at `src/scripts/canvas/realtime/contracts.ts` for:
  - negotiated session envelopes (`notes-realtime.v1`, scoped access, capabilities),
  - presence event envelopes for cursor/selection/caret/leave payload families.
- Added authenticated session negotiation client at `src/scripts/canvas/realtime/session-client.ts` targeting:
  - `GET /v1/notes/realtime/session`.
- This is protocol groundwork only; no live cursor/caret rendering transport or share UI is enabled yet.

## Cloud sync architecture

- **Auth issuer:** `framework-site` (`darketomaly.com`) creates the shared session cookie.
- **Cloud storage API:** `framework-backend` (`api.darketomaly.com`) stores and versions per-user note documents.
- **Client behavior (`notes`):**
  - logged out: the access screen shows **Please log in to view your cloud notes**; viewing/editing and Home navigation are blocked
  - logged in: cloud as strict source of truth; empty cloud stays empty
  - loopback and all valid `192.168.x.x` IPv4 development origins simulate a signed-in account with an isolated development document store and sharing mocks, without real auth/document/asset API calls
  - auth/network failures: fail closed with login/error messaging; no local-document or account-cache fallbacks
  - cloud document requests now include active scoped context when present (`ownerUserId`, `workspaceId`, `boardId/scopeRootBoardId`), including backend-resolved board-link context
  - auth switching: previous-account rendering, history, queued saves, and deferred updates are cleared; old local/guest/account-cache buckets are ignored
  - scoped access hydration: cloud access/scope envelopes now flow into a board-aware permission gate that restricts mutations to editable scopes
  - runtime auth refresh: focus/visibility and periodic checks detect auth-context changes and rehydrate only on context switch, so login/logout updates apply without manual reload or camera snapback
  - top-right status pill shows `Loaded cloud notes` / `Loaded development notes`, and is also reused for invite outcomes and explicit save failures
  - cloud `403` responses fail closed into a denied-access state (no fallback to local guest/cache snapshots)
  - restricted embeds: production persistence does not depend on browser document storage; only local-development storage can fall back to memory
  - tab sync: same-origin BroadcastChannel/storage-event replication scoped by workspace, authenticated user, and owner/self context

### Recurring save/CORS failures

A missing `Access-Control-Allow-Origin` console message does not by itself identify an origin-policy regression: a backend or proxy failure can also produce a response without application CORS headers. The document routes already require the backend's strict `NotesCloudSync` policy for `https://notes.darketomaly.com` and `https://darketomaly.com`. The earlier `/contact` repair added its separate `Website` endpoint policy; do not apply that broader policy to Notes or use `mode: "no-cors"`.

On December 19, 2026, public document PUT preflight returned 204 and an unauthenticated GET returned 401, both with the correct origin and credentials headers. Those probes are not a successful save or a deployed fix.

On December 28, 2026, the backend source was found to let transient storage failures during own-document saves escape as empty Kestrel 500s without CORS headers. The browser reported a CORS error and the client exhausted its eight attempts until storage recovered. A local Production Kestrel probe reproduced that response and verified the backend fix: CORS-visible `503 storage_unavailable` with the inner database cause logged, plus a JSON CORS-visible handler for other unexpected errors. **The backend must be deployed**; no Notes runtime change is needed. The underlying database interruption still needs Railway log correlation, and a cached preflight plus an edge-generated error would look the same in the console.

For recurrence, capture the failed OPTIONS/PUT method, status or failed/pending state, duration, request byte count where available, response `error`/`message`, and `x-railway-request-id` / `CF-Ray`. Do not include note contents, request bodies, cookies or credentials. The companion **framework-backend README -> CORS for notes API -> Recurring save failures reported as CORS errors** owns the read-only probes, prior repairs and status-specific diagnostic guide. Record the actual cause and deployment/regression evidence there before declaring the incident fixed.

Keep the tab open and use the existing authorized recovery **Download** when available; refresh can lose unacknowledged edits. Retry after the underlying problem is corrected. Only a current-scope acknowledgement covering the latest edits means **Saved**; working tab sync is not proof of cloud persistence. No runtime, authentication, upload-limit or deployment change is made by this diagnostic documentation.

## Private images and group backgrounds (2E.2)

New cloud images and group backgrounds can upload separately and save stable private asset IDs instead of embedding new image bytes in every document save. Enable this with **`PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=true` on the Notes service before building**; the backend also needs enabled, configured private storage. This is the only additional variable the Notes service needs for 2E.2. Bucket credentials and all `NotesAssets__*` settings belong on the backend only.

The flag defaults off, and local-development origins always retain their isolated data-URL experience. Existing asset references still render when the frontend creation flag is disabled, provided backend storage remains enabled. Schema 2 preserves legacy originals through an explicit migration; no bulk legacy migration or live collaboration transport is enabled.

Deploy the schema-compatible backend first, then rebuild/deploy Notes. Use a disposable board to check upload, **Saved**, reload, duplication/move and shared permissions. The backend README's **Notes 2E.2 deployment and controlled smoke** section covers full configuration, provider verification and independent image backups.

## Maintenance and live-sync roadmap

`AGENTS.md` documents current behavior; `Live sync plan.md` is the authoritative roadmap. The obsolete local-saving handoff and the temporary TXT download have been removed after the operator verified the export. The 2E.3 legacy converter was discarded; future live sync starts with explicitly approved fresh content, not an HTML/image import or a permanent compatibility writer.

Cleanup does not reset cloud notes or delete database/bucket data. Current authentication, snapshot saving, tab sync, schema-3 parsing (including legacy versions) and local-development image support remain active until their live replacements are verified. Backend SQL used to initialize those services is not obsolete migration tooling.

## Tooltip policy (mandatory for all future features)

**Every current and future Notes UI tooltip must use the existing shared custom modern tooltip**, implemented by `src/scripts/canvas/tooltips.ts` and styled by `src/styles/canvas/tooltips.css`. Add `data-tooltip="Tooltip text"` to a trigger, or an empty `data-tooltip` marker to reuse its `aria-label`. Preserve accessible labels and existing ARIA descriptions.

**Never use browser-native tooltips**, including UI `title` attributes, DOM `.title` assignments, `setAttribute("title", ...)` or SVG `<title>` tooltip text. Native tooltips are not an acceptable fallback; do not add a separate tooltip implementation. This rule does not prohibit document/SEO titles (`<head><title>` and `document.title`) or board/item title data.

## Commands

| Command | Action |
|---|---|
| `npm install` | Install dependencies |
| `npm run dev` | Start local dev server |
| `npm run start` | Start built server entrypoint |
| `npm run test` | Run Vitest suite |
| `npm run build` | Build production bundle |
| `npm run preview` | Preview latest build |
| `npm run bph` | Build and preview for LAN testing |

Open the dev/preview server at `localhost`, `127.0.0.1`, or `[::1]` to test note functionality without an account or deployment. Development notes persist across reloads in `notes.canvas.document.development`, are separate from old local notes, and never sync to real cloud accounts.

### Testing from a phone on your private network

Every valid `192.168.x.x` IPv4 address automatically uses local development mode, alongside localhost. No environment setting or per-IP allowlist is required. Start dev, or build and preview:

```powershell
npm.cmd run dev -- --host 0.0.0.0
# Or build and preview:
npm.cmd run bph
```

Open `http://<PC-192.168-IPv4>:4321` on the phone and allow the server through Windows Firewall on the private network if needed. If the PC's IP changes within this subnet, update only the phone's URL, not code/configuration. Development auth, notes, sharing and images use the same isolated local behavior as localhost. Each browser/origin has separate notes; this does not sync the PC's localhost notes to the phone.

Only loopback and the `192.168.0.0/16` range enable development; other private ranges and production hostnames still require real authentication. Matching checks the URL hostname, not the server's resolved IP. HTTP LAN access does not provide secure-context clipboard APIs; full clipboard/authenticated-iframe testing still needs trusted HTTPS.

## Production rollout checklist (framework-site + framework-backend + notes)

### 1) Environment variables by repo

| Repo | Required | Optional |
|---|---|---|
| `framework-site` | `AUTH_SESSION_SECRET`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | `GITHUB_OAUTH_REDIRECT_URI`, `AUTH_COOKIE_DOMAIN`, `AUTH_COOKIE_SECURE`, `AUTH_BASE_DOMAIN` |
| `framework-backend` | `DATABASE_URL`, `AUTH_SESSION_SECRET`; for private assets: `NotesAssets__Enabled=true` and private S3 configuration | `SESSION_COOKIE_NAME` (defaults to `darketomaly_session`) |
| `notes` | For private image uploads: `PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=true` **at build time** | none |

Keep existing service variables unchanged. The Notes flag is the only additional frontend variable for 2E.2; set it before rebuilding/deploying. All bucket credentials and `NotesAssets__*` variables stay on `framework-backend`, not `notes`.

### 2) Schema prerequisites + deploy order

1. For a new database, follow the backend README's current schema setup and private-storage configuration. Existing deployments need no SQL operation for this cleanup; do not rerun or delete schemas because source files were tidied.
2. Deploy `framework-backend`, including schema-2 scoped-save and older-client downgrade safeguards.
3. Validate backend endpoints:
   - `GET /v1/auth/session`
   - `GET /v1/notes/document`
   - `PUT /v1/notes/document`
   - `GET /v1/notes/share/grants?workspaceId=default&boardId=<boardId>`
   - `GET /v1/notes/share/resolve-board-link?boardId=<boardId>`
4. Deploy `framework-site` (shared auth cookie issuer).
5. Set the Notes build-time flag when enabling private uploads, then rebuild/deploy `notes`.

### 3) Smoke test script

1. **Logged-out access:** confirm the login-required screen appears, existing browser notes remain hidden, and the canvas cannot be edited.
2. **Login switch to cloud document:** log in, confirm cloud document loads without requiring a manual page refresh.
3. **Shared board (authorized collaborator):** open a board/title share link as invited collaborator and confirm board loads with collaborator avatars visible and revoke hidden.
4. **Shared board (unauthorized):** confirm a non-invited account sees no-access UI; logged-out visitors see the login screen and keep their shared link for later login.
5. **Same-account tab sync:** edit in tab A and verify same-origin tab B updates; the fallback delivers committed content after saving. This is not cross-user live collaboration.
6. **Second device consistency:** log in on another device/browser, verify same notes load.
7. **Logout behavior:** confirm the login-required screen replaces private notes and clears outgoing queued saves/history, including when auth changes in another tab.
8. **Private assets:** on a disposable board, upload an image and replace a group background, wait for **Saved**, then reload and verify duplication/move and shared access. Later note saves must reuse asset IDs rather than upload those bytes again.

### 4) Observability checklist

- **framework-site logs**
  - OAuth callback failures
  - `/api/auth/me` session parse/validation errors
- **framework-backend logs**
  - auth misconfiguration (`auth_not_configured`)
  - unauthorized access spikes (`401`)
  - storage failures (`storage_unavailable`)
  - optimistic concurrency conflicts (`409 version_conflict`)
- **notes client**
  - browser-console cloud sync/save/load errors
  - auth probe failures and cloud-load/save errors

### 5) Rollback plan

1. If backend sync is degraded, keep `framework-site` auth live and roll back `framework-backend` to last healthy release.
2. If needed, roll back `notes` to a healthy authenticated-cloud, schema-3-capable build. Disable new private uploads with a rebuilt `PUBLIC_NOTES_PRIVATE_ASSETS_ENABLED=false` frontend if necessary; keep backend storage enabled for existing references. Do not deploy an older schema reader or downgrade stored documents.
3. Keep session-secret compatibility (`AUTH_SESSION_SECRET`) unchanged during rollback.
4. Re-run smoke test script after rollback confirmation.
