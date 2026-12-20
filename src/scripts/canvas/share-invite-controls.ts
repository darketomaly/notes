import {
	appendSuggestedInvitee,
	mergeInviteRecipients,
	removeInvitee,
	renderInviteChips,
} from "./share-invite-chips";
import { createShareInviteSuggestionsController } from "./share-invite-suggestions";
import type { NotesUserSuggestionsClient } from "./sharing/user-suggestions-client";

interface CreateShareInviteControlsOptions {
	shareToolbar: HTMLElement;
	inviteButton: HTMLButtonElement;
	invitePopover: HTMLElement;
	inviteTokenInput: HTMLElement;
	inviteChips: HTMLElement;
	inviteInput: HTMLInputElement;
	inviteSuggestions: HTMLElement;
	inviteFeedback: HTMLElement;
	inviteSubmitAction: HTMLButtonElement;
	inviteCancelAction: HTMLButtonElement;
	copyLinkButton: HTMLButtonElement;
	canOpen: () => boolean;
	canInvite: () => boolean;
	userSuggestionsClient: NotesUserSuggestionsClient;
	onOpen?: () => void;
	onInviteSubmit: (invitees: string[]) => void | Promise<void>;
}

interface ShareInviteControls {
	handleDocumentPointerDown: (target: EventTarget | null) => void;
	close: () => void;
	syncAccess: () => void;
}

