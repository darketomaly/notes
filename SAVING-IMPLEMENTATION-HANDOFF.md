# Saving Implementation Handoff (Notes App)

This handoff now reflects the **implemented local-saving baseline**.

## Completed implementation status

1. **Versioned canonical document model + migration boundary** ✅
   - `src/scripts/canvas/document.ts`
   - `CanvasDocumentV1` includes `version`, `rootBoard`, `boardPathIds`, `selectedItemIds`, optional `camera`, and `metadata` (`ownerId`, `workspaceId`, `updatedAt`, optional ACL `sharedWith`).
   - Parsing/load path uses migrate + normalize (`parseCanvasDocument(...)`, `parseCanvasDocumentValue(...)`, `migrateCanvasDocumentValue(...)`).
   - Existing migration: legacy `v0 -> v1`.

2. **Persistence adapter boundary (local now, remote later)** ✅
   - `src/scripts/canvas/persistence.ts`
   - Interface:
     - `loadDocument(): Promise<CanvasDocumentV1 | null>`
     - `saveDocument(document: CanvasDocumentV1): Promise<void>`
   - Local implementation:
     - `createLocalCanvasDocumentPersistenceAdapter(...)`
     - storage key: `notes.canvas.document`
   - Saves via `serializeCanvasDocument(...)`; loads via `parseCanvasDocument(...)`.

3. **Startup hydration through state boundary** ✅
   - `src/scripts/canvas.ts`
   - Startup loads persisted document and applies with:
     - `canvasState.applyDocumentSnapshot(...)`
   - This keeps restore logic in the canonical state boundary.

4. **Camera parity in persistence apply/snapshot** ✅
   - `src/scripts/canvas.ts` + `src/scripts/canvas/interactions/camera-controls.ts`
   - State controller wiring:
     - `getCameraState` uses `cameraControls.getState()`
     - `setCameraState` uses new `cameraControls.setState(...)`
   - Persisted camera now round-trips through snapshot/apply flow.

5. **Autosave wiring from state change events** ✅
   - `src/scripts/canvas/autosave.ts`
   - Subscribed from `createCanvasStateController({ onDidChange })` in `src/scripts/canvas.ts`.
   - Debounced writes (default 450ms).
   - Write-race guard compares:
     1. `revision` (primary)
     2. `metadata.updatedAt` (secondary)
   - Newer queued/in-flight state wins; stale saves are ignored.

6. **Multi-tab live sync baseline (peer-tab model)** ✅
   - `src/scripts/canvas/tab-sync.ts`
   - Local changes publish a document-sync envelope containing:
     - `tabId`
     - `eventId` (`tabId:sequence`)
     - `sequence`
     - `updatedAt`
     - normalized document snapshot
   - Transport:
     - primary: `BroadcastChannel`
     - fallback: localStorage storage-event payload key
   - Incoming sync events:
     - ignore self-originated events
     - dedupe repeated deliveries (channel + storage echo)
     - apply only fresher snapshots (`updatedAt` + deterministic tie-break)
     - apply via `canvasState.applyDocumentSnapshot(...)`
   - Edit-safety policy:
     - while local inline editing is active (note/group/organizer), remote snapshots are deferred
     - when editing ends, the newest deferred snapshot is flushed and applied if still freshest
   - Loop guard:
     - `document-apply` state changes are excluded from autosave + rebroadcast to avoid ping-pong loops.

## Validation coverage

- `src/scripts/canvas/document.test.ts`
  - migration + normalization behavior at the document boundary.
- `src/scripts/canvas/persistence.test.ts`
  - local save key behavior
  - save/load roundtrip
  - load migration/normalization path
  - malformed persisted payload recovery/cleanup
  - invalid JSON fail-closed (`null`)
- `src/scripts/canvas/autosave.test.ts`
  - debounce coalescing
  - in-flight/newer-save race handling
  - timestamp guard for same-revision updates
- `src/scripts/canvas/tab-sync.test.ts`
  - publish envelope shape (channel + fallback storage write)
  - duplicate delivery suppression (channel + storage echo)
  - self/stale envelope rejection
  - deterministic same-timestamp ordering tie-break behavior
  - defer-while-editing flush behavior and stale deferred-drop behavior

## Current behavioral contract

- Persistence is local-only right now (browser `localStorage`).
- Startup hydration is best-effort: bad persisted payloads are ignored, app still boots cleanly.
- Parseable-but-messy payloads are normalized before apply.
- Content-only edits that mutate items outside history transactions (note body and group/organizer title edits) emit `document-mutation` state changes on blur so autosave persists them.
- Open tabs are treated as peer collaborators with live last-writer-wins sync based on freshness ordering.
- During active local typing/rename editing, incoming remote snapshots are temporarily deferred and then reconciled with freshness checks when editing stops.
- Schema versioning rule remains:
  - `CANVAS_DOCUMENT_VERSION` is schema-only.
  - bump only when persisted shape changes, with migration + tests.

## Next recommended step (post-local baseline)

- Add edit-time conflict UX policy for concurrent typing/title edits (for example defer or merge strategy while an input is actively focused) and explicit stale-local warning surfaces.
- Add a remote persistence adapter (Railway/API-backed) behind the same `CanvasDocumentPersistenceAdapter` interface and define conflict/merge policy between local + remote sources.

## Railway universal login note (requested)

**Question:**

> "With railway, I have deployed this repo as notes.darketomaly.com
>
> And I have another deployment for darketomaly.com
>
> Inside darketomaly.com, I embed notes.darketomaly.com as darketomaly.com/tools/notes
>
> I wonder, since they are separate repos/deployments, if I implement a login on the main site (darketomaly.com), will I be able to access that data on notes.darketomaly.com and darketomaly.com/tools/notes ? So I have an "universal" login rather than something per tool."

**Answer:**

> "Short answer: no required refactor for /tools/notes loading to support universal login.
> In darketomaly/framework-site, /tools/notes is a normal Astro page (src/pages/tools/notes.astro) that renders an <iframe src="https://notes.darketomaly.com"> (same pattern as other tools). It is not proxied/rewritten; it’s a direct iframe embed with splash UI.
> For shared auth, this setup is fine as long as your session is cookie-based and issued for Domain=.darketomaly.com (plus Secure + HttpOnly; SameSite=Lax is typically fine here because this is same-site across subdomains). So darketomaly.com, darketomaly.com/tools/notes, and notes.darketomaly.com can all see the same login state.
> A refactor is only needed if your auth depends on per-origin storage (e.g., localStorage) or if your IdP/login flow refuses running inside iframes."
