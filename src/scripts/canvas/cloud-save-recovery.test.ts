import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	CanvasCloudConflictError, createAuthAwareCanvasDocumentPersistenceAdapter,
	createCanvasCloudDocumentPersistenceAdapter,
} from "./cloud-persistence";
import { createCanvasAutosaveController } from "./autosave";
import { CanvasCloudRetryExhaustedError, type CanvasFetch } from "./cloud-requests";
import { createCanvasDocumentSnapshot, type CanvasDocument } from "./document";

function document(title: string): CanvasDocument {
	return createCanvasDocumentSnapshot({
		rootBoard: { id: "home", title, items: [], connections: [] }, boardPathIds: ["home"],
	});
}

interface Write {
	saveId: string;
	baseVersion: number;
	document: CanvasDocument;
}

function server() {
	let stored = document("Initial");
	let version = 1;
	let receipt = "";
	let loseResponse = false;
	let unavailable = false;
	const requests: Write[] = [];
	const fetchImpl: CanvasFetch = vi.fn(async (_url, init) => {
		if (init?.method !== "PUT") return new Response(JSON.stringify({ version, document: stored }));
		const write: Write = JSON.parse(String(init.body));
		requests.push(write);
		if (unavailable) return new Response(null, { status: 503 });
		if (write.saveId === receipt && write.baseVersion + 1 === version) {
			return new Response(JSON.stringify({ version, saveId: receipt, document: stored }));
		}
		if (write.baseVersion !== version) {
			return new Response(JSON.stringify({ error: "version_conflict", current: { version, document: stored } }), { status: 409 });
		}
		stored = write.document;
		receipt = write.saveId;
		version += 1;
		if (loseResponse) {
			loseResponse = false;
			throw new TypeError("Synthetic lost acknowledgement.");
		}
		return new Response(JSON.stringify({ version, saveId: receipt, document: stored }));
	});
	return {
		fetchImpl, requests, stored: () => stored, version: () => version,
		loseResponse: () => { loseResponse = true; },
		unavailable: (value: boolean) => { unavailable = value; },
		remoteWrite: () => { stored = document("Remote"); version += 1; receipt = "other-save"; },
	};
}

