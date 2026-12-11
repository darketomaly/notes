import type { CanvasDocumentV1 } from "./document";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import type { CanvasStateChange, CanvasStateMutationMarker } from "./state";
import { CanvasCloudRetryExhaustedError } from "./cloud-requests";

export interface CanvasAutosaveController {
	enqueueChange: (change: CanvasStateChange | CanvasAutosaveDeferredChange) => void;
	flush: () => Promise<void>;
	reset: () => void;
	hasPendingChanges: () => boolean;
	retryPending: () => Promise<void>;
}

export interface CanvasAutosaveDeferredChange extends CanvasStateMutationMarker {
	capture: () => CanvasStateChange;
}

export interface CreateCanvasAutosaveControllerOptions {
	persistenceAdapter: CanvasDocumentPersistenceAdapter;
	debounceMs?: number;
	maxWaitMs?: number;
	onSaveError?: (error: unknown) => void;
	onSaveSuccess?: () => void;
}

interface SaveMarker {
	revision: number;
	updatedAt: string;
}

const DEFAULT_CANVAS_AUTOSAVE_DEBOUNCE_MS = 450;
const DEFAULT_CANVAS_AUTOSAVE_MAX_WAIT_MS = 2_000;

export function createCanvasAutosaveController({
	persistenceAdapter,
	debounceMs = DEFAULT_CANVAS_AUTOSAVE_DEBOUNCE_MS,
	maxWaitMs = DEFAULT_CANVAS_AUTOSAVE_MAX_WAIT_MS,
	onSaveError,
	onSaveSuccess,
}: CreateCanvasAutosaveControllerOptions): CanvasAutosaveController {
	let queuedChange: CanvasStateChange | CanvasAutosaveDeferredChange | null = null;
	let queuedMarker: SaveMarker | null = null;
	let debounceHandle: ReturnType<typeof setTimeout> | null = null;
	let maxWaitHandle: ReturnType<typeof setTimeout> | null = null;
	let activeSave: Promise<void> | null = null;
	let lastSavedMarker: SaveMarker | null = null;
	let scopeRevision = 0;
	let savingScopeRevision: number | null = null;
	let scopeController = new AbortController();
	let retryExhausted = false;

	const clearTimers = (): void => {
		if (debounceHandle !== null) clearTimeout(debounceHandle);
		if (maxWaitHandle !== null) clearTimeout(maxWaitHandle);
		debounceHandle = null;
		maxWaitHandle = null;
	};

	const scheduleFlush = (): void => {
		void flush().catch((error: unknown) => {
			onSaveError?.(error);
		});
	};

	const enqueueChange = (change: CanvasStateChange | CanvasAutosaveDeferredChange): void => {
		const changeMarker = {
			revision: change.revision,
			updatedAt: "document" in change ? change.document.metadata.updatedAt : change.updatedAt,
		};
		if (!queuedMarker || compareSaveMarkers(changeMarker, queuedMarker) > 0) {
			queuedChange = change;
			queuedMarker = changeMarker;
		}

		if (debounceHandle !== null) {
			clearTimeout(debounceHandle);
		}

		debounceHandle = setTimeout(scheduleFlush, debounceMs);
		maxWaitHandle ??= setTimeout(scheduleFlush, maxWaitMs);
	};

	const persistQueuedChanges = async (): Promise<void> => {
		while (queuedChange && queuedMarker) {
			const pendingChange = queuedChange;
			let changeToSave: CanvasStateChange | null = null;
			let markerToSave = queuedMarker;
			const saveScopeRevision = scopeRevision;
			queuedChange = null;
			queuedMarker = null;
			clearTimers();

			savingScopeRevision = saveScopeRevision;
			try {
				changeToSave = "capture" in pendingChange ? pendingChange.capture() : pendingChange;
				markerToSave = createSaveMarker(changeToSave.revision, changeToSave.document);
				if (lastSavedMarker && compareSaveMarkers(markerToSave, lastSavedMarker) <= 0) {
					continue;
				}
				await persistenceAdapter.saveDocument(changeToSave.document, scopeController.signal);
			} catch (error) {
				if (saveScopeRevision !== scopeRevision) {
					onSaveError?.(error);
					continue;
				}
				retryExhausted = error instanceof CanvasCloudRetryExhaustedError;
				if (!queuedMarker || compareSaveMarkers(markerToSave, queuedMarker) > 0) {
					queuedChange = changeToSave ?? pendingChange;
					queuedMarker = markerToSave;
				}
				throw error;
			} finally {
				savingScopeRevision = null;
			}
			if (saveScopeRevision === scopeRevision) {
				retryExhausted = false;
				lastSavedMarker = markerToSave;
				onSaveSuccess?.();
			}
		}
	};

	const flush = (): Promise<void> => {
		clearTimers();
		if (!activeSave) {
			activeSave = Promise.resolve().then(persistQueuedChanges).finally(() => {
				activeSave = null;
			});
		}
		return activeSave;
	};

	const reset = (): void => {
		scopeRevision += 1;
		scopeController.abort();
		scopeController = new AbortController();
		persistenceAdapter.cancelPending?.();
		retryExhausted = false;
		queuedChange = null;
		queuedMarker = null;
		lastSavedMarker = null;
		clearTimers();
	};

	return {
		enqueueChange, flush, reset,
		hasPendingChanges: () => queuedChange !== null || savingScopeRevision === scopeRevision,
		retryPending: async () => {
			if (!retryExhausted) return;
			try {
				await flush();
			} catch (error) {
				onSaveError?.(error);
				throw error;
			}
		},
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
