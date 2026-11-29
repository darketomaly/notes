import { describe, expect, it } from "vitest";
import { CANVAS_DOCUMENT_VERSION } from "./document";
import {
	DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY,
	createLocalCanvasDocumentPersistenceAdapter,
	type CanvasDocumentStorage,
} from "./persistence";

function createMemoryStorage(): CanvasDocumentStorage {
	const values = new Map<string, string>();
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			values.set(key, value);
		},
	};
}

function createRootBoardPayload(): Record<string, unknown> {
	return {
		id: "root",
		title: "Home",
		items: [],
		connections: [],
	};
}

describe("createLocalCanvasDocumentPersistenceAdapter", () => {
	it("saves documents under the default storage key", async () => {
		const storage = createMemoryStorage();
		const persistenceAdapter = createLocalCanvasDocumentPersistenceAdapter({ storage });

		await persistenceAdapter.saveDocument({
			version: CANVAS_DOCUMENT_VERSION,
			rootBoard: {
				id: "root",
				title: "Home",
				items: [],
				connections: [],
			},
			boardPathIds: ["root"],
			selectedItemIds: [],
			metadata: {
				ownerId: null,
				workspaceId: null,
				updatedAt: "2026-01-01T00:00:00.000Z",
			},
		});

		const serialized = storage.getItem(DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY);
		expect(serialized).not.toBeNull();
		expect(serialized).toContain('"version":1');
	});

	it("loads null when nothing is stored", async () => {
		const storage = createMemoryStorage();
		const persistenceAdapter = createLocalCanvasDocumentPersistenceAdapter({ storage });

		await expect(persistenceAdapter.loadDocument()).resolves.toBeNull();
	});

	it("loads through parse/migration/normalization boundary", async () => {
		const storage = createMemoryStorage();
		storage.setItem(
			DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY,
			JSON.stringify({
				version: 0,
				rootBoard: createRootBoardPayload(),
				boardPathIds: ["root"],
				selectedItemIds: [],
			}),
		);
		const persistenceAdapter = createLocalCanvasDocumentPersistenceAdapter({ storage });

		const loaded = await persistenceAdapter.loadDocument();

		expect(loaded).not.toBeNull();
		if (!loaded) {
			return;
		}

		expect(loaded.version).toBe(CANVAS_DOCUMENT_VERSION);
		expect(loaded.metadata).toEqual({
			ownerId: null,
			workspaceId: null,
			updatedAt: "1970-01-01T00:00:00.000Z",
		});
	});

	it("returns null when stored payload is malformed", async () => {
		const storage = createMemoryStorage();
		storage.setItem(DEFAULT_LOCAL_CANVAS_DOCUMENT_STORAGE_KEY, "{not valid json");
		const persistenceAdapter = createLocalCanvasDocumentPersistenceAdapter({ storage });

		await expect(persistenceAdapter.loadDocument()).resolves.toBeNull();
	});
});