describe("safe cloud save recovery", () => {
	beforeEach(() => { vi.spyOn(Math, "random").mockReturnValue(0.5); });
	afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

	it.each(["upload", "body", "utf8"])("does not interrupt a large save during its %s budget", async (stage) => {
		vi.useFakeTimers();
		const local = document("Large save");
		local.rootBoard.items.push({
			id: "large-note", type: "note", x: 0, y: 0, typingBold: false,
			htmlContent: stage === "utf8" ? "\u754c".repeat(600_000) : "x".repeat(3 * 1024 * 1024),
		});
		const duration = stage === "utf8" ? 17_000 : 20_000;
		const signals: AbortSignal[] = [];
		const fetchImpl: CanvasFetch = vi.fn(async (_input, init) => {
			signals.push(init!.signal!);
			const write: Write = JSON.parse(String(init!.body));
			const payload = { version: 1, saveId: write.saveId, document: null };
			const response = new Response(JSON.stringify(payload));
			if (stage === "body") {
				vi.spyOn(response, "json").mockImplementation(() =>
					new Promise((resolve) => { setTimeout(() => resolve(payload), duration); }));
				return response;
			}
			return new Promise<Response>((resolve) => { setTimeout(() => resolve(response), duration); });
		});
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl });
		const pending = adapter.saveDocument(local);
		await vi.advanceTimersByTimeAsync(15_000);
		expect(fetchImpl).toHaveBeenCalledOnce();
		expect(signals[0].aborted).toBe(false);
		expect(adapter.getCommittedVersion()).toBeNull();
		await vi.advanceTimersByTimeAsync(duration - 15_000);
		await pending;
		expect(fetchImpl).toHaveBeenCalledOnce();
		expect(adapter.getCommittedVersion()).toBe(1);
		expect(vi.getTimerCount()).toBe(0);
	});

	it("caps a large stalled save, retries identical bytes and cancels on scope reset", async () => {
		vi.useFakeTimers();
		const local = document("Capped save");
		local.rootBoard.items.push({
			id: "large-note", type: "note", x: 0, y: 0, typingBold: false,
			htmlContent: "x".repeat(32 * 1024 * 1024),
		});
		const signals: AbortSignal[] = [];
		const bodies: BodyInit[] = [];
		const fetchImpl: CanvasFetch = vi.fn(async (_input, init) => {
			signals.push(init!.signal!);
			bodies.push(init!.body!);
			return new Promise<never>(() => {});
		});
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl });
		const pending = adapter.saveDocument(local);
		const rejected = expect(pending).rejects.toMatchObject({ name: "CanvasCloudAuthError" });
		await vi.advanceTimersByTimeAsync(119_999);
		expect(fetchImpl).toHaveBeenCalledOnce();
		expect(signals[0].aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(signals[0].reason.name).toBe("CanvasCloudTimeoutError");
		await vi.advanceTimersByTimeAsync(500);
		expect(fetchImpl).toHaveBeenCalledTimes(2);
		expect(bodies[1]).toBe(bodies[0]);
		adapter.cancelPending?.();
		await rejected;
		expect(signals[1].aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
		expect(adapter.getCommittedVersion()).toBeNull();
	});

	it("deduplicates a lost acknowledgement then drains only the newest queued edit", async () => {
		vi.useFakeTimers();
		const backend = server();
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl: backend.fetchImpl });
		await adapter.loadDocument();
		backend.loseResponse();
		const onSaveSuccess = vi.fn();
		const saver = createCanvasAutosaveController({ persistenceAdapter: adapter, onSaveSuccess });
		saver.enqueueChange({ reason: "transaction-commit", revision: 1, document: document("First") });
		await vi.advanceTimersByTimeAsync(450);
		saver.enqueueChange({ reason: "transaction-commit", revision: 2, document: document("Superseded") });
		saver.enqueueChange({ reason: "transaction-commit", revision: 3, document: document("Newest") });
		expect(onSaveSuccess).not.toHaveBeenCalled();
		await vi.advanceTimersByTimeAsync(500);
		await saver.flush();
		expect(backend.requests.map((write) => write.document.rootBoard.title)).toEqual(["First", "First", "Newest"]);
		expect(backend.requests[0]).toEqual(backend.requests[1]);
		expect(backend.requests[2].baseVersion).toBe(2);
		expect(backend.version()).toBe(3);
		expect(backend.stored().rootBoard.title).toBe("Newest");
		expect(saver.hasPendingChanges()).toBe(false);
		expect(onSaveSuccess).toHaveBeenCalledTimes(2);
	});

	it("never replays an ambiguous old snapshot over a subsequent remote commit", async () => {
		vi.useFakeTimers();
		const backend = server();
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl: backend.fetchImpl });
		await adapter.loadDocument();
		backend.loseResponse();
		const local = document("Unconfirmed");
		const pending = adapter.saveDocument(local);
		const rejected = expect(pending).rejects.toBeInstanceOf(CanvasCloudConflictError);
		await vi.advanceTimersByTimeAsync(0);
		backend.remoteWrite();
		await vi.runAllTimersAsync();
		await rejected;
		await expect(adapter.saveDocument(document("Newer local"))).rejects.toBeInstanceOf(CanvasCloudConflictError);
		expect(backend.requests).toHaveLength(2);
		expect(backend.requests[0]).toEqual(backend.requests[1]);
		expect(backend.version()).toBe(3);
		expect(backend.stored().rootBoard.title).toBe("Remote");
		expect(adapter.getCommittedVersion()).toBe(1);
	});

	it("retains the unresolved attempt across exhaustion before saving a newer snapshot", async () => {
		vi.useFakeTimers();
		const backend = server();
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl: backend.fetchImpl });
		await adapter.loadDocument();
		backend.unavailable(true);
		const pending = adapter.saveDocument(document("Old attempt"));
		const rejected = expect(pending).rejects.toBeInstanceOf(CanvasCloudRetryExhaustedError);
		await vi.runAllTimersAsync();
		await rejected;
		backend.unavailable(false);
		await adapter.saveDocument(document("New generation"));
		expect(backend.requests).toHaveLength(10);
		expect(backend.requests.slice(0, 9).every((write) => write.saveId === backend.requests[0].saveId)).toBe(true);
		expect(backend.requests[9].saveId).not.toBe(backend.requests[0].saveId);
		expect(backend.requests[9].baseVersion).toBe(2);
		expect(backend.stored().rootBoard.title).toBe("New generation");
	});

	it("cancels retry backoff immediately on a session change", async () => {
		vi.useFakeTimers();
		const backend = server();
		const cloudAdapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl: backend.fetchImpl });
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({ cloudAdapter });
		adapter.setSession({ authenticated: true, userId: 7 });
		await adapter.loadDocument();
		backend.unavailable(true);
		const pending = adapter.saveDocument(document("Private"));
		const rejected = expect(pending).rejects.toMatchObject({ name: "CanvasCloudAuthError" });
		await vi.advanceTimersByTimeAsync(0);
		adapter.setSession({ authenticated: true, userId: 8 });
		await rejected;
		await vi.advanceTimersByTimeAsync(100_000);
		expect(backend.requests).toHaveLength(1);
		expect(cloudAdapter.getCommittedVersion()).toBeNull();
	});

	it("does not let an old auth probe save the old snapshot as the newly observed user", async () => {
		let resolve = (_session: { authenticated: boolean; userId: number }) => {};
		const session = new Promise<{ authenticated: boolean; userId: number }>((done) => { resolve = done; });
		const saveDocument = vi.fn(async () => {});
		const adapter = createAuthAwareCanvasDocumentPersistenceAdapter({
			sessionClient: { getSession: () => session },
			cloudAdapter: { loadDocument: async () => null, saveDocument },
		});
		const pending = adapter.saveDocument(document("Old private snapshot"));
		adapter.setSession({ authenticated: true, userId: 8 });
		resolve({ authenticated: true, userId: 7 });
		await expect(pending).rejects.toMatchObject({ name: "CanvasCloudAuthError" });
		expect(saveDocument).not.toHaveBeenCalled();
	});

	it("accepts a committed read version only in its current idle writer scope", async () => {
		const backend = server();
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl: backend.fetchImpl });
		await adapter.loadDocument();
		adapter.adoptCommittedVersion(4, { workspaceId: "other", ownerUserId: null, boardId: null });
		expect(adapter.getCommittedVersion()).toBe(1);
		adapter.adoptCommittedVersion(4, { workspaceId: "default", ownerUserId: null, boardId: null });
		expect(adapter.getCommittedVersion()).toBe(4);
		adapter.adoptCommittedVersion(2, { workspaceId: "default", ownerUserId: null, boardId: null });
		expect(adapter.getCommittedVersion()).toBe(4);
	});

	it("does not bypass the last Retry-After when resuming an exhausted cycle", async () => {
		vi.useFakeTimers();
		let unavailable = true;
		const fetchImpl = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
			if (unavailable) return new Response(null, { status: 429, headers: { "Retry-After": "90" } });
			const write: Write = JSON.parse(String(init?.body));
			return new Response(JSON.stringify({ version: 1, saveId: write.saveId, document: write.document }));
		});
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl });
		const local = document("Rate limited");
		const pending = adapter.saveDocument(local);
		const rejected = expect(pending).rejects.toBeInstanceOf(CanvasCloudRetryExhaustedError);
		await vi.runAllTimersAsync();
		await rejected;
		expect(fetchImpl).toHaveBeenCalledTimes(8);
		unavailable = false;
		const resumed = adapter.saveDocument(local);
		await vi.advanceTimersByTimeAsync(89_999);
		expect(fetchImpl).toHaveBeenCalledTimes(8);
		await vi.advanceTimersByTimeAsync(1);
		await resumed;
		expect(fetchImpl).toHaveBeenCalledTimes(9);
	});

	it("does not keep replaying a definitively invalid payload when a new edit corrects it", async () => {
		let invalid = true;
		const fetchImpl: CanvasFetch = vi.fn(async (_input, init) => {
			if (invalid) return new Response(null, { status: 422 });
			const write: Write = JSON.parse(String(init?.body));
			return new Response(JSON.stringify({ version: 1, saveId: write.saveId, document: write.document }));
		});
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl });
		await expect(adapter.saveDocument(document("Invalid"))).rejects.toMatchObject({ status: 422 });
		invalid = false;
		await adapter.saveDocument(document("Corrected"));
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it("never acknowledges a mismatched save receipt", async () => {
		const adapter = createCanvasCloudDocumentPersistenceAdapter({
			fetchImpl: async () => new Response(JSON.stringify({ version: 1, saveId: "another-attempt", document: null })),
		});
		await expect(adapter.saveDocument(document("Not acknowledged"))).rejects.toThrow("acknowledgement");
		expect(adapter.getCommittedVersion()).toBeNull();
	});

	it("does not send an outgoing owner's retry when the provider changes during backoff", async () => {
		vi.useFakeTimers();
		let ownerUserId: string | null = "42";
		const fetchImpl = vi.fn(async () => new Response(null, { status: 503 }));
		const adapter = createCanvasCloudDocumentPersistenceAdapter({
			fetchImpl, requestContextProvider: () => ({ workspaceId: "default", ownerUserId, boardId: null }),
		});
		const pending = adapter.saveDocument(document("Outgoing"));
		const rejected = expect(pending).rejects.toMatchObject({ name: "CanvasCloudAuthError" });
		await vi.advanceTimersByTimeAsync(0);
		ownerUserId = "77";
		await vi.runAllTimersAsync();
		await rejected;
		expect(fetchImpl).toHaveBeenCalledOnce();
	});

	it("ignores a cancelled scope's late response without changing the new writer version", async () => {
		let release = (_response: Response) => {};
		const oldResponse = new Promise<Response>((resolve) => { release = resolve; });
		const fetchImpl = vi.fn()
			.mockReturnValueOnce(oldResponse)
			.mockResolvedValueOnce(new Response(JSON.stringify({ version: 7, document: document("New scope") })));
		const adapter = createCanvasCloudDocumentPersistenceAdapter({ fetchImpl });
		const oldLoad = adapter.loadDocument();
		const rejected = expect(oldLoad).rejects.toMatchObject({ name: "CanvasCloudAuthError" });
		adapter.cancelPending?.();
		await rejected;
		await adapter.loadDocument();
		release(new Response(JSON.stringify({ version: 99, document: document("Old scope") })));
		await Promise.resolve();
		await Promise.resolve();
		expect(adapter.getCommittedVersion()).toBe(7);
	});
});
