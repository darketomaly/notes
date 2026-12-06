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
}

interface ShareCollaboratorsController {
	addInvitees: (invitees: string[]) => void;
	setInvitees: (invitees: string[]) => void;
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

			const avatar = document.createElement("img");
			avatar.className = "share-collaborators-avatar";
			avatar.src = collaborator.avatarUrl;
			avatar.alt = collaborator.login;
			avatar.decoding = "async";
			avatar.loading = "lazy";
			avatar.referrerPolicy = "no-referrer";
			avatar.title = collaborator.login;
			item.appendChild(avatar);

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

	return {
		addInvitees: (invitees) => {
			assignInvitees([...collaborators.map((collaborator) => collaborator.login), ...invitees]);
		},
		setInvitees: (invitees) => {
			assignInvitees(invitees);
		},
		clear: () => {
			collaborators = [];
			render();
		},
	};
}
