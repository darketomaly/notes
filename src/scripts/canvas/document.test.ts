import { describe, expect, it } from "vitest";
import {
	CANVAS_DOCUMENT_VERSION,
	DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
	MAX_CANVAS_ZOOM,
	parseCanvasDocumentValue,
	serializeCanvasDocument,
} from "./document";

function createRootBoardPayload(): Record<string, unknown> {
	return {
		id: "root",
		title: "Home",
		items: [],
		connections: [],
	};
}

describe("parseCanvasDocumentValue", () => {
	it("migrates version 2 and round-trips optional titles without changing content, assets or geometry", () => {
		const original = {
			version: 2, rootBoard: { ...createRootBoardPayload(), items: [
				{ id: "note", type: "note", x: 10, y: 20, title: "Plan", htmlContent: "<b>Body</b>", typingBold: true, height: 80 },
				{ id: "image", type: "image", x: 30, y: 40, title: "Photo", src: "original.png", width: 200, height: 100 },
				{ id: "empty", type: "note", x: 0, y: 0, title: "   ", htmlContent: "", typingBold: false },
			] }, boardPathIds: ["root"],
		};
		const parsed = parseCanvasDocumentValue(original);
		expect(parsed).toMatchObject({ version: CANVAS_DOCUMENT_VERSION, rootBoard: { items: [
			original.rootBoard.items[0], original.rootBoard.items[1], { id: "empty", title: undefined },
		] } });
		expect(original.version).toBe(2);
		const wire = JSON.parse(serializeCanvasDocument(parsed!));
		expect(wire.rootBoard.items[0].title).toBe("Plan");
		expect(wire.rootBoard.items[1].title).toBe("Photo");
		expect(wire.rootBoard.items[2]).not.toHaveProperty("title");
		expect(parseCanvasDocumentValue(wire)).toEqual(parsed);
	});

	it("migrates version 1 without rewriting legacy image/background originals or view metadata", () => {
		const original = {
			version: 1,
			rootBoard: {
				...createRootBoardPayload(),
				items: [
					{ id: "image", type: "image", x: 10, y: 20, src: "data:image/png;base64,original", width: 200, height: 100 },
					{ id: "group", type: "group", x: 30, y: 40, title: "Child", backgroundImageUrl: "data:image/png;base64,background",
						board: { id: "child", title: "Child", items: [], connections: [] } },
				],
			},
			boardPathIds: ["root"], selectedItemIds: ["image"], camera: { x: 10, y: 20, zoom: 0.5 },
			metadata: { ownerId: "7", workspaceId: "default", updatedAt: "2026-01-01T00:00:00.000Z" },
		};
		const migrated = parseCanvasDocumentValue(original);
		expect(migrated).toMatchObject({ ...original, version: CANVAS_DOCUMENT_VERSION });
		expect(original.version).toBe(1);
	});

	it("round-trips stable references, including a retained legacy original, without inventing image URLs", () => {
		const id = "abcdef01-2345-6789-abcd-0123456789ab";
		const parsed = parseCanvasDocumentValue({
			version: 2, rootBoard: { ...createRootBoardPayload(), items: [
				{ id: "image", type: "image", assetId: id.toUpperCase(), x: 0, y: 0, width: 200, height: 100 },
				{ id: "group", type: "group", backgroundAssetId: id, backgroundImageUrl: "data:image/png;base64,original",
					x: 10, y: 10, title: "Child", board: { id: "child", title: "Child", items: [], connections: [] } },
			] }, boardPathIds: ["root"],
		});
		expect(parsed).not.toBeNull();
		const wire = JSON.parse(serializeCanvasDocument(parsed!));
		expect(wire.rootBoard.items[0]).toMatchObject({ assetId: id });
		expect(wire.rootBoard.items[0]).not.toHaveProperty("src");
		expect(wire.rootBoard.items[1]).toMatchObject({ backgroundAssetId: id, backgroundImageUrl: "data:image/png;base64,original" });
	});

	it.each(["not-a-uuid", "00000000-0000-0000-0000-000000000000", 42])("rejects invalid asset references without silently dropping originals (%s)", assetId => {
		expect(parseCanvasDocumentValue({
			version: 2, rootBoard: { ...createRootBoardPayload(), items: [
				{ id: "image", type: "image", assetId, src: "data:image/png;base64,original" },
			] }, boardPathIds: ["root"],
		})).toBeNull();
	});

	it("migrates legacy version-0 payloads to the current document version", () => {
		const parsed = parseCanvasDocumentValue({
			version: 0,
			rootBoard: createRootBoardPayload(),
			boardPathIds: ["root"],
			selectedItemIds: [],
		});

		expect(parsed).not.toBeNull();
		if (!parsed) {
			return;
		}

		expect(parsed.version).toBe(CANVAS_DOCUMENT_VERSION);
		expect(parsed.metadata).toEqual({
			ownerId: null,
			workspaceId: null,
			updatedAt: DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
		});
	});

	it("normalizes malformed and orphaned references", () => {
		const parsed = parseCanvasDocumentValue({
			version: CANVAS_DOCUMENT_VERSION,
			rootBoard: {
				id: "root",
				title: "Home",
				items: [
					{
						id: "org-1",
						type: "organizer",
						x: 0,
						y: 0,
						title: "Organizer",
						width: 360,
						height: 220,
					},
					{
						id: "note-1",
						type: "note",
						x: 10,
						y: 10,
						htmlContent: "A",
						typingBold: false,
						parentOrganizerId: "org-1",
					},
					{
						id: "note-1",
						type: "note",
						x: 40,
						y: 40,
						htmlContent: "B",
						typingBold: false,
					},
					{
						id: "note-2",
						type: "note",
						x: 80,
						y: 80,
						htmlContent: "C",
						typingBold: false,
						parentOrganizerId: "missing-organizer",
					},
				],
				connections: [
					{ id: "c-1", fromItemId: "note-1", toItemId: "note-2" },
					{ id: "c-1", fromItemId: "note-2", toItemId: "note-1" },
					{ id: "c-2", fromItemId: "ghost", toItemId: "note-2" },
				],
			},
			boardPathIds: ["root", "missing-board"],
			selectedItemIds: ["note-2", "ghost", "note-2"],
			camera: { x: 10, y: -20, zoom: 99 },
			metadata: {
				ownerId: "   ",
				workspaceId: "workspace-1",
				updatedAt: "not-a-date",
				acl: {
					sharedWith: [
						{ userId: "user-b", role: "viewer" },
						{ userId: "user-a", role: "editor" },
						{ userId: "user-a", role: "viewer" },
						{ userId: "", role: "editor" },
					],
				},
			},
		});

		expect(parsed).not.toBeNull();
		if (!parsed) {
			return;
		}

		expect(parsed.boardPathIds).toEqual(["root"]);
		expect(parsed.selectedItemIds).toEqual(["note-2"]);
		expect(parsed.camera).toEqual({ x: 10, y: -20, zoom: MAX_CANVAS_ZOOM });

		const note1Count = parsed.rootBoard.items.filter((item) => item.id === "note-1").length;
		expect(note1Count).toBe(1);

		const note2 = parsed.rootBoard.items.find((item) => item.id === "note-2");
		expect(note2).toBeTruthy();
		if (!note2 || note2.type !== "note") {
			return;
		}
		expect(note2.parentOrganizerId).toBeUndefined();

		expect(parsed.rootBoard.connections).toEqual([
			{ id: "c-1", fromItemId: "note-1", toItemId: "note-2" },
		]);

		expect(parsed.metadata).toEqual({
			ownerId: null,
			workspaceId: "workspace-1",
			updatedAt: DEFAULT_CANVAS_DOCUMENT_UPDATED_AT,
			acl: {
				sharedWith: [
					{ userId: "user-a", role: "editor" },
					{ userId: "user-b", role: "viewer" },
				],
			},
		});
	});

	it("rejects unsupported future document versions", () => {
		const parsed = parseCanvasDocumentValue({
			version: CANVAS_DOCUMENT_VERSION + 1,
			rootBoard: createRootBoardPayload(),
			boardPathIds: ["root"],
			selectedItemIds: [],
		});

		expect(parsed).toBeNull();
	});
});
