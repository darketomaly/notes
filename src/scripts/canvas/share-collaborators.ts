import type { NotesEffectiveCollaborator } from "./sharing/effective-collaborators-contracts";

const DEFAULT_MAX_VISIBLE_COLLABORATORS = 5;

export interface ShareCollaboratorProfile extends NotesEffectiveCollaborator {
	displayName: string;
	avatarUrl: string | null;
}

interface CreateShareCollaboratorsControllerOptions {
	container: HTMLElement;
	maxVisible?: number;
	onCollaboratorActivate?: (collaborator: ShareCollaboratorProfile) => void;
}

interface ShareCollaboratorsController {
	setCollaborators: (collaborators: ShareCollaboratorProfile[]) => void;
	clear: () => void;
}

export function buildGitHubAvatarUrl(login: string): string {
	return `https://github.com/${encodeURIComponent(login)}.png?size=64`;
}

export function mapEffectiveCollaborator(collaborator: NotesEffectiveCollaborator): ShareCollaboratorProfile {
	return {
		...collaborator,
		displayName: collaborator.principalLogin ?? `GitHub user ${collaborator.principalUserId}`,
		avatarUrl: collaborator.principalAvatarUrl ??
			(collaborator.principalLogin ? buildGitHubAvatarUrl(collaborator.principalLogin) : null),
	};
}

export function createShareCollaboratorsController({
	container,
	maxVisible = DEFAULT_MAX_VISIBLE_COLLABORATORS,
	onCollaboratorActivate,
}: CreateShareCollaboratorsControllerOptions): ShareCollaboratorsController {
	let collaborators: ShareCollaboratorProfile[] = [];

	const render = (): void => {
		container.replaceChildren();
		if (collaborators.length === 0) {
			container.setAttribute("aria-hidden", "true");
			return;
		}

		container.removeAttribute("aria-hidden");

		const list = document.createElement("ul");
		list.className = "share-collaborators-list";
		list.setAttribute("aria-label", "Collaborators");

		const visibleCollaborators = collaborators.slice(0, maxVisible);
		for (const collaborator of visibleCollaborators) {
			const item = document.createElement("li");
			item.className = "share-collaborators-item";

			const avatarTrigger = document.createElement("button");
			avatarTrigger.className = "share-collaborators-avatar-trigger";
			avatarTrigger.type = "button";
			avatarTrigger.dataset.principalId = String(collaborator.principalUserId);
			avatarTrigger.setAttribute("aria-label", collaborator.displayName);
			avatarTrigger.setAttribute("aria-haspopup", "dialog");

			const avatar = collaborator.avatarUrl ? document.createElement("img") : document.createElement("span");
			avatar.className = "share-collaborators-avatar";
			if (avatar instanceof HTMLImageElement && collaborator.avatarUrl) {
				avatar.alt = "";
				avatar.decoding = "async";
				avatar.loading = "eager";
				avatar.referrerPolicy = "no-referrer";
				avatar.src = collaborator.avatarUrl;
			} else {
				avatar.classList.add("is-placeholder");
				avatar.textContent = "?";
				avatar.setAttribute("aria-hidden", "true");
			}
			avatarTrigger.appendChild(avatar);

			const tooltip = document.createElement("span");
			tooltip.className = "share-collaborators-tooltip";
			tooltip.textContent = collaborator.displayName;
			avatarTrigger.appendChild(tooltip);

			item.appendChild(avatarTrigger);

			list.appendChild(item);
		}

		const hiddenCount = collaborators.length - visibleCollaborators.length;
		if (hiddenCount > 0) {
			const overflowItem = document.createElement("li");
			overflowItem.className = "share-collaborators-item share-collaborators-overflow-item";

			const overflowLabel = document.createElement("span");
			overflowLabel.className = "share-collaborators-overflow";
			overflowLabel.textContent = `+${hiddenCount}`;
			overflowLabel.title = `${hiddenCount} more collaborator${hiddenCount === 1 ? "" : "s"}`;
			overflowItem.appendChild(overflowLabel);

			list.appendChild(overflowItem);
		}

		container.appendChild(list);
	};

	const assignCollaborators = (nextCollaborators: ShareCollaboratorProfile[]): void => {
		const deduped = new Map<number, ShareCollaboratorProfile>();
		for (const collaborator of nextCollaborators) {
			if (!deduped.has(collaborator.principalUserId)) deduped.set(collaborator.principalUserId, collaborator);
		}

		collaborators = Array.from(deduped.values());
		render();
	};

	container.addEventListener("click", (event) => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		const trigger = target?.closest(".share-collaborators-avatar-trigger");
		if (!(trigger instanceof HTMLButtonElement)) {
			return;
		}

		const principalId = trigger.dataset.principalId;
		if (!principalId) {
			return;
		}

		const collaborator = collaborators.find(
			(candidate) => String(candidate.principalUserId) === principalId,
		);
		if (!collaborator) {
			return;
		}

		onCollaboratorActivate?.(collaborator);
	});

	return {
		setCollaborators: (nextCollaborators) => {
			assignCollaborators(nextCollaborators);
		},
		clear: () => {
			collaborators = [];
			render();
		},
	};
}
