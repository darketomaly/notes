import { describe, expect, it } from "vitest";
import {
	DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
	type CanvasDocumentCamera,
} from "./document";
import { createBoard, type Board } from "./model";
import { createCanvasStateController } from "./state";

function createCameraNavigationFixture() {
	const root = createBoard("Home");
	const addGroup = (parent: Board, title: string): Board => {
		const board = createBoard(title);
		parent.items.push({
			id: `group-${board.id}`,
			type: "group",
			x: 100,
			y: 100,
			title,
			board,
		});
		return board;
	};
	const child = addGroup(root, "Child");
	const nested = addGroup(child, "Nested");
	const sibling = addGroup(root, "Sibling");
	let camera: CanvasDocumentCamera = { x: 0, y: 0, zoom: 1 };
	const emittedCameras: Array<CanvasDocumentCamera | undefined> = [];
	const state = createCanvasStateController({
		initialRootBoard: root,
		selectedItemIds: new Set<string>(),
		getCameraState: () => camera,
		setCameraState: (nextCamera) => {
			camera = nextCamera;
		},
		onDidChange: (change) => {
			emittedCameras.push(change.document.camera);
		},
	});
	return {
		state,
		child,
		nested,
		sibling,
		emittedCameras,
		getCamera: () => camera,
		setCamera: (nextCamera: CanvasDocumentCamera) => {
			camera = nextCamera;
		},
	};
}

