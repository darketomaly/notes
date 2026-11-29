import {
	parseCanvasDocument,
	serializeCanvasDocument,
	type CanvasDocumentV1,
} from "./document";

export interface CanvasDocumentPersistenceAdapter {
	loadDocument: () => Promise<CanvasDocumentV1 | null>;
	saveDocument: (document: CanvasDocumentV1) => Promise<void>;
}

export interface CanvasDocumentStorage {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
}

export interface CreateLocalCanvasDocumentPersistenceAdapterOptions {
	storage?: CanvasDocumentStorage;
	storageKey?: string;
}

export const DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY = "notes.canvas.document";

export function createLocalCanvasDocumentPersistenceAdapter({
	storage,
	storageKey = DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY,
}: CreateLocalCanvasDocumentPersistenceAdapterOptions = {}): CanvasDocumentPersistenceAdapter {
	const resolvedStorage = resolveCanvasDocumentStorage(storage);

	return {
		loadDocument: async () => {
			const serializedDocument = resolvedStorage.getItem(storageKey);
			if (serializedDocument === null) {
				return null;
			}
			return parseCanvasDocument(serializedDocument);
		},
		saveDocument: async (document) => {
			resolvedStorage.setItem(storageKey, serializeCanvasDocument(document));
		},
	};
}

function resolveCanvasDocumentStorage(
	storage: CanvasDocumentStorage | undefined,
): CanvasDocumentStorage {
	if (storage) {
		return storage;
	}

	const globalStorageCandidate = (globalThis as { localStorage?: unknown }).localStorage;
	if (!isCanvasDocumentStorage(globalStorageCandidate)) {
		throw new Error(
			"Canvas local persistence requires a Storage-compatible localStorage implementation.",
		);
	}

	return globalStorageCandidate;
}

function isCanvasDocumentStorage(value: unknown): value is CanvasDocumentStorage {
	if (typeof value !== "object" || value === null) {
		return false;
	}

	return (
		typeof (value as { getItem?: unknown }).getItem === "function" &&
		typeof (value as { setItem?: unknown }).setItem === "function"
	);
}
