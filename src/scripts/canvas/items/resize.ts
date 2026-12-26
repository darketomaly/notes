import { NOTE_HEIGHT, type ImageItem, type NoteItem } from "../model";
import { refreshImageResizeHandleContrast } from "./image";
import { applyOptionalItemTitleSize, getOptionalItemTitleHeight } from "./item-title";

export const ITEM_MIN_SIZE = { note: { width: 170, height: 46 }, image: { width: 100, height: 80 } };

export function resizeCanvasItem(element: HTMLElement, item: NoteItem | ImageItem, width: number, height: number): void {
	const minimum = ITEM_MIN_SIZE[item.type];
	height -= getOptionalItemTitleHeight(element);
	width = Math.max(minimum.width, width);
	height = Math.max(minimum.height, height);
	item.width = width;
	element.style.width = `${width}px`;
	if (item.type === "image") {
		item.height = height;
		applyOptionalItemTitleSize(element, item);
		refreshImageResizeHandleContrast(element);
		return;
	}
	const editor = element.querySelector<HTMLElement>(".note-editor");
	const styles = getComputedStyle(element);
	const padding = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom) - getOptionalItemTitleHeight(element);
	const naturalHeight = Math.max(minimum.height, Math.ceil((editor?.scrollHeight ?? NOTE_HEIGHT) + padding));
	item.height = height < naturalHeight ? height : null;
	item.minHeight = item.height === null ? height : minimum.height;
	element.classList.toggle("is-height-locked", item.height !== null);
	applyOptionalItemTitleSize(element, item);
}
