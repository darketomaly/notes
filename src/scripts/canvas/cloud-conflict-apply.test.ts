import { describe, expect, it } from "vitest";
import { CANVAS_DOCUMENT_VERSION, type CanvasDocumentV1 } from "./document";
import { createCanvasCloudConflictApplyController } from "./cloud-conflict-apply";

describe("createCanvasCloudConflictApplyController", () => {
	it("discards deferred documents when the authenticated scope is reset", () => {
		let isEditing = true;
		const applied: CanvasDocumentV1[] = [];
		const controller = createCanvasCloudConflictApplyController({
			shouldDeferApply: () => isEditing,
			applyDocument: (document) => { applied.push(document); },
		});
		controller.queueRemoteDocument(createDocument("Previous user", "2026-01-01T00:00:00.000Z"));
		controller.reset();
		isEditing = false;

		expect(controller.flushDeferredRemoteDocumentIfIdle()).toBe(false);
		expect(applied).toEqual([]);
	});

	it("applies remote document immediately when no inline editor is active", () => {
		const appliedTitles: string[] = [];
		const controller = createCanvasCloudConflictApplyController({
			shouldDeferApply: () => false,
			applyDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
		});

		controller.queueRemoteDocument(createDocument("remote-now", "2026-01-01T00:00:00.000Z"));

		expect(appliedTitles).toEqual(["remote-now"]);
		expect(controller.hasDeferredRemoteDocument()).toBe(false);
	});

	it("defers while editing and flushes the newest deferred snapshot", () => {
		const appliedTitles: string[] = [];
		let isEditing = true;
		const controller = createCanvasCloudConflictApplyController({
			shouldDeferApply: () => isEditing,
			applyDocument: (document) => {
				appliedTitles.push(document.rootBoard.title);
			},
		});

		controller.queueRemoteDocument(createDocument("older", "2026-01-01T00:00:00.000Z"));
		controller.queueRemoteDocument(createDocument("newest", "2026-01-01T00:00:02.000Z"));
		expect(controller.hasDeferredRemoteDocument()).toBe(true);
		expect(appliedTitles).toEqual([]);

		isEditing = false;
		expect(controller.flushDeferredRemoteDocumentIfIdle()).toBe(true);
		expect(controller.flushDeferredRemoteDocumentIfIdle()).toBe(false);
		expect(appliedTitles).toEqual(["newest"]);
	});

	it("keeps deterministic tie-breaker ordering for equal timestamps", () => {
		const appliedDocuments: CanvasDocumentV1[] = [];
		let isEditing = true;
		const controller = createCanvasCloudConflictApplyController({
			shouldDeferApply: () => isEditing,
			applyDocument: (document) => {
				appliedDocuments.push(document);
			},
		});

		const first = createDocument("alpha", "2026-01-01T00:00:05.000Z");
		const second = createDocument("zeta", "2026-01-01T00:00:05.000Z");

		controller.queueRemoteDocument(first);
		controller.queueRemoteDocument(second);

		isEditing = false;
		controller.flushDeferredRemoteDocumentIfIdle();

		expect(appliedDocuments).toHaveLength(1);
		expect(appliedDocuments[0].rootBoard.title).toBe("zeta");
	});
});

function createDocument(title: string, updatedAt: string): CanvasDocumentV1 {
	return {
		version: CANVAS_DOCUMENT_VERSION,
		rootBoard: {
			id: "root",
			title,
			items: [],
			connections: [],
		},
		boardPathIds: ["root"],
		selectedItemIds: [],
		metadata: {
			ownerId: null,
			workspaceId: null,
			updatedAt,
		},
	};
}
