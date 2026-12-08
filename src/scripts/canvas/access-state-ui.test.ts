import { describe, expect, it } from "vitest";
import {
	resolveCanvasAccessStateUiViewModel,
	type CanvasAccessStateUiSnapshot,
} from "./access-state-ui";

describe("resolveCanvasAccessStateUiViewModel", () => {
	it("reuses the access screen with login copy and no Home escape when signed out", () => {
		const snapshot = createSnapshot({
			canRead: false,
			canEdit: false,
			isCurrentBoardReadable: false,
			currentBoardTitle: "Company",
		});
		snapshot.accessState.unavailableReason = "login-required";

		expect(resolveCanvasAccessStateUiViewModel(snapshot)).toEqual({
			showNoAccessState: true,
			showHomeAction: false,
			noAccessTitle: "Please log in to view your cloud notes",
			noAccessDescription: expect.any(String),
		});
	});

	it("keeps canvas visible for readable scopes regardless of editability", () => {
		const viewModel = resolveCanvasAccessStateUiViewModel(
			createSnapshot({
				canRead: true,
				canEdit: false,
				isCurrentBoardReadable: true,
			}),
		);

		expect(viewModel.showNoAccessState).toBe(false);
	});

	it("shows no-access state when document read access is denied", () => {
		const viewModel = resolveCanvasAccessStateUiViewModel(
			createSnapshot({
				canRead: false,
				canEdit: false,
				isCurrentBoardReadable: false,
				currentBoardTitle: "Company",
			}),
		);

		expect(viewModel.showNoAccessState).toBe(true);
		expect(viewModel.noAccessTitle).toBe("No access to \"Company\"");
	});

	it("falls back to generic no-access title when board title is unavailable", () => {
		const viewModel = resolveCanvasAccessStateUiViewModel(
			createSnapshot({
				canRead: false,
				canEdit: false,
				isCurrentBoardReadable: false,
				currentBoardTitle: "   ",
			}),
		);

		expect(viewModel.showNoAccessState).toBe(true);
		expect(viewModel.noAccessTitle).toBe("No access to these notes");
	});

	it("shows board-unavailable state when no readable board remains", () => {
		const viewModel = resolveCanvasAccessStateUiViewModel(
			createSnapshot({
				canRead: true,
				canEdit: true,
				isCurrentBoardReadable: false,
				currentBoardTitle: "Company",
			}),
		);

		expect(viewModel.showNoAccessState).toBe(true);
		expect(viewModel.noAccessTitle).toBe("Board unavailable");
		expect(viewModel.noAccessDescription).toContain("\"Company\"");
	});
});

function createSnapshot({
	canRead,
	canEdit,
	isCurrentBoardReadable,
	currentBoardTitle = "Home",
}: {
	canRead: boolean;
	canEdit: boolean;
	isCurrentBoardReadable: boolean;
	currentBoardTitle?: string;
}): CanvasAccessStateUiSnapshot {
	return {
		accessState: {
			source: "cloud",
			workspaceId: "default",
			isWorkspaceOwner: false,
			canRead,
			canEdit,
			scopeBoardId: "company",
			effectiveScopeRootBoardIds: ["company"],
		},
		isCurrentBoardReadable,
		currentBoardTitle,
	};
}
