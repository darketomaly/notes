import type { ShareCollaboratorsScope } from "./share-collaborators-data";
import type { CanvasStatusPillController } from "./status-pill";

interface CreateShareLinkControlsOptions {
	button: HTMLButtonElement;
	getScope: () => ShareCollaboratorsScope | null;
	isCurrentScope: (scope: ShareCollaboratorsScope) => boolean;
	getBoardTitle: () => string;
	statusPill: CanvasStatusPillController;
}

export function createShareLinkControls({
	button, getScope, isCurrentScope, getBoardTitle, statusPill,
}: CreateShareLinkControlsOptions) {
	let generation = 0;
	let disposed = false;

	const copyLink = async (): Promise<void> => {
		const scope = getScope();
		if (!scope) return;
		const requestGeneration = ++generation;
		const title = getBoardTitle();
		const isCurrent = (): boolean =>
			!disposed && requestGeneration === generation && isCurrentScope(scope);

		try {
			await navigator.clipboard.writeText(window.location.href);
		} catch (error: unknown) {
			console.error("Failed to copy board URL to clipboard.", error);
			if (isCurrent()) {
				statusPill.show({
					message: "Could not copy board URL to clipboard.",
					tone: "error",
					icon: "cross",
				});
			}
			return;
		}

		if (isCurrent()) {
			statusPill.show({
				message: `Board ${title} URL copied to clipboard`,
				tone: "success",
				icon: "check",
			});
		}
	};

	button.addEventListener("click", copyLink);
	return {
		dispose: (): void => {
			disposed = true;
			button.removeEventListener("click", copyLink);
		},
	};
}
