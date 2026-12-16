import { describe, expect, it, vi } from "vitest";
import { createBoardNavigation } from "./board-navigation";

function setup() {
	let scope = { userId: "7", ownerUserId: null as string | null, workspaceId: "default", key: "own", signal: new AbortController().signal };
	const finishEditing = vi.fn();
	const navigateLive = vi.fn(() => true);
	const flush = vi.fn(async () => {});
	const switchDocument = vi.fn(async () => { scope = { ...scope, ownerUserId: "42", key: "shared" }; });
	const onBusyChange = vi.fn();
	const controller = createBoardNavigation({
		getScope: () => scope, canStart: () => true, finishEditing, navigateLive, flush, switchDocument, onBusyChange,
	});
	return { controller, finishEditing, navigateLive, flush, switchDocument, onBusyChange, setScope: (next: typeof scope) => { scope = next; }, getScope: () => scope };
}
const shared = { ownerUserId: "42", workspaceId: "default", boardId: "company" };

describe("guarded board navigation", () => {
	it("uses live same-document models without flushing or replacing history", async () => {
		const state = setup();
		await state.controller.navigate({ ...shared, ownerUserId: "7" });
		expect(state.finishEditing).toHaveBeenCalledOnce();
		expect(state.navigateLive).toHaveBeenCalledOnce();
		expect(state.flush).not.toHaveBeenCalled();
		expect(state.switchDocument).not.toHaveBeenCalled();
		expect(state.onBusyChange).not.toHaveBeenCalled();
	});

	it("waits for the outgoing acknowledgement and serializes scope changes", async () => {
		const state = setup();
		let release = () => {};
		state.flush.mockImplementation(() => new Promise<void>(resolve => { release = resolve; }));
		const pending = state.controller.navigate(shared);
		expect(state.switchDocument).not.toHaveBeenCalled();
		await expect(state.controller.navigate(shared)).rejects.toThrow("Finish");
		release();
		await pending;
		expect(state.onBusyChange.mock.calls).toEqual([[true], [false]]);
		expect(state.switchDocument).toHaveBeenCalledWith(shared);
	});

	it("preserves the old scope when saving fails", async () => {
		const state = setup();
		state.flush.mockRejectedValue(new Error("Save failed"));
		await expect(state.controller.navigate(shared)).rejects.toThrow("Save failed");
		expect(state.switchDocument).not.toHaveBeenCalled();
		expect(state.getScope().key).toBe("own");
		expect(state.onBusyChange).toHaveBeenLastCalledWith(false);
	});

	it("refuses a stale account or scope after the outgoing save", async () => {
		const state = setup();
		state.flush.mockImplementation(async () => { state.setScope({ ...state.getScope(), userId: "8", key: "other" }); });
		await expect(state.controller.navigate(shared)).rejects.toThrow("account or board changed");
		expect(state.switchDocument).not.toHaveBeenCalled();
	});

	it("does not reuse a verified session cancelled during saving", async () => {
		const state = setup();
		const session = new AbortController();
		state.setScope({ ...state.getScope(), signal: session.signal });
		state.flush.mockImplementation(async () => { session.abort(new Error("Session changed")); });
		await expect(state.controller.navigate(shared)).rejects.toThrow("Session changed");
		expect(state.switchDocument).not.toHaveBeenCalled();
	});

	it("hydrates another workspace or an unavailable same-document target", async () => {
		const state = setup();
		await state.controller.navigate({ ...shared, ownerUserId: "7", workspaceId: "work" });
		expect(state.navigateLive).not.toHaveBeenCalled();
		expect(state.switchDocument).toHaveBeenCalledOnce();
		const unavailable = setup();
		unavailable.navigateLive.mockReturnValue(false);
		await unavailable.controller.navigate({ ...shared, ownerUserId: "7" });
		expect(unavailable.switchDocument).toHaveBeenCalledOnce();
	});
});
