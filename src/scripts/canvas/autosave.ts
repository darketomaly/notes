import type { CanvasDocumentV1 } from "./document";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import type { CanvasStateChange } from "./state";

export interface CanvasAutosaveController {
	enqueueChange: (change: CanvasStateChange) => void;
}

export interface CreateCanvasAutosaveControllerOptions {
	persistenceAdapter: CanvasDocumentPersistenceAdapter;
	debounceMs?: number;
	onSaveError?: (error: unknown) => void;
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
}: CreateCanvasAutosaveControllerOptions): CanvasAutosaveController {
	let queuedChange: CanvasStateChange | null = null;
	let queuedMarker: SaveMarker | null = null;
	let debounceHandle: ReturnType<typeof setTimeout> | null = null;
	let isSaving = false;
	let lastSavedMarker: SaveMarker | null = null;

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
			void persistQueuedChange();
		}, debounceMs);
	};

	const persistQueuedChange = async (): Promise<void> => {
		if (isSaving || !queuedChange || !queuedMarker) {
			return;
		}

		const changeToSave = queuedChange;
		const markerToSave = queuedMarker;
		queuedChange = null;
		queuedMarker = null;

		if (lastSavedMarker && compareSaveMarkers(markerToSave, lastSavedMarker) <= 0) {
			return;
		}

		isSaving = true;
		try {
			await persistenceAdapter.saveDocument(changeToSave.document);
			lastSavedMarker = markerToSave;
		} catch (error) {
			onSaveError?.(error);
		} finally {
			isSaving = false;
		}

		if (queuedChange && queuedMarker && compareSaveMarkers(queuedMarker, markerToSave) > 0) {
			void persistQueuedChange();
		}
	};

	return { enqueueChange };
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
