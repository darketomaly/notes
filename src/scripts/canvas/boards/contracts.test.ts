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

	it.each(["Octocat", "one-word", "a", "a".repeat(39), null])("retains nullable owner login metadata %s", ownerLogin => {
		expect(parseAccessibleBoardsPage(page([{ ...shared, ownerLogin }]), "7", 50)?.boards[0])
			.toEqual({ ...shared, ownerUserId: "42", ownerLogin });
	});

	it.each(["", " Octocat ", "@Octocat", "-owner", "owner-", "two--dashes", "a".repeat(40), 42, {}])
		("rejects malformed owner login metadata %s", ownerLogin => {
			expect(parseAccessibleBoardsPage(page([own, { ...shared, ownerLogin }]), "7", 50)).toBeNull();
		});

	it("parses ordered readable ancestors with their individual effective roles", () => {
		const ancestors = [
			{ boardId: "company", boardTitle: " Company ", effectiveRole: "viewer" },
			{ boardId: "team", boardTitle: "Team", effectiveRole: "editor" },
		];
		expect(parseAccessibleBoardsPage(page([{ ...shared, ancestors }]), "7", 50)?.boards[0].ancestors).toEqual([
			{ ...ancestors[0], boardTitle: "Company" }, ancestors[1],
		]);
		expect(parseAccessibleBoardsPage(page([{ ...own, ancestors: [] }]), "7", 50)?.boards[0].ancestors).toEqual([]);
	});

	it.each([
		null,
		{},
		[{ boardId: "home", boardTitle: "Self", effectiveRole: "viewer" }],
		[{ boardId: "invalid id", boardTitle: "Parent", effectiveRole: "viewer" }],
		[{ boardId: "parent", boardTitle: " ", effectiveRole: "viewer" }],
		[{ boardId: "parent", boardTitle: "Parent", effectiveRole: "owner" }],
		[{ boardId: "parent", boardTitle: "Parent" }],
		[{ boardId: "parent", boardTitle: "Parent", effectiveRole: "admin" }],
		[
			{ boardId: "parent", boardTitle: "Parent", effectiveRole: "viewer" },
			{ boardId: "parent", boardTitle: "Duplicate", effectiveRole: "viewer" },
		],
	].map(ancestors => [ancestors]))("rejects malformed, cyclic or inconsistent ancestor metadata %#", ancestors => {
		expect(parseAccessibleBoardsPage(page([{ ...shared, ancestors }]), "7", 50)).toBeNull();
	});
});
