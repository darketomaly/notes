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
	retry: (prepare?: () => Promise<void>) => Promise<void>;
	getState: () => CanvasAutosaveState;
	setOnline: (online: boolean) => void;
	clearSavedStatus: () => void;
}

export interface CanvasAutosaveState {
	phase: "idle" | "unsaved" | "saving" | "saved" | "retrying" | "disconnected" | "failed";
	dirty: boolean;
	revision: number | null;
	acknowledgedRevision: number | null;
	error: unknown;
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
	onStateChange?: (state: CanvasAutosaveState) => void;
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
	onStateChange,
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
	let latestMarker: SaveMarker | null = null;
	let lastError: unknown = null;
	let online = true;
	let retrying = false;
	let workingScopeRevision: number | null = null;
	let showSaved = false;

	const getState = (): CanvasAutosaveState => {
		const dirty = latestMarker !== null && (!lastSavedMarker || compareSaveMarkers(latestMarker, lastSavedMarker) > 0);
		const working = workingScopeRevision === scopeRevision || savingScopeRevision === scopeRevision;
		return {
			phase: !dirty ? (showSaved ? "saved" : "idle")
				: !online ? "disconnected" : lastError !== null ? "failed"
				: working ? (retrying ? "retrying" : "saving") : "unsaved",
			dirty,
			revision: latestMarker?.revision ?? null,
			acknowledgedRevision: lastSavedMarker?.revision ?? null,
			error: lastError,
		};
	};
	const emitState = (): void => { onStateChange?.(getState()); };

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
		if (latestMarker && compareSaveMarkers(changeMarker, latestMarker) <= 0) return;
		latestMarker = changeMarker;
		lastError = null;
		if (!queuedMarker || compareSaveMarkers(changeMarker, queuedMarker) > 0) {
			queuedChange = change;
			queuedMarker = changeMarker;
		}

		if (debounceHandle !== null) {
			clearTimeout(debounceHandle);
		}

		debounceHandle = setTimeout(scheduleFlush, debounceMs);
		maxWaitHandle ??= setTimeout(scheduleFlush, maxWaitMs);
		emitState();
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
			retrying = false;
			emitState();
			try {
				changeToSave = "capture" in pendingChange ? pendingChange.capture() : pendingChange;
				markerToSave = createSaveMarker(changeToSave.revision, changeToSave.document);
				if (lastSavedMarker && compareSaveMarkers(markerToSave, lastSavedMarker) <= 0) {
					continue;
				}
				if (!latestMarker || compareSaveMarkers(markerToSave, latestMarker) > 0) latestMarker = markerToSave;
				await persistenceAdapter.saveDocument(changeToSave.document, scopeController.signal, {
					onProgress: (phase) => {
						if (saveScopeRevision !== scopeRevision) return;
						retrying = phase === "retrying";
						emitState();
					},
				});
			} catch (error) {
				if (saveScopeRevision !== scopeRevision) {
					onSaveError?.(error);
					continue;
				}
				retryExhausted = error instanceof CanvasCloudRetryExhaustedError;
				lastError = error;
				if (!queuedMarker || compareSaveMarkers(markerToSave, queuedMarker) > 0) {
					queuedChange = changeToSave ?? pendingChange;
					queuedMarker = markerToSave;
				}
				emitState();
				throw error;
			} finally {
				savingScopeRevision = null;
			}
			if (saveScopeRevision === scopeRevision) {
				retryExhausted = false;
				lastSavedMarker = markerToSave;
				lastError = null;
				showSaved = true;
				onSaveSuccess?.();
				emitState();
			}
		}
	};

	const flush = (prepare?: () => Promise<void>): Promise<void> => {
		clearTimers();
		if (!activeSave) {
			const flushScopeRevision = scopeRevision;
			workingScopeRevision = flushScopeRevision;
			retrying = Boolean(prepare);
			lastError = null;
			activeSave = Promise.resolve().then(async () => {
				if (prepare) {
					await prepare();
					if (flushScopeRevision !== scopeRevision) return;
				}
				await persistQueuedChanges();
			}).catch((error: unknown) => {
				if (flushScopeRevision === scopeRevision) {
					lastError = error;
					emitState();
				}
				throw error;
			}).finally(() => {
				activeSave = null;
				workingScopeRevision = null;
				retrying = false;
				emitState();
				if (queuedChange && flushScopeRevision !== scopeRevision) scheduleFlush();
			});
			emitState();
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
		latestMarker = null;
		lastError = null;
		showSaved = false;
		retrying = false;
		clearTimers();
		emitState();
	};

	return {
		enqueueChange, flush: () => flush(), reset, getState,
		retry: (prepare) => queuedChange || savingScopeRevision === scopeRevision ? flush(prepare) : Promise.resolve(),
		setOnline: (value) => {
			if (online === value) return;
			online = value;
			emitState();
		},
		clearSavedStatus: () => { showSaved = false; emitState(); },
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
