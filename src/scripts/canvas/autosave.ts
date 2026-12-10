import type { CanvasDocumentV1 } from "./document";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import type { CanvasStateChange } from "./state";

export interface CanvasAutosaveController {
	enqueueChange: (change: CanvasStateChange) => void;
	flush: () => Promise<void>;
	reset: () => void;
	hasPendingChanges: () => boolean;
}

export interface CreateCanvasAutosaveControllerOptions {
	persistenceAdapter: CanvasDocumentPersistenceAdapter;
	debounceMs?: number;
	onSaveError?: (error: unknown) => void;
	onSaveSuccess?: () => void;
}

interface SaveMarker {
	revision: number;
	updatedAt: string;
}

const DEFAULT_CANVAS_AUTOSAVE_DEBOUNCE_MS = 450;

export function createCanvasAutosaveController({
	persistenceAdapter,
	debounceMs = DEFAULT_CANVAS_AUTOSAVE_DEBOUNCE_MS,
	onSaveError,
	onSaveSuccess,
}: CreateCanvasAutosaveControllerOptions): CanvasAutosaveController {
	let queuedChange: CanvasStateChange | null = null;
	let queuedMarker: SaveMarker | null = null;
	let debounceHandle: ReturnType<typeof setTimeout> | null = null;
	let activeSave: Promise<void> | null = null;
	let lastSavedMarker: SaveMarker | null = null;
	let scopeRevision = 0;
	let savingScopeRevision: number | null = null;

	const enqueueChange = (change: CanvasStateChange): void => {
		const changeMarker = createSaveMarker(change.revision, change.document);
		if (!queuedMarker || compareSaveMarkers(changeMarker, queuedMarker) > 0) {
			queuedChange = change;
			queuedMarker = changeMarker;
		}

		if (debounceHandle !== null) {
			clearTimeout(debounceHandle);
		}

		debounceHandle = setTimeout(() => {
			debounceHandle = null;
			void flush().catch((error: unknown) => {
				onSaveError?.(error);
			});
		}, debounceMs);
	};

	const persistQueuedChanges = async (): Promise<void> => {
		while (queuedChange && queuedMarker) {
			const changeToSave = queuedChange;
			const markerToSave = queuedMarker;
			const saveScopeRevision = scopeRevision;
			queuedChange = null;
			queuedMarker = null;

			if (lastSavedMarker && compareSaveMarkers(markerToSave, lastSavedMarker) <= 0) {
				continue;
			}

			savingScopeRevision = saveScopeRevision;
			try {
				await persistenceAdapter.saveDocument(changeToSave.document);
			} catch (error) {
				if (saveScopeRevision !== scopeRevision) {
					onSaveError?.(error);
					continue;
				}
				if (!queuedMarker || compareSaveMarkers(markerToSave, queuedMarker) > 0) {
					queuedChange = changeToSave;
					queuedMarker = markerToSave;
				}
				throw error;
			} finally {
				savingScopeRevision = null;
			}
			if (saveScopeRevision === scopeRevision) {
				lastSavedMarker = markerToSave;
				onSaveSuccess?.();
			}
		}
	};

	const flush = (): Promise<void> => {
		if (debounceHandle !== null) {
			clearTimeout(debounceHandle);
			debounceHandle = null;
		}
		if (!activeSave) {
			activeSave = Promise.resolve().then(persistQueuedChanges).finally(() => {
				activeSave = null;
			});
		}
		return activeSave;
	};

	const reset = (): void => {
		scopeRevision += 1;
		queuedChange = null;
		queuedMarker = null;
		lastSavedMarker = null;
		if (debounceHandle !== null) {
			clearTimeout(debounceHandle);
			debounceHandle = null;
		}
	};

	return {
		enqueueChange, flush, reset,
		hasPendingChanges: () => queuedChange !== null || savingScopeRevision === scopeRevision,
	};
}

function createSaveMarker(revision: number, document: CanvasDocumentV1): SaveMarker {
	return {
		revision,
		updatedAt: document.metadata.updatedAt,
	};
}

function compareSaveMarkers(left: SaveMarker, right: SaveMarker): number {
	if (left.revision !== right.revision) {
		return left.revision - right.revision;
	}

	const leftTimestamp = Date.parse(left.updatedAt);
	const rightTimestamp = Date.parse(right.updatedAt);
	if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp)) {
		if (leftTimestamp !== rightTimestamp) {
			return leftTimestamp - rightTimestamp;
		}
	}

	if (left.updatedAt === right.updatedAt) {
		return 0;
	}

	return left.updatedAt > right.updatedAt ? 1 : -1;
}
