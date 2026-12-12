import { describe, expect, it } from "vitest";
import { CANVAS_DOCUMENT_VERSION, MAX_CANVAS_ZOOM } from "./document";
import {
	DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY,
	createDevelopmentCanvasDocumentPersistenceAdapter,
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

describe("createDevelopmentCanvasDocumentPersistenceAdapter", () => {
	it("saves documents under the default storage key", async () => {
		const storage = createMemoryStorage();
		const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter({ storage });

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

		const serialized = storage.getItem(DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY);
		expect(serialized).not.toBeNull();
		expect(serialized).toContain(`"version":${CANVAS_DOCUMENT_VERSION}`);
	});

	it("loads null when nothing is stored", async () => {
		const storage = createMemoryStorage();
		const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter({ storage });

		await expect(persistenceAdapter.loadDocument()).resolves.toBeNull();
	});

	it("round-trips saved document snapshots", async () => {
		const storage = createMemoryStorage();
		const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter({ storage });

		const documentToPersist = {
			version: CANVAS_DOCUMENT_VERSION,
			rootBoard: {
				id: "root",
				title: "Home",
				items: [
					{
						id: "note-1",
						type: "note" as const,
						x: 100,
						y: 120,
						htmlContent: "Hello",
						typingBold: false,
					},
				],
				connections: [],
			},
			boardPathIds: ["root"],
			selectedItemIds: ["note-1"],
			camera: {
				x: 24,
				y: -36,
				zoom: 1.2,
			},
			metadata: {
				ownerId: "owner-1",
				workspaceId: "workspace-1",
				updatedAt: "2026-01-01T00:00:00.000Z",
			},
		};

		await persistenceAdapter.saveDocument(documentToPersist);
		const loaded = await persistenceAdapter.loadDocument();

		expect(loaded).toEqual(documentToPersist);
	});

	it("loads through parse/migration/normalization boundary", async () => {
		const storage = createMemoryStorage();
		storage.setItem(
			DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY,
			JSON.stringify({
				version: 0,
				rootBoard: createRootBoardPayload(),
				boardPathIds: ["root"],
				selectedItemIds: [],
			}),
		);
		const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter({ storage });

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

	it("recovers malformed persisted references by normalizing on load", async () => {
		const storage = createMemoryStorage();
		storage.setItem(
			DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY,
			JSON.stringify({
				version: CANVAS_DOCUMENT_VERSION,
				rootBoard: {
					id: "root",
					title: "Home",
					items: [
						{
							id: "note-1",
							type: "note",
							x: 10,
							y: 10,
							htmlContent: "A",
							typingBold: false,
						},
					],
					connections: [{ id: "c-1", fromItemId: "ghost", toItemId: "note-1" }],
				},
				boardPathIds: ["root", "missing-board"],
				selectedItemIds: ["note-1", "ghost", "note-1"],
				camera: { x: 10, y: 20, zoom: 999 },
				metadata: {
					ownerId: null,
					workspaceId: "workspace-1",
					updatedAt: "invalid",
				},
			}),
		);
		const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter({ storage });

		const loaded = await persistenceAdapter.loadDocument();

		expect(loaded).not.toBeNull();
		if (!loaded) {
			return;
		}

		expect(loaded.boardPathIds).toEqual(["root"]);
		expect(loaded.selectedItemIds).toEqual(["note-1"]);
		expect(loaded.rootBoard.connections).toEqual([]);
		expect(loaded.camera).toEqual({
			x: 10,
			y: 20,
			zoom: MAX_CANVAS_ZOOM,
		});
		expect(loaded.metadata.updatedAt).toBe("1970-01-01T00:00:00.000Z");
	});

	it("returns null when stored payload is malformed", async () => {
		const storage = createMemoryStorage();
		storage.setItem(DEFAULT_DEVELOPMENT_CANVAS_DOCUMENT_STORAGE_KEY, "{not valid json");
		const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter({ storage });

		await expect(persistenceAdapter.loadDocument()).resolves.toBeNull();
	});

	it("falls back to in-memory storage when localStorage access is blocked", async () => {
		const originalLocalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			get: () => {
				throw new Error("localStorage unavailable");
			},
		});

		try {
			const persistenceAdapter = createDevelopmentCanvasDocumentPersistenceAdapter();
			const documentToPersist = {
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
			};

			await persistenceAdapter.saveDocument(documentToPersist);
			await expect(persistenceAdapter.loadDocument()).resolves.toEqual(documentToPersist);
		} finally {
			if (originalLocalStorageDescriptor) {
				Object.defineProperty(globalThis, "localStorage", originalLocalStorageDescriptor);
			} else {
				delete (globalThis as { localStorage?: unknown }).localStorage;
			}
		}
	});
});
