import type { Point } from "../model";
import type { SelectionControls } from "./selection-controls";

export function createCanvasSelectionMode({
	canvas, selection, itemElements, getScope, viewportToWorldPoint, onChange,
}: {
	canvas: HTMLElement;
	selection: SelectionControls;
	itemElements: Map<string, HTMLElement>;
	getScope: () => string | null;
	viewportToWorldPoint: (point: Point) => Point;
	onChange: () => void;
}) {
	const status = canvas.querySelector<HTMLElement>("[data-selection-status]");
	const count = status?.querySelector<HTMLElement>("[data-selection-count]");
	const exitButton = status?.querySelector<HTMLButtonElement>("button");
	if (!status || !count || !exitButton) throw new Error("Missing selection mode controls.");
	let scope: string | null = null;
	let beforeMarquee: Set<string> | null = null;
	const finishMarquee = (cancelled = false): void => {
		selection.stopMarqueeSelection();
		const before = beforeMarquee;
		beforeMarquee = null;
		if (cancelled && before && scope === getScope()) {
			selection.setSelectedItems(itemElements, new Set([...before].filter(id => itemElements.has(id))));
		}
	};
	const refresh = (): void => {
		status.hidden = scope === null;
		count.textContent = `${selection.selectedItemIds.size} selected`;
		canvas.classList.toggle("is-selecting", scope !== null);
	};
	const exit = (): void => {
		finishMarquee(true);
		scope = null;
		refresh();
		onChange();
	};
	exitButton.addEventListener("click", exit);
	return {
		isActive: (): boolean => scope !== null && scope === getScope(),
		refresh,
		toggle: (): void => {
			if (scope !== null) { exit(); return; }
			scope = getScope();
			refresh();
			onChange();
		},
		exit,
		sync: (): void => { if (scope !== null && scope !== getScope()) exit(); },
		tap: (target: EventTarget | null): void => {
			if (scope === null || scope !== getScope()) return;
			const item = target instanceof Element ? target.closest<HTMLElement>(".item") : null;
			const id = item?.dataset.itemId;
			const next = new Set(selection.selectedItemIds);
			if (id && itemElements.has(id)) {
				if (next.has(id)) next.delete(id);
				else next.add(id);
			} else next.clear();
			selection.setSelectedItems(itemElements, next);
		},
		startMarquee: (point: Point): void => {
			beforeMarquee = new Set(selection.selectedItemIds);
			selection.startMarqueeSelection(point, itemElements);
		},
		updateMarquee: (point: Point): void => selection.updateMarqueeSelection(point, itemElements, viewportToWorldPoint),
		finishMarquee,
		dispose: (): void => { exit(); exitButton.removeEventListener("click", exit); },
	};
}
