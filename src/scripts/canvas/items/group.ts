import { GROUP_WIDTH, type GroupItem } from "../model";
import { attachInlineInputListener } from "./inline-input";

export interface GroupItemRenderDeps {
	canEditCurrentBoard: () => boolean;
	growGroupWidthToFitTitle: (
		groupItem: HTMLElement,
		input: HTMLInputElement,
		group: GroupItem,
	) => void;
	reflowContainingOrganizer: (item: GroupItem) => void;
	refreshBoardHeader: () => void;
	exitInlineEditMode: (container: HTMLElement, input: HTMLInputElement) => void;
	openBoard: (group: GroupItem) => void;
	notifyDocumentInput: () => void;
	flushDocumentInput: () => void;
}

export function createGroupItemElement(
	item: GroupItem,
	focusInput: boolean,
	deps: GroupItemRenderDeps,
): HTMLElement {
	const groupItem = document.createElement("div");
	groupItem.className = "group-item item";
	if (!item.width) {
		item.width = GROUP_WIDTH;
	}
	groupItem.style.width = `${item.width}px`;
	if (!item.backgroundAssetId && item.backgroundImageUrl) {
		groupItem.style.setProperty("--group-item-bg-image", `url("${item.backgroundImageUrl}")`);
	}

	const input = document.createElement("input");
	input.type = "text";
	input.enterKeyHint = "done";
	input.value = item.title;
	input.disabled = true;
	input.setAttribute("aria-label", `Group title ${item.title}`);
	const inputControls = attachInlineInputListener(input, {
		canEdit: () => deps.canEditCurrentBoard() && groupItem.classList.contains("is-editing") && !input.disabled,
		onInput: () => {
			const title = input.value || "Untitled group";
			const changed = item.title !== title || item.board.title !== title;
			item.title = title;
			item.board.title = title;
			deps.growGroupWidthToFitTitle(groupItem, input, item);
			deps.reflowContainingOrganizer(item);
			if (changed) deps.notifyDocumentInput();
			deps.refreshBoardHeader();
		},
	});

	input.addEventListener("blur", () => {
		if (!input.value.trim()) {
			input.value = "Untitled group";
		}
		if (deps.canEditCurrentBoard() && (item.title !== input.value || item.board.title !== input.value)) {
			item.title = input.value;
			item.board.title = item.title;
			deps.notifyDocumentInput();
		}
		deps.growGroupWidthToFitTitle(groupItem, input, item);
		deps.reflowContainingOrganizer(item);
		deps.exitInlineEditMode(groupItem, input);
		deps.refreshBoardHeader();
		deps.flushDocumentInput();
	});

	input.addEventListener("keydown", (event) => {
		if ((event.key === "Enter" || event.key === "Escape") && !event.isComposing && !inputControls.isComposing()) {
			input.blur();
		}
	});

	groupItem.addEventListener("dblclick", (event) => {
		event.preventDefault();
		event.stopPropagation();
		if (groupItem.classList.contains("is-editing")) {
			return;
		}
		deps.openBoard(item);
	});

	groupItem.appendChild(input);

	if (focusInput) {
		queueMicrotask(() => {
			if (!deps.canEditCurrentBoard()) {
				return;
			}
			groupItem.classList.add("is-editing");
			input.disabled = false;
			input.focus();
			input.select();
		});
	}

	return groupItem;
}
