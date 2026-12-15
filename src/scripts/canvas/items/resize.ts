import { NOTE_HEIGHT, type ImageItem, type NoteItem } from "../model";
import { refreshImageResizeHandleContrast } from "./image";

export const ITEM_MIN_SIZE = { note: { width: 170, height: 46 }, image: { width: 100, height: 80 } };

export function resizeCanvasItem(element: HTMLElement, item: NoteItem | ImageItem, width: number, height: number): void {
	const minimum = ITEM_MIN_SIZE[item.type];
	width = Math.max(minimum.width, width);
	height = Math.max(minimum.height, height);
	item.width = width;
	element.style.width = `${width}px`;
	if (item.type === "image") {
		item.height = height;
		element.style.height = `${height}px`;
		refreshImageResizeHandleContrast(element);
		return;
	}
	const editor = element.querySelector<HTMLElement>(".note-editor");
	const styles = getComputedStyle(element);
	const padding = parseFloat(styles.paddingTop) + parseFloat(styles.paddingBottom);
	const naturalHeight = Math.max(minimum.height, Math.ceil((editor?.scrollHeight ?? NOTE_HEIGHT) + padding));
	item.height = height < naturalHeight ? height : null;
	item.minHeight = item.height === null ? height : minimum.height;
	element.classList.toggle("is-height-locked", item.height !== null);
	if (item.height === null) element.style.removeProperty("height");
	else element.style.height = `${item.height}px`;
	element.style.minHeight = `${item.minHeight}px`;
}
