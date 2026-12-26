import { type OrganizerItem } from "../model";
import { attachItemTitle, editItemTitleElement, type ItemTitleDeps } from "./item-title";

export type OrganizerItemRenderDeps = ItemTitleDeps;

export function createOrganizerItemElement(
	item: OrganizerItem,
	focusInput: boolean,
	deps: OrganizerItemRenderDeps,
): HTMLElement {
	const organizerItem = document.createElement("div");
	organizerItem.className = "organizer-item item";
	organizerItem.style.width = `${item.width}px`;
	organizerItem.style.height = `${item.height}px`;

	const body = document.createElement("div");
	body.className = "organizer-body";
	organizerItem.appendChild(body);
	attachItemTitle(organizerItem, item, deps);
	organizerItem.addEventListener("dblclick", event => {
		event.preventDefault();
		event.stopPropagation();
	});

	if (focusInput) {
		queueMicrotask(() => {
			editItemTitleElement(organizerItem);
		});
	}

	return organizerItem;
}
