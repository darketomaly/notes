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
	showHomeAction: boolean;
}

interface CreateCanvasAccessStateUiControllerOptions {
	noAccessState: HTMLElement;
	noAccessTitle: HTMLElement;
	noAccessDescription: HTMLElement;
	noAccessHomeAction: HTMLElement;
}

export interface CanvasAccessStateUiController {
	sync: (snapshot: CanvasAccessStateUiSnapshot) => void;
}

export function createCanvasAccessStateUiController({
	noAccessState,
	noAccessTitle,
	noAccessDescription,
	noAccessHomeAction,
}: CreateCanvasAccessStateUiControllerOptions): CanvasAccessStateUiController {
	return {
		sync: (snapshot) => {
			const viewModel = resolveCanvasAccessStateUiViewModel(snapshot);
			noAccessState.hidden = !viewModel.showNoAccessState;
			noAccessState.setAttribute("aria-busy", String(snapshot.accessState.unavailableReason === "loading"));
			noAccessHomeAction.hidden = !viewModel.showHomeAction;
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
	const reason = snapshot.accessState.unavailableReason;
	if (reason) {
		const messages = {
			"loading": {
				noAccessTitle: "Loading cloud notes",
				noAccessDescription: "Checking your session...",
			},
			"login-required": {
				noAccessTitle: "Please log in to view your cloud notes",
				noAccessDescription: "Log in to your account, then return here to access your notes.",
			},
			"load-failed": {
				noAccessTitle: "Could not load your cloud notes",
				noAccessDescription: "Check your connection and try again. Your notes are only available from the cloud.",
			},
		};
		return { showNoAccessState: true, showHomeAction: false, ...messages[reason] };
	}

	if (!snapshot.accessState.canRead) {
		return {
			showNoAccessState: true,
			showHomeAction: true,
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
			showHomeAction: true,
			noAccessTitle: "Board unavailable",
			noAccessDescription: `${boardTitle} is no longer available in your shared scope.`,
		};
	}

	return {
		showNoAccessState: false,
		showHomeAction: false,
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
