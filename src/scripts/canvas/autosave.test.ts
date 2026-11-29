import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocumentV1 } from "./document";
import { createCanvasAutosaveController } from "./autosave";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import type { CanvasStateChange } from "./state";

describe("createCanvasAutosaveController", () => {
	afterEach(() => {
		vi.useRealTimers();
	});

	it("debounces state changes and saves only the newest revision", async () => {
		vi.useFakeTimers();
		const persistedRevisions: number[] = [];
		const autosaveController = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: async (document) => {
					persistedRevisions.push(Number(document.rootBoard.title));
				},
			}),
			debounceMs: 200,
		});

		autosaveController.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		autosaveController.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		await vi.advanceTimersByTimeAsync(199);
		expect(persistedRevisions).toEqual([]);

		await vi.advanceTimersByTimeAsync(1);
		await Promise.resolve();

		expect(persistedRevisions).toEqual([2]);
	});

	it("persists the newest queued change after an older save resolves", async () => {
		vi.useFakeTimers();
		const persistedRevisions: number[] = [];
		let resolveFirstSave: (() => void) | null = null;
		const autosaveController = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: async (document) => {
					persistedRevisions.push(Number(document.rootBoard.title));
					if (document.rootBoard.title !== "1") {
						return;
					}

					await new Promise<void>((resolve) => {
						resolveFirstSave = resolve;
					});
				},
			}),
			debounceMs: 100,
		});

		autosaveController.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		await vi.advanceTimersByTimeAsync(100);
		await Promise.resolve();
		expect(persistedRevisions).toEqual([1]);

		autosaveController.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		await vi.advanceTimersByTimeAsync(100);
		await Promise.resolve();
		expect(persistedRevisions).toEqual([1]);

		resolveFirstSave?.();
		await Promise.resolve();
		await Promise.resolve();

		expect(persistedRevisions).toEqual([1, 2]);
	});

	it("uses timestamp guard for same-revision updates", async () => {
		vi.useFakeTimers();
		const savedTimestamps: string[] = [];
		const autosaveController = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: async (document) => {
					savedTimestamps.push(document.metadata.updatedAt);
				},
			}),
			debounceMs: 120,
		});

		autosaveController.enqueueChange(
			createStateChange(4, "2026-01-01T00:00:00.000Z", "2026-01-01T00:00:00.000Z"),
		);
		autosaveController.enqueueChange(
			createStateChange(4, "2026-01-01T00:00:01.000Z", "2026-01-01T00:00:01.000Z"),
		);
		await vi.advanceTimersByTimeAsync(120);
		await Promise.resolve();

		expect(savedTimestamps).toEqual(["2026-01-01T00:00:01.000Z"]);
	});
});

function createPersistenceAdapter({
	saveDocument,
}: {
	saveDocument: CanvasDocumentPersistenceAdapter["saveDocument"];
}): CanvasDocumentPersistenceAdapter {
	return {
		loadDocument: async () => null,
		saveDocument,
	};
}

function createStateChange(
	revision: number,
	updatedAt: string,
	documentUpdatedAt = updatedAt,
): CanvasStateChange {
	return {
		reason: "transaction-commit",
		revision,
		document: createDocumentSnapshot(documentUpdatedAt, String(revision)),
	};
}

function createDocumentSnapshot(updatedAt: string, title: string): CanvasDocumentV1 {
	return {
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard: {
			id: "root",
			title,
			items: [],
			connections: [],
		},
		boardPathIds: ["root"],
		selectedItemIds: [],
		metadata: {
			ownerId: null,
			workspaceId: null,
			updatedAt,
		},
	};
}