describe("createCanvasStateController", () => {
	it("emits a document-mutation change for direct content edits", () => {
		const selectedItemIds = new Set<string>();
		const changes: Array<{
			reason: string;
			revision: number;
			updatedAt: string;
		}> = [];
		const state = createCanvasStateController({
			selectedItemIds,
			onDidChange: (change) => {
				changes.push({
					reason: change.reason,
					revision: change.revision,
					updatedAt: change.document.metadata.updatedAt,
				});
			},
		});

		expect(state.getDocumentMetadata().updatedAt).toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);

		state.notifyDocumentMutation();

		expect(changes).toHaveLength(1);
		expect(changes[0]).toEqual({
			reason: "document-mutation",
			revision: 1,
			updatedAt: changes[0].updatedAt,
		});
		expect(changes[0].updatedAt).not.toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);
	});

	it("tracks board navigation changes and touches metadata timestamps", () => {
		const childBoard: Board = {
			id: "board-child",
			title: "Company",
			items: [],
			connections: [],
		};
		const rootBoard: Board = {
			id: "board-root",
			title: "Home",
			items: [
				{
					id: "group-company",
					type: "group",
					x: 120,
					y: 80,
					title: "Company",
					board: childBoard,
				},
			],
			connections: [],
		};
		const selectedItemIds = new Set<string>();
		const changes: Array<{ reason: string; updatedAt: string }> = [];
		const state = createCanvasStateController({
			selectedItemIds,
			initialRootBoard: rootBoard,
			onDidChange: (change) => {
				changes.push({
					reason: change.reason,
					updatedAt: change.document.metadata.updatedAt,
				});
			},
		});

		state.openChildBoard(childBoard);
		const navigatedBack = state.navigateToPathIndex(0);

		expect(navigatedBack).toBe(true);
		expect(changes).toHaveLength(2);
		expect(changes.map((change) => change.reason)).toEqual([
			"navigation",
			"navigation",
		]);
		expect(changes[0].updatedAt).not.toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);
		expect(changes[1].updatedAt).not.toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);
		expect(state.getBoardStack().map((board) => board.id)).toEqual(["board-root"]);
	});

	it("keeps independent views for Home, sibling groups, and nested groups", () => {
		const { state, child, nested, sibling, getCamera, setCamera, emittedCameras } =
			createCameraNavigationFixture();
		const homeView = { x: -120, y: -340, zoom: 0.8 };
		const childView = { x: 90, y: -610, zoom: 1.5 };
		const nestedView = { x: -480, y: 25, zoom: 2 };
		const siblingView = { x: 210, y: -75, zoom: 1 };

		setCamera(homeView);
		state.openChildBoard(child);
		expect(getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
		expect(emittedCameras.at(-1)).toEqual(getCamera());
		setCamera(childView);
		state.openChildBoard(nested);
		expect(getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
		setCamera(nestedView);
		state.navigateToPathIndex(0);
		expect(getCamera()).toEqual(homeView);
		expect(emittedCameras.at(-1)).toEqual(homeView);

		state.openChildBoard(sibling);
		expect(getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
		setCamera(siblingView);
		state.navigateToPathIndex(0);
		state.openChildBoard(child);
		expect(getCamera()).toEqual(childView);
		state.openChildBoard(nested);
		expect(getCamera()).toEqual(nestedView);
		state.navigateToPathIndex(1);
		expect(getCamera()).toEqual(childView);
		state.navigateToPathIndex(0);
		state.openChildBoard(sibling);
		expect(getCamera()).toEqual(siblingView);
	});

	it("restores the latest board view rather than undoing camera movement with content", () => {
		const { state, child, getCamera, setCamera } = createCameraNavigationFixture();
		state.openChildBoard(child);
		const childView = { x: -45, y: -500, zoom: 1.5 };
		setCamera(childView);
		const token = state.beginHistoryTransaction();
		state.currentBoard().title = "Renamed";
		state.commitHistoryTransaction(token);
		state.navigateToPathIndex(0);
		const homeView = { x: 120, y: -300, zoom: 0.75 };
		setCamera(homeView);

		expect(state.undoHistory()).toBe(true);
		expect(state.currentBoard().id).toBe(child.id);
		expect(getCamera()).toEqual(childView);
		const newerChildView = { x: -180, y: -800, zoom: 2 };
		setCamera(newerChildView);
		state.navigateToPathIndex(0);
		expect(getCamera()).toEqual(homeView);
		expect(state.redoHistory()).toBe(true);
		expect(state.currentBoard().id).toBe(child.id);
		expect(getCamera()).toEqual(newerChildView);
	});

	it("retains other board views when applying an updated snapshot of the same document", () => {
		const { state, child, getCamera, setCamera } = createCameraNavigationFixture();
		const homeView = { x: -140, y: -230, zoom: 1 };
		setCamera(homeView);
		state.openChildBoard(child);
		const snapshot = state.createDocumentSnapshot();
		const loadedView = { x: 75, y: -900, zoom: 0.5 };
		snapshot.camera = loadedView;

		state.applyDocumentSnapshot(snapshot);
		expect(getCamera()).toEqual(loadedView);
		state.navigateToPathIndex(0);
		expect(getCamera()).toEqual(homeView);
		const restoredGroup = state.currentBoard().items.find(
			(item) => item.type === "group" && item.board.id === child.id,
		);
		if (!restoredGroup || restoredGroup.type !== "group") {
			throw new Error("The updated document must retain the child group.");
		}
		state.openChildBoard(restoredGroup.board);
		expect(getCamera()).toEqual(loadedView);
	});

	it.each(["root", "owner", "workspace"] as const)(
		"clears remembered board views when the document %s changes",
		(scope) => {
			const { state, child, getCamera, setCamera } = createCameraNavigationFixture();
			setCamera({ x: -80, y: -400, zoom: 2 });
			state.openChildBoard(child);
			setCamera({ x: 250, y: -700, zoom: 0.5 });
			const snapshot = state.createDocumentSnapshot();
			snapshot.camera = undefined;
			if (scope === "root") {
				snapshot.rootBoard.id = "different-root";
				snapshot.boardPathIds[0] = snapshot.rootBoard.id;
			} else if (scope === "owner") {
				snapshot.metadata.ownerId = "different-owner";
			} else {
				snapshot.metadata.workspaceId = "different-workspace";
			}

			state.applyDocumentSnapshot(snapshot);
			expect(getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
			state.navigateToPathIndex(0);
			expect(getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
		},
	);

	it("applies document snapshots through board path, selection, metadata, and camera", () => {
		const selectedItemIds = new Set<string>(["legacy-selection"]);
		let appliedCamera: { x: number; y: number; zoom: number } | null = null;
		const changes: Array<{ reason: string; updatedAt: string; revision: number }> = [];
		const state = createCanvasStateController({
			selectedItemIds,
			initialRootBoard: {
				id: "board-root",
				title: "Home",
				items: [],
				connections: [],
			},
			setCameraState: (camera) => {
				appliedCamera = camera;
			},
			onDidChange: (change) => {
				changes.push({
					reason: change.reason,
					updatedAt: change.document.metadata.updatedAt,
					revision: change.revision,
				});
			},
		});

		state.applyDocumentSnapshot({
			version: 1,
			rootBoard: {
				id: "board-root",
				title: "Home",
				items: [
					{
						id: "group-company",
						type: "group",
						x: 40,
						y: 40,
						title: "Company",
						board: {
							id: "board-company",
							title: "Company",
							items: [
								{
									id: "note-visible",
									type: "note",
									x: 20,
									y: 30,
									htmlContent: "Visible",
									typingBold: false,
								},
							],
							connections: [],
						},
					},
				],
				connections: [],
			},
			boardPathIds: ["board-root", "board-company"],
			selectedItemIds: ["note-visible", "missing-note"],
			camera: { x: 8, y: -4, zoom: 1.5 },
			metadata: {
				ownerId: "owner-1",
				workspaceId: "workspace-1",
				updatedAt: "2026-01-02T03:04:05.000Z",
				acl: {
					sharedWith: [{ userId: "user-2", role: "viewer" }],
				},
			},
		});

		expect(state.currentBoard().id).toBe("board-company");
		expect(Array.from(selectedItemIds)).toEqual(["note-visible"]);
		expect(appliedCamera).toEqual({ x: 8, y: -4, zoom: 1.5 });
		expect(state.getDocumentMetadata()).toEqual({
			ownerId: "owner-1",
			workspaceId: "workspace-1",
			updatedAt: "2026-01-02T03:04:05.000Z",
			acl: {
				sharedWith: [{ userId: "user-2", role: "viewer" }],
			},
		});
		expect(changes).toHaveLength(1);
		expect(changes[0]).toEqual({
			reason: "document-apply",
			updatedAt: "2026-01-02T03:04:05.000Z",
			revision: 1,
		});
	});

	it("emits transaction-commit only when a history transaction mutates state", () => {
		const selectedItemIds = new Set<string>();
		const rootBoard: Board = {
			id: "board-root",
			title: "Home",
			items: [],
			connections: [],
		};
		const changes: string[] = [];
		const state = createCanvasStateController({
			selectedItemIds,
			initialRootBoard: rootBoard,
			onDidChange: (change) => {
				changes.push(change.reason);
			},
		});

		const token = state.beginHistoryTransaction();
		state.currentBoard().items.push({
			id: "note-1",
			type: "note",
			x: 10,
			y: 20,
			htmlContent: "hello",
			typingBold: false,
		});
		const committed = state.commitHistoryTransaction(token);

		expect(committed).toBe(true);
		expect(changes).toEqual(["transaction-commit"]);
	});

	it("clears undo, redo, and pending transactions when leaving a document scope", () => {
		const state = createCanvasStateController({ selectedItemIds: new Set<string>() });
		for (const title of ["First", "Second"]) {
			const token = state.beginHistoryTransaction();
			state.currentBoard().title = title;
			state.commitHistoryTransaction(token);
		}
		expect(state.undoHistory()).toBe(true);
		const pending = state.beginHistoryTransaction();
		state.currentBoard().title = "Pending";

		state.clearHistory();

		expect(state.undoHistory()).toBe(false);
		expect(state.redoHistory()).toBe(false);
		expect(state.commitHistoryTransaction(pending)).toBe(false);
		expect(state.currentBoard().title).toBe("Pending");
	});
});
