interface InlineInputOptions {
	canEdit: () => boolean;
	onInput: () => void;
}

const composingEditors = new WeakSet<HTMLElement>();

export function isInlineInputComposing(editor: HTMLElement | null): boolean {
	return editor !== null && composingEditors.has(editor);
}

export function attachInlineInputListener(
	editor: HTMLElement,
	{ canEdit, onInput }: InlineInputOptions,
): { isComposing: () => boolean } {
	const isComposing = (): boolean => composingEditors.has(editor);
	editor.addEventListener("compositionstart", () => { composingEditors.add(editor); });
	editor.addEventListener("input", (event) => {
		if (isComposing() || (event instanceof InputEvent && event.isComposing) || !canEdit()) return;
		onInput();
	});
	editor.addEventListener("compositionend", () => {
		composingEditors.delete(editor);
		if (canEdit()) onInput();
	});
	editor.addEventListener("keydown", (event) => {
		if (isComposing() || event.isComposing) event.stopPropagation();
	});
	editor.addEventListener("blur", () => { composingEditors.delete(editor); });
	return { isComposing };
}
