import { describe, expect, it, vi } from "vitest";
import { createItemCommandActions } from "./item-command-actions";
import { type Board, type NoteItem, type OrganizerItem } from "./model";

function setup() {
	const note: NoteItem = { id: "note", type: "note", x: 10, y: 20, htmlContent: "Text", typingBold: false, parentOrganizerId: "organizer" };
	const next: NoteItem = { ...note, id: "next", y: 100 };
	const organizer: OrganizerItem = { id: "organizer", type: "organizer", title: "Organizer", x: 0, y: 0, width: 280, height: 220 };
	const child: Board = { id: "child", title: "Child", items: [], connections: [] };
	const board: Board = {
		id: "home", title: "Home", items: [organizer, note, next, { id: "group", type: "group", title: "Child", x: 400, y: 0, board: child }],
		connections: [{ id: "internal", fromItemId: note.id, toItemId: next.id }, { id: "external", fromItemId: note.id, toItemId: "group" }],
	};
	const denied = new Set<string>();
	const mutate = vi.fn((action: () => void) => action());
	const layoutOrganizer = vi.fn();
	const setSelection = vi.fn();
	const actions = createItemCommandActions({
		getBoard: () => board, getBoardStack: () => [board], canReadBoard: id => !denied.has(id),
		canEditBoard: id => !denied.has(id), mutate, layoutOrganizer, setSelection,
	});
	return { actions, board, child, note, next, organizer, mutate, denied, layoutOrganizer };
}

describe("tap-based item commands", () => {
	it("transfers organizer children and only internal links in one mutation", () => {
		const { actions, board, child, mutate } = setup();
		actions.move(new Set(["organizer", "note"]), "child");
		expect(child.items.map(item => item.id)).toEqual(["organizer", "note", "next"]);
		expect(child.connections.map(edge => edge.id)).toEqual(["internal"]);
		expect(board.connections).toEqual([]);
		expect(mutate).toHaveBeenCalledTimes(1);
	});

	it("rejects cyclic moves and rechecks destination/source permission before mutating", () => {
		const { actions, denied, mutate } = setup();
		expect(actions.moveDestinations(new Set(["group"]))).toEqual([]);
		expect(() => actions.move(new Set(["group"]), "child")).toThrow(/destination/);
		expect(actions.moveDestinations(new Set(["note"]))).toHaveLength(1);
		denied.add("child");
		expect(() => actions.move(new Set(["note"]), "child")).toThrow(/destination/);
		denied.clear();
		denied.add("home");
		expect(() => actions.move(new Set(["note"]), "child")).toThrow(/editable/);
		expect(mutate).not.toHaveBeenCalled();
	});

	it("rejects removed source items without a mutation", () => {
		const { actions, board, mutate } = setup();
		board.items = board.items.filter(item => item.id !== "note");
		expect(() => actions.move(new Set(["note"]), "child")).toThrow(/available/);
		expect(mutate).not.toHaveBeenCalled();
	});
});
