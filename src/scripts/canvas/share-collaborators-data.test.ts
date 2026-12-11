import { describe, expect, it, vi } from "vitest";
import {
	createShareCollaboratorsDataController,
	type ShareCollaboratorsScope,
} from "./share-collaborators-data";
import type { NotesEffectiveCollaborator } from "./sharing/effective-collaborators-contracts";
import type { NotesShareGrantsClient } from "./sharing/share-grants-client";
import { createBoard, type Board } from "./model";

const home: ShareCollaboratorsScope = {
	userId: "7", ownerUserId: null, workspaceId: "default", boardId: "home",
};
const child = { ...home, boardId: "child" };
const grant: NotesEffectiveCollaborator = {
	principalUserId: 8, principalLogin: "octocat", principalAvatarUrl: null,
	effectiveRole: "editor", grants: [{
		grantId: "1", role: "editor", isInherited: false, canManage: true,
		grantingScope: { boardId: "home", boardTitle: "Home" },
	}],
};

function setup(maxEntries?: number, root?: Board) {
	let scope: ShareCollaboratorsScope | null = home;
	let time = 0;
	const listGrants = vi.fn<NotesShareGrantsClient["listCollaborators"]>().mockResolvedValue([grant]);
	const onCollaborators = vi.fn();
	const onError = vi.fn();
	const onScopeChange = vi.fn();
	const controller = createShareCollaboratorsDataController({
		getScope: () => scope, listCollaborators: listGrants, onCollaborators, onError, onScopeChange,
		getRootBoard: root ? () => root : undefined,
		maxEntries, now: () => time,
	});
	return {
		...controller, listGrants, onCollaborators, onError, onScopeChange,
		setScope: (value: ShareCollaboratorsScope | null) => { scope = value; },
		setTime: (value: number) => { time = value; },
	};
}

