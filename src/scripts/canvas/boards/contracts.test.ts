import { describe, expect, it } from "vitest";
import { parseAccessibleBoardsPage } from "./contracts";

const own = { ownerUserId: 7, workspaceId: "default", boardId: "home", boardTitle: "Home", effectiveRole: "owner" };
const shared = { ...own, ownerUserId: 42, boardTitle: "Company", effectiveRole: "editor" };
const page = (boards: unknown[], nextCursor: unknown = null) => ({ contractVersion: "notes-accessible-boards.v1", boards, nextCursor });

describe("accessible boards contract", () => {
	it("retains complete identities, strongest roles and opaque pagination", () => {
		expect(parseAccessibleBoardsPage(page([own, shared, { ...shared, workspaceId: "work", effectiveRole: "viewer" }], "next-cursor"), "7", 50))
			.toEqual({ boards: [
				{ ...own, ownerUserId: "7" }, { ...shared, ownerUserId: "42" },
				{ ...shared, workspaceId: "work", ownerUserId: "42", effectiveRole: "viewer" },
			], nextCursor: "next-cursor" });
		expect(parseAccessibleBoardsPage(page([]), "7", 50)).toEqual({ boards: [], nextCursor: null });
	});

	it.each([
		{ ...page([own]), contractVersion: "old" },
		page([own, own]),
		page([{ ...own, effectiveRole: "editor" }]),
		page([{ ...shared, effectiveRole: "owner" }]),
		page([{ ...own, ownerUserId: Number.MAX_SAFE_INTEGER + 1 }]),
		page([{ ...own, ownerUserId: "7" }]),
		page([{ ...own, workspaceId: "private/work" }]),
		page([{ ...own, boardId: "invalid id" }]),
		page([{ ...own, boardTitle: " " }]),
		page([own], ""),
		page([own], "x".repeat(2049)),
		page([], "next"),
	])("rejects the entire malformed envelope %#", value => {
		expect(parseAccessibleBoardsPage(value, "7", 50)).toBeNull();
	});

	it("rejects a response exceeding the requested page size", () => {
		expect(parseAccessibleBoardsPage(page([own, shared]), "7", 1)).toBeNull();
	});
});