export function createShareInviteControls({
	shareToolbar,
	inviteButton,
	invitePopover,
	inviteTokenInput,
	inviteChips,
	inviteInput,
	inviteSuggestions,
	inviteFeedback,
	inviteSubmitAction,
	inviteCancelAction,
	copyLinkButton,
	canOpen,
	canInvite,
	userSuggestionsClient,
	onOpen,
	onInviteSubmit,
}: CreateShareInviteControlsOptions): ShareInviteControls {
	let isOpen = false;
	let isSubmitting = false;
	let selectedInvitees: string[] = [];
	const inviteFields = invitePopover.querySelector<HTMLElement>("[data-share-invite-fields]");
	const inviteTitle = invitePopover.querySelector<HTMLElement>("#share-invite-title");
	if (!inviteFields || !inviteTitle) throw new Error("Sharing menu fields are missing.");

	const setFeedback = (message: string, isError: boolean): void => {
		inviteFeedback.textContent = message;
		inviteFeedback.classList.toggle("is-error", isError);
	};

	const clearFeedback = (): void => {
		setFeedback("", false);
		inviteInput.classList.remove("is-invalid");
		inviteTokenInput.classList.remove("is-invalid");
	};

	const renderSelectedInvitees = (): void => {
		renderInviteChips(inviteChips, selectedInvitees);
	};

	const removeInviteeFromSelection = (candidate: string): void => {
		const nextInvitees = removeInvitee(selectedInvitees, candidate);
		if (nextInvitees.length === selectedInvitees.length) {
			return;
		}
		selectedInvitees = nextInvitees;
		renderSelectedInvitees();
	};

	const suggestionsController = createShareInviteSuggestionsController({
		inviteInput,
		inviteSuggestions,
		userSuggestionsClient,
		getSelectedInvitees: () => selectedInvitees,
		isEnabled: () => isOpen && !isSubmitting && canOpen() && canInvite(),
		onSuggestionAccepted: (login) => {
			selectedInvitees = appendSuggestedInvitee(selectedInvitees, login);
			renderSelectedInvitees();
			inviteInput.value = "";
			clearFeedback();
			queueMicrotask(() => {
				inviteInput.focus();
			});
		},
		onLookupError: (error) => {
			console.error("Failed to load invite username suggestions.", error);
		},
	});

	const close = (): void => {
		if (!isOpen || isSubmitting) {
			return;
		}
		isOpen = false;
		invitePopover.hidden = true;
		inviteButton.setAttribute("aria-expanded", "false");
		inviteButton.classList.remove("is-active");
		suggestionsController.clearSuggestionRequest();
		suggestionsController.hideSuggestions();
		clearFeedback();
	};

	const syncAccess = (): void => {
		const permitted = canInvite();
		inviteFields.hidden = !permitted;
		inviteTitle.textContent = permitted ? "Invite people" : "Share board";
		inviteInput.disabled = isSubmitting || !permitted;
		inviteSubmitAction.hidden = !permitted;
		inviteSubmitAction.disabled = isSubmitting || !permitted;
		inviteCancelAction.textContent = permitted ? "Cancel" : "Close";
		if (!permitted) {
			suggestionsController.clearSuggestionRequest();
			suggestionsController.hideSuggestions();
			if (selectedInvitees.length) {
				selectedInvitees = [];
				renderSelectedInvitees();
			}
			inviteInput.value = "";
			clearFeedback();
			if (isOpen && canOpen() && inviteFields.contains(document.activeElement)) {
				copyLinkButton.focus({ preventScroll: true });
			}
		}
	};

	const setSubmittingState = (submitting: boolean): void => {
		isSubmitting = submitting;
		syncAccess();
		inviteCancelAction.disabled = submitting;
		inviteButton.disabled = submitting || !canOpen();
		if (submitting) {
			suggestionsController.clearSuggestionRequest();
			suggestionsController.hideSuggestions();
		}
	};

	const open = (): void => {
		if (isOpen || inviteButton.disabled || !canOpen()) {
			return;
		}
		onOpen?.();
		syncAccess();
		isOpen = true;
		invitePopover.hidden = false;
		inviteButton.setAttribute("aria-expanded", "true");
		inviteButton.classList.add("is-active");
		clearFeedback();
		suggestionsController.requestSuggestions();
		queueMicrotask(() => {
			if (!isOpen || !canOpen()) return;
			if (canInvite()) inviteInput.focus();
			else copyLinkButton.focus({ preventScroll: true });
		});
	};

	const submit = async (): Promise<void> => {
		if (!isOpen || isSubmitting || !canOpen() || !canInvite()) {
			return;
		}
		const merged = mergeInviteRecipients(selectedInvitees, inviteInput.value);
		if (merged.hasInvalid) {
			setFeedback("Use GitHub usernames only.", true);
			inviteInput.classList.add("is-invalid");
			inviteTokenInput.classList.add("is-invalid");
			inviteInput.focus();
			return;
		}

		selectedInvitees = merged.invitees;
		renderSelectedInvitees();
		inviteInput.value = "";

		if (selectedInvitees.length === 0) {
			setFeedback("Enter at least one GitHub username.", true);
			inviteInput.classList.add("is-invalid");
			inviteTokenInput.classList.add("is-invalid");
			inviteInput.focus();
			return;
		}

		clearFeedback();
		setSubmittingState(true);
		try {
			await onInviteSubmit(selectedInvitees);
			selectedInvitees = [];
			renderSelectedInvitees();
			inviteInput.value = "";
			setSubmittingState(false);
			close();
		} catch {
			setSubmittingState(false);
			setFeedback("Could not send invite. Try again.", true);
			inviteInput.classList.add("is-invalid");
			inviteTokenInput.classList.add("is-invalid");
			inviteInput.focus();
			suggestionsController.requestSuggestions();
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

	inviteTokenInput.addEventListener("pointerdown", (event) => {
		const target = event.target instanceof HTMLElement ? event.target : null;
		if (target?.closest(".share-invite-chip-remove")) {
			return;
		}
		queueMicrotask(() => {
			inviteInput.focus();
		});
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
		suggestionsController.requestSuggestions();
	});

	inviteInput.addEventListener("blur", () => {
		setTimeout(() => {
			if (
				!(document.activeElement instanceof HTMLElement) ||
				!invitePopover.contains(document.activeElement)
			) {
				suggestionsController.hideSuggestions();
			}
		}, 0);
	});

	inviteInput.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const direction: 1 | -1 = event.key === "ArrowDown" ? 1 : -1;
			if (!suggestionsController.moveActiveSuggestion(direction)) {
				suggestionsController.requestSuggestions();
			}
			return;
		}
		if (event.key === "Tab" && suggestionsController.acceptLatestSuggestion()) {
			event.preventDefault();
			return;
		}
		if (event.key === "Backspace" && inviteInput.value.trim().length === 0 && selectedInvitees.length > 0) {
			event.preventDefault();
			const lastInvitee = selectedInvitees[selectedInvitees.length - 1];
			removeInviteeFromSelection(lastInvitee);
			return;
		}
		if (event.key === "Enter") {
			if (suggestionsController.acceptActiveSuggestion()) {
				event.preventDefault();
				return;
			}
			event.preventDefault();
			void submit();
		}
	});

	inviteChips.addEventListener("click", (event) => {
		if (isSubmitting) {
			return;
		}
		const target = event.target instanceof HTMLElement ? event.target : null;
		const removeAction = target?.closest(".share-invite-chip-remove");
		if (!(removeAction instanceof HTMLButtonElement)) {
			return;
		}
		const login = removeAction.dataset.login;
		if (!login) {
			return;
		}
		removeInviteeFromSelection(login);
		suggestionsController.requestSuggestions();
		queueMicrotask(() => {
			inviteInput.focus();
		});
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
		syncAccess,
	};
}
