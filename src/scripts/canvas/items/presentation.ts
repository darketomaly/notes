import { GROUP_WIDTH, NOTE_WIDTH, type CanvasItem } from "../model";
import { refreshImageResizeHandleContrast } from "./image";
import { refreshNoteChecklists } from "./note-checklists";
import { refreshItemTitle } from "./item-title";

export function updateCanvasItemPresentation(element: HTMLElement, item: CanvasItem): void {
	element.style.left = `${item.x}px`;
	element.style.top = `${item.y}px`;
	if (item.type === "note") {
		element.style.width = `${item.width ?? NOTE_WIDTH}px`;
		element.style.minHeight = item.minHeight && item.minHeight > 46 ? `${item.minHeight}px` : "";
		element.style.height = item.height != null ? `${item.height}px` : "";
		element.classList.toggle("is-height-locked", item.height != null);
		const editor = element.querySelector(".note-editor");
		if (editor instanceof HTMLElement && editor.innerHTML !== item.htmlContent && !element.classList.contains("is-editing")) {
			editor.innerHTML = item.htmlContent;
		}
		refreshNoteChecklists(element);
	} else if (item.type === "group") {
		element.style.width = `${item.width ?? GROUP_WIDTH}px`;
		const input = element.querySelector("input");
		if (input instanceof HTMLInputElement && input.value !== item.title && !element.classList.contains("is-editing")) {
			input.value = item.title;
			input.setAttribute("aria-label", `Group title ${item.title}`);
		}
		if (!item.backgroundAssetId) {
			if (item.backgroundImageUrl) element.style.setProperty("--group-item-bg-image", `url("${item.backgroundImageUrl}")`);
			else element.style.removeProperty("--group-item-bg-image");
		}
	} else {
		element.style.width = `${item.width}px`;
		element.style.height = `${item.height}px`;
		if (item.type === "organizer") {
			const input = element.querySelector(".organizer-header input");
			if (input instanceof HTMLInputElement && input.value !== item.title && !element.classList.contains("is-editing")) {
				input.value = item.title;
				input.setAttribute("aria-label", `Organizer title ${item.title}`);
			}
		} else {
			const image = element.querySelector("img");
			if (!item.assetId && image instanceof HTMLImageElement) {
				if (item.src && image.getAttribute("src") !== item.src) image.src = item.src;
				else if (!item.src) image.removeAttribute("src");
			}
			refreshImageResizeHandleContrast(element);
		}
	}
	if (item.type !== "group") refreshItemTitle(element);
}
