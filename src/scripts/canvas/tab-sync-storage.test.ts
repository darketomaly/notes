import { describe, expect, it, vi } from "vitest";
import { createCanvasDocumentSnapshot } from "./document";
import { createCanvasTabSyncController, type CreateCanvasTabSyncControllerOptions } from "./tab-sync";
import { TAB_SYNC_NOTICE_MAX_BYTES } from "./tab-sync-protocol";

function documentAt(second: number) {
	return createCanvasDocumentSnapshot({
		rootBoard: { id: "root", title: String(second), items: [], connections: [] },
		boardPathIds: ["root"],
		metadata: { ownerId: "7", workspaceId: "default", updatedAt: `2026-01-01T00:00:0${second}.000Z` },
	});
}

function harness(options: Partial<CreateCanvasTabSyncControllerOptions> = {}) {
	let scope = "user-a";
	let editing = false;
	let listener = (_event: { key: string | null; newValue: string | null }) => {};
	const storage = { setItem: vi.fn() };
	const load = vi.fn(async () => documentAt(3));
	const applied = vi.fn();
	const onError = vi.fn();
	const statuses: string[] = [];
	const controller = createCanvasTabSyncController({
		onRemoteDocument: applied,
		loadCommittedDocument: load,
		getScopeKey: () => scope,
		shouldDeferRemoteDocumentApply: () => editing,
		tabId: "local",
		createBroadcastChannel: () => null,
		storage,
		storageEventKey: "sync-key",
		storageEventTarget: {
			addEventListener: (_type, callback) => { listener = callback; },
			removeEventListener: () => {},
		},
		onStatusChange: (status) => { statuses.push(status); },
		onSyncError: onError,
		...options,
	});
	return {
		controller, storage, load, applied, onError, statuses,
		setScope: (value: string) => { scope = value; },
		setEditing: (value: boolean) => { editing = value; },
		receive: (sequence: number, scopeKey = scope) => listener({
			key: "sync-key",
			newValue: JSON.stringify({ version: 2, kind: "document-saved", tabId: "peer", eventId: `peer:${sequence}`, sequence, scopeKey }),
		}),
		receiveRaw: (value: unknown) => listener({ key: "sync-key", newValue: JSON.stringify(value) }),
	};
}

