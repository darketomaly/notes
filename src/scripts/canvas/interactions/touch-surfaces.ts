import type { Point } from "../model";
import type { TouchSurface } from "./touch-gestures";

export interface CanvasTouchSurface extends TouchSurface {
	element: Element;
	itemId: string | null;
	region: "header" | "body";
}

const identities = new WeakMap<Element, number>();
let nextIdentity = 1;

export function getCanvasTouchSurface(
	canvas: HTMLElement,
	target: EventTarget | null,
	client: Point,
	canEdit: boolean,
	isChrome: (element: Element) => boolean,
): CanvasTouchSurface | null {
	if (!(target instanceof Element) || !canvas.contains(target) || isChrome(target) ||
		target.closest(".item.is-editing, input, textarea, select, button, [contenteditable='true']")) return null;
	const item = target.closest<HTMLElement>(".item");
	const connection = target.closest("[data-connection-id]");
	const element = item ?? connection ?? canvas;
	if (!identities.has(element)) identities.set(element, nextIdentity++);
	const resize = Boolean(target.closest(".item-resize-handle"));
	const nativeBody = Boolean(target.closest(".note-editor"));
	const header = item?.querySelector(".organizer-header")?.getBoundingClientRect();
	const region = header && client.y <= header.bottom ? "header" : "body";
	return {
		key: `${identities.get(element)}:${item?.dataset.itemType === "organizer" ? region : "body"}`,
		element,
		itemId: item?.dataset.itemId ?? null,
		region,
		kind: resize ? "resize" : item ? "item" : connection ? "connection" : "background",
		cameraEligible: !nativeBody,
		draggable: Boolean(item && canEdit && !nativeBody),
		doubleTap: !resize && !connection,
	};
}

export function attachCanvasTouchChrome(element: HTMLElement, type: string, onClick: () => void): void {
	const chrome = document.createElement("div");
	chrome.className = `item-touch-chrome${type === "note" ? " item-touch-chrome-note" : ""}`;
	chrome.setAttribute("aria-hidden", "true");
	chrome.addEventListener("click", event => {
		event.stopPropagation();
		onClick();
	});
	element.appendChild(chrome);
}
