import { describe, expect, it } from "vitest";
import { parseReadableBoardAncestors } from "./board-breadcrumbs";

describe("readable breadcrumb metadata", () => {
	it("retains the ordered ancestor path as title-only metadata", () => {
		expect(parseReadableBoardAncestors([
			{ boardId: "company", boardTitle: " Company " },
			{ boardId: "department", boardTitle: "Department" },
		], "project")).toEqual([
			{ boardId: "company", boardTitle: "Company" },
			{ boardId: "department", boardTitle: "Department" },
		]);
	});

	it.each([
		null,
		{},
		[{ boardId: "company", boardTitle: "" }],
		[{ boardId: "company", boardTitle: 1 }],
		[{ boardId: "../company", boardTitle: "Company" }],
		[{ boardId: "project", boardTitle: "Project" }],
		[{ boardId: "company", boardTitle: "Company" }, { boardId: "company", boardTitle: "Again" }],
	])("rejects malformed, cyclic or duplicate ancestors: %j", value => {
		expect(parseReadableBoardAncestors(value, "project")).toBeNull();
	});
});
