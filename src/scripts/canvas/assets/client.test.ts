import { afterEach, describe, expect, it, vi } from "vitest";
import { createNotesAssetsClient } from "./client";
import { parseNotesAsset, type NotesAsset, type NotesAssetScope } from "./contracts";
import type { CanvasFetch } from "../cloud-requests";

const scope: NotesAssetScope = { userId: "7", ownerUserId: null, workspaceId: "default", boardId: "home" };
const file = () => new File([new Uint8Array([1, 2, 3])], "test.png", { type: "image/png" });
const envelope = (asset: NotesAsset) => ({ contractVersion: "notes-assets.v1", asset });
const completed = (asset: NotesAsset): NotesAsset => ({ ...asset, state: "finalized", width: 2, height: 2, expiresAt: null });

describe("private asset contract and lifecycle", () => {
	afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

	it("retains immutable upload bytes and identity when retrying an unrecognized finalization acknowledgement", async () => {
		const requests: Array<{ url: string; init: RequestInit }> = [];
		let asset: NotesAsset;
		let finalizations = 0;
		const client = createNotesAssetsClient(async (input, init = {}) => {
			requests.push({ url: String(input), init });
			if (String(input).endsWith("/finalize")) {
				finalizations++;
				return Response.json(finalizations === 1 ? { contractVersion: "unexpected" } : envelope(completed(asset)));
			}
			if (String(input).endsWith("/content")) {
				asset = { ...asset, state: "uploaded", width: 2, height: 2 };
			} else {
				asset = { ...JSON.parse(String(init.body)), state: "pending", width: null, height: null, expiresAt: "2026-12-13T00:00:00.000Z" };
			}
			return Response.json(envelope(asset));
		});
		const controller = new AbortController();
		const image = file();
		const attempt = await client.prepare(image, scope, controller.signal);
		const identity = attempt.asset.assetId;
		await expect(client.upload(attempt, scope, controller.signal, () => {})).rejects.toMatchObject({ status: 200 });
		expect(attempt.stage).toBe("finalize");
		expect(await client.upload(attempt, scope, controller.signal, () => {})).toMatchObject({ assetId: identity, state: "finalized" });
		expect(requests.filter(request => request.init.method === "PUT")).toHaveLength(1);
		expect(requests.find(request => request.init.method === "PUT")!.init.body).toBe(image);
		expect(requests.filter(request => request.url.endsWith("/finalize"))).toHaveLength(2);
		expect(requests.every(request => request.init.credentials === "include" && request.init.cache === "no-store")).toBe(true);
	});

	it.each(["ownerUserId", "workspaceId", "assetId", "sha256"])("rejects a success for a different %s without advancing the attempt", async field => {
		let expected: NotesAsset;
		const client = createNotesAssetsClient(async () => Response.json(envelope({
			...expected, expiresAt: "2026-12-13T00:00:00.000Z",
			[field]: field === "ownerUserId" ? 42 : field === "assetId" ? crypto.randomUUID() : field === "sha256" ? "0".repeat(64) : "other",
		})));
		const attempt = await client.prepare(file(), scope, new AbortController().signal);
		expected = attempt.asset;
		await expect(client.upload(attempt, scope, new AbortController().signal, () => {})).rejects.toMatchObject({ status: 200 });
		expect(attempt.stage).toBe("reserve");
	});

	it.each([403, 409, 410, 413, 415])("surfaces status %s without automatic retry or a local fallback", async status => {
		const fetchImpl = vi.fn(async () => Response.json({ error: "denied", message: "Explicit image error." }, { status }));
		const client = createNotesAssetsClient(fetchImpl);
		const attempt = await client.prepare(file(), scope, new AbortController().signal);
		await expect(client.upload(attempt, scope, new AbortController().signal, () => {}))
			.rejects.toMatchObject({ status, code: "denied", message: "Explicit image error." });
		expect(fetchImpl).toHaveBeenCalledOnce();
	});

	it("revokes expired authentication without waiting for a stalled error body", async () => {
		const client = createNotesAssetsClient(async () => new Response(new ReadableStream(), { status: 401 }));
		await expect(client.read(crypto.randomUUID(), scope, new AbortController().signal))
			.rejects.toMatchObject({ status: 401, message: "Sign in to access this image." });
	});

	it("rejects reuse in another board or account before making a request", async () => {
		const fetchImpl = vi.fn<CanvasFetch>();
		const client = createNotesAssetsClient(fetchImpl);
		const attempt = await client.prepare(file(), scope, new AbortController().signal);
		for (const different of [{ ...scope, boardId: "other" }, { ...scope, userId: "8" }]) {
			await expect(client.upload(attempt, different, new AbortController().signal, () => {}))
				.rejects.toMatchObject({ status: 403 });
		}
		expect(fetchImpl).not.toHaveBeenCalled();
	});

	it("preserves the last server cooldown across explicit retry after exhaustion", async () => {
		vi.useFakeTimers();
		vi.spyOn(Math, "random").mockReturnValue(0);
		let expected: NotesAsset;
		const fetchImpl = vi.fn<CanvasFetch>(async (): Promise<Response> => fetchImpl.mock.calls.length <= 8
			? Response.json({ error: "asset_busy" }, { status: 429, headers: { "Retry-After": "2" } })
			: Response.json(envelope(completed(expected))));
		const client = createNotesAssetsClient(fetchImpl);
		const controller = new AbortController();
		const attempt = await client.prepare(file(), scope, controller.signal);
		expected = attempt.asset;
		const failed = expect(client.upload(attempt, scope, controller.signal, () => {}))
			.rejects.toMatchObject({ attempts: 8 });
		await vi.advanceTimersByTimeAsync(14_000);
		await failed;
		const retried = client.upload(attempt, scope, controller.signal, () => {});
		await vi.advanceTimersByTimeAsync(1_999);
		expect(fetchImpl).toHaveBeenCalledTimes(8);
		await vi.advanceTimersByTimeAsync(1);
		await expect(retried).resolves.toMatchObject({ assetId: expected.assetId, state: "finalized" });
		expect(fetchImpl).toHaveBeenCalledTimes(9);
	});

	it("honors Retry-After and cancels image work during backoff", async () => {
		vi.useFakeTimers();
		const fetchImpl = vi.fn(async () => Response.json({ error: "asset_busy" }, { status: 429, headers: { "Retry-After": "90" } }));
		const client = createNotesAssetsClient(fetchImpl);
		const controller = new AbortController();
		const attempt = await client.prepare(file(), scope, controller.signal);
		const pending = client.upload(attempt, scope, controller.signal, () => {});
		const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
		await vi.advanceTimersByTimeAsync(89_999);
		expect(fetchImpl).toHaveBeenCalledOnce();
		controller.abort();
		await rejected;
		expect(vi.getTimerCount()).toBe(0);
	});

	it("bounds asset headers to 30 seconds and cancels the superseded attempt", async () => {
		vi.useFakeTimers();
		const fetchImpl = vi.fn<CanvasFetch>(() => new Promise<Response>(() => {}));
		const client = createNotesAssetsClient(fetchImpl);
		const controller = new AbortController();
		const attempt = await client.prepare(file(), scope, controller.signal);
		const pending = client.upload(attempt, scope, controller.signal, () => {});
		const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
		await vi.advanceTimersByTimeAsync(29_999);
		expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(fetchImpl.mock.calls[0][1]?.signal?.aborted).toBe(true);
		controller.abort();
		await rejected;
		expect(vi.getTimerCount()).toBe(0);
	});

	it("reads authorized bytes using only the current board, without persisting a delivery URL", async () => {
		const fetchImpl = vi.fn<CanvasFetch>(async () => new Response(new Uint8Array([1, 2]), {
			headers: { "Content-Type": "image/png", "Content-Length": "2" },
		}));
		const client = createNotesAssetsClient(fetchImpl);
		const id = crypto.randomUUID();
		const blob = await client.read(id, scope, new AbortController().signal);
		expect(blob.size).toBe(2);
		expect(String(fetchImpl.mock.calls[0][0])).toBe(`https://api.darketomaly.com/v1/notes/assets/${id}/content?boardId=home`);
	});

	it("cancels a stalled binary body at the deadline instead of retaining its reader", async () => {
		vi.useFakeTimers();
		const cancel = vi.fn();
		const client = createNotesAssetsClient(async () => new Response(new ReadableStream({ cancel }), {
			headers: { "Content-Type": "image/png" },
		}));
		const controller = new AbortController();
		const pending = expect(client.read(crypto.randomUUID(), scope, controller.signal))
			.rejects.toMatchObject({ name: "AbortError" });
		await vi.advanceTimersByTimeAsync(30_000);
		expect(cancel).toHaveBeenCalledOnce();
		controller.abort();
		await pending;
	});

	it("rejects oversized streamed content even without Content-Length", async () => {
		const client = createNotesAssetsClient(async () => new Response(new Uint8Array(10 * 1024 * 1024 + 1), {
			headers: { "Content-Type": "image/png" },
		}));
		await expect(client.read(crypto.randomUUID(), scope, new AbortController().signal))
			.rejects.toMatchObject({ status: 200, message: "The stored image exceeds 10 MiB." });
	});

	it("rejects an incomplete finalized envelope", () => {
		expect(parseNotesAsset({ contractVersion: "notes-assets.v1", asset: { state: "finalized", width: null } })).toBeNull();
	});
});
