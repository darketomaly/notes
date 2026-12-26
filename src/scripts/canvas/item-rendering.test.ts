import { describe, expect, it, vi } from "vitest";
import { createCanvasItemRendering } from "./item-rendering";
import type { Board, CanvasItem, NoteItem } from "./model";

function fixture() {
	const note: NoteItem = { id: "note", type: "note", x: 10, y: 20, htmlContent: "Before", typingBold: false };
	const child: Board = { id: "child", title: "Child", items: [], connections: [] };
	const board: Board = {
		id: "root", title: "Home", items: [
			note, { id: "group", type: "group", title: "Child", x: 30, y: 40, board: child },
		], connections: [],
	};
	const create = vi.fn(), update = vi.fn(), remove = vi.fn();
	const rendering = createCanvasItemRendering({ create, update, remove });
	rendering.sync(board);
	create.mockClear();
	return { board, note, child, create, update, remove, rendering };
}

describe("affected item rendering", () => {
	it("updates retained note/image presentation when an optional title is added, edited or removed", () => {
		const { rendering, board, note, create, remove } = fixture();
		const image = { id: "image", type: "image" as const, x: 0, y: 0, width: 100, height: 80, title: "Photo" };
		board.items.push(image);
		rendering.sync(board);
		create.mockClear();
		note.title = "Plan";
		image.title = "New photo";
		expect(rendering.sync(board).updated).toEqual(["note", "image"]);
		delete note.title;
		expect(rendering.sync(board).updated).toEqual(["note"]);
		expect(create).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();
	});

	it("updates only a changed presentation and ignores unrelated child-board content", () => {
		const { rendering, board, note, child, create, update, remove } = fixture();
		child.title = "Changed descendant metadata";
		child.items.push({ id: "child-note", type: "note", x: 0, y: 0, htmlContent: "Child content", typingBold: false });
		expect(rendering.sync(board)).toEqual({ added: [], updated: [], removed: [], connectionsChanged: false });
		note.htmlContent = "After";
		expect(rendering.sync(board)).toEqual({ added: [], updated: ["note"], removed: [], connectionsChanged: true });
		expect(update).toHaveBeenCalledExactlyOnceWith(note);
		expect(create).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();
	});

	it("tracks additions, removals, connections and replacement item identities", () => {
		const { rendering, board, note, create, update, remove } = fixture();
		board.items[0] = { ...note };
		board.items.splice(1, 1);
		const changes = rendering.sync(board);
		expect(changes.added).toEqual(["note"]);
		expect(changes.removed).toEqual(["group"]);
		expect(create).toHaveBeenCalledOnce();
		expect(remove.mock.calls.map(([id]) => id)).toEqual(["group", "note"]);
		expect(update).not.toHaveBeenCalled();
		board.connections.push({ id: "edge", fromItemId: "note", toItemId: "note" });
		expect(rendering.sync(board).connectionsChanged).toBe(true);
		expect(rendering.sync(board).connectionsChanged).toBe(false);
	});

	it.each([true, false])("retains created geometry with creator registration: %s", register => {
		const { rendering, board, note, create, update, remove } = fixture();
		const added: NoteItem = { ...note, id: "added-note", width: 170 };
		create.mockImplementation((item: CanvasItem) => {
			item.width = 280;
			if (register) rendering.remember(item);
		});
		board.items.push(added);
		expect(rendering.sync(board).added).toEqual([added.id]);
		expect(rendering.sync(board)).toEqual({ added: [], updated: [], removed: [], connectionsChanged: false });

		const replacement: NoteItem = { ...added, width: 170 };
		board.items[board.items.indexOf(added)] = replacement;
		expect(rendering.sync(board).added).toEqual([replacement.id]);
		expect(rendering.sync(board)).toEqual({ added: [], updated: [], removed: [], connectionsChanged: false });
		expect(create).toHaveBeenCalledTimes(2);
		expect(remove).toHaveBeenCalledExactlyOnceWith(added.id);
		expect(update).not.toHaveBeenCalled();

		replacement.width = 320;
		expect(rendering.sync(board).updated).toEqual([replacement.id]);
		expect(update).toHaveBeenCalledExactlyOnceWith(replacement);
	});

	it("captures imperative gesture geometry before applying restored history", () => {
		const { rendering, board, note, update } = fixture();
		note.width = 280;
		rendering.captureLivePresentation();
		note.width = undefined;
		expect(rendering.sync(board).updated).toEqual(["note"]);
		expect(update).toHaveBeenCalledExactlyOnceWith(note);
	});

	it("captures imperatively rendered edges before connection undo/redo", () => {
		const { rendering, board, create, update, remove } = fixture();
		board.connections.push({ id: "edge", fromItemId: "note", toItemId: "note" });
		rendering.captureLivePresentation();
		board.connections = [];
		expect(rendering.sync(board).connectionsChanged).toBe(true);
		board.connections.push({ id: "edge", fromItemId: "note", toItemId: "note" });
		expect(rendering.sync(board).connectionsChanged).toBe(true);
		board.connections = [];
		rendering.captureLivePresentation();
		board.connections.push({ id: "edge", fromItemId: "note", toItemId: "note" });
		expect(rendering.sync(board).connectionsChanged).toBe(true);
		expect(create).not.toHaveBeenCalled();
		expect(update).not.toHaveBeenCalled();
		expect(remove).not.toHaveBeenCalled();
	});
});
