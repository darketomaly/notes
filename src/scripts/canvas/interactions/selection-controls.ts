import { type Point } from "../model";

interface CreateSelectionControlsOptions {
	canvas: HTMLElement;
	onDidChange?: () => void;
}

export interface SelectionControls {
	selectedItemIds: Set<string>;
	refreshSelectedItemUI: (itemElements: Map<string, HTMLElement>) => void;
	setSingleSelectedItem: (itemElements: Map<string, HTMLElement>, id: string | null) => void;
	toggleSelectedItem: (itemElements: Map<string, HTMLElement>, id: string) => void;
	setSelectedItems: (itemElements: Map<string, HTMLElement>, ids: Set<string>) => void;
	startMarqueeSelection: (startPoint: Point, itemElements: Map<string, HTMLElement>) => void;
	updateMarqueeSelection: (
		nextPoint: Point,
		itemElements: Map<string, HTMLElement>,
		viewportToWorldPoint: (point: Point) => Point,
	) => void;
	stopMarqueeSelection: () => boolean;
	hasActiveMarqueeSelection: () => boolean;
	hideSnapGuides: () => void;
	showSnapGuides: (
		x: number | null,
		y: number | null,
		worldToViewportPoint: (point: Point) => Point,
	) => void;
}

export function createSelectionControls({
	canvas,
	onDidChange,
}: CreateSelectionControlsOptions): SelectionControls {
	const selectedItemIds = new Set<string>();
	const marqueeBox = document.createElement("div");
	marqueeBox.className = "selection-marquee";
	marqueeBox.hidden = true;
	canvas.appendChild(marqueeBox);

	const snapGuideVertical = document.createElement("div");
	snapGuideVertical.className = "snap-guide snap-guide-vertical";
	snapGuideVertical.hidden = true;
	canvas.appendChild(snapGuideVertical);

	const snapGuideHorizontal = document.createElement("div");
	snapGuideHorizontal.className = "snap-guide snap-guide-horizontal";
	snapGuideHorizontal.hidden = true;
	canvas.appendChild(snapGuideHorizontal);

	let marqueeStartPoint: Point | null = null;
	let marqueeCurrentPoint: Point | null = null;

	const refreshSelectedItemUI = (itemElements: Map<string, HTMLElement>): void => {
		for (const [id, element] of itemElements.entries()) {
			element.classList.toggle("is-selected", selectedItemIds.has(id));
		}
		onDidChange?.();
	};

	const setSingleSelectedItem = (
		itemElements: Map<string, HTMLElement>,
		id: string | null,
	): void => {
		selectedItemIds.clear();
		if (id) {
			selectedItemIds.add(id);
		}
		refreshSelectedItemUI(itemElements);
	};

	const setSelectedItems = (
		itemElements: Map<string, HTMLElement>,
		ids: Set<string>,
	): void => {
		selectedItemIds.clear();
		for (const id of ids) {
			selectedItemIds.add(id);
		}
		refreshSelectedItemUI(itemElements);
	};

	const toggleSelectedItem = (
		itemElements: Map<string, HTMLElement>,
		id: string,
	): void => {
		if (selectedItemIds.has(id)) {
			selectedItemIds.delete(id);
		} else {
			selectedItemIds.add(id);
		}
		refreshSelectedItemUI(itemElements);
	};

	const getMarqueeBounds = (from: Point, to: Point): {
		left: number;
		top: number;
		right: number;
		bottom: number;
	} => ({
		left: Math.min(from.x, to.x),
		top: Math.min(from.y, to.y),
		right: Math.max(from.x, to.x),
		bottom: Math.max(from.y, to.y),
	});

	const updateMarqueeVisual = (): void => {
		if (!marqueeStartPoint || !marqueeCurrentPoint) {
			marqueeBox.hidden = true;
			return;
		}

		const bounds = getMarqueeBounds(marqueeStartPoint, marqueeCurrentPoint);
		marqueeBox.hidden = false;
		marqueeBox.style.left = `${bounds.left}px`;
		marqueeBox.style.top = `${bounds.top}px`;
		marqueeBox.style.width = `${Math.max(1, bounds.right - bounds.left)}px`;
		marqueeBox.style.height = `${Math.max(1, bounds.bottom - bounds.top)}px`;
	};

	const startMarqueeSelection = (
		startPoint: Point,
		itemElements: Map<string, HTMLElement>,
	): void => {
		marqueeStartPoint = startPoint;
		marqueeCurrentPoint = startPoint;
		updateMarqueeVisual();
		setSelectedItems(itemElements, new Set<string>());
	};

	const updateMarqueeSelection = (
		nextPoint: Point,
		itemElements: Map<string, HTMLElement>,
		viewportToWorldPoint: (point: Point) => Point,
	): void => {
		if (!marqueeStartPoint) {
			return;
		}

		marqueeCurrentPoint = nextPoint;
		updateMarqueeVisual();
		if (!marqueeCurrentPoint) {
			return;
		}

		const bounds = getMarqueeBounds(marqueeStartPoint, marqueeCurrentPoint);
		const worldTopLeft = viewportToWorldPoint({ x: bounds.left, y: bounds.top });
		const worldBottomRight = viewportToWorldPoint({ x: bounds.right, y: bounds.bottom });
		const worldBounds = {
			left: Math.min(worldTopLeft.x, worldBottomRight.x),
			top: Math.min(worldTopLeft.y, worldBottomRight.y),
			right: Math.max(worldTopLeft.x, worldBottomRight.x),
			bottom: Math.max(worldTopLeft.y, worldBottomRight.y),
		};
		const nextSelected = new Set<string>();

		for (const [id, element] of itemElements.entries()) {
			const left = element.offsetLeft;
			const top = element.offsetTop;
			const right = left + element.offsetWidth;
			const bottom = top + element.offsetHeight;
			const intersects =
				right >= worldBounds.left &&
				left <= worldBounds.right &&
				bottom >= worldBounds.top &&
				top <= worldBounds.bottom;
			if (intersects) {
				nextSelected.add(id);
			}
		}

		setSelectedItems(itemElements, nextSelected);
	};

	const stopMarqueeSelection = (): boolean => {
		if (!marqueeStartPoint) {
			return false;
		}
		marqueeStartPoint = null;
		marqueeCurrentPoint = null;
		marqueeBox.hidden = true;
		return true;
	};

	const hideSnapGuides = (): void => {
		snapGuideVertical.hidden = true;
		snapGuideHorizontal.hidden = true;
	};

	const showSnapGuides = (
		x: number | null,
		y: number | null,
		worldToViewportPoint: (point: Point) => Point,
	): void => {
		if (x === null) {
			snapGuideVertical.hidden = true;
		} else {
			const viewportPoint = worldToViewportPoint({ x, y: 0 });
			snapGuideVertical.hidden = false;
			snapGuideVertical.style.left = `${viewportPoint.x}px`;
		}

		if (y === null) {
			snapGuideHorizontal.hidden = true;
		} else {
			const viewportPoint = worldToViewportPoint({ x: 0, y });
			snapGuideHorizontal.hidden = false;
			snapGuideHorizontal.style.top = `${viewportPoint.y}px`;
		}
	};

	return {
		selectedItemIds,
		refreshSelectedItemUI,
		setSingleSelectedItem,
		toggleSelectedItem,
		setSelectedItems,
		startMarqueeSelection,
		updateMarqueeSelection,
		stopMarqueeSelection,
		hasActiveMarqueeSelection: () => marqueeStartPoint !== null,
		hideSnapGuides,
		showSnapGuides,
	};
}
