import type { ShareCollaboratorProfile } from "./share-collaborators";
import type { NotesEffectiveCollaboratorGrant } from "./sharing/effective-collaborators-contracts";

interface CreateShareCollaboratorPopoverControlsOptions {
	shareToolbar: HTMLElement;
	popover: HTMLElement;
	profileAvatar: HTMLImageElement;
	profileAvatarFallback: HTMLElement;
	profileUsername: HTMLElement;
	accessSummary: HTMLElement;
	accessSources: HTMLElement;
	feedback: HTMLElement;
	canRemoveAccess?: (collaborator: ShareCollaboratorProfile, grant: NotesEffectiveCollaboratorGrant) => boolean;
	onRemoveAccess: (collaborator: ShareCollaboratorProfile, grant: NotesEffectiveCollaboratorGrant) => void | Promise<void>;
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
	profileAvatarFallback,
	profileUsername,
	accessSummary,
	accessSources,
	feedback,
	canRemoveAccess,
	onRemoveAccess,
}: CreateShareCollaboratorPopoverControlsOptions): ShareCollaboratorPopoverControls {
	let isOpen = false;
	let isRemoving = false;
	let activeCollaborator: ShareCollaboratorProfile | null = null;
	let generation = 0;

	const canRemove = (collaborator: ShareCollaboratorProfile, grant: NotesEffectiveCollaboratorGrant): boolean =>
		grant.canManage && grant.grantId !== null && grant.grantingScope !== null &&
		(canRemoveAccess?.(collaborator, grant) ?? true);

	const syncRemovingState = (): void => {
		for (const button of accessSources.querySelectorAll<HTMLButtonElement>("button")) {
			const grant = activeCollaborator?.grants[Number(button.dataset.grantIndex)];
			const permitted = Boolean(activeCollaborator && grant && canRemove(activeCollaborator, grant));
			button.hidden = !permitted;
			button.disabled = isRemoving || !permitted;
		}
	};

	const renderActiveCollaborator = (): void => {
		const collaborator = activeCollaborator;
		if (!collaborator) {
			profileAvatar.removeAttribute("src");
			profileAvatar.alt = "";
			profileAvatar.hidden = true;
			profileAvatarFallback.hidden = true;
			profileUsername.textContent = "";
			delete profileUsername.dataset.tooltip;
			accessSummary.textContent = "";
			accessSources.replaceChildren();
			feedback.textContent = "";
			return;
		}

		profileAvatar.hidden = collaborator.avatarUrl === null;
		profileAvatarFallback.hidden = collaborator.avatarUrl !== null;
		if (collaborator.avatarUrl) profileAvatar.src = collaborator.avatarUrl;
		else profileAvatar.removeAttribute("src");
		profileAvatar.alt = `${collaborator.displayName} avatar`;
		profileUsername.textContent = collaborator.displayName;
		profileUsername.dataset.tooltip = collaborator.displayName;
		accessSummary.textContent = collaborator.effectiveRole === "editor" ? "Can edit" : "Can view";
		feedback.textContent = "";
		accessSources.replaceChildren();
		collaborator.grants.forEach((grant, index) => {
			const item = document.createElement("li");
			item.className = "share-collaborator-access-source";
			const label = document.createElement("p");
			label.className = "share-collaborator-source-label";
			label.textContent = grant.isInherited
				? grant.grantingScope ? `Inherited from "${grant.grantingScope.boardTitle}"` : "Inherited access"
				: "Direct access to this board";
			const role = document.createElement("p");
			role.className = "share-collaborator-source-role";
			role.textContent = grant.role === "editor" ? "Can edit" : "Can view";
			item.append(label, role);
			if (canRemove(collaborator, grant) && grant.grantId && grant.grantingScope) {
				const warning = document.createElement("p");
				warning.className = "share-collaborator-source-warning";
				warning.textContent = grant.isInherited
					? `Removing this grant affects "${grant.grantingScope.boardTitle}" and all its subboards. Other grants may still provide access.`
					: "Removing this grant affects this board and its subboards. Other grants may still provide access.";
				const button = document.createElement("button");
				button.type = "button";
				button.className = "share-collaborator-remove-action";
				button.dataset.grantIndex = String(index);
				button.dataset.grantId = grant.grantId;
				button.textContent = grant.isInherited ? "Remove inherited access"
					: collaborator.grants.length > 1 ? "Remove direct access" : "Remove access";
				item.append(warning, button);
			}
			accessSources.append(item);
		});
		syncRemovingState();
	};

	const close = (): void => {
		generation += 1;
		isOpen = false;
		isRemoving = false;
		popover.hidden = true;
		activeCollaborator = null;
		renderActiveCollaborator();
	};

	accessSources.addEventListener("click", async (event) => {
		const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-grant-index]") : null;
		if (!button || !accessSources.contains(button)) return;
		event.preventDefault();
		const collaborator = activeCollaborator;
		const grant = collaborator?.grants[Number(button.dataset.grantIndex)];
		if (!isOpen || isRemoving || !collaborator || !grant || !canRemove(collaborator, grant)) return;

		const requestGeneration = generation;
		isRemoving = true;
		feedback.textContent = "";
		syncRemovingState();
		try {
			await onRemoveAccess(collaborator, grant);
			if (generation === requestGeneration) close();
		} catch (error) {
			console.error("Failed to remove collaborator access.", error);
			if (generation !== requestGeneration) return;
			isRemoving = false;
			feedback.textContent = "Could not remove this grant. Try again.";
			syncRemovingState();
		}
	});

	return {
		open: (collaborator) => {
			generation += 1;
			isRemoving = false;
			activeCollaborator = collaborator;
			renderActiveCollaborator();
			isOpen = true;
			popover.hidden = false;
			queueMicrotask(() => {
				if (isOpen) (accessSources.querySelector<HTMLButtonElement>("button") ?? popover).focus();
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
