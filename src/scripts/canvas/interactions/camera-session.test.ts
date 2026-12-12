import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCanvasCameraSession } from "./camera-session";

const sessionKey = "notes.canvas.camera.session.v1";
const initialScope = {
	userId: "7", ownerUserId: "42", workspaceId: "default", rootBoardId: "root", boardId: "child",
};
const initialCamera = { x: 123.25, y: -45.75, zoom: 0.5 };

function createStorage() {
	const values = new Map<string, string>();
	return {
		getItem: vi.fn((key: string) => values.get(key) ?? null),
		setItem: vi.fn((key: string, value: string) => { values.set(key, value); }),
	};
}

describe("tab-local camera", () => {
	beforeEach(() => vi.useFakeTimers());
	afterEach(() => vi.useRealTimers());

	it("restores position and zoom after recreation and isolates every scope dimension", () => {
		const storage = createStorage();
		let scope = { ...initialScope };
		const createSession = () => createCanvasCameraSession({
			getScope: () => scope, storageProvider: () => storage,
		});
		const session = createSession();
		session.rememberCamera(initialCamera);
		session.flush();
		const refreshed = createSession();
		expect(refreshed.getCamera()).toEqual(initialCamera);
		for (const field of ["userId", "ownerUserId", "workspaceId", "rootBoardId", "boardId"] as const) {
			scope = { ...initialScope, [field]: "another" };
			expect(refreshed.getCamera()).toBeUndefined();
		}
		scope = { ...initialScope, boardId: "home" };
		const homeCamera = { x: -76, y: 90, zoom: 2 };
		refreshed.rememberCamera(homeCamera);
		refreshed.flush();
		scope = { ...initialScope };
		expect(createSession().getCamera()).toEqual(initialCamera);
		scope = { ...initialScope, boardId: "home" };
		expect(createSession().getCamera()).toEqual(homeCamera);
	});

	it("retains only the hundred most recently changed scoped boards", () => {
		const storage = createStorage();
		let scope = { ...initialScope };
		const options = { getScope: () => scope, storageProvider: () => storage };
		const session = createCanvasCameraSession(options);
		for (let index = 0; index <= 100; index += 1) {
			scope = { ...initialScope, boardId: `board-${index}` };
			session.rememberCamera({ x: index, y: -index, zoom: 0.5 });
		}
		session.flush();
		const refreshed = createCanvasCameraSession(options);
		scope = { ...initialScope, boardId: "board-0" };
		expect(refreshed.getCamera()).toBeUndefined();
		scope = { ...initialScope, boardId: "board-100" };
		expect(refreshed.getCamera()).toEqual({ x: 100, y: -100, zoom: 0.5 });
	});

	it("coalesces continuous pan writes within one hundred milliseconds and flushes the latest view", () => {
		const storage = createStorage();
		const session = createCanvasCameraSession({ getScope: () => initialScope, storageProvider: () => storage });
		for (let frame = 0; frame < 6; frame += 1) {
			session.rememberCamera({ ...initialCamera, x: frame });
			vi.advanceTimersByTime(16);
		}
		expect(storage.setItem).not.toHaveBeenCalled();
		vi.advanceTimersByTime(4);
		expect(storage.setItem).toHaveBeenCalledOnce();
		expect(createCanvasCameraSession({ getScope: () => initialScope, storageProvider: () => storage }).getCamera())
			.toEqual({ ...initialCamera, x: 5 });
		session.rememberCamera(initialCamera);
		session.flush();
		expect(storage.setItem).toHaveBeenCalledTimes(2);
		expect(vi.getTimerCount()).toBe(0);
		expect(createCanvasCameraSession({ getScope: () => initialScope, storageProvider: () => storage }).getCamera())
			.toEqual(initialCamera);
	});

	it("keeps pending views bound to their original scopes during a delayed write", () => {
		const storage = createStorage();
		let scope = { ...initialScope };
		const options = { getScope: () => scope, storageProvider: () => storage };
		const session = createCanvasCameraSession(options);
		session.rememberCamera(initialCamera);
		scope = { ...initialScope, ownerUserId: "7", boardId: "home" };
		const homeCamera = { x: 10, y: 20, zoom: 1 };
		session.rememberCamera(homeCamera);
		vi.advanceTimersByTime(100);
		const refreshed = createCanvasCameraSession(options);
		expect(refreshed.getCamera()).toEqual(homeCamera);
		scope = { ...initialScope };
		expect(refreshed.getCamera()).toEqual(initialCamera);
		expect(storage.setItem).toHaveBeenCalledOnce();
	});

	it("keeps existing zoom preferences until a full view is known, then prefers the full view", () => {
		const storage = createStorage();
		const scopeKey = JSON.stringify(Object.values(initialScope));
		storage.setItem("notes.canvas.zoom.session.v1", JSON.stringify([[scopeKey, 0.5]]));
		const options = { getScope: () => initialScope, storageProvider: () => storage };
		const session = createCanvasCameraSession(options);
		expect(session.getCamera()).toEqual({ zoom: 0.5 });
		session.rememberCamera(initialCamera);
		session.flush();
		storage.setItem("notes.canvas.zoom.session.v1", JSON.stringify([[scopeKey, 2]]));
		expect(createCanvasCameraSession(options).getCamera()).toEqual(initialCamera);
	});

	it("does not access storage without an authorized scope", () => {
		const storageProvider = vi.fn(() => createStorage());
		const session = createCanvasCameraSession({ getScope: () => null, storageProvider });
		session.rememberCamera(initialCamera);
		session.flush();
		expect(session.getCamera()).toBeUndefined();
		expect(storageProvider).not.toHaveBeenCalled();
	});

	it.each([
		"{", '[["invalid",{"x":1,"zoom":0.5}]]', '[["invalid",{"x":0,"y":null,"zoom":0.5}]]',
		'[["invalid",{"x":0,"y":0,"zoom":8}]]',
	])("rejects corrupt camera storage and repairs it on the next change", (raw) => {
		const storage = createStorage();
		storage.setItem(sessionKey, raw);
		const onError = vi.fn();
		const options = { getScope: () => initialScope, storageProvider: () => storage, onError };
		const session = createCanvasCameraSession(options);
		expect(session.getCamera()).toBeUndefined();
		session.rememberCamera(initialCamera);
		session.flush();
		expect(createCanvasCameraSession(options).getCamera()).toEqual(initialCamera);
		expect(onError).toHaveBeenCalledOnce();
	});

	it.each(["provider", "read", "write"])("keeps the camera usable and reports a %s failure once", (failure) => {
		const storage = createStorage();
		const denied = () => { throw new DOMException("Blocked camera storage.", "SecurityError"); };
		if (failure === "read") storage.getItem.mockImplementation(denied);
		if (failure === "write") storage.setItem.mockImplementation(denied);
		const onError = vi.fn();
		const session = createCanvasCameraSession({
			getScope: () => initialScope, storageProvider: failure === "provider" ? denied : () => storage, onError,
		});
		session.rememberCamera(initialCamera);
		session.flush();
		session.rememberCamera({ ...initialCamera, x: -100 });
		session.flush();
		expect(session.getCamera()).toEqual({ ...initialCamera, x: -100 });
		expect(onError).toHaveBeenCalledOnce();
		expect(vi.getTimerCount()).toBe(0);
	});
});
