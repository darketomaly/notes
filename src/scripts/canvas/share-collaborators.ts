import type { NotesEffectiveCollaborator } from "./sharing/effective-collaborators-contracts";

const DEFAULT_MAX_VISIBLE_COLLABORATORS = 5;

export interface ShareCollaboratorProfile extends NotesEffectiveCollaborator {
	displayName: string;
	avatarUrl: string | null;
}

interface CreateShareCollaboratorsControllerOptions {
	container: HTMLElement;
	roster: HTMLElement;
	maxVisible?: number;
	onRosterOpen?: () => void;
	onCollaboratorActivate?: (collaborator: ShareCollaboratorProfile) => void;
}

interface ShareCollaboratorsController {
	setCollaborators: (collaborators: ShareCollaboratorProfile[]) => void;
	clear: () => void;
	closeRoster: () => void;
	handleDocumentPointerDown: (target: EventTarget | null) => void;
	dispose: () => void;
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
	roster,
	maxVisible = DEFAULT_MAX_VISIBLE_COLLABORATORS,
	onRosterOpen,
	onCollaboratorActivate,
}: CreateShareCollaboratorsControllerOptions): ShareCollaboratorsController {
	let collaborators: ShareCollaboratorProfile[] = [];
	const rosterList = roster.querySelector<HTMLElement>("[data-roster-list]");
	const rosterClose = roster.querySelector<HTMLButtonElement>("[data-roster-close]");
	if (!rosterList || !rosterClose) throw new Error("Collaborator roster controls are missing.");
	const events = new AbortController();
	const closeRoster = (): void => {
		roster.hidden = true;
		rosterList.replaceChildren();
		for (const trigger of container.querySelectorAll("[aria-controls='share-roster-popover']")) trigger.setAttribute("aria-expanded", "false");
	};
	const createAvatar = (collaborator: ShareCollaboratorProfile): HTMLElement => {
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
		return avatar;
	};
	const openRoster = (): void => {
		onRosterOpen?.();
		rosterList.replaceChildren();
		for (const collaborator of collaborators) {
			const item = document.createElement("li");
			const button = document.createElement("button");
			button.type = "button";
			button.className = "share-roster-member";
			button.dataset.principalId = String(collaborator.principalUserId);
			button.setAttribute("aria-haspopup", "dialog");
			const label = document.createElement("span");
			label.textContent = collaborator.displayName;
			button.append(createAvatar(collaborator), label);
			item.append(button);
			rosterList.append(item);
		}
		roster.hidden = false;
		for (const trigger of container.querySelectorAll("[aria-controls='share-roster-popover']")) trigger.setAttribute("aria-expanded", "true");
		rosterClose.focus({ preventScroll: true });
	};

	const render = (): void => {
		closeRoster();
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

			avatarTrigger.appendChild(createAvatar(collaborator));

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

			const overflowLabel = document.createElement("button");
			overflowLabel.type = "button";
			overflowLabel.className = "share-collaborators-overflow";
			overflowLabel.textContent = `+${hiddenCount}`;
			overflowLabel.title = `${hiddenCount} more collaborator${hiddenCount === 1 ? "" : "s"}`;
			overflowLabel.setAttribute("aria-label", `Show all ${collaborators.length} collaborators`);
			overflowLabel.setAttribute("aria-controls", "share-roster-popover");
			overflowLabel.setAttribute("aria-expanded", "false");
			overflowLabel.setAttribute("aria-haspopup", "dialog");
			overflowItem.appendChild(overflowLabel);

			list.appendChild(overflowItem);
		}

		container.appendChild(list);
		const rosterTrigger = document.createElement("button");
		rosterTrigger.type = "button";
		rosterTrigger.className = "share-roster-trigger";
		rosterTrigger.textContent = `People (${collaborators.length})`;
		rosterTrigger.setAttribute("aria-label", `Show all ${collaborators.length} collaborators`);
		rosterTrigger.setAttribute("aria-controls", "share-roster-popover");
		rosterTrigger.setAttribute("aria-expanded", "false");
		rosterTrigger.setAttribute("aria-haspopup", "dialog");
		container.append(rosterTrigger);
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
		if (event.target instanceof Element && event.target.closest("[aria-controls='share-roster-popover']")) {
			if (roster.hidden) openRoster();
			else closeRoster();
			return;
		}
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
	}, { signal: events.signal });
	rosterClose.addEventListener("click", closeRoster, { signal: events.signal });
	rosterList.addEventListener("click", event => {
		const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>("button[data-principal-id]") : null;
		const collaborator = collaborators.find(candidate => String(candidate.principalUserId) === button?.dataset.principalId);
		if (!collaborator) return;
		closeRoster();
		onCollaboratorActivate?.(collaborator);
	}, { signal: events.signal });
	roster.addEventListener("keydown", event => {
		if (event.key !== "Escape") return;
		event.stopPropagation();
		closeRoster();
		container.querySelector<HTMLButtonElement>(".share-roster-trigger, .share-collaborators-overflow")?.focus({ preventScroll: true });
	}, { signal: events.signal });

	return {
		setCollaborators: (nextCollaborators) => {
			assignCollaborators(nextCollaborators);
		},
		clear: () => {
			collaborators = [];
			rosterList.replaceChildren();
			render();
		},
		closeRoster,
		handleDocumentPointerDown: target => {
			if (!(target instanceof Node && (container.contains(target) || roster.contains(target)))) closeRoster();
		},
		dispose: () => { closeRoster(); events.abort(); },
	};
}
