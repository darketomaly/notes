import { describe, expect, it } from "vitest";
import { DEFAULT_CANVAS_DOCUMENT_UPDATED_AT } from "./document";
import { createCanvasStateController } from "./state";

describe("createCanvasStateController", () => {
	it("emits a document-mutation change for direct content edits", () => {
		const selectedItemIds = new Set<string>();
		const changes: Array<{
			reason: string;
			revision: number;
			updatedAt: string;
		}> = [];
		const state = createCanvasStateController({
			selectedItemIds,
			onDidChange: (change) => {
				changes.push({
					reason: change.reason,
					revision: change.revision,
					updatedAt: change.document.metadata.updatedAt,
				});
			},
		});

		expect(state.getDocumentMetadata().updatedAt).toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);

		state.notifyDocumentMutation();

		expect(changes).toHaveLength(1);
		expect(changes[0]).toEqual({
			reason: "document-mutation",
			revision: 1,
			updatedAt: changes[0].updatedAt,
		});
		expect(changes[0].updatedAt).not.toBe(DEFAULT_CANVAS_DOCUMENT_UPDATED_AT);
	});
});
