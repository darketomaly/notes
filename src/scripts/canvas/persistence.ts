import {
	parseCanvasDocument,
	serializeCanvasDocument,
	type CanvasDocumentV1,
} from "./document";
import {
	createFullCanvasDocumentAccessState,
	type CanvasDocumentAccessState,
} from "./cloud-persistence";
import type { CanvasCloudRequestPhase } from "./cloud-requests";

export interface CanvasDocumentSaveOptions {
	onProgress?: (phase: CanvasCloudRequestPhase) => void;
}

export interface CanvasDocumentPersistenceAdapter {
	loadDocument: (signal?: AbortSignal) => Promise<CanvasDocumentV1 | null>;
	saveDocument: (document: CanvasDocumentV1, signal?: AbortSignal, options?: CanvasDocumentSaveOptions) => Promise<void>;
	cancelPending?: () => void;
}

export interface CanvasDocumentStorage {
	getItem: (key: string) => string | null;
	setItem: (key: string, value: string) => void;
}

export interface CreateDevelopmentCanvasDocumentPersistenceAdapterOptions {
	storage?: CanvasDocumentStorage;
	storageKey?: string;
}

export const DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY = "notes.canvas.document.development";
const inMemoryFallbackStorage = createInMemoryCanvasDocumentStorage();

export function createDevelopmentCanvasDocumentPersistenceAdapter({
	storage,
	storageKey = DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY,
}: CreateDevelopmentCanvasDocumentPersistenceAdapterOptions = {}): CanvasDocumentPersistenceAdapter & {
	getLastAccessState: () => CanvasDocumentAccessState;
} {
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
		getLastAccessState: () => createFullCanvasDocumentAccessState("development"),
	};
}

function resolveCanvasDocumentStorage(
	storage: CanvasDocumentStorage | undefined,
): CanvasDocumentStorage {
	if (storage) {
		return storage;
	}

	try {
		const globalStorageCandidate = (globalThis as { localStorage?: unknown }).localStorage;
		if (isCanvasDocumentStorage(globalStorageCandidate)) {
			return globalStorageCandidate;
		}
	} catch {
		// Some browsers can deny localStorage access in embedded/privacy contexts.
	}

	return inMemoryFallbackStorage;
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

function createInMemoryCanvasDocumentStorage(): CanvasDocumentStorage {
	const values = new Map<string, string>();
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
}
