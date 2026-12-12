import { describe, expect, it, vi } from "vitest";
import { createCanvasZoomSession } from "./zoom-session";

const initialScope = {
	userId: "7", ownerUserId: "42", workspaceId: "default", rootBoardId: "root", boardId: "child",
};

function createStorage() {
	let raw: string | null = null;
	return {
		getItem: vi.fn(() => raw),
		setItem: vi.fn((_key: string, value: string) => { raw = value; }),
	};
}

describe("tab-local zoom", () => {
	it("restores zoom after recreation and isolates every scope dimension", () => {
		const storage = createStorage();
		let scope = { ...initialScope };
		const createSession = () => createCanvasZoomSession({
			getScope: () => scope, storageProvider: () => storage,
		});
		createSession().rememberZoom(0.5);
		const refreshed = createSession();
		expect(refreshed.getZoom()).toBe(0.5);
		for (const field of ["userId", "ownerUserId", "workspaceId", "rootBoardId", "boardId"] as const) {
			scope = { ...initialScope, [field]: "another" };
			expect(refreshed.getZoom()).toBeUndefined();
		}
		scope = { ...initialScope, boardId: "home" };
		refreshed.rememberZoom(2);
		scope = { ...initialScope };
		expect(createSession().getZoom()).toBe(0.5);
		scope = { ...initialScope, boardId: "home" };
		expect(createSession().getZoom()).toBe(2);
		createSession().rememberZoom(1);
		expect(createSession().getZoom()).toBe(1);
	});

	it("retains only the hundred most recently changed scoped boards", () => {
		const storage = createStorage();
		let scope = { ...initialScope };
		const options = { getScope: () => scope, storageProvider: () => storage };
		const session = createCanvasZoomSession(options);
		for (let index = 0; index <= 100; index += 1) {
			scope = { ...initialScope, boardId: `board-${index}` };
			session.rememberZoom(0.5);
		}
		const refreshed = createCanvasZoomSession(options);
		scope = { ...initialScope, boardId: "board-0" };
		expect(refreshed.getZoom()).toBeUndefined();
		scope = { ...initialScope, boardId: "board-100" };
		expect(refreshed.getZoom()).toBe(0.5);
	});

	it("does not access storage without an authorized scope", () => {
		const storageProvider = vi.fn(() => createStorage());
		const session = createCanvasZoomSession({ getScope: () => null, storageProvider });
		session.rememberZoom(0.5);
		expect(session.getZoom()).toBeUndefined();
		expect(storageProvider).not.toHaveBeenCalled();
	});

	it.each(["{", '[["valid",0.5],["invalid",8]]'])("rejects corrupt storage and repairs it on the next zoom change", (raw) => {
		const storage = createStorage();
		storage.setItem("zoom", raw);
		const onError = vi.fn();
		const options = { getScope: () => initialScope, storageProvider: () => storage, onError };
		const session = createCanvasZoomSession(options);
		expect(session.getZoom()).toBeUndefined();
		session.rememberZoom(0.5);
		expect(createCanvasZoomSession(options).getZoom()).toBe(0.5);
		expect(onError).toHaveBeenCalledOnce();
	});

	it.each(["provider", "read", "write"])("keeps zoom usable and reports a %s failure once", (failure) => {
		const storage = createStorage();
		const denied = () => { throw new DOMException("Blocked zoom storage.", "SecurityError"); };
		if (failure === "read") storage.getItem.mockImplementation(denied);
		if (failure === "write") storage.setItem.mockImplementation(denied);
		const onError = vi.fn();
		const session = createCanvasZoomSession({
			getScope: () => initialScope, storageProvider: failure === "provider" ? denied : () => storage, onError,
		});
		session.rememberZoom(0.5);
		session.rememberZoom(2);
		expect(session.getZoom()).toBe(2);
		expect(onError).toHaveBeenCalledOnce();
	});
});
