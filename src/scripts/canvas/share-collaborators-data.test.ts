import { describe, expect, it, vi } from "vitest";
import {
	createShareCollaboratorsDataController,
	type ShareCollaboratorsScope,
} from "./share-collaborators-data";
import type { NotesShareGrant } from "./sharing/contracts";
import type { NotesShareGrantsClient } from "./sharing/share-grants-client";

const home: ShareCollaboratorsScope = {
	userId: "7", ownerUserId: null, workspaceId: "default", boardId: "home",
};
const child = { ...home, boardId: "child" };
const grant: NotesShareGrant = {
	grantId: "1", workspaceId: "default", scopeRootBoardId: "home", role: "editor",
	principalUserId: 8, principalLogin: "octocat", principalAvatarUrl: null,
	createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", revokedAt: null,
};

function setup(maxEntries?: number) {
	let scope: ShareCollaboratorsScope | null = home;
	let time = 0;
	const listGrants = vi.fn<NotesShareGrantsClient["listGrants"]>().mockResolvedValue([grant]);
	const onCollaborators = vi.fn();
	const onError = vi.fn();
	const onScopeChange = vi.fn();
	const controller = createShareCollaboratorsDataController({
		getScope: () => scope, listGrants, onCollaborators, onError, onScopeChange,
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
		const pending = Promise.withResolvers<NotesShareGrant[]>();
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
		const pending = Promise.withResolvers<NotesShareGrant[]>();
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
		const old = Promise.withResolvers<NotesShareGrant[]>();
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
		const old = Promise.withResolvers<NotesShareGrant[]>();
		data.listGrants.mockReturnValueOnce(old.promise);
		const pending = data.refresh();
		await Promise.resolve();
		data.invalidate(home);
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
		const old = Promise.withResolvers<NotesShareGrant[]>();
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
});
