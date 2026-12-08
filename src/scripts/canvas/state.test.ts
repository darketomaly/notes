import { describe, expect, it } from "vitest";
import { DEFAULT_CANVAS_DOCUMENT_UPDATED_AT } from "./document";
import { type Board } from "./model";
import { createCanvasStateController } from "./state";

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
