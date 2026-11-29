# Saving Implementation Handoff (Notes App)

This file is a focused handoff for implementing canvas persistence next.

## Current foundation already in place

1. **Versioned canonical document model**
   - `src/scripts/canvas/document.ts`
   - `CanvasDocumentV1` includes:
     - `version`
     - `rootBoard`
     - `boardPathIds`
     - `selectedItemIds`
     - optional `camera`
     - `metadata` (`ownerId`, `workspaceId`, `updatedAt`, optional ACL `sharedWith`)

2. **Normalization + parsing boundary**
   - `normalizeCanvasDocument(...)`
   - `parseCanvasDocument(...)` / `parseCanvasDocumentValue(...)`
   - Handles malformed/orphaned data cleanup (connections, organizer refs, duplicates, invalid path/selection, etc.).

3. **Migration hooks**
   - `CANVAS_DOCUMENT_MIGRATIONS`
   - `migrateCanvasDocumentValue(...)`
   - Existing migration: legacy `v0 -> v1`
   - Tests added: `src/scripts/canvas/document.test.ts`

4. **Single state boundary for future sync/persistence**
   - `src/scripts/canvas/state.ts`
   - Centralizes board-path navigation, history transaction plumbing, and document snapshot/apply.

5. **Schema versioning rule**
   - `CANVAS_DOCUMENT_VERSION` is schema version only.
   - Bump only when persisted shape changes; add migration + tests when bumping.

## Recommended next implementation (saving)

1. Add persistence adapter interface (local now, Railway later):
   - `loadDocument(): Promise<CanvasDocumentV1 | null>`
   - `saveDocument(document: CanvasDocumentV1): Promise<void>`

2. Wire autosave from `createCanvasStateController` change events:
   - use `onDidChange`
   - debounce writes
   - include revision/timestamp guard to avoid write races.

3. Load on startup:
   - parse -> migrate -> normalize
   - apply through state boundary (`applyDocumentSnapshot`) so behavior stays consistent.

4. Camera parity:
   - wire both read and apply camera state when saving/loading.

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
