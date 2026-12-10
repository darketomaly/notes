import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocumentV1 } from "./document";
import { createCanvasAutosaveController } from "./autosave";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import type { CanvasStateChange } from "./state";
import { CanvasCloudRetryExhaustedError } from "./cloud-requests";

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

	it("flushes debounced changes immediately without saving them again later", async () => {
		vi.useFakeTimers();
		const saveDocument = vi.fn(async () => {});
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument }),
			debounceMs: 200,
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));

		await controller.flush();
		expect(saveDocument).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(200);
		await controller.flush();
		expect(saveDocument).toHaveBeenCalledOnce();
	});

	it("flush waits for an in-flight save and drains newer queued edits before resolving", async () => {
		vi.useFakeTimers();
		let releaseSave = () => {};
		const blockedSave = new Promise<void>((resolve) => { releaseSave = resolve; });
		const revisions: string[] = [];
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: async (document) => {
					revisions.push(document.rootBoard.title);
					if (revisions.length === 1) {
						await blockedSave;
					}
				},
			}),
			debounceMs: 100,
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		await vi.advanceTimersByTimeAsync(100);
		controller.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		let flushed = false;
		const flushing = controller.flush().then(() => { flushed = true; });
		await Promise.resolve();
		expect(flushed).toBe(false);

		releaseSave();
		await flushing;
		expect(revisions).toEqual(["1", "2"]);
	});

	it("rejects a failed flush and retains the unsaved change for retry", async () => {
		const failure = new Error("Storage unavailable.");
		const saveDocument = vi.fn()
			.mockRejectedValueOnce(failure)
			.mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument }),
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));

		await expect(controller.flush()).rejects.toBe(failure);
		await controller.flush();
		expect(saveDocument).toHaveBeenCalledTimes(2);
		expect(saveDocument.mock.calls[0]).toEqual(saveDocument.mock.calls[1]);
	});

	it("reports background save failures through the existing error callback", async () => {
		vi.useFakeTimers();
		const failure = new Error("Storage unavailable.");
		const onSaveError = vi.fn();
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: async () => { throw failure; },
			}),
			debounceMs: 100,
			onSaveError,
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));

		await vi.advanceTimersByTimeAsync(100);
		expect(onSaveError).toHaveBeenCalledExactlyOnceWith(failure);
	});

	it("discards pending saves when authentication changes", async () => {
		vi.useFakeTimers();
		const saveDocument = vi.fn(async () => {});
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument }),
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		controller.reset();
		await vi.runAllTimersAsync();
		await controller.flush();

		expect(saveDocument).not.toHaveBeenCalled();
	});

	it("does not requeue an old scope's failed in-flight save after reset", async () => {
		let rejectSave = (_error: Error) => {};
		const pending = new Promise<void>((_resolve, reject) => { rejectSave = reject; });
		const saveDocument = vi.fn(() => pending);
		const onSaveError = vi.fn();
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument }),
			onSaveError,
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const flushing = controller.flush();
		await Promise.resolve();
		controller.reset();
		const failure = new Error("Previous session ended.");
		rejectSave(failure);
		await flushing;
		await controller.flush();

		expect(saveDocument).toHaveBeenCalledOnce();
		expect(onSaveError).toHaveBeenCalledWith(failure);
	});

	it("notifies tab sync only after current-scope persistence succeeds", async () => {
		let release = () => {};
		const pending = new Promise<void>((resolve) => { release = resolve; });
		const onSaveSuccess = vi.fn();
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument: () => pending }),
			onSaveSuccess,
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const flushing = controller.flush();
		await Promise.resolve();
		expect(controller.hasPendingChanges()).toBe(true);
		expect(onSaveSuccess).not.toHaveBeenCalled();
		controller.reset();
		expect(controller.hasPendingChanges()).toBe(false);
		release();
		await flushing;
		expect(onSaveSuccess).not.toHaveBeenCalled();
		controller.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		await controller.flush();
		expect(onSaveSuccess).toHaveBeenCalledOnce();
		expect(controller.hasPendingChanges()).toBe(false);
	});

	it("does not publish an invalidation for a failed save", async () => {
		const onSaveSuccess = vi.fn();
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument: async () => { throw new Error("Offline."); } }),
			onSaveSuccess,
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		await expect(controller.flush()).rejects.toThrow("Offline.");
		expect(controller.hasPendingChanges()).toBe(true);
		expect(onSaveSuccess).not.toHaveBeenCalled();
	});

	it("resumes exhausted transient work without an edit but does not automatically retry permanent errors", async () => {
		const exhausted = new CanvasCloudRetryExhaustedError(new TypeError("Offline."), 8);
		const permanent = new Error("Invalid document.");
		const saveDocument = vi.fn().mockRejectedValueOnce(exhausted)
			.mockResolvedValueOnce(undefined).mockRejectedValueOnce(permanent);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		await expect(controller.flush()).rejects.toBe(exhausted);
		await controller.retryPending();
		expect(controller.hasPendingChanges()).toBe(false);
		controller.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		await expect(controller.flush()).rejects.toBe(permanent);
		await controller.retryPending();
		expect(saveDocument).toHaveBeenCalledTimes(3);
		expect(controller.hasPendingChanges()).toBe(true);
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
