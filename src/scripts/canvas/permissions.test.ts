import { describe, expect, it } from "vitest";
import {
	createCanvasPermissionsController,
	type CanvasPermissionsController,
} from "./permissions";
import type { Board, GroupItem } from "./model";
import type { CanvasDocumentAccessState } from "./cloud-persistence";

describe("createCanvasPermissionsController", () => {
	it("allows full read/write access for workspace owners", () => {
		const boardTree = createBoardTree();
		const permissions = createController({
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: true,
			canRead: true,
			canEdit: true,
			scopeBoardId: null,
			effectiveScopeRootBoardIds: [],
		});

		expect(permissions.canReadBoard(boardTree.root, "root")).toBe(true);
		expect(permissions.canReadBoard(boardTree.root, "company")).toBe(true);
		expect(permissions.canReadBoard(boardTree.root, "project")).toBe(true);
		expect(permissions.canReadBoard(boardTree.root, "personal")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "root")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "company")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "project")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "personal")).toBe(true);
	});

	it("limits viewer reads to the shared scope and descendants", () => {
		const boardTree = createBoardTree();
		const permissions = createController({
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: false,
			canRead: true,
			canEdit: false,
			scopeBoardId: "company",
			effectiveScopeRootBoardIds: ["company"],
		});

		expect(permissions.canReadBoard(boardTree.root, "root")).toBe(false);
		expect(permissions.canReadBoard(boardTree.root, "company")).toBe(true);
		expect(permissions.canReadBoard(boardTree.root, "project")).toBe(true);
		expect(permissions.canReadBoard(boardTree.root, "personal")).toBe(false);
		expect(permissions.canEditBoard(boardTree.root, "company")).toBe(false);
		expect(permissions.canEditBoard(boardTree.root, "project")).toBe(false);
	});

	it("limits editor writes to the shared scope and descendants", () => {
		const boardTree = createBoardTree();
		const permissions = createController({
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: false,
			canRead: true,
			canEdit: true,
			scopeBoardId: "company",
			effectiveScopeRootBoardIds: ["company"],
		});

		expect(permissions.canEditBoard(boardTree.root, "root")).toBe(false);
		expect(permissions.canEditBoard(boardTree.root, "company")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "project")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "personal")).toBe(false);
	});

	it("uses scopeBoardId fallback when effective scopes are empty", () => {
		const boardTree = createBoardTree();
		const permissions = createController({
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: false,
			canRead: true,
			canEdit: true,
			scopeBoardId: "personal",
			effectiveScopeRootBoardIds: [],
		});

		expect(permissions.canReadBoard(boardTree.root, "personal")).toBe(true);
		expect(permissions.canEditBoard(boardTree.root, "personal")).toBe(true);
		expect(permissions.canReadBoard(boardTree.root, "company")).toBe(false);
		expect(permissions.canEditBoard(boardTree.root, "company")).toBe(false);
	});
});

function createController(accessState: CanvasDocumentAccessState): CanvasPermissionsController {
	const controller = createCanvasPermissionsController();
	controller.setAccessState(accessState);
	return controller;
}

function createBoardTree(): {
	root: Board;
	company: Board;
	project: Board;
	personal: Board;
} {
	const project: Board = {
		id: "project",
		title: "Project",
		items: [],
		connections: [],
	};
	const company: Board = {
		id: "company",
		title: "Company",
		items: [],
		connections: [],
	};
	const personal: Board = {
		id: "personal",
		title: "Personal",
		items: [],
		connections: [],
	};
	const companyProjectGroup = createGroup("company-project", "Project", project);
	company.items.push(companyProjectGroup);
	const rootCompanyGroup = createGroup("root-company", "Company", company);
	const rootPersonalGroup = createGroup("root-personal", "Personal", personal);
	const root: Board = {
		id: "root",
		title: "Home",
		items: [rootCompanyGroup, rootPersonalGroup],
		connections: [],
	};

	return {
		root,
		company,
		project,
		personal,
	};
}

function createGroup(id: string, title: string, board: Board): GroupItem {
	return {
		id,
		type: "group",
		title,
		x: 0,
		y: 0,
		board,
	};
}