describe("bounded committed-state storage fallback", () => {
	it("stores only a bounded invalidation after a successful save, not the document", () => {
		const h = harness();
		const document = documentAt(1);
		document.rootBoard.items.push({
			id: "note", type: "note", x: 0, y: 0, typingBold: false, htmlContent: "private".repeat(100_000),
		});
		h.controller.publishChange({ reason: "document-mutation", revision: 1, document });
		expect(h.storage.setItem).not.toHaveBeenCalled();
		h.controller.notifyDocumentSaved();
		const serialized = h.storage.setItem.mock.calls[0][1];
		expect(new TextEncoder().encode(serialized).byteLength).toBeLessThanOrEqual(TAB_SYNC_NOTICE_MAX_BYTES);
		expect(JSON.parse(serialized)).not.toHaveProperty("document");
		expect(serialized).not.toContain("private");
		expect(h.statuses).toEqual(["saved-only"]);
	});

	it("reloads committed data once, ignoring duplicate, foreign, malformed and legacy snapshot events", async () => {
		const h = harness();
		h.receive(1, "different-user");
		h.receiveRaw({ version: 1, document: documentAt(9) });
		h.receiveRaw("x".repeat(TAB_SYNC_NOTICE_MAX_BYTES + 1));
		expect(h.load).not.toHaveBeenCalled();
		h.receive(2);
		h.receive(2);
		await vi.waitFor(() => expect(h.applied).toHaveBeenCalledOnce());
		expect(h.load).toHaveBeenCalledOnce();
		expect(h.applied.mock.calls[0][0].rootBoard.title).toBe("3");
		expect(h.storage.setItem).not.toHaveBeenCalled();
	});

	it("coalesces notices during editing and does not reload or apply until idle", async () => {
		const h = harness();
		h.setEditing(true);
		h.receive(1);
		h.receive(2);
		expect(h.controller.hasDeferredRemoteDocument()).toBe(true);
		expect(h.controller.flushDeferredRemoteDocument()).toBe(false);
		expect(h.load).not.toHaveBeenCalled();
		h.setEditing(false);
		expect(h.controller.flushDeferredRemoteDocument()).toBe(true);
		await vi.waitFor(() => expect(h.applied).toHaveBeenCalledOnce());
		expect(h.load).toHaveBeenCalledOnce();
	});

	it("allows only one load plus the newest queued notice", async () => {
		const h = harness();
		let release = (_document: ReturnType<typeof documentAt>) => {};
		h.load.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
		h.receive(1);
		h.receive(2);
		h.receive(3);
		expect(h.load).toHaveBeenCalledOnce();
		release(documentAt(1));
		await vi.waitFor(() => expect(h.load).toHaveBeenCalledTimes(2));
		expect(h.applied.mock.calls.map(([document]) => document.rootBoard.title)).toEqual(["1", "3"]);
	});

	it("observes one committed read while editing, then defers its application without rereading", async () => {
		let editing = true;
		const observed = vi.fn();
		const h = harness({
			shouldDeferCommittedDocumentRead: () => false,
			shouldDeferRemoteDocumentApply: () => editing,
			onRemoteDocumentObserved: observed,
		});
		h.receive(1);
		await vi.waitFor(() => expect(observed).toHaveBeenCalledOnce());
		expect(h.controller.hasDeferredRemoteDocument()).toBe(true);
		expect(h.controller.flushDeferredRemoteDocument()).toBe(false);
		expect(h.load).toHaveBeenCalledOnce();
		expect(h.applied).not.toHaveBeenCalled();
		editing = false;
		expect(h.controller.flushDeferredRemoteDocument()).toBe(true);
		expect(h.applied).toHaveBeenCalledOnce();
		expect(h.load).toHaveBeenCalledOnce();
	});

	it("discards in-flight and deferred data when its scope changes", async () => {
		const h = harness();
		let release = (_document: ReturnType<typeof documentAt>) => {};
		h.load.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
		h.receive(1);
		h.receive(2);
		h.setScope("user-b");
		release(documentAt(9));
		await vi.waitFor(() => expect(h.controller.hasDeferredRemoteDocument()).toBe(false));
		expect(h.applied).not.toHaveBeenCalled();
		h.receive(3);
		await vi.waitFor(() => expect(h.applied).toHaveBeenCalledOnce());
		expect(h.applied.mock.calls[0][0].rootBoard.title).toBe("3");
	});

	it("does not apply a reload that races with a local mutation", async () => {
		const h = harness();
		let release = (_document: ReturnType<typeof documentAt>) => {};
		h.load.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
		h.receive(1);
		h.setEditing(true);
		h.controller.publishChange({ reason: "document-mutation", revision: 1, document: documentAt(5) });
		release(documentAt(3));
		await vi.waitFor(() => expect(h.controller.hasDeferredRemoteDocument()).toBe(true));
		expect(h.applied).not.toHaveBeenCalled();
		h.setEditing(false);
		h.controller.flushDeferredRemoteDocument();
		await vi.waitFor(() => expect(h.load).toHaveBeenCalledTimes(2));
		expect(h.applied).not.toHaveBeenCalled();
	});

	it("rejects stale committed content relative to the hydrated document", async () => {
		const h = harness({ getCurrentDocumentUpdatedAt: () => documentAt(5).metadata.updatedAt });
		h.receive(1);
		await vi.waitFor(() => expect(h.load).toHaveBeenCalledOnce());
		await Promise.resolve();
		expect(h.applied).not.toHaveBeenCalled();
	});

	it("handles constructor and send failures using the after-save fallback", () => {
		for (const failAt of ["constructor", "send"]) {
			const h = harness({
				createBroadcastChannel: () => {
					if (failAt === "constructor") throw new Error("Broadcast denied.");
					return {
						postMessage: () => { throw new Error("Broadcast failed."); },
						addEventListener: () => {},
						removeEventListener: () => {},
					};
				},
			});
			h.controller.publishChange({ reason: "document-mutation", revision: 1, document: documentAt(1) });
			h.controller.notifyDocumentSaved();
			expect(h.storage.setItem).toHaveBeenCalledOnce();
			expect(h.statuses.at(-1)).toBe("saved-only");
			expect(h.onError).not.toHaveBeenCalled();
		}
	});

	it("reports unavailable storage once per failure episode and can recover", () => {
		const h = harness();
		h.storage.setItem.mockImplementation(() => { throw new Error("Quota exceeded."); });
		h.controller.notifyDocumentSaved();
		h.controller.notifyDocumentSaved();
		expect(h.onError).toHaveBeenCalledOnce();
		expect(h.statuses.at(-1)).toBe("unavailable");
		h.storage.setItem.mockImplementation(() => {});
		h.controller.notifyDocumentSaved();
		expect(h.statuses.at(-1)).toBe("saved-only");
	});

	it("reports reload failure without retry loops or repeated error spam", async () => {
		const h = harness();
		h.load.mockRejectedValue(new Error("Cloud offline."));
		h.receive(1);
		await vi.waitFor(() => expect(h.onError).toHaveBeenCalledOnce());
		h.receive(2);
		await vi.waitFor(() => expect(h.load).toHaveBeenCalledTimes(2));
		expect(h.onError).toHaveBeenCalledOnce();
		expect(h.statuses.at(-1)).toBe("unavailable");
		h.load.mockResolvedValue(documentAt(3));
		h.receive(3);
		await vi.waitFor(() => expect(h.statuses.at(-1)).toBe("saved-only"));
	});

	it("does not write oversized notices or accept unbounded storage events", () => {
		const h = harness({ getScopeKey: () => "界".repeat(1_000) });
		h.controller.notifyDocumentSaved();
		h.controller.notifyDocumentSaved();
		expect(h.storage.setItem).not.toHaveBeenCalled();
		expect(h.onError).toHaveBeenCalledOnce();
	});

	it("does not carry a previous scope's reload failure into the next scope", async () => {
		const h = harness();
		h.load.mockRejectedValueOnce(new Error("Previous scope failed."));
		h.receive(1);
		await vi.waitFor(() => expect(h.statuses.at(-1)).toBe("unavailable"));
		h.setScope("user-b");
		expect(h.controller.hasDeferredRemoteDocument()).toBe(false);
		expect(h.statuses.at(-1)).toBe("saved-only");
		h.receive(1);
		await vi.waitFor(() => expect(h.applied).toHaveBeenCalledOnce());
	});
});
