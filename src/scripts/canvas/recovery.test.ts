import { describe, expect, it } from "vitest";
import { createCanvasDocumentSnapshot } from "./document";
import { createCanvasRecoveryDocument } from "./recovery";

describe("createCanvasRecoveryDocument", () => {
	it("exports readable content without inaccessible subtrees, references or ACL metadata", () => {
		const document = createCanvasDocumentSnapshot({
			rootBoard: {
				id: "root", title: "Home", connections: [],
				items: [
					{ id: "note", type: "note", x: 0, y: 0, htmlContent: "Unsaved content.", typingBold: false },
					{
						id: "hidden-group", type: "group", title: "Private board", x: 200, y: 0,
						board: {
							id: "hidden", title: "Private board", connections: [],
							items: [{ id: "hidden-note", type: "note", x: 0, y: 0, htmlContent: "Private text.", typingBold: false }],
						},
					},
				],
			},
			boardPathIds: ["root"], selectedItemIds: ["note", "hidden-group"],
		});
		document.boardPathIds.push("hidden");
		document.metadata.acl = { sharedWith: [{ userId: "hidden-principal", role: "viewer" }] };
		document.rootBoard.connections.push({ id: "hidden-edge", fromItemId: "note", toItemId: "hidden-group" });
		const recovery = createCanvasRecoveryDocument(document, (id) => id === "root");
		expect(recovery.rootBoard.items).toHaveLength(1);
		expect(recovery.rootBoard.items[0]).toMatchObject({ htmlContent: "Unsaved content." });
		expect(recovery.rootBoard.connections).toEqual([]);
		expect(recovery.boardPathIds).toEqual(["root"]);
		expect(recovery.selectedItemIds).toEqual(["note"]);
		expect(JSON.stringify(recovery)).not.toContain("Private");
		expect(JSON.stringify(recovery)).not.toContain("hidden-principal");
		expect(recovery.metadata).not.toHaveProperty("acl");
		expect(document.rootBoard.items).toHaveLength(2);
	});

	it("refuses recovery when the document root is unreadable", () => {
		const document = createCanvasDocumentSnapshot({
			rootBoard: { id: "denied", title: "Private", items: [], connections: [] }, boardPathIds: ["denied"],
		});
		expect(() => createCanvasRecoveryDocument(document, () => false)).toThrow("readable document access");
	});
});
