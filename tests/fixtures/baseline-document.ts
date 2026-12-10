import { createCanvasDocumentSnapshot } from "../../src/scripts/canvas/document";
import type { Board } from "../../src/scripts/canvas/model";
import { OWN_HOME_ID } from "./notes-environment";

export type BaselineFixture = "small" | "workspace" | "large-board";
export const BASELINE_NOTE_TEXT = "Synthetic baseline note. ".repeat(84).slice(0, 2_000);
export const BASELINE_ASSET_ORIGIN = "https://assets.e2e.test";

export function createBaselineDocument(fixture: BaselineFixture = "small") {
	const boardCount = fixture === "workspace" ? 100 : 1;
	const itemsPerBoard = fixture === "workspace" ? 10 : fixture === "large-board" ? 200 : 1;
	const boards: Board[] = Array.from({ length: boardCount }, (_, index) => ({
		id: index === 0 ? OWN_HOME_ID : `baseline-board-${index}`,
		title: index === 0 ? "Home" : `Board ${index}`,
		items: [],
		connections: [],
	}));
	for (const [index, board] of boards.entries()) {
		const children = boards.slice(index * 2 + 1, index * 2 + 3);
		for (let slot = 0; slot < itemsPerBoard - children.length; slot += 1) {
			const large = fixture === "large-board";
			const x = large ? 20 + (slot % 20) * 240 : 150 + (slot % 4) * 270;
			const y = large ? 220 + Math.floor(slot / 20) * 180 : 230 + Math.floor(slot / 4) * 180;
			board.items.push(large && slot % 10 === 0 ? {
				id: `baseline-image-${slot}`,
				type: "image",
				x, y, width: 200, height: 140,
				src: `${BASELINE_ASSET_ORIGIN}/image-${slot}.svg`,
			} : {
				id: `baseline-note-${index}-${slot}`,
				type: "note",
				x, y, width: large ? 220 : 240, height: 140,
				htmlContent: BASELINE_NOTE_TEXT,
				typingBold: false,
			});
		}
		for (const [slot, child] of children.entries()) {
			board.items.push({
				id: `baseline-group-${child.id}`,
				type: "group",
				title: child.title,
				x: 450 + slot * 200,
				y: 100,
				width: 150,
				board: child,
			});
		}
	}
	return createCanvasDocumentSnapshot({
		rootBoard: boards[0],
		boardPathIds: [OWN_HOME_ID],
		camera: { x: 0, y: 0, zoom: fixture === "large-board" ? 0.25 : 1 },
		metadata: { ownerId: "7", workspaceId: "default", updatedAt: "2026-01-01T00:00:00.000Z" },
	});
}
