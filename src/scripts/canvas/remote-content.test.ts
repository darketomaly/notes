import { describe, expect, it, vi } from "vitest";
import { createCanvasDocumentSnapshot } from "./document";
import type { Board, NoteItem } from "./model";
import { createCanvasRemoteContentController } from "./remote-content";
import { createCanvasStateController } from "./state";

describe("observed editor target removal", () => {
	it("distinguishes an unsaved new editor from a subsequently acknowledged target", () => {
		const other: NoteItem = { id: "other-note", type: "note", x: 0, y: 0, htmlContent: "Before", typingBold: false };
		const root: Board = { id: "root", title: "Home", items: [other], connections: [] };
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		const item: NoteItem = { id: "new-note", type: "note", x: 0, y: 0, htmlContent: "Pending", typingBold: false };
		const snapshot = createCanvasDocumentSnapshot({ rootBoard: root, boardPathIds: ["root"] });
		const finishEditing = vi.fn(), onEditorRemoved = vi.fn();
		const controller = createCanvasRemoteContentController({
			state, selectedItemIds: new Set(), getActiveEditorItem: () => item,
			canReadDocument: () => true, shouldDeferContent: () => true,
			hasActiveEditor: () => true, finishEditing, onEditorRemoved,
		});
		controller.rememberBoardContent(root);
		root.items.push(item);
		controller.observeRemoval(snapshot);
		expect(finishEditing).not.toHaveBeenCalled();
		expect(controller.shouldDeferApply(snapshot)).toBe(true);
		controller.rememberBoardContent(root);
		other.htmlContent = "Other pending content";
		finishEditing.mockImplementation(() => expect(controller.isRemovingEditor()).toBe(true));
		controller.observeRemoval(snapshot);
		expect(finishEditing).toHaveBeenCalledOnce();
		expect(onEditorRemoved).toHaveBeenCalledOnce();
		expect(root.items).toEqual([other]);
		expect(other.htmlContent).toBe("Other pending content");
		expect(controller.isRemovingEditor()).toBe(false);
	});

	it("clears target knowledge when leaving the authenticated document scope", () => {
		const item: NoteItem = { id: "note", type: "note", x: 0, y: 0, htmlContent: "", typingBold: false };
		const root: Board = { id: "root", title: "Home", items: [item], connections: [] };
		const state = createCanvasStateController({ initialRootBoard: root, selectedItemIds: new Set() });
		const finishEditing = vi.fn();
		const controller = createCanvasRemoteContentController({
			state, selectedItemIds: new Set(), getActiveEditorItem: () => item,
			canReadDocument: () => true, shouldDeferContent: () => true,
			hasActiveEditor: () => true, finishEditing, onEditorRemoved: () => {},
		});
		controller.rememberBoardContent(root);
		controller.reset();
		controller.observeRemoval(createCanvasDocumentSnapshot({
			rootBoard: { ...root, items: [] }, boardPathIds: ["root"],
		}));
		expect(finishEditing).not.toHaveBeenCalled();
	});
});
