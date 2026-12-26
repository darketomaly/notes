import { ITEM_TITLE_HEIGHT, NOTE_HEIGHT, type ImageItem, type NoteItem, type OrganizerItem } from "../model";
import { attachInlineInputListener, isInlineInputComposing } from "./inline-input";
import { refreshNoteChecklists } from "./note-checklists";

type TitledItem = NoteItem | ImageItem | OrganizerItem;

export interface ItemTitleDeps {
	canEditCurrentBoard: () => boolean;
	exitInlineEditMode: (container: HTMLElement, input: HTMLInputElement) => void;
	notifyDocumentInput: () => void;
	flushDocumentInput: () => void;
	refreshLayout?: () => boolean;
	beginEdit?: () => void;
	finishEdit?: () => void;
}

const titles = new WeakMap<HTMLElement, { edit: () => void; refresh: () => void }>();

export function editItemTitleElement(element: HTMLElement): void {
	titles.get(element)?.edit();
}

export function refreshItemTitle(element: HTMLElement): void {
	titles.get(element)?.refresh();
}

export function getOptionalItemTitleHeight(element: HTMLElement): number {
	return element.classList.contains("has-item-title") ? ITEM_TITLE_HEIGHT : 0;
}

export function applyOptionalItemTitleSize(element: HTMLElement, item: NoteItem | ImageItem): void {
	const height = getOptionalItemTitleHeight(element);
	element.style.height = item.height != null ? `${item.height + height}px` : "";
	if (item.type === "note") {
		element.style.minHeight = `${Math.max(NOTE_HEIGHT, item.minHeight ?? NOTE_HEIGHT) + height}px`;
		refreshNoteChecklists(element);
	}
}

export function attachItemTitle(element: HTMLElement, item: TitledItem, deps: ItemTitleDeps): void {
	let header: HTMLElement | null = null;
	let input: HTMLInputElement | null = null;
	const optional = item.type !== "organizer";
	const refresh = (): void => {
		const visible = !optional || Boolean(item.title?.trim()) || Boolean(input && !input.disabled);
		if (visible && !header) createHeader();
		if (!visible && header) {
			header.remove();
			header = null;
			input = null;
		}
		if (optional) {
			element.classList.toggle("has-item-title", visible);
			element.style.setProperty("--optional-item-title-height", `${visible ? ITEM_TITLE_HEIGHT : 0}px`);
			applyOptionalItemTitleSize(element, item);
		}
		if (input) {
			if (input.disabled) input.value = item.title ?? "";
			input.setAttribute("aria-label", `${item.type === "note" ? "Note" : item.type === "image" ? "Image" : "Organizer"} title${item.title ? ` ${item.title}` : ""}`);
		}
	};
	const update = (): void => {
		if (!input || input.disabled || !deps.canEditCurrentBoard()) return;
		const title = optional ? input.value || undefined : input.value || "Untitled organizer";
		if (item.title === title) return;
		if (title === undefined && optional) delete item.title;
		else item.title = title ?? "";
		deps.refreshLayout?.();
		deps.notifyDocumentInput();
	};
	const edit = (): void => {
		if (!deps.canEditCurrentBoard()) return;
		if (input && !input.disabled) return;
		const active = document.activeElement;
		if (active instanceof HTMLElement && isInlineInputComposing(active)) return;
		if (active instanceof HTMLElement && active.closest(".item.is-editing")) active.blur();
		deps.beginEdit?.();
		createHeader();
		if (!input) return;
		element.classList.add("is-editing", "is-title-editing");
		input.disabled = false;
		refresh();
		if (deps.refreshLayout?.()) deps.notifyDocumentInput();
		input.focus();
		input.select();
	};
	const createHeader = (): void => {
		if (header) return;
		header = document.createElement("div");
		header.className = `item-title-header${optional ? "" : " organizer-header"}`;
		input = document.createElement("input");
		input.type = "text";
		input.enterKeyHint = "done";
		input.value = item.title ?? "";
		input.disabled = true;
		const control = input;
		const controls = attachInlineInputListener(control, {
			canEdit: () => deps.canEditCurrentBoard() && element.classList.contains("is-title-editing") && !control.disabled,
			onInput: update,
		});
		control.addEventListener("blur", () => {
			if (control.disabled) return;
			if (optional) control.value = control.value.trim();
			else if (!control.value.trim()) control.value = "Untitled organizer";
			update();
			deps.exitInlineEditMode(element, control);
			element.classList.remove("is-title-editing");
			refresh();
			if (deps.refreshLayout?.()) deps.notifyDocumentInput();
			deps.finishEdit?.();
			deps.flushDocumentInput();
		});
		control.addEventListener("keydown", event => {
			if ((event.key === "Enter" || event.key === "Escape") && !event.isComposing && !controls.isComposing()) control.blur();
		});
		header.addEventListener("dblclick", event => {
			event.preventDefault();
			event.stopPropagation();
			edit();
		});
		header.appendChild(control);
		element.prepend(header);
	};
	titles.set(element, { edit, refresh });
	refresh();
}
