import { describe, expect, it } from "vitest";
import type { AccessibleBoard, AccessibleBoardAncestor } from "./contracts";
import { buildBoardDirectory } from "./hierarchy";

const ancestor = (boardId: string, boardTitle: string): AccessibleBoardAncestor => ({ boardId, boardTitle, effectiveRole: "viewer" });
const board = (boardId: string, boardTitle: string, ancestors: AccessibleBoardAncestor[] = []): AccessibleBoard => ({
	ownerUserId: "42", workspaceId: "default", boardId, boardTitle, effectiveRole: "viewer", ancestors,
});

describe("board directory hierarchy", () => {
	it("keeps grandparents and parents before alphabetically sorted sibling branches, even across pages", () => {
		const grandparent = ancestor("grand", "Z Grandparent");
		const parent = ancestor("parent", "B Parent");
		const child = board("child", "A Child", [grandparent, parent]);
		const sibling = board("sibling", "A Sibling", [grandparent]);
		const first = buildBoardDirectory([child], [], "");
		expect(first.rows.map(row => [row.board.boardId, row.depth, row.context])).toEqual([
			["grand", 0, true], ["parent", 1, true], ["child", 2, false],
		]);
		const next = buildBoardDirectory([child, sibling, board("parent", "B Parent", [grandparent]), board("grand", "Z Grandparent")], [], "");
		expect(next.rows.map(row => [row.board.boardId, row.depth])).toEqual([
			["grand", 0], ["sibling", 1], ["parent", 1], ["child", 2],
		]);
		expect(next.rows.filter(row => row.context)).toHaveLength(0);
	});

	it("retains searchable readable context without promoting an ancestor to its child's role", () => {
		const child = { ...board("child", "Matching child", [ancestor("parent", "Parent")]), effectiveRole: "editor" as const };
		const result = buildBoardDirectory([child], [], "Matching");
		expect(result.matchCount).toBe(1);
		expect(result.rows.map(row => [row.board.boardTitle, row.board.effectiveRole, row.context])).toEqual([
			["Parent", "viewer", true], ["Matching child", "editor", false],
		]);
	});

	it("uses current live paths and titles after unsaved moves, renames and creation", () => {
		const oldParent = ancestor("old", "Old parent");
		const newParent = ancestor("new", "A New parent");
		const live = [
			board("old", "Z Renamed parent"), board("new", "A New parent"),
			board("child", "B Child", [newParent]), board("unsaved", "C Unsaved group", [newParent]),
		];
		const result = buildBoardDirectory([board("child", "Old child", [oldParent]), board("old", "Old parent")], live, "");
		expect(result.rows.map(row => [row.board.boardId, row.depth])).toEqual([
			["new", 0], ["child", 1], ["unsaved", 1], ["old", 0],
		]);
		expect(buildBoardDirectory([board("old", "Old parent")], live, "Old").rows).toEqual([]);
	});

	it("isolates identical board and ancestor IDs by both owner and workspace", () => {
		const child = board("child", "Child", [ancestor("parent", "Parent")]);
		const result = buildBoardDirectory([child, { ...child, workspaceId: "work" }, { ...child, ownerUserId: "99" }], [], "");
		expect(result.rows).toHaveLength(6);
		for (let index = 0; index < result.rows.length; index += 2) {
			const [parent, child] = result.rows.slice(index, index + 2);
			expect(parent.depth).toBe(0);
			expect(child.depth).toBe(1);
			expect(parent.board.ownerUserId).toBe(child.board.ownerUserId);
			expect(parent.board.workspaceId).toBe(child.board.workspaceId);
		}
	});

	it("leaves child-only shares at the readable root and does not invent roles for live breadcrumb metadata", () => {
		expect(buildBoardDirectory([board("child", "Child")], [], "").rows.map(row => row.depth)).toEqual([0]);
		const live = { ...board("child", "Child", [{ boardId: "parent", boardTitle: "Parent" }]), effectiveRole: "editor" as const };
		const result = buildBoardDirectory([board("child", "Child")], [live], "");
		expect(result.rows[0].board.effectiveRole).toBeUndefined();
		expect(result.rows[1].board.effectiveRole).toBe("viewer");
		const observed = buildBoardDirectory([board("child", "Child", [ancestor("parent", "Parent")])],
			[{ ...board("parent", "Parent"), effectiveRole: "editor" }, live], "");
		expect(observed.rows[0].board.effectiveRole).toBe("viewer");
	});
});
