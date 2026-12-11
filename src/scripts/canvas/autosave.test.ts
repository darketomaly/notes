import { afterEach, describe, expect, it, vi } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocumentV1 } from "./document";
import { createCanvasAutosaveController, type CanvasAutosaveState } from "./autosave";
import type { CanvasDocumentPersistenceAdapter } from "./persistence";
import type { CanvasStateChange } from "./state";
import { CanvasCloudRetryExhaustedError } from "./cloud-requests";
import { createCanvasStateController } from "./state";
import * as documentModule from "./document";

describe("createCanvasAutosaveController", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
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
		const firstSave = Promise.withResolvers<void>();
		const autosaveController = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: async (document) => {
					persistedRevisions.push(Number(document.rootBoard.title));
					if (document.rootBoard.title !== "1") {
						return;
					}

					await firstSave.promise;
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

		firstSave.resolve();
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
		expect(saveDocument.mock.calls[0].slice(0, 2)).toEqual(saveDocument.mock.calls[1].slice(0, 2));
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

	it("starts a save within two seconds of continuous changes and resets the next batch deadline", async () => {
		vi.useFakeTimers();
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>().mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		for (let revision = 1; revision <= 10; revision += 1) {
			controller.enqueueChange(createStateChange(revision, "2026-01-01T00:00:00.000Z"));
			if (revision < 10) await vi.advanceTimersByTimeAsync(200);
		}
		await vi.advanceTimersByTimeAsync(199);
		expect(saveDocument).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(1);
		expect(saveDocument).toHaveBeenCalledOnce();
		expect(saveDocument.mock.calls[0][0].rootBoard.title).toBe("10");
		controller.enqueueChange(createStateChange(11, "2026-01-01T00:00:01.000Z"));
		await vi.advanceTimersByTimeAsync(449);
		expect(saveDocument).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(1);
		expect(saveDocument).toHaveBeenCalledTimes(2);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("marks inputs immediately but captures only one full document for a continuous batch", async () => {
		vi.useFakeTimers();
		const capture = vi.spyOn(documentModule, "createCanvasDocumentSnapshot");
		const onDidChange = vi.fn();
		const state = createCanvasStateController({ selectedItemIds: new Set(), onDidChange });
		capture.mockClear();
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>().mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		for (let revision = 1; revision <= 10; revision += 1) {
			state.currentBoard().title = String(revision);
			controller.enqueueChange({
				...state.markDocumentMutation(),
				capture: () => ({
					reason: "document-mutation", revision: state.getRevision(), document: state.createDocumentSnapshot(),
				}),
			});
			if (revision < 10) await vi.advanceTimersByTimeAsync(200);
		}
		expect(controller.hasPendingChanges()).toBe(true);
		expect(capture).not.toHaveBeenCalled();
		expect(onDidChange).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(200);
		expect(capture).toHaveBeenCalledOnce();
		expect(saveDocument.mock.calls[0][0].rootBoard.title).toBe("10");
		expect(controller.hasPendingChanges()).toBe(false);
	});

	it("captures only the newest queued input after an in-flight save completes", async () => {
		vi.useFakeTimers();
		const firstSave = Promise.withResolvers<void>();
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>()
			.mockReturnValueOnce(firstSave.promise).mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const active = controller.flush();
		await vi.advanceTimersByTimeAsync(0);
		const superseded = vi.fn(() => createStateChange(2, "2026-01-01T00:00:01.000Z"));
		const latest = vi.fn(() => createStateChange(3, "2026-01-01T00:00:02.000Z"));
		controller.enqueueChange({ revision: 2, updatedAt: "2026-01-01T00:00:01.000Z", capture: superseded });
		controller.enqueueChange({ revision: 3, updatedAt: "2026-01-01T00:00:02.000Z", capture: latest });
		expect(latest).not.toHaveBeenCalled();
		firstSave.resolve();
		await active;
		expect(superseded).not.toHaveBeenCalled();
		expect(latest).toHaveBeenCalledOnce();
		expect(saveDocument.mock.calls.map(([document]) => document.rootBoard.title)).toEqual(["1", "3"]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("retains the captured immutable input snapshot after a failed save", async () => {
		const failure = new Error("Synthetic failed save.");
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>()
			.mockRejectedValueOnce(failure).mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		const change = createStateChange(1, "2026-01-01T00:00:00.000Z");
		const capture = vi.fn(() => change);
		controller.enqueueChange({ revision: 1, updatedAt: change.document.metadata.updatedAt, capture });
		await expect(controller.flush()).rejects.toBe(failure);
		await controller.flush();
		expect(capture).toHaveBeenCalledOnce();
		expect(saveDocument.mock.calls[0][0]).toBe(change.document);
		expect(saveDocument.mock.calls[1][0]).toBe(change.document);
	});

	it("discards deferred input and both timers on a scope reset", async () => {
		vi.useFakeTimers();
		const capture = vi.fn(() => createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const saveDocument = vi.fn(async () => {});
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		controller.enqueueChange({ revision: 1, updatedAt: "2026-01-01T00:00:00.000Z", capture });
		controller.reset();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(capture).not.toHaveBeenCalled();
		expect(saveDocument).not.toHaveBeenCalled();
		expect(controller.hasPendingChanges()).toBe(false);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("never reports Saved for an older acknowledgement while newer input is pending", async () => {
		vi.useFakeTimers();
		const first = Promise.withResolvers<void>();
		const second = Promise.withResolvers<void>();
		const states: CanvasAutosaveState[] = [];
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>()
			.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument }), onStateChange: (state) => states.push(state),
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		expect(controller.getState()).toMatchObject({ phase: "unsaved", dirty: true, revision: 1 });
		const flushing = controller.flush();
		await vi.advanceTimersByTimeAsync(0);
		controller.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		first.resolve();
		await vi.advanceTimersByTimeAsync(0);
		expect(saveDocument).toHaveBeenCalledTimes(2);
		expect(controller.getState()).toMatchObject({ phase: "saving", dirty: true, revision: 2, acknowledgedRevision: 1 });
		expect(states.some((state) => state.phase === "saved")).toBe(false);
		second.resolve();
		await flushing;
		expect(controller.getState()).toMatchObject({ phase: "saved", dirty: false, revision: 2, acknowledgedRevision: 2 });
	});

	it("does not label discarded scope work or a peer-applied snapshot Saved", async () => {
		const pending = Promise.withResolvers<void>();
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({ saveDocument: () => pending.promise }),
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const flushing = controller.flush();
		await Promise.resolve();
		controller.reset();
		pending.resolve();
		await flushing;
		expect(controller.getState()).toMatchObject({ phase: "idle", dirty: false, acknowledgedRevision: null });
		controller.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		await controller.flush();
		controller.clearSavedStatus();
		expect(controller.getState()).toMatchObject({ phase: "idle", dirty: false });
	});

	it("keeps failed/disconnected work dirty until an explicit successful retry", async () => {
		const failure = new CanvasCloudRetryExhaustedError(new TypeError("Offline."), 8);
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>()
			.mockRejectedValueOnce(failure).mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		await expect(controller.flush()).rejects.toBe(failure);
		expect(controller.getState()).toMatchObject({ phase: "failed", dirty: true, error: failure });
		controller.setOnline(false);
		expect(controller.getState()).toMatchObject({ phase: "disconnected", dirty: true });
		controller.setOnline(true);
		expect(controller.getState().phase).toBe("failed");
		await controller.retry();
		expect(controller.getState()).toMatchObject({ phase: "saved", dirty: false, acknowledgedRevision: 1 });
	});

	it("serializes authorized retry preparation before writing and retains preparation failures", async () => {
		const authorize = Promise.withResolvers<void>();
		const saveDocument = vi.fn<CanvasDocumentPersistenceAdapter["saveDocument"]>().mockResolvedValue(undefined);
		const controller = createCanvasAutosaveController({ persistenceAdapter: createPersistenceAdapter({ saveDocument }) });
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const denied = new Error("Access revoked.");
		await expect(controller.retry(async () => { throw denied; })).rejects.toBe(denied);
		expect(controller.getState()).toMatchObject({ phase: "failed", dirty: true, error: denied });
		expect(saveDocument).not.toHaveBeenCalled();
		const retrying = controller.retry(() => authorize.promise);
		await Promise.resolve();
		controller.enqueueChange(createStateChange(2, "2026-01-01T00:00:01.000Z"));
		expect(controller.getState()).toMatchObject({ phase: "retrying", dirty: true });
		expect(saveDocument).not.toHaveBeenCalled();
		authorize.resolve();
		await retrying;
		expect(saveDocument.mock.calls[0][0].rootBoard.title).toBe("2");
		expect(controller.getState()).toMatchObject({ phase: "saved", dirty: false });
	});

	it("ignores outgoing request progress after a scope reset", async () => {
		const pending = Promise.withResolvers<void>();
		let report: NonNullable<import("./persistence").CanvasDocumentSaveOptions["onProgress"]> = () => {};
		const controller = createCanvasAutosaveController({
			persistenceAdapter: createPersistenceAdapter({
				saveDocument: (_document, _signal, options) => {
					report = options?.onProgress ?? report;
					report("retrying");
					return pending.promise;
				},
			}),
		});
		controller.enqueueChange(createStateChange(1, "2026-01-01T00:00:00.000Z"));
		const flushing = controller.flush();
		await Promise.resolve();
		expect(controller.getState().phase).toBe("retrying");
		controller.reset();
		report("requesting");
		expect(controller.getState().phase).toBe("idle");
		pending.resolve();
		await flushing;
		expect(controller.getState().phase).toBe("idle");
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
