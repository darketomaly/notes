import { describe, expect, it, vi } from "vitest";
import type { Board } from "../model";
import { createTouchStructuralGestures } from "./touch-structural";

function setup() {
	const original: Board = { id: "board", title: "Board", connections: [], items: [
		{ id: "note", type: "note", x: 10, y: 20, htmlContent: "Before", typingBold: false, parentOrganizerId: "organizer" },
		{ id: "image", type: "image", x: 20, y: 30, width: 200, height: 140 },
		{ id: "organizer", type: "organizer", x: 0, y: 0, title: "Organizer", width: 360, height: 220 },
	] };
	let board = original;
	const cancelHistory = vi.fn();
	const stop = vi.fn();
	const gestures = createTouchStructuralGestures({ getBoard: () => board, getElement: () => undefined,
		cancelHistory, onRestore: vi.fn() });
	return { original, gestures, cancelHistory, stop, setBoard: (next: Board) => { board = next; } };
}

describe("provisional structural cancellation", () => {
	it("restores dragged/resized organizer children and derived geometry without reverting text", () => {
		const { original, gestures, cancelHistory, stop } = setup();
		gestures.begin(1, { stop });
		for (const item of original.items) {
			item.x += 70; item.y += 50; item.width = 500;
			if (item.type === "note") { item.height = 90; item.minHeight = 46; item.htmlContent = "New text"; }
			else if (item.type === "image" || item.type === "organizer") item.height = 800;
		}
		gestures.cancel();
		expect(original.items).toEqual([
			{ id: "note", type: "note", x: 10, y: 20, htmlContent: "New text", typingBold: false, parentOrganizerId: "organizer" },
			{ id: "image", type: "image", x: 20, y: 30, width: 200, height: 140 },
			{ id: "organizer", type: "organizer", x: 0, y: 0, title: "Organizer", width: 360, height: 220 },
		]);
		expect(stop).toHaveBeenCalledOnce();
		expect(cancelHistory).toHaveBeenCalledWith(1);
		expect(gestures.finish(1)).toBe(false);
	});

	it("does not resurrect removed items or change a replacement board", () => {
		const { original, gestures, setBoard } = setup();
		gestures.begin(1, { stop: vi.fn() });
		original.items.splice(0, 1);
		original.items[0].x += 100;
		const replacement: Board = { id: "other", title: "Other", items: [], connections: [] };
		setBoard(replacement);
		gestures.cancel();
		expect(original.items).toHaveLength(2);
		expect(original.items[0].x).toBe(20);
		expect(replacement.items).toEqual([]);
	});

	it("keeps completed geometry and refuses cancelled/stale end commits", () => {
		const { original, gestures, cancelHistory } = setup();
		gestures.begin(1, { stop: vi.fn() });
		gestures.cancel();
		gestures.begin(2, { stop: vi.fn() });
		original.items[0].x = 123;
		expect(gestures.finish(1)).toBe(false);
		expect(gestures.finish(2)).toBe(true);
		gestures.cancel();
		expect(original.items[0].x).toBe(123);
		expect(cancelHistory).toHaveBeenCalledTimes(1);
	});
});
