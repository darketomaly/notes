import { describe, expect, it } from "vitest";
import { editorContentChanged, reconcileBoardContent } from "./content-reconcile";
import { createCanvasDocumentSnapshot } from "./document";
import type { Board } from "./model";

function fixture(): Board {
	return { id: "root", title: "Home", connections: [], items: [
		{ id: "note", type: "note", x: 10, y: 20, htmlContent: "Old", typingBold: false, height: 70 },
		{ id: "group", type: "group", x: 30, y: 40, title: "Child", board: {
			id: "child", title: "Child", connections: [], items: [],
		} },
	] };
}

describe("stable live content identities", () => {
	it.each(["note", "image"] as const)("retains %s identity and defers title changes while editing", type => {
		const item = type === "note"
			? { id: "titled", type, x: 0, y: 0, title: "Before", htmlContent: "Body", typingBold: false }
			: { id: "titled", type, x: 0, y: 0, title: "Before", width: 100, height: 80, src: "photo.png" };
		const live: Board = { id: "root", title: "Home", items: [item], connections: [] };
		const incoming = structuredClone(live);
		const changed = incoming.items[0];
		if (changed.type !== "note" && changed.type !== "image") throw new Error("Missing titled item.");
		expect(editorContentChanged(item, changed)).toBe(false);
		changed.title = "After";
		expect(editorContentChanged(item, changed)).toBe(true);
		reconcileBoardContent(live, incoming);
		expect(live.items[0]).toBe(item);
		expect(item.title).toBe("After");
		delete changed.title;
		expect(editorContentChanged(item, changed)).toBe(true);
		reconcileBoardContent(live, incoming);
		expect(item.title).toBeUndefined();
	});

	it("updates existing models without retaining obsolete fields or mutating the source snapshot", () => {
		const live = fixture();
		const originalNote = live.items[0];
		const incoming = createCanvasDocumentSnapshot({ rootBoard: live, boardPathIds: ["root"] }).rootBoard;
		const note = incoming.items[0];
		if (note.type !== "note") throw new Error("Missing note.");
		note.htmlContent = "Remote";
		delete note.height;
		const source = structuredClone(incoming);
		expect(reconcileBoardContent(live, incoming)).toBe(live);
		expect(live.items[0]).toBe(originalNote);
		expect(live.items[0]).toMatchObject({ htmlContent: "Remote", height: undefined });
		expect(incoming).toEqual(source);
		note.htmlContent = "Later";
		expect(live.items[0]).toMatchObject({ htmlContent: "Remote" });
	});

	it("retains moved board identities, clones additions and removes deleted content", () => {
		const live = fixture();
		const group = live.items[1];
		if (group.type !== "group") throw new Error("Missing group.");
		const child = group.board;
		const incoming = fixture();
		const moved = incoming.items.pop();
		if (!moved || moved.type !== "group") throw new Error("Missing group.");
		incoming.items = [{ id: "parent", type: "group", x: 0, y: 0, title: "Parent", board: {
			id: "parent-board", title: "Parent", items: [moved], connections: [],
		} }];
		reconcileBoardContent(live, incoming);
		expect(live.items).toHaveLength(1);
		const parent = live.items[0];
		if (parent.type !== "group") throw new Error("Missing parent.");
		const nested = parent.board.items[0];
		if (nested.type !== "group") throw new Error("Missing nested board.");
		expect(nested.board.id).toBe(child.id);
		expect(nested.board).toBe(child);
		expect(parent).not.toBe(incoming.items[0]);
	});

	it("isolates a replacement item type from its incoming snapshot", () => {
		const live = fixture();
		const incoming = fixture();
		const replacement = {
			id: "note", type: "image" as const, x: 10, y: 20, width: 120, height: 80, src: "original.png",
		};
		incoming.items[0] = replacement;
		reconcileBoardContent(live, incoming);
		expect(live.items[0]).not.toBe(replacement);
		replacement.src = "changed.png";
		expect(live.items[0]).toMatchObject({ type: "image", src: "original.png" });
	});
});
