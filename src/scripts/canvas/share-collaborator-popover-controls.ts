import type { ShareCollaboratorProfile } from "./share-collaborators";

interface CreateShareCollaboratorPopoverControlsOptions {
	shareToolbar: HTMLElement;
	popover: HTMLElement;
	profileAvatar: HTMLImageElement;
	profileUsername: HTMLElement;
	removeAccessAction: HTMLButtonElement;
	canRemoveAccess?: (collaborator: ShareCollaboratorProfile) => boolean;
	onRemoveAccess: (collaborator: ShareCollaboratorProfile) => void | Promise<void>;
}

interface ShareCollaboratorPopoverControls {
	open: (collaborator: ShareCollaboratorProfile) => void;
	close: () => void;
	handleDocumentPointerDown: (target: EventTarget | null) => void;
}

export function createShareCollaboratorPopoverControls({
	shareToolbar,
	popover,
	profileAvatar,
	profileUsername,
	removeAccessAction,
	canRemoveAccess,
	onRemoveAccess,
}: CreateShareCollaboratorPopoverControlsOptions): ShareCollaboratorPopoverControls {
	let isOpen = false;
	let isRemoving = false;
	let activeCollaborator: ShareCollaboratorProfile | null = null;

	const canRemoveActiveCollaborator = (): boolean => {
		if (!activeCollaborator) {
			return false;
		}
		if (!canRemoveAccess) {
			return true;
		}
		return canRemoveAccess(activeCollaborator);
	};

	const syncRemovingState = (): void => {
		const canRemove = canRemoveActiveCollaborator();
		removeAccessAction.hidden = !canRemove;
		removeAccessAction.disabled =
			isRemoving || activeCollaborator === null || !canRemove;
	};

	const renderActiveCollaborator = (): void => {
		const collaborator = activeCollaborator;
		if (!collaborator) {
			profileAvatar.src = "";
			profileAvatar.alt = "";
			profileUsername.textContent = "";
			profileUsername.removeAttribute("title");
			syncRemovingState();
			return;
		}

		profileAvatar.src = collaborator.avatarUrl;
		profileAvatar.alt = `${collaborator.login} avatar`;
		profileUsername.textContent = collaborator.login;
		profileUsername.title = collaborator.login;
		syncRemovingState();
	};

	const close = (): void => {
		if (!isOpen || isRemoving) {
			return;
		}
		isOpen = false;
		popover.hidden = true;
		activeCollaborator = null;
		renderActiveCollaborator();
	};

	removeAccessAction.addEventListener("click", async (event) => {
		event.preventDefault();
		if (isRemoving || !activeCollaborator || !canRemoveActiveCollaborator()) {
			return;
		}

		isRemoving = true;
		syncRemovingState();
		try {
			await onRemoveAccess(activeCollaborator);
			isRemoving = false;
			syncRemovingState();
			close();
		} catch (error) {
			isRemoving = false;
			syncRemovingState();
			console.error("Failed to remove collaborator access.", error);
		}
	});

	return {
		open: (collaborator) => {
			activeCollaborator = collaborator;
			renderActiveCollaborator();
			isOpen = true;
			popover.hidden = false;
			queueMicrotask(() => {
				if (!removeAccessAction.hidden) {
					removeAccessAction.focus();
				}
			});
		},
		close,
		handleDocumentPointerDown: (target) => {
			if (!isOpen) {
				return;
			}
			if (
				target instanceof Node &&
				(shareToolbar.contains(target) || popover.contains(target))
			) {
				return;
			}
			close();
		},
	};
}
