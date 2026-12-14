import { type OrganizerItem } from "../model";
import { attachInlineInputListener } from "./inline-input";

export interface OrganizerItemRenderDeps {
	canEditCurrentBoard: () => boolean;
	exitInlineEditMode: (container: HTMLElement, input: HTMLInputElement) => void;
	headerHeight: number;
	notifyDocumentInput: () => void;
	flushDocumentInput: () => void;
}

export function createOrganizerItemElement(
	item: OrganizerItem,
	focusInput: boolean,
	deps: OrganizerItemRenderDeps,
): HTMLElement {
	const organizerItem = document.createElement("div");
	organizerItem.className = "organizer-item item";
	organizerItem.style.width = `${item.width}px`;
	organizerItem.style.height = `${item.height}px`;

	const header = document.createElement("div");
	header.className = "organizer-header";

	const titleInput = document.createElement("input");
	titleInput.type = "text";
	titleInput.enterKeyHint = "done";
	titleInput.value = item.title;
	titleInput.disabled = true;
	titleInput.setAttribute("aria-label", `Organizer title ${item.title}`);
	const inputControls = attachInlineInputListener(titleInput, {
		canEdit: () => deps.canEditCurrentBoard() && organizerItem.classList.contains("is-editing") && !titleInput.disabled,
		onInput: () => {
			const title = titleInput.value || "Untitled organizer";
			if (item.title === title) return;
			item.title = title;
			deps.notifyDocumentInput();
		},
	});
	titleInput.addEventListener("blur", () => {
		if (!titleInput.value.trim()) {
			titleInput.value = "Untitled organizer";
		}
		if (deps.canEditCurrentBoard() && item.title !== titleInput.value) {
			item.title = titleInput.value;
			deps.notifyDocumentInput();
		}
		deps.exitInlineEditMode(organizerItem, titleInput);
		deps.flushDocumentInput();
	});
	titleInput.addEventListener("keydown", (event) => {
		if ((event.key === "Enter" || event.key === "Escape") && !event.isComposing && !inputControls.isComposing()) {
			titleInput.blur();
		}
	});
	header.appendChild(titleInput);

	const body = document.createElement("div");
	body.className = "organizer-body";

	organizerItem.addEventListener("dblclick", (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (organizerItem.classList.contains("is-editing")) {
			return;
		}
		if (!deps.canEditCurrentBoard()) {
			return;
		}
		const pointerY = event.clientY - organizerItem.getBoundingClientRect().top;
		if (pointerY > deps.headerHeight) {
			return;
		}
		organizerItem.classList.add("is-editing");
		titleInput.disabled = false;
		titleInput.focus();
		titleInput.select();
	});

	organizerItem.appendChild(header);
	organizerItem.appendChild(body);

	if (focusInput) {
		queueMicrotask(() => {
			if (!deps.canEditCurrentBoard()) {
				return;
			}
			organizerItem.classList.add("is-editing");
			titleInput.disabled = false;
			titleInput.focus();
			titleInput.select();
		});
	}

	return organizerItem;
}
