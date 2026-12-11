interface InlineInputOptions {
	canEdit: () => boolean;
	onInput: () => void;
}

export function attachInlineInputListener(
	editor: HTMLElement,
	{ canEdit, onInput }: InlineInputOptions,
): { isComposing: () => boolean } {
	let composing = false;
	editor.addEventListener("compositionstart", () => { composing = true; });
	editor.addEventListener("input", (event) => {
		if (composing || (event instanceof InputEvent && event.isComposing) || !canEdit()) return;
		onInput();
	});
	editor.addEventListener("compositionend", () => {
		composing = false;
		if (canEdit()) onInput();
	});
	editor.addEventListener("keydown", (event) => {
		if (composing || event.isComposing) event.stopPropagation();
	});
	editor.addEventListener("blur", () => { composing = false; });
	return { isComposing: () => composing };
}
