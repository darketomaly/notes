import type { NotesUserSuggestion, NotesUserSuggestionsClient } from "./sharing/user-suggestions-client";

interface CreateShareInviteControlsOptions {
	shareToolbar: HTMLElement;
	inviteButton: HTMLButtonElement;
	invitePopover: HTMLElement;
	inviteInput: HTMLInputElement;
	inviteSuggestions: HTMLElement;
	inviteFeedback: HTMLElement;
	inviteSubmitAction: HTMLButtonElement;
	inviteCancelAction: HTMLButtonElement;
	userSuggestionsClient: NotesUserSuggestionsClient;
	onInviteSubmit: (invitees: string[]) => void | Promise<void>;
}

interface ShareInviteControls {
	handleDocumentPointerDown: (target: EventTarget | null) => void;
	close: () => void;
}

const INVITE_SUGGESTIONS_DEBOUNCE_MS = 140;
const INVITE_SUGGESTIONS_LIMIT = 5;

export function parseInviteRecipients(input: string): string[] {
	const uniqueInvitees = new Map<string, string>();
	for (const segment of input.split(",")) {
		const invitee = segment.trim();
		if (!invitee) {
			continue;
		}
		const normalizedInvitee = invitee.toLowerCase();
		if (!uniqueInvitees.has(normalizedInvitee)) {
			uniqueInvitees.set(normalizedInvitee, invitee);
		}
	}
	return Array.from(uniqueInvitees.values());
}

export function getActiveInviteSuggestionQuery(input: string): string | null {
	const segments = input.split(",");
	const activeSegment = segments.length > 0 ? segments[segments.length - 1] : input;
	const normalized = activeSegment.trim().replace(/^@/, "").trim();
	return normalized.length > 0 ? normalized : null;
}

export function applyInviteSuggestion(input: string, login: string): string {
	const segments = input.split(",");
	if (segments.length === 0) {
		return login;
	}

	const activeSegment = segments[segments.length - 1] ?? "";
	const leadingWhitespace = activeSegment.match(/^\s*/)?.[0] ?? "";
	segments[segments.length - 1] = `${leadingWhitespace}${login}`;
	return segments.join(",");
}

export function createShareInviteControls({
	shareToolbar,
	inviteButton,
	invitePopover,
	inviteInput,
	inviteSuggestions,
	inviteFeedback,
	inviteSubmitAction,
	inviteCancelAction,
	userSuggestionsClient,
	onInviteSubmit,
}: CreateShareInviteControlsOptions): ShareInviteControls {
	let isOpen = false;
	let isSubmitting = false;
	let visibleSuggestions: NotesUserSuggestion[] = [];
	let suggestionsRequestId = 0;
	let suggestionsRequestAbortController: AbortController | null = null;
	let suggestionsDebounceHandle: ReturnType<typeof setTimeout> | null = null;

	const setFeedback = (message: string, isError: boolean): void => {
		inviteFeedback.textContent = message;
		inviteFeedback.classList.toggle("is-error", isError);
	};

	const clearFeedback = (): void => {
		setFeedback("", false);
		inviteInput.classList.remove("is-invalid");
	};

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

	const applySuggestion = (login: string): void => {
		inviteInput.value = applyInviteSuggestion(inviteInput.value, login);
		hideSuggestions();
		queueMicrotask(() => {
			inviteInput.focus();
			inviteInput.setSelectionRange(inviteInput.value.length, inviteInput.value.length);
		});
	};

	const requestSuggestions = (): void => {
		clearSuggestionRequest();
		const query = getActiveInviteSuggestionQuery(inviteInput.value);
		if (!query || !isOpen || isSubmitting) {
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
					limit: INVITE_SUGGESTIONS_LIMIT,
					signal: suggestionsRequestAbortController.signal,
				})
				.then((suggestions) => {
					if (requestId !== suggestionsRequestId || !isOpen || isSubmitting) {
						return;
					}
					visibleSuggestions = suggestions;
					renderSuggestions(suggestions);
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
					console.error("Failed to load invite username suggestions.", error);
					visibleSuggestions = [];
					hideSuggestions();
				})
				.finally(() => {
					if (requestId === suggestionsRequestId) {
						suggestionsRequestAbortController = null;
					}
				});
		}, INVITE_SUGGESTIONS_DEBOUNCE_MS);
	};

	const close = (): void => {
		if (!isOpen || isSubmitting) {
			return;
		}
		isOpen = false;
		invitePopover.hidden = true;
		inviteButton.setAttribute("aria-expanded", "false");
		inviteButton.classList.remove("is-active");
		clearSuggestionRequest();
		hideSuggestions();
		clearFeedback();
	};

	const setSubmittingState = (submitting: boolean): void => {
		isSubmitting = submitting;
		inviteInput.disabled = submitting;
		inviteSubmitAction.disabled = submitting;
		inviteCancelAction.disabled = submitting;
		inviteButton.disabled = submitting;
		if (submitting) {
			clearSuggestionRequest();
			hideSuggestions();
		}
	};

	const open = (): void => {
		if (isOpen) {
			return;
		}
		isOpen = true;
		invitePopover.hidden = false;
		inviteButton.setAttribute("aria-expanded", "true");
		inviteButton.classList.add("is-active");
		clearFeedback();
		requestSuggestions();
		queueMicrotask(() => {
			inviteInput.focus();
			inviteInput.select();
		});
	};

	const submit = async (): Promise<void> => {
		if (isSubmitting) {
			return;
		}
		const invitees = parseInviteRecipients(inviteInput.value);
		if (invitees.length === 0) {
			setFeedback("Enter at least one invite recipient.", true);
			inviteInput.classList.add("is-invalid");
			inviteInput.focus();
			return;
		}

		clearFeedback();
		setSubmittingState(true);
		try {
			await onInviteSubmit(invitees);
			inviteInput.value = "";
			setSubmittingState(false);
			close();
		} catch {
			setSubmittingState(false);
			setFeedback("Could not send invite. Try again.", true);
			inviteInput.classList.add("is-invalid");
			inviteInput.focus();
			requestSuggestions();
		}
	};

	const isTargetInsideShareUi = (target: EventTarget | null): boolean => {
		return (
			target instanceof Node &&
			(shareToolbar.contains(target) || invitePopover.contains(target))
		);
	};

	inviteButton.addEventListener("click", (event) => {
		event.preventDefault();
		if (isOpen) {
			close();
			return;
		}
		open();
	});

	inviteCancelAction.addEventListener("click", (event) => {
		event.preventDefault();
		close();
	});

	inviteSubmitAction.addEventListener("click", (event) => {
		event.preventDefault();
		void submit();
	});

	inviteInput.addEventListener("input", () => {
		clearFeedback();
		requestSuggestions();
	});

	inviteInput.addEventListener("blur", () => {
		setTimeout(() => {
			if (!(document.activeElement instanceof HTMLElement) || !invitePopover.contains(document.activeElement)) {
				hideSuggestions();
			}
		}, 0);
	});

	inviteInput.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key === "Tab" && visibleSuggestions.length > 0) {
			event.preventDefault();
			applySuggestion(visibleSuggestions[0].login);
			return;
		}
		if (event.key === "Enter") {
			event.preventDefault();
			void submit();
		}
	});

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
		applySuggestion(login);
	});

	return {
		handleDocumentPointerDown: (target) => {
			if (!isOpen) {
				return;
			}
			if (isTargetInsideShareUi(target)) {
				return;
			}
			close();
		},
		close,
	};
}
