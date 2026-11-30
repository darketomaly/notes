interface CreateShareInviteControlsOptions {
	shareToolbar: HTMLElement;
	inviteButton: HTMLButtonElement;
	invitePopover: HTMLElement;
	inviteInput: HTMLInputElement;
	inviteFeedback: HTMLElement;
	inviteSubmitAction: HTMLButtonElement;
	inviteCancelAction: HTMLButtonElement;
	onInviteSubmit: (invitees: string[]) => void | Promise<void>;
}

interface ShareInviteControls {
	handleDocumentPointerDown: (target: EventTarget | null) => void;
	close: () => void;
}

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

export function createShareInviteControls({
	shareToolbar,
	inviteButton,
	invitePopover,
	inviteInput,
	inviteFeedback,
	inviteSubmitAction,
	inviteCancelAction,
	onInviteSubmit,
}: CreateShareInviteControlsOptions): ShareInviteControls {
	let isOpen = false;
	let isSubmitting = false;

	const setFeedback = (message: string, isError: boolean): void => {
		inviteFeedback.textContent = message;
		inviteFeedback.classList.toggle("is-error", isError);
	};

	const clearFeedback = (): void => {
		setFeedback("", false);
		inviteInput.classList.remove("is-invalid");
	};

	const close = (): void => {
		if (!isOpen || isSubmitting) {
			return;
		}
		isOpen = false;
		invitePopover.hidden = true;
		inviteButton.setAttribute("aria-expanded", "false");
		inviteButton.classList.remove("is-active");
		clearFeedback();
	};

	const setSubmittingState = (submitting: boolean): void => {
		isSubmitting = submitting;
		inviteInput.disabled = submitting;
		inviteSubmitAction.disabled = submitting;
		inviteCancelAction.disabled = submitting;
		inviteButton.disabled = submitting;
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
	});

	inviteInput.addEventListener("keydown", (event) => {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key === "Enter") {
			event.preventDefault();
			void submit();
		}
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