describe("collaborator data cache", () => {
	it.each([{ grants: [grant] }, { grants: [] }])("renders fresh cached results, including $grants, without fetching", async ({ grants }) => {
		const data = setup();
		data.listGrants.mockResolvedValue(grants);
		await data.refresh();
		data.setScope(child);
		await data.refresh();
		data.setTime(29_999);
		data.setScope(home);
		const refresh = data.refresh();
		expect(data.onCollaborators).toHaveBeenLastCalledWith(grants);
		expect(data.listGrants).toHaveBeenCalledTimes(2);
		await refresh;
	});

	it("shows stale data before revalidation and deduplicates same-key forced refreshes", async () => {
		const data = setup();
		await data.refresh();
		data.setScope(child);
		await data.refresh();
		const pending = Promise.withResolvers<NotesEffectiveCollaborator[]>();
		data.listGrants.mockReturnValueOnce(pending.promise);
		data.setTime(30_000);
		data.setScope(home);
		const refresh = data.refresh();
		expect(data.onCollaborators).toHaveBeenLastCalledWith([grant]);
		expect(data.refresh({ force: true })).toBe(refresh);
		await Promise.resolve();
		expect(data.listGrants).toHaveBeenCalledTimes(3);
		pending.resolve([]);
		await refresh;
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(3);
		await data.refresh({ force: true });
		expect(data.listGrants).toHaveBeenCalledTimes(4);
	});

	it.each(["success", "failure"])("does not block a different board or publish an old-board %s", async (result) => {
		const data = setup();
		const pending = Promise.withResolvers<NotesEffectiveCollaborator[]>();
		data.listGrants.mockReturnValueOnce(pending.promise);
		const oldRequest = data.refresh();
		data.setScope(child);
		data.listGrants.mockResolvedValueOnce([]);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(2);
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
		data.onCollaborators.mockClear();
		if (result === "success") pending.resolve([grant]);
		else pending.reject(new Error("Old board failed."));
		await oldRequest;
		expect(data.onCollaborators).not.toHaveBeenCalled();
		expect(data.onError).not.toHaveBeenCalled();
		data.setScope(home);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(result === "success" ? 2 : 3);
	});

	it.each([
		{ userId: "8" }, { ownerUserId: "42" }, { workspaceId: "team" },
	])("isolates cache and late responses after scope changes: %j", async (change) => {
		const data = setup();
		const old = Promise.withResolvers<NotesEffectiveCollaborator[]>();
		data.listGrants.mockReturnValueOnce(old.promise);
		const pending = data.refresh();
		await Promise.resolve();
		const oldSignal = data.listGrants.mock.calls[0][1]?.signal;
		data.setScope({ ...home, ...change });
		data.listGrants.mockResolvedValueOnce([]);
		await data.refresh();
		expect(oldSignal?.aborted).toBe(true);
		old.resolve([grant]);
		await pending;
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
		data.setScope(home);
		data.listGrants.mockResolvedValueOnce([]);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(3);
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
	});

	it("invalidates both cached and pending results after grant changes", async () => {
		const data = setup();
		const old = Promise.withResolvers<NotesEffectiveCollaborator[]>();
		data.listGrants.mockReturnValueOnce(old.promise);
		const pending = data.refresh();
		await Promise.resolve();
		data.invalidateAffected(home, "home");
		data.listGrants.mockResolvedValueOnce([]);
		await data.refresh({ force: true });
		expect(data.listGrants.mock.calls[0][1]?.signal?.aborted).toBe(true);
		old.resolve([grant]);
		await pending;
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(2);
	});

	it("keeps failures retryable in the same scope and forwards error-status policy", async () => {
		const data = setup();
		const error = new Error("Temporary request failure.");
		data.listGrants.mockRejectedValueOnce(error);
		await data.refresh({ suppressErrorStatus: true });
		expect(data.onError).toHaveBeenCalledWith(error, { suppressErrorStatus: true });
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(2);
		expect(data.onCollaborators).toHaveBeenLastCalledWith([grant]);
	});

	it("evicts the least recently visited entry at the default 100-entry bound", async () => {
		const data = setup();
		for (let board = 0; board < 100; board += 1) {
			data.setScope({ ...home, boardId: String(board) });
			await data.refresh();
		}
		data.setScope({ ...home, boardId: "0" });
		await data.refresh();
		data.setScope({ ...home, boardId: "100" });
		await data.refresh();
		data.setScope({ ...home, boardId: "0" });
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(101);
		data.setScope({ ...home, boardId: "1" });
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(102);
	});

	it("aborts evicted requests and ignores responses after logout/reset", async () => {
		const data = setup(1);
		const old = Promise.withResolvers<NotesEffectiveCollaborator[]>();
		data.listGrants.mockReturnValueOnce(old.promise);
		const pending = data.refresh();
		await Promise.resolve();
		data.setScope(child);
		await data.refresh();
		expect(data.listGrants.mock.calls[0][1]?.signal?.aborted).toBe(true);
		data.setScope(null);
		await data.refresh();
		old.reject(new Error("Expired scope."));
		await pending;
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
		expect(data.onError).not.toHaveBeenCalled();
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(2);
		data.setScope(child);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(3);
	});

	it("invalidates granting-board descendants while retaining an unrelated warm board", async () => {
		const root = hierarchy();
		const data = setup(undefined, root);
		for (const boardId of ["home", "child", "grandchild", "sibling"]) {
			data.setScope({ ...home, boardId });
			await data.refresh();
		}
		expect(data.invalidateAffected(home, "child")).toBe(false);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(4);
		for (const boardId of ["child", "grandchild", "home"]) {
			data.setScope({ ...home, boardId });
			await data.refresh();
		}
		expect(data.listGrants).toHaveBeenCalledTimes(6);
	});

	it("blocks changed hierarchy reads until its own acknowledgement and preserves unaffected hits", async () => {
		const root = hierarchy();
		const data = setup(undefined, root);
		data.setScope(child);
		await data.refresh();
		const group = root.items[0];
		if (group.type !== "group") throw new Error("Missing child fixture.");
		group.board.title = "Renamed";
		expect(data.observeHierarchy(root, 12)).toBe(true);
		await data.refresh({ force: true });
		expect(data.onCollaborators).toHaveBeenLastCalledWith([]);
		expect(data.listGrants).toHaveBeenCalledTimes(1);
		expect(data.acknowledgeHierarchy(11)).toBe(false);
		group.board.title = "Renamed again";
		expect(data.observeHierarchy(root, 13)).toBe(true);
		expect(data.acknowledgeHierarchy(12)).toBe(false);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(1);
		expect(data.acknowledgeHierarchy(13)).toBe(true);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(2);
	});

	it("tracks both sides of a moved/deleted subtree and does not invalidate unrelated titles", async () => {
		const root = hierarchy();
		const data = setup(undefined, root);
		for (const boardId of ["home", "child", "grandchild", "sibling"]) {
			data.setScope({ ...home, boardId });
			await data.refresh();
		}
		const moved = root.items.shift();
		const sibling = root.items[0];
		if (!moved || sibling.type !== "group") throw new Error("Missing hierarchy fixture.");
		sibling.board.items.push(moved);
		expect(data.observeHierarchy(root)).toBe(true);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(4);
		data.setScope(child);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(5);
		sibling.board.items = [];
		expect(data.observeHierarchy(root)).toBe(true);
		data.setScope(home);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(5);
	});

	it("clears only the captured namespace when the granting relationship is unavailable", async () => {
		const data = setup(undefined, hierarchy());
		await data.refresh();
		data.setScope(child);
		await data.refresh();
		expect(data.invalidateAffected(home, "hidden-or-deleted")).toBe(true);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(3);
		data.setScope({ ...home, userId: "9" });
		await data.refresh();
		expect(data.invalidateAffected(home, "home")).toBe(false);
		await data.refresh();
		expect(data.listGrants).toHaveBeenCalledTimes(4);
	});
});

function hierarchy(): Board {
	const root = { ...createBoard("Home"), id: "home" };
	const child = { ...createBoard("Child"), id: "child" };
	const grandchild = { ...createBoard("Grandchild"), id: "grandchild" };
	const sibling = { ...createBoard("Sibling"), id: "sibling" };
	const group = (board: Board) => ({
		type: "group" as const, id: `group-${board.id}`, title: board.title,
		x: 0, y: 0, width: 200, height: 100, board,
	});
	child.items.push(group(grandchild));
	root.items.push(group(child), group(sibling));
	return root;
}
