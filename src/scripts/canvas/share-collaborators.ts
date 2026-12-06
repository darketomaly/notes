import { normalizeGitHubLogin } from "./share-invite-chips";

const DEFAULT_MAX_VISIBLE_COLLABORATORS = 5;

export interface ShareCollaboratorProfile {
	login: string;
	avatarUrl: string;
	profileUrl: string;
}

interface CreateShareCollaboratorsControllerOptions {
	container: HTMLElement;
	maxVisible?: number;
	onCollaboratorActivate?: (collaborator: ShareCollaboratorProfile) => void;
}

interface ShareCollaboratorsController {
	addInvitees: (invitees: string[]) => void;
	setInvitees: (invitees: string[]) => void;
	removeCollaborator: (login: string) => void;
	clear: () => void;
}

export function buildGitHubAvatarUrl(login: string): string {
	return `https://github.com/${encodeURIComponent(login)}.png?size=64`;
}

export function dedupeCollaboratorLogins(logins: string[]): string[] {
	const uniqueLogins = new Map<string, string>();
	for (const login of logins) {
		const normalizedLogin = normalizeGitHubLogin(login);
		if (!normalizedLogin) {
			continue;
		}
		const key = normalizedLogin.toLowerCase();
		if (!uniqueLogins.has(key)) {
			uniqueLogins.set(key, normalizedLogin);
		}
	}

	return Array.from(uniqueLogins.values());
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
		list.setAttribute("aria-label", "Invited collaborators");

		const visibleCollaborators = collaborators.slice(0, maxVisible);
		for (const collaborator of visibleCollaborators) {
			const item = document.createElement("li");
			item.className = "share-collaborators-item";

			const avatarTrigger = document.createElement("button");
			avatarTrigger.className = "share-collaborators-avatar-trigger";
			avatarTrigger.type = "button";
			avatarTrigger.dataset.login = collaborator.login;
			avatarTrigger.setAttribute("aria-label", collaborator.login);
			avatarTrigger.setAttribute("aria-haspopup", "dialog");

			const avatar = document.createElement("img");
			avatar.className = "share-collaborators-avatar";
			avatar.src = collaborator.avatarUrl;
			avatar.alt = "";
			avatar.decoding = "async";
			avatar.loading = "lazy";
			avatar.referrerPolicy = "no-referrer";
			avatarTrigger.appendChild(avatar);

			const tooltip = document.createElement("span");
			tooltip.className = "share-collaborators-tooltip";
			tooltip.textContent = collaborator.login;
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
			overflowLabel.title = `${hiddenCount} more invited collaborator${hiddenCount === 1 ? "" : "s"}`;
			overflowItem.appendChild(overflowLabel);

			list.appendChild(overflowItem);
		}

		container.appendChild(list);
	};

	const assignInvitees = (invitees: string[]): void => {
		collaborators = dedupeCollaboratorLogins(invitees).map((login) => ({
			login,
			avatarUrl: buildGitHubAvatarUrl(login),
			profileUrl: `https://github.com/${encodeURIComponent(login)}`,
		}));
		render();
	};

	container.addEventListener("click", (event) => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		const trigger = target?.closest(".share-collaborators-avatar-trigger");
		if (!(trigger instanceof HTMLButtonElement)) {
			return;
		}

		const login = trigger.dataset.login;
		if (!login) {
			return;
		}

		const collaborator = collaborators.find(
			(candidate) => candidate.login.toLowerCase() === login.toLowerCase(),
		);
		if (!collaborator) {
			return;
		}

		onCollaboratorActivate?.(collaborator);
	});

	return {
		addInvitees: (invitees) => {
			assignInvitees([...collaborators.map((collaborator) => collaborator.login), ...invitees]);
		},
		setInvitees: (invitees) => {
			assignInvitees(invitees);
		},
		removeCollaborator: (login) => {
			assignInvitees(
				collaborators
					.map((collaborator) => collaborator.login)
					.filter((candidate) => candidate.toLowerCase() !== login.toLowerCase()),
			);
		},
		clear: () => {
			collaborators = [];
			render();
		},
	};
}
