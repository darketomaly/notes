import { afterEach, describe, expect, it, vi } from "vitest";
import {
	CanvasCloudRequestError,
	requestCanvasCloudJson, type CanvasFetch,
} from "./cloud-requests";

describe("bounded cloud requests", () => {
	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it.each(["headers", "body"])("bounds stalled %s to 15 seconds and cancels the attempt", async (stage) => {
		vi.useFakeTimers();
		vi.spyOn(Math, "random").mockReturnValue(0.5);
		const signals: AbortSignal[] = [];
		const fetchImpl: CanvasFetch = vi.fn(async (_url, init) => {
			signals.push(init!.signal!);
			const stalled = new Promise<never>(() => {});
			if (stage === "headers") return stalled;
			const response = new Response("{}");
			vi.spyOn(response, "json").mockReturnValue(stalled);
			return response;
		});
		const controller = new AbortController();
		const pending = requestCanvasCloudJson(fetchImpl, "https://api.test", {}, controller.signal);
		const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
		await vi.advanceTimersByTimeAsync(14_999);
		expect(signals).toHaveLength(1);
		expect(signals[0].aborted).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(signals[0].aborted).toBe(true);
		expect(signals[0].reason.name).toBe("CanvasCloudTimeoutError");
		await vi.advanceTimersByTimeAsync(500);
		expect(signals).toHaveLength(2);
		controller.abort();
		await rejected;
		expect(signals[1].aborted).toBe(true);
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each(["90", "date"])("honors a longer Retry-After (%s) instead of the 30-second jitter cap", async (header) => {
		vi.useFakeTimers();
		vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
		vi.spyOn(Math, "random").mockReturnValue(0.5);
		const fetchImpl = vi.fn()
			.mockResolvedValueOnce(new Response("not JSON", {
				status: 429, headers: { "Retry-After": header === "date" ? new Date(Date.now() + 90_000).toUTCString() : header },
			}))
			.mockResolvedValueOnce(new Response("{}"));
		const pending = requestCanvasCloudJson(fetchImpl, "https://api.test", {});
		await vi.advanceTimersByTimeAsync(89_999);
		expect(fetchImpl).toHaveBeenCalledOnce();
		await vi.advanceTimersByTimeAsync(1);
		await pending;
		expect(fetchImpl).toHaveBeenCalledTimes(2);
	});

	it("stops after eight transient attempts using capped full-jitter delays", async () => {
		vi.useFakeTimers();
		vi.spyOn(Math, "random").mockReturnValue(0.5);
		const times: number[] = [];
		const fetchImpl = vi.fn(async () => {
			times.push(Date.now());
			return new Response(null, { status: 503 });
		});
		const pending = requestCanvasCloudJson(fetchImpl, "https://api.test", {});
		const rejected = expect(pending).rejects.toMatchObject({
			name: "CanvasCloudRetryExhaustedError", attempts: 8,
			lastError: expect.any(CanvasCloudRequestError),
		});
		await vi.runAllTimersAsync();
		await rejected;
		expect(times.slice(1).map((time, index) => time - times[index]))
			.toEqual([500, 1_000, 2_000, 4_000, 8_000, 15_000, 15_000]);
		expect(vi.getTimerCount()).toBe(0);
	});

	it.each([400, 401, 403, 409, 422])("does not automatically retry status %s", async (status) => {
		const fetchImpl = vi.fn(async () => new Response("{}", { status }));
		const pending = requestCanvasCloudJson(fetchImpl, "https://api.test", {});
		if (status === 401 || status === 409) {
			await expect(pending).resolves.toMatchObject({ response: { status } });
		} else {
			await expect(pending).rejects.toMatchObject({ status });
		}
		expect(fetchImpl).toHaveBeenCalledOnce();
	});

	it("cancels a backoff without another request", async () => {
		vi.useFakeTimers();
		const fetchImpl = vi.fn(async () => new Response(null, { status: 503, headers: { "Retry-After": "90" } }));
		const controller = new AbortController();
		const pending = requestCanvasCloudJson(fetchImpl, "https://api.test", {}, controller.signal);
		const rejected = expect(pending).rejects.toMatchObject({ name: "AbortError" });
		await vi.advanceTimersByTimeAsync(0);
		controller.abort();
		await rejected;
		await vi.advanceTimersByTimeAsync(100_000);
		expect(fetchImpl).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});

	it("does not retry malformed successful payloads", async () => {
		const fetchImpl = vi.fn(async () => new Response("not JSON"));
		await expect(requestCanvasCloudJson(fetchImpl, "https://api.test", {})).rejects.toBeInstanceOf(SyntaxError);
		expect(fetchImpl).toHaveBeenCalledOnce();
	});
});
