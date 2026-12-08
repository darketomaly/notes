import type { CanvasDocumentAccessState } from "./cloud-persistence";

export interface CanvasAccessStateUiSnapshot {
	accessState: CanvasDocumentAccessState;
	isCurrentBoardReadable: boolean;
	currentBoardTitle: string;
}

export interface CanvasAccessStateUiViewModel {
	showNoAccessState: boolean;
	noAccessTitle: string;
	noAccessDescription: string;
}

interface CreateCanvasAccessStateUiControllerOptions {
	noAccessState: HTMLElement;
	noAccessTitle: HTMLElement;
	noAccessDescription: HTMLElement;
}

export interface CanvasAccessStateUiController {
	sync: (snapshot: CanvasAccessStateUiSnapshot) => void;
}

export function createCanvasAccessStateUiController({
	noAccessState,
	noAccessTitle,
	noAccessDescription,
}: CreateCanvasAccessStateUiControllerOptions): CanvasAccessStateUiController {
	return {
		sync: (snapshot) => {
			const viewModel = resolveCanvasAccessStateUiViewModel(snapshot);
			noAccessState.hidden = !viewModel.showNoAccessState;
			noAccessTitle.textContent = viewModel.showNoAccessState ? viewModel.noAccessTitle : "";
			noAccessDescription.textContent = viewModel.showNoAccessState
				? viewModel.noAccessDescription
				: "";
		},
	};
}

export function resolveCanvasAccessStateUiViewModel(
	snapshot: CanvasAccessStateUiSnapshot,
): CanvasAccessStateUiViewModel {
	const boardTitle = normalizeBoardTitle(snapshot.currentBoardTitle);

	if (!snapshot.accessState.canRead) {
		return {
			showNoAccessState: true,
			noAccessTitle: boardTitle
				? `No access to ${boardTitle}`
				: "No access to these notes",
			noAccessDescription:
				"Ask the owner to share this board or a parent group with your account.",
		};
	}

	if (!snapshot.isCurrentBoardReadable) {
		return {
			showNoAccessState: true,
			noAccessTitle: "Board unavailable",
			noAccessDescription: `${boardTitle} is no longer available in your shared scope.`,
		};
	}

	return {
		showNoAccessState: false,
		noAccessTitle: "",
		noAccessDescription: "",
	};
}

function normalizeBoardTitle(value: string): string | null {
	const normalized = value.trim();
	if (normalized.length === 0) {
		return null;
	}
	return `"${normalized}"`;
}
