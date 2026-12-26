import { describe, expect, it, vi } from "vitest";
import {
	DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
	CANVAS_DOCUMENT_VERSION,
	type CanvasDocumentCamera,
	type CanvasDocument,
} from "./document";
import { createBoard, type Board, type ImageItem, type NoteItem } from "./model";
import { createCanvasStateController } from "./state";
import { createItemEditHistoryController } from "./item-edit-history";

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
	const selectedItemIds = new Set<string>();
	const applyCamera = vi.fn((nextCamera: CanvasDocumentCamera) => {
		camera = nextCamera;
	});
	const state = createCanvasStateController({
		initialRootBoard: root,
		selectedItemIds,
		getCameraState: () => camera,
		setCameraState: applyCamera,
		onDidChange: (change) => {
			emittedCameras.push(change.document.camera);
		},
		onDidNavigate: () => {
			emittedCameras.push({ ...camera });
		},
	});
	return {
		state,
		child,
		nested,
		sibling,
		selectedItemIds,
		applyCamera,
		emittedCameras,
		getCamera: () => camera,
		setCamera: (nextCamera: CanvasDocumentCamera) => {
			camera = nextCamera;
		},
	};
}

describe("createCanvasStateController", () => {
	for (const type of ["note", "image"] as const) {
		const titleFixture = () => {
			const root = createBoard("Home");
			const item: NoteItem | ImageItem = type === "note"
				? { id: "item", type, x: 0, y: 0, htmlContent: "Body", typingBold: false }
				: { id: "item", type, x: 0, y: 0, src: "original.png", width: 100, height: 80 };
			const peer: NoteItem = { id: "peer", type: "note", x: 0, y: 100, htmlContent: "Peer", typingBold: false };
			root.items.push(item, peer);
			return { root, item, peer };
		};

		it(`records ${type} titles and pushed positions without reverting unrelated current content or saving again`, () => {
			const { root, item, peer } = titleFixture();
			const onDidChange = vi.fn();
			const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set(), onDidChange });
			const edits = createItemEditHistoryController({ state, getScope: () => "own", onChange: vi.fn() });
			edits.beginTitle(item);
			const incoming = state.createDocumentSnapshot();
			const incomingPeer = incoming.rootBoard.items[1];
			if (incomingPeer.type !== "note") throw new Error("Missing peer note.");
			incomingPeer.htmlContent = "Applied peer edit";
			state.applyDocumentSnapshot(incoming, { preserveView: true });
			item.title = "Edited title";
			edits.trackItemMove(peer);
			peer.y += 38;
			edits.trackItemMove(peer);
			peer.y += 20;
			edits.update(item);
			state.markDocumentMutation();
			const revision = state.getRevision();
			const metadata = state.getDocumentMetadata();
			onDidChange.mockClear();
			edits.finish(item);
			expect(state.getRevision()).toBe(revision);
			expect(state.getDocumentMetadata()).toEqual(metadata);
			expect(onDidChange).not.toHaveBeenCalled();
			state.undoHistory();
			expect(root.items).toMatchObject([{ title: undefined }, { y: 100, htmlContent: "Applied peer edit" }]);
			expect(state.canUndoHistory()).toBe(false);
			state.redoHistory();
			expect(root.items).toMatchObject([{ title: "Edited title" }, { y: 158, htmlContent: "Applied peer edit" }]);
			expect(item.type === "note" ? item.htmlContent : item.src).toBe(type === "note" ? "Body" : "original.png");
		});

		it(`checkpoints ${type} title edits separately from intervening structural actions`, () => {
			const { root, item } = titleFixture();
			const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
			const edits = createItemEditHistoryController({ state, getScope: () => "own", onChange: vi.fn() });
			edits.beginTitle(item);
			item.title = "Before action";
			edits.update(item);
			expect(edits.hasChanges()).toBe(true);
			expect(edits.hasTextChanges()).toBe(false);
			edits.checkpoint();
			expect(edits.hasActive()).toBe(true);
			expect(edits.hasChanges()).toBe(false);
			const token = state.beginHistoryTransaction();
			root.items.push({ id: "created", type: "note", x: 100, y: 0, htmlContent: "", typingBold: false });
			state.commitHistoryTransaction(token);
			item.title = "After action";
			edits.update(item);
			edits.finish(item);
			state.undoHistory();
			expect(item.title).toBe("Before action");
			expect(root.items).toHaveLength(3);
			state.undoHistory();
			expect(root.items).toHaveLength(2);
			state.undoHistory();
			expect(item.title).toBeUndefined();
			state.redoHistory();
			state.redoHistory();
			state.redoHistory();
			expect(item.title).toBe("After action");
			expect(root.items).toHaveLength(3);
		});

		it(`ignores unchanged ${type} titles, retains geometry-only undo and cancels invalid sessions`, () => {
			const { root, item, peer } = titleFixture();
			const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
			let scope: string | null = "own";
			const edits = createItemEditHistoryController({ state, getScope: () => scope, onChange: vi.fn() });
			edits.beginTitle(item);
			item.title = "Temporary";
			edits.update(item);
			item.title = undefined;
			edits.update(item);
			expect(edits.hasChanges()).toBe(false);
			edits.finish(item);
			expect(state.canUndoHistory()).toBe(false);
			edits.beginTitle(item);
			edits.trackItemMove(peer);
			peer.y += 38;
			edits.update(item);
			expect(edits.hasChanges()).toBe(true);
			edits.finish(item);
			state.undoHistory();
			expect(peer.y).toBe(100);
			edits.beginTitle(item);
			edits.finish(item);
			expect(state.canRedoHistory()).toBe(true);
			edits.beginTitle(item);
			item.title = "New branch";
			edits.update(item);
			edits.finish(item);
			expect(state.canRedoHistory()).toBe(false);
			state.clearHistory();
			edits.beginTitle(item);
			item.title = "Outgoing";
			edits.update(item);
			scope = null;
			edits.sync();
			edits.finish(item);
			expect(state.canUndoHistory()).toBe(false);
			scope = "own";
			edits.beginTitle(item);
			item.title = "Removed";
			root.items.splice(0, 1);
			edits.finish(item);
			expect(state.canUndoHistory()).toBe(false);
			expect(root.items).toEqual([peer]);
		});
	}

	it("checkpoints modeled input before an intervening structural action without closing editing", () => {
		const root = createBoard("Home");
		root.items.push({ id: "note", type: "note", x: 0, y: 0, htmlContent: "Original", typingBold: false });
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		const edits = createItemEditHistoryController({ state, getScope: () => "own", onChange: vi.fn() });
		const note = root.items[0];
		if (note.type !== "note") throw new Error("Missing note.");
		edits.begin(note);
		note.htmlContent = "Committed before operation";
		edits.update(note);
		edits.checkpoint();
		expect(edits.hasActive()).toBe(true);
		expect(edits.hasChanges()).toBe(false);
		const token = state.beginHistoryTransaction();
		root.items.push({ id: "created", type: "note", x: 100, y: 0, htmlContent: "", typingBold: false });
		state.commitHistoryTransaction(token);
		note.htmlContent = "Committed after operation";
		edits.update(note);
		edits.finish(note);
		state.undoHistory();
		expect(root.items).toMatchObject([{ htmlContent: "Committed before operation" }, { id: "created" }]);
		state.undoHistory();
		expect(root.items).toMatchObject([{ htmlContent: "Committed before operation" }]);
		state.undoHistory();
		expect(root.items).toMatchObject([{ htmlContent: "Original" }]);
		state.redoHistory();
		state.redoHistory();
		state.redoHistory();
		expect(root.items).toMatchObject([{ htmlContent: "Committed after operation" }, { id: "created" }]);
	});

	it("tracks focused editing without snapshots or mutation, and cancels outgoing scope/removal history", () => {
		const root = createBoard("Home");
		root.items.push({ id: "note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false });
		const onDidChange = vi.fn();
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set(), onDidChange });
		const snapshot = vi.spyOn(state, "createDocumentSnapshot");
		let scope: string | null = "own";
		const edits = createItemEditHistoryController({ state, getScope: () => scope, onChange: vi.fn() });
		const note = root.items[0];
		if (note.type !== "note") throw new Error("Missing note.");
		edits.begin(note);
		note.htmlContent = "Typed";
		edits.update(note);
		expect(edits.hasChanges()).toBe(true);
		expect(state.canUndoHistory()).toBe(false);
		expect(snapshot).not.toHaveBeenCalled();
		expect(state.getRevision()).toBe(0);
		expect(onDidChange).not.toHaveBeenCalled();
		scope = null;
		edits.sync();
		edits.finish(note);
		expect(edits.hasChanges()).toBe(false);
		expect(state.canUndoHistory()).toBe(false);
		scope = "own";
		edits.begin(note);
		note.htmlContent = "Removed edit";
		edits.update(note);
		root.items.length = 0;
		edits.finish(note);
		expect(state.canUndoHistory()).toBe(false);
		expect(root.items).toHaveLength(0);
	});

	it("records one note edit without another mutation or save and preserves its full redo content", () => {
		const root = createBoard("Home");
		root.items.push({ id: "note", type: "note", x: 0, y: 0, htmlContent: "", typingBold: false });
		const onDidChange = vi.fn();
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set(), onDidChange });
		const note = root.items[0];
		if (note.type !== "note") throw new Error("Missing note.");
		note.htmlContent = "<b>Pasted</b><div>Second line</div>";
		note.typingBold = true;
		state.markDocumentMutation();
		const revision = state.getRevision();
		const metadata = state.getDocumentMetadata();
		expect(state.recordNoteEditHistory(root.id, note.id, { htmlContent: "", typingBold: false })).toBe(true);
		expect(state.getRevision()).toBe(revision);
		expect(state.getDocumentMetadata()).toEqual(metadata);
		expect(onDidChange).not.toHaveBeenCalled();
		expect(state.undoHistory()).toBe(true);
		expect(state.currentBoard().items[0]).toMatchObject({ htmlContent: "", typingBold: false });
		expect(state.redoHistory()).toBe(true);
		expect(state.currentBoard().items[0]).toMatchObject({ htmlContent: "<b>Pasted</b><div>Second line</div>", typingBold: true });
	});

	it("builds note-edit history from current content without reverting unrelated applied changes", () => {
		const root = createBoard("Home");
		root.items.push({ id: "note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false },
			{ id: "peer", type: "note", x: 100, y: 0, htmlContent: "Peer before", typingBold: false });
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		const incoming = state.createDocumentSnapshot();
		const peer = incoming.rootBoard.items[1];
		if (peer.type !== "note") throw new Error("Missing peer note.");
		peer.htmlContent = "Applied peer edit";
		state.applyDocumentSnapshot(incoming, { preserveView: true });
		const note = state.currentBoard().items[0];
		if (note.type !== "note") throw new Error("Missing edited note.");
		note.htmlContent = "After";
		state.recordNoteEditHistory(root.id, note.id, { htmlContent: "Before", typingBold: false });
		state.undoHistory();
		expect(state.currentBoard().items).toMatchObject([{ htmlContent: "Before" }, { htmlContent: "Applied peer edit" }]);
		state.redoHistory();
		expect(state.currentBoard().items).toMatchObject([{ htmlContent: "After" }, { htmlContent: "Applied peer edit" }]);
	});

	it("undoes all cascaded moves with the note edit, retaining unrelated current content", () => {
		const root = createBoard("Home");
		root.items.push(
			{ id: "note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false },
			{ id: "below", type: "note", x: 0, y: 70, htmlContent: "Below", typingBold: false },
			{ id: "last", type: "note", x: 0, y: 140, htmlContent: "Last", typingBold: false },
		);
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		const edits = createItemEditHistoryController({ state, getScope: () => "own", onChange: vi.fn() });
		const [note, below, last] = root.items;
		if (note.type !== "note" || below.type !== "note") throw new Error("Missing notes.");
		edits.begin(note);
		for (const item of [below, last]) {
			edits.trackItemMove(item);
			item.y += 80;
			edits.trackItemMove(item);
			item.y += 20;
		}
		note.htmlContent = "After";
		below.htmlContent = "Unrelated current content";
		edits.update(note);
		expect(edits.hasChanges()).toBe(true);
		edits.finish(note);
		expect(state.getRevision()).toBe(0);
		state.undoHistory();
		expect(root.items).toMatchObject([
			{ htmlContent: "Before" }, { y: 70, htmlContent: "Unrelated current content" }, { y: 140 },
		]);
		expect(state.canUndoHistory()).toBe(false);
		state.redoHistory();
		expect(root.items).toMatchObject([{ htmlContent: "After" }, { y: 170 }, { y: 240 }]);
	});

	it("keeps pushed positions undoable when native text undo returns to the initial HTML", () => {
		const root = createBoard("Home");
		root.items.push(
			{ id: "note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false },
			{ id: "below", type: "note", x: 0, y: 70, htmlContent: "Below", typingBold: false },
		);
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		const edits = createItemEditHistoryController({ state, getScope: () => "own", onChange: vi.fn() });
		const [note, below] = root.items;
		if (note.type !== "note") throw new Error("Missing note.");
		edits.begin(note);
		note.htmlContent = "After";
		edits.trackItemMove(below);
		below.y = 150;
		edits.update(note);
		expect(edits.hasChanges()).toBe(true);
		expect(edits.hasTextChanges()).toBe(true);
		note.htmlContent = "Before";
		edits.update(note);
		expect(edits.hasChanges()).toBe(true);
		expect(edits.hasTextChanges()).toBe(false);
		edits.checkpoint();
		expect(edits.hasChanges()).toBe(false);
		edits.trackItemMove(below);
		below.y = 200;
		edits.update(note);
		edits.finish(note);
		state.undoHistory();
		expect(below.y).toBe(150);
		state.undoHistory();
		expect(below.y).toBe(70);
		state.redoHistory();
		state.redoHistory();
		expect(below.y).toBe(200);
	});

	it("does not record unchanged or removed notes and invalidates redo only for a completed new edit", () => {
		const root = createBoard("Home");
		root.items.push({ id: "note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false });
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		expect(state.recordNoteEditHistory(root.id, "note", { htmlContent: "Before", typingBold: false })).toBe(false);
		const note = root.items[0];
		if (note.type !== "note") throw new Error("Missing note.");
		note.htmlContent = "After";
		state.recordNoteEditHistory(root.id, note.id, { htmlContent: "Before", typingBold: false });
		state.undoHistory();
		expect(state.canRedoHistory()).toBe(true);
		note.htmlContent = "New branch";
		state.recordNoteEditHistory(root.id, note.id, { htmlContent: "Before", typingBold: false });
		expect(state.canRedoHistory()).toBe(false);
		root.items.length = 0;
		expect(state.recordNoteEditHistory(root.id, note.id, { htmlContent: "New branch", typingBold: false })).toBe(false);
	});

	it("retains live item identities while keeping applied change snapshots independent", () => {
		const root = createBoard("Home");
		root.items.push({ id: "note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false });
		let appliedDocument: CanvasDocument | undefined;
		const state = createCanvasStateController({
			initialRootBoard: root, selectedItemIds: new Set(),
			onDidChange: change => { appliedDocument = change.document; },
		});
		const incoming = state.createDocumentSnapshot();
		const note = incoming.rootBoard.items[0];
		if (note.type !== "note") throw new Error("Missing note.");
		note.htmlContent = "Applied";
		const original = state.currentBoard().items[0];
		state.applyDocumentSnapshot(incoming, { preserveView: true });
		expect(state.currentBoard().items[0]).toBe(original);
		if (original.type !== "note") throw new Error("Missing live note.");
		original.htmlContent = "Later local input";
		expect(appliedDocument?.rootBoard.items[0]).toMatchObject({ htmlContent: "Applied" });
		expect(incoming.rootBoard.items[0]).toMatchObject({ htmlContent: "Applied" });
	});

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

	it("notifies navigation without content snapshots, revisions or timestamp changes", () => {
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
		const onDidChange = vi.fn();
		const onDidNavigate = vi.fn();
		const state = createCanvasStateController({
			selectedItemIds,
			initialRootBoard: rootBoard,
			onDidChange,
			onDidNavigate,
		});

		state.openChildBoard(childBoard);
		const navigatedBack = state.navigateToPathIndex(0);
		expect(state.navigateToPathIndex(0)).toBe(false);

		expect(navigatedBack).toBe(true);
		expect(onDidChange).not.toHaveBeenCalled();
		expect(onDidNavigate).toHaveBeenCalledTimes(2);
		expect(state.getRevision()).toBe(0);
		expect(state.getDocumentMetadata().updatedAt).toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);
		expect(state.getBoardStack().map((board) => board.id)).toEqual(["board-root"]);
	});

	it.each(["selection", "navigation"])("does not commit %s-only history transactions", (change) => {
		const { state, child, selectedItemIds } = createCameraNavigationFixture();
		const token = state.beginHistoryTransaction();
		if (change === "selection") {
			selectedItemIds.add(state.currentBoard().items[0].id);
		} else {
			state.openChildBoard(child);
		}

		expect(state.commitHistoryTransaction(token)).toBe(false);
		expect(state.getRevision()).toBe(0);
		expect(state.getDocumentMetadata().updatedAt).toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);
		expect(state.undoHistory()).toBe(false);
		expect(state.redoHistory()).toBe(false);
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

	it("applies remote content while retaining this tab's board, camera and surviving selection", () => {
		const { state, child, sibling, selectedItemIds, applyCamera, getCamera, setCamera } = createCameraNavigationFixture();
		const homeView = { x: -140, y: -230, zoom: 0.8 };
		const childView = { x: 75, y: -900, zoom: 1.5 };
		setCamera(homeView);
		state.openChildBoard(child);
		setCamera(childView);
		const selectedId = child.items[0].id;
		selectedItemIds.add(selectedId);
		const remote = state.createDocumentSnapshot();
		remote.rootBoard.title = "Remote Home";
		remote.boardPathIds = [remote.rootBoard.id, sibling.id];
		remote.selectedItemIds = [];
		remote.camera = { x: -700, y: -800, zoom: 0.5 };
		remote.metadata.updatedAt = "2026-12-11T01:00:00.000Z";
		applyCamera.mockClear();

		state.applyDocumentSnapshot(remote, { preserveView: true });

		expect(state.currentBoard().id).toBe(child.id);
		expect(getCamera()).toEqual(childView);
		expect(applyCamera).not.toHaveBeenCalled();
		expect([...selectedItemIds]).toEqual([selectedId]);
		expect(state.getDocumentMetadata().updatedAt).toBe(remote.metadata.updatedAt);
		state.navigateToPathIndex(0);
		expect(state.currentBoard().title).toBe("Remote Home");
		expect(getCamera()).toEqual(homeView);
		const group = state.currentBoard().items.find((item) => item.type === "group" && item.board.id === sibling.id);
		if (!group || group.type !== "group") throw new Error("Missing sibling board.");
		state.openChildBoard(group.board);
		expect(getCamera()).toEqual({ x: 0, y: 0, zoom: 1 });
	});

	it("retains a readable active board when remote content moves it to a different parent", () => {
		const { state, child, sibling, getCamera, setCamera } = createCameraNavigationFixture();
		state.openChildBoard(child);
		const childView = { x: 80, y: -240, zoom: 2 };
		setCamera(childView);
		const remote = state.createDocumentSnapshot();
		const childGroup = remote.rootBoard.items.find((item) => item.type === "group" && item.board.id === child.id);
		const siblingGroup = remote.rootBoard.items.find((item) => item.type === "group" && item.board.id === sibling.id);
		if (!childGroup || !siblingGroup || siblingGroup.type !== "group") throw new Error("Missing fixture groups.");
		remote.rootBoard.items = remote.rootBoard.items.filter((item) => item !== childGroup);
		siblingGroup.board.items.push(childGroup);
		remote.boardPathIds = [remote.rootBoard.id];
		remote.camera = { x: -500, y: -400, zoom: 0.5 };

		state.applyDocumentSnapshot(remote, { preserveView: true });

		expect(state.getBoardStack().map((board) => board.id)).toEqual([remote.rootBoard.id, sibling.id, child.id]);
		expect(getCamera()).toEqual(childView);
	});

	it.each(["deleted", "unreadable"])("falls back to a remembered ancestor when the active board is %s", (change) => {
		const { state, child, selectedItemIds, getCamera, setCamera } = createCameraNavigationFixture();
		const homeView = { x: -120, y: -200, zoom: 0.75 };
		setCamera(homeView);
		state.openChildBoard(child);
		setCamera({ x: 300, y: 400, zoom: 2 });
		selectedItemIds.add(child.items[0].id);
		const remote = state.createDocumentSnapshot();
		if (change === "deleted") {
			remote.rootBoard.items = remote.rootBoard.items.filter((item) => item.type !== "group" || item.board.id !== child.id);
		}
		state.applyDocumentSnapshot(remote, {
			preserveView: true,
			canReadBoard: (_root, id) => id !== child.id,
		});

		expect(state.getBoardStack().map((board) => board.id)).toEqual([remote.rootBoard.id]);
		expect(getCamera()).toEqual(homeView);
		expect([...selectedItemIds]).toEqual([]);
	});

	it("retains the nearest surviving ancestor even when that ancestor has moved", () => {
		const { state, child, nested, sibling, getCamera, setCamera } = createCameraNavigationFixture();
		state.openChildBoard(child);
		const childView = { x: 80, y: -240, zoom: 2 };
		setCamera(childView);
		state.openChildBoard(nested);
		setCamera({ x: 300, y: -800, zoom: 0.5 });
		const remote = state.createDocumentSnapshot();
		const childGroup = remote.rootBoard.items.find((item) => item.type === "group" && item.board.id === child.id);
		const siblingGroup = remote.rootBoard.items.find((item) => item.type === "group" && item.board.id === sibling.id);
		if (!childGroup || childGroup.type !== "group" || !siblingGroup || siblingGroup.type !== "group") {
			throw new Error("Missing fixture groups.");
		}
		childGroup.board.items = [];
		remote.rootBoard.items = remote.rootBoard.items.filter((item) => item !== childGroup);
		siblingGroup.board.items.push(childGroup);

		state.applyDocumentSnapshot(remote, { preserveView: true });

		expect(state.getBoardStack().map((board) => board.id)).toEqual([remote.rootBoard.id, sibling.id, child.id]);
		expect(getCamera()).toEqual(childView);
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

			state.applyDocumentSnapshot(snapshot, { preserveView: true });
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
			version: CANVAS_DOCUMENT_VERSION,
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
