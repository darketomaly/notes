export interface ParsedInviteRecipients {
	invitees: string[];
	hasInvalid: boolean;
}

export function normalizeGitHubLogin(value: string): string | null {
	const trimmed = value.trim();
	const withoutPrefix = trimmed.startsWith("@") ? trimmed.slice(1).trim() : trimmed;
	if (withoutPrefix.length === 0 || withoutPrefix.length > 39) {
		return null;
	}
	if (withoutPrefix.startsWith("-") || withoutPrefix.endsWith("-") || withoutPrefix.includes("--")) {
		return null;
	}
	for (const character of withoutPrefix) {
		const isAlphaNumeric =
			(character >= "a" && character <= "z") ||
			(character >= "A" && character <= "Z") ||
			(character >= "0" && character <= "9");
		if (!isAlphaNumeric && character !== "-") {
			return null;
		}
	}
	return withoutPrefix;
}

export function parseInviteRecipients(input: string): string[] {
	return parseInviteRecipientsWithValidation(input).invitees;
}

export function mergeInviteRecipients(existing: string[], input: string): ParsedInviteRecipients {
	const merged = new Map<string, string>();
	for (const invitee of existing) {
		const normalizedInvitee = normalizeGitHubLogin(invitee);
		if (!normalizedInvitee) {
			continue;
		}
		merged.set(normalizedInvitee.toLowerCase(), normalizedInvitee);
	}

	const parsedInput = parseInviteRecipientsWithValidation(input);
	for (const invitee of parsedInput.invitees) {
		const key = invitee.toLowerCase();
		if (!merged.has(key)) {
			merged.set(key, invitee);
		}
	}

	return {
		invitees: Array.from(merged.values()),
		hasInvalid: parsedInput.hasInvalid,
	};
}

export function appendSuggestedInvitee(existing: string[], suggestedLogin: string): string[] {
	const normalizedSuggestion = normalizeGitHubLogin(suggestedLogin);
	if (!normalizedSuggestion) {
		return existing.slice();
	}

	const nextInvitees = existing.slice();
	const exists = nextInvitees.some(
		(invitee) => invitee.toLowerCase() === normalizedSuggestion.toLowerCase(),
	);
	if (!exists) {
		nextInvitees.push(normalizedSuggestion);
	}

	return nextInvitees;
}

export function removeInvitee(existing: string[], candidate: string): string[] {
	return existing.filter((invitee) => invitee.toLowerCase() !== candidate.toLowerCase());
}

export function renderInviteChips(inviteChips: HTMLElement, invitees: string[]): void {
	inviteChips.replaceChildren();
	if (invitees.length === 0) {
		return;
	}

	const fragment = document.createDocumentFragment();
	for (const invitee of invitees) {
		const chip = document.createElement("li");
		chip.className = "share-invite-chip";
		chip.dataset.login = invitee;

		const label = document.createElement("span");
		label.className = "share-invite-chip-label";
		label.textContent = invitee;
		chip.appendChild(label);

		const removeAction = document.createElement("button");
		removeAction.type = "button";
		removeAction.className = "share-invite-chip-remove";
		removeAction.dataset.login = invitee;
		removeAction.setAttribute("aria-label", `Remove ${invitee}`);
		removeAction.textContent = "×";
		chip.appendChild(removeAction);

		fragment.appendChild(chip);
	}

	inviteChips.appendChild(fragment);
}

function parseInviteRecipientsWithValidation(input: string): ParsedInviteRecipients {
	const invitees = new Map<string, string>();
	let hasInvalid = false;
	for (const segment of input.split(",")) {
		const trimmed = segment.trim();
		if (!trimmed) {
			continue;
		}
		const normalizedInvitee = normalizeGitHubLogin(trimmed);
		if (!normalizedInvitee) {
			hasInvalid = true;
			continue;
		}

		const inviteeKey = normalizedInvitee.toLowerCase();
		if (!invitees.has(inviteeKey)) {
			invitees.set(inviteeKey, normalizedInvitee);
		}
	}

	return {
		invitees: Array.from(invitees.values()),
		hasInvalid,
	};
}
