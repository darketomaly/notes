import { describe, expect, it } from "vitest";
import { collectLiveBoards } from "./live";
import type { Board } from "../model";

describe("live board discovery", () => {
	it("includes unsaved groups/current titles without walking unreadable subtrees", () => {
		const root: Board = { id: "home", title: "Home", connections: [], items: [
			{ id: "new-group", type: "group", title: "Renamed", x: 0, y: 0,
				board: { id: "new", title: "Renamed", connections: [], items: [] } },
			{ id: "hidden-group", type: "group", title: "Hidden", x: 0, y: 0,
				board: { id: "hidden", title: "Hidden", connections: [], items: [
					{ id: "hidden-child", type: "group", title: "Secret", x: 0, y: 0,
						board: { id: "secret", title: "Secret", connections: [], items: [] } },
				] } },
		] };
		const boards = collectLiveBoards(root, { userId: "7", ownerUserId: "42", workspaceId: "work" },
			id => id !== "hidden", id => id === "new");
		expect(boards).toEqual([
			{ ownerUserId: "42", workspaceId: "work", boardId: "home", boardTitle: "Home", effectiveRole: "viewer", ancestors: [] },
			{ ownerUserId: "42", workspaceId: "work", boardId: "new", boardTitle: "Renamed", effectiveRole: "editor",
				ancestors: [{ boardId: "home", boardTitle: "Home", effectiveRole: "viewer" }] },
		]);
	});

	it("retains readable breadcrumb context for a projected root without inventing ancestor roles", () => {
		const root: Board = { id: "child", title: "Child", items: [], connections: [] };
		const ancestors = [{ boardId: "parent", boardTitle: "Parent" }];
		expect(collectLiveBoards(root, { userId: "7", ownerUserId: "42", workspaceId: "work" },
			() => true, () => true, ancestors)[0]).toMatchObject({ ancestors, effectiveRole: "editor" });
		expect(ancestors).toEqual([{ boardId: "parent", boardTitle: "Parent" }]);
	});
});
