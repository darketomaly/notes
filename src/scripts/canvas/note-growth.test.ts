import { describe, expect, it, vi } from "vitest";
import { type Board, type CanvasItem, type ImageItem, type NoteItem, getItemFallbackSize } from "./model";
import { createNoteGrowthReflow } from "./note-growth";

function note(id: string, x: number, y: number, width = 100): NoteItem {
	return { id, type: "note", x, y, width, htmlContent: "Text", typingBold: false };
}

function setup(items: CanvasItem[]) {
	let board: Board = { id: "board", title: "Board", items, connections: [] };
	let scope: string | null = "own";
	const sizes = new Map<string, { width: number; height: number }>();
	const moveItem = vi.fn((item: CanvasItem, y: number) => { item.y = y; });
	const getSize = vi.fn((item: CanvasItem) => sizes.get(item.id) ?? getItemFallbackSize(item));
	const reflow = createNoteGrowthReflow({ getBoard: () => board, getScope: () => scope, getSize, moveItem });
	return { reflow, sizes, moveItem, getSize,
		setScope: (next: string | null) => { scope = next; },
		setBoard: (next: Board) => { board = next; },
	};
}

describe("note growth reflow", () => {
	it.each(["note", "image"] as const)("pushes immediately for an empty %s title without repeating on typing or pulling on removal", type => {
		const source: NoteItem | ImageItem = type === "note" ? note("source", 0, 0)
			: { id: "source", type, x: 0, y: 0, width: 100, height: 80 };
		const height = getItemFallbackSize(source).height;
		const below = note("below", 0, height + 12);
		const tail = note("tail", 0, height + 70);
		const overlapping = note("overlapping", 0, height - 10);
		const lateral = note("lateral", 100, height + 12);
		const { reflow, moveItem, sizes } = setup([tail, overlapping, source, lateral, below]);
		reflow.begin(source);
		sizes.set(source.id, { width: 100, height: height + 38 });
		expect(reflow.reflow(source)).toBe(true);
		expect([below.y, tail.y]).toEqual([height + 50, height + 108]);
		expect([overlapping.y, lateral.y]).toEqual([height - 10, height + 12]);
		source.title = "Title";
		expect(reflow.reflow(source)).toBe(false);
		delete source.title;
		sizes.delete(source.id);
		expect(reflow.reflow(source)).toBe(false);
		expect([below.y, tail.y]).toEqual([height + 50, height + 108]);
		expect(moveItem).toHaveBeenCalledTimes(2);
		reflow.finish(source);
	});

	it("pushes multiple branches and their downstream collisions regardless of board order", () => {
		const source = note("source", 0, 0, 240);
		const left = note("left", 0, 60);
		const right = note("right", 140, 60);
		const bridge = note("bridge", 70, 120);
		const tail = note("tail", 70, 180);
		const distant = note("distant", 0, 600);
		const { reflow, sizes, getSize } = setup([tail, bridge, right, source, distant, left]);
		expect(getSize).not.toHaveBeenCalled();
		reflow.begin(source);
		sizes.set(source.id, { width: 240, height: 100 });
		reflow.reflow(source);
		expect([left.y, right.y, bridge.y, tail.y, distant.y]).toEqual([112, 112, 170, 228, 600]);
		sizes.set(source.id, { width: 240, height: 120 });
		reflow.reflow(source);
		expect([left.y, right.y, bridge.y, tail.y]).toEqual([132, 132, 190, 248]);
		expect(source).toMatchObject({ x: 0, y: 0 });
		expect(source).not.toHaveProperty("height");
	});

	it("leaves lateral, above and pre-existing overlapping items alone, and never pulls items upward", () => {
		const source = note("source", 0, 60);
		const lateral = note("lateral", 100, 120);
		const above = note("above", 0, 0);
		const overlap = note("overlap", 0, 80);
		const below = note("below", 0, 120);
		const { reflow, sizes, moveItem } = setup([source, lateral, above, overlap, below]);
		reflow.begin(source);
		sizes.set(source.id, { width: 100, height: 120 });
		reflow.reflow(source);
		expect(moveItem.mock.calls.map(([item]) => item.id)).toEqual(["below"]);
		expect(below.y).toBe(192);
		sizes.set(source.id, { width: 100, height: 46 });
		reflow.reflow(source);
		reflow.reflow(source);
		expect(moveItem).toHaveBeenCalledTimes(1);
		expect([lateral.y, above.y, overlap.y, below.y]).toEqual([120, 0, 80, 192]);
	});

	it("moves an organizer as one obstacle, retaining its child offsets and cascading to other item types", () => {
		const source = note("source", 0, 0, 240);
		const child = { ...note("child", 10, 110), parentOrganizerId: "organizer" };
		const organizer: CanvasItem = {
			id: "organizer", type: "organizer", x: 0, y: 60, width: 240, height: 130, title: "Organizer",
		};
		const image: CanvasItem = { id: "image", type: "image", x: 0, y: 210, width: 100, height: 80 };
		const group: CanvasItem = {
			id: "group", type: "group", x: 0, y: 310, title: "Group",
			board: { id: "nested", title: "Group", items: [note("nested-note", 0, 0)], connections: [] },
		};
		const { reflow, sizes } = setup([child, group, organizer, image, source]);
		reflow.begin(source);
		sizes.set(source.id, { width: 240, height: 140 });
		reflow.reflow(source);
		expect([organizer.y, child.y, image.y, group.y]).toEqual([152, 202, 294, 386]);
		expect(group.board.items[0].y).toBe(0);
	});

	it("uses the containing organizer's old and new bounds when its note expands", () => {
		const source = { ...note("source", 10, 50), parentOrganizerId: "organizer" };
		const sibling = { ...note("sibling", 10, 110), parentOrganizerId: "organizer" };
		const organizer: CanvasItem = {
			id: "organizer", type: "organizer", x: 0, y: 0, width: 240, height: 170, title: "Organizer",
		};
		const below = note("below", 0, 190);
		const { reflow, moveItem } = setup([source, sibling, organizer, below]);
		reflow.begin(source);
		organizer.height = 260;
		sibling.y = 200;
		reflow.reflow(source);
		expect(moveItem.mock.calls.map(([item]) => item.id)).toEqual(["below"]);
		expect(below.y).toBe(272);
		expect(sibling.y).toBe(200);
	});

	it("does nothing for fixed-height content changes or after editing, removal or scope changes", () => {
		const source = { ...note("source", 0, 0), height: 46 };
		const below = note("below", 0, 60);
		const fixture = setup([source, below]);
		fixture.reflow.begin(source);
		source.htmlContent = "Much longer text";
		fixture.reflow.reflow(source);
		fixture.reflow.finish(source);
		fixture.sizes.set(source.id, { width: 100, height: 160 });
		fixture.reflow.reflow(source);
		fixture.reflow.begin(source);
		fixture.sizes.set(source.id, { width: 100, height: 180 });
		fixture.setScope(null);
		fixture.reflow.reflow(source);
		fixture.setScope("own");
		fixture.reflow.begin(source);
		fixture.sizes.set(source.id, { width: 100, height: 200 });
		fixture.setBoard({ id: "other", title: "Other", items: [source, below], connections: [] });
		fixture.reflow.reflow(source);
		fixture.reflow.begin(source);
		fixture.setBoard({ id: "removed", title: "Removed", items: [below], connections: [] });
		fixture.reflow.reflow(source);
		expect(fixture.moveItem).not.toHaveBeenCalled();
	});

	it("discards remembered bounds on scope/removal synchronization and page cleanup", () => {
		const source = note("source", 0, 0);
		const items = [source, note("below", 0, 60)];
		const { reflow, sizes, setScope, moveItem } = setup(items);
		reflow.begin(source);
		setScope(null);
		reflow.sync();
		setScope("own");
		sizes.set(source.id, { width: 100, height: 120 });
		reflow.reflow(source);
		reflow.begin(source);
		items.shift();
		reflow.sync();
		items.unshift(source);
		sizes.set(source.id, { width: 100, height: 160 });
		reflow.reflow(source);
		reflow.begin(source);
		reflow.reset();
		sizes.set(source.id, { width: 100, height: 180 });
		reflow.reflow(source);
		expect(moveItem).not.toHaveBeenCalled();
	});
});
