import type { NotesUserSuggestion, NotesUserSuggestionsClient } from "./sharing/user-suggestions-client";

interface CreateShareInviteSuggestionsControllerOptions {
	inviteInput: HTMLInputElement;
	inviteSuggestions: HTMLElement;
	userSuggestionsClient: NotesUserSuggestionsClient;
	getSelectedInvitees: () => string[];
	isEnabled: () => boolean;
	onSuggestionAccepted: (login: string) => void;
	onLookupError?: (error: unknown) => void;
	debounceMs?: number;
	limit?: number;
}

interface ShareInviteSuggestionsController {
	requestSuggestions: () => void;
	hideSuggestions: () => void;
	clearSuggestionRequest: () => void;
	acceptLatestSuggestion: () => boolean;
}

const DEFAULT_INVITE_SUGGESTIONS_DEBOUNCE_MS = 140;
const DEFAULT_INVITE_SUGGESTIONS_LIMIT = 5;

export function getActiveInviteSuggestionQuery(input: string): string | null {
	const segments = input.split(",");
	const activeSegment = segments.length > 0 ? segments[segments.length - 1] : input;
	const normalized = activeSegment.trim().replace(/^@/, "").trim();
	if (normalized.length === 0 || normalized.length > 39 || normalized.startsWith("-")) {
		return null;
	}

	for (const character of normalized) {
		const isAlphaNumeric =
			(character >= "a" && character <= "z") ||
			(character >= "A" && character <= "Z") ||
			(character >= "0" && character <= "9");
		if (!isAlphaNumeric && character !== "-") {
			return null;
		}
	}

	return normalized;
}

export function createShareInviteSuggestionsController({
	inviteInput,
	inviteSuggestions,
	userSuggestionsClient,
	getSelectedInvitees,
	isEnabled,
	onSuggestionAccepted,
	onLookupError,
	debounceMs = DEFAULT_INVITE_SUGGESTIONS_DEBOUNCE_MS,
	limit = DEFAULT_INVITE_SUGGESTIONS_LIMIT,
}: CreateShareInviteSuggestionsControllerOptions): ShareInviteSuggestionsController {
	let visibleSuggestions: NotesUserSuggestion[] = [];
	let suggestionsRequestId = 0;
	let suggestionsRequestAbortController: AbortController | null = null;
	let suggestionsDebounceHandle: ReturnType<typeof setTimeout> | null = null;

	const clearSuggestionRequest = (): void => {
		if (suggestionsDebounceHandle !== null) {
			clearTimeout(suggestionsDebounceHandle);
			suggestionsDebounceHandle = null;
		}
		if (suggestionsRequestAbortController !== null) {
			suggestionsRequestAbortController.abort();
			suggestionsRequestAbortController = null;
		}
	};

	const hideSuggestions = (): void => {
		visibleSuggestions = [];
		inviteSuggestions.replaceChildren();
		inviteSuggestions.hidden = true;
		inviteInput.removeAttribute("aria-activedescendant");
	};

	const renderSuggestions = (suggestions: NotesUserSuggestion[]): void => {
		inviteSuggestions.replaceChildren();
		if (suggestions.length === 0) {
			inviteSuggestions.hidden = true;
			inviteInput.removeAttribute("aria-activedescendant");
			return;
		}

		const fragments = document.createDocumentFragment();
		suggestions.forEach((suggestion, index) => {
			const suggestionId = `share-invite-suggestion-${suggestion.userId}-${index}`;
			const item = document.createElement("li");
			item.className = "share-invite-suggestion-item";
			item.setAttribute("role", "option");
			item.id = suggestionId;
			if (index === 0) {
				item.classList.add("is-latest");
				inviteInput.setAttribute("aria-activedescendant", suggestionId);
			}

			const action = document.createElement("button");
			action.className = "share-invite-suggestion-action";
			action.type = "button";
			action.dataset.login = suggestion.login;
			action.setAttribute("aria-label", `Use ${suggestion.login}`);

			if (suggestion.avatarUrl) {
				const avatar = document.createElement("img");
				avatar.className = "share-invite-suggestion-avatar";
				avatar.src = suggestion.avatarUrl;
				avatar.alt = "";
				avatar.decoding = "async";
				action.appendChild(avatar);
			} else {
				const avatarFallback = document.createElement("span");
				avatarFallback.className = "share-invite-suggestion-avatar-fallback";
				avatarFallback.textContent = suggestion.login.charAt(0).toUpperCase();
				action.appendChild(avatarFallback);
			}

			const label = document.createElement("span");
			label.className = "share-invite-suggestion-login";
			label.textContent = suggestion.login;
			action.appendChild(label);

			item.appendChild(action);
			fragments.appendChild(item);
		});

		inviteSuggestions.appendChild(fragments);
		inviteSuggestions.hidden = false;
	};

	const acceptSuggestion = (login: string): void => {
		onSuggestionAccepted(login);
		hideSuggestions();
	};

	const requestSuggestions = (): void => {
		clearSuggestionRequest();
		const query = getActiveInviteSuggestionQuery(inviteInput.value);
		if (!query || !isEnabled()) {
			hideSuggestions();
			return;
		}

		suggestionsDebounceHandle = setTimeout(() => {
			suggestionsDebounceHandle = null;
			const requestId = suggestionsRequestId + 1;
			suggestionsRequestId = requestId;

			suggestionsRequestAbortController = new AbortController();
			void userSuggestionsClient
				.searchUsers(query, {
					limit,
					signal: suggestionsRequestAbortController.signal,
				})
				.then((suggestions) => {
					if (requestId !== suggestionsRequestId || !isEnabled()) {
						return;
					}

					const selectedInvitees = getSelectedInvitees();
					visibleSuggestions = suggestions.filter(
						(suggestion) =>
							!selectedInvitees.some(
								(invitee) => invitee.toLowerCase() === suggestion.login.toLowerCase(),
							),
					);
					renderSuggestions(visibleSuggestions);
				})
				.catch((error: unknown) => {
					if (requestId !== suggestionsRequestId) {
						return;
					}
					const errorName =
						error instanceof Error && typeof error.name === "string" ? error.name : "";
					if (errorName === "AbortError") {
						return;
					}
					onLookupError?.(error);
					hideSuggestions();
				})
				.finally(() => {
					if (requestId === suggestionsRequestId) {
						suggestionsRequestAbortController = null;
					}
				});
		}, debounceMs);
	};

	const acceptLatestSuggestion = (): boolean => {
		if (visibleSuggestions.length === 0) {
			return false;
		}
		acceptSuggestion(visibleSuggestions[0].login);
		return true;
	};

	inviteSuggestions.addEventListener("pointerdown", (event) => {
		event.preventDefault();
	});

	inviteSuggestions.addEventListener("click", (event) => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		const action = target?.closest(".share-invite-suggestion-action");
		if (!(action instanceof HTMLButtonElement)) {
			return;
		}
		const login = action.dataset.login;
		if (!login) {
			return;
		}
		acceptSuggestion(login);
	});

	return {
		requestSuggestions,
		hideSuggestions,
		clearSuggestionRequest,
		acceptLatestSuggestion,
	};
}
