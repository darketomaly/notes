import interact from "interactjs";
import type { PointerEvent as InteractPointerEvent } from "@interactjs/pointer-events/PointerEvent";
import type { ActionProps, PointerEventType, PointerType } from "@interactjs/core/types";
import type { Board, CanvasItem } from "../model";
import { updateCanvasItemPresentation } from "../items/presentation";
import type { CanvasTouchSurface } from "./touch-surfaces";

export function attachTouchStructuralActions(
	element: HTMLElement,
	getSurface: (id: number) => CanvasTouchSurface | null,
): void {
	const target = interact(element);
	target.actionChecker((_pointer: PointerType, event: PointerEventType, action: ActionProps) =>
		(event.type?.startsWith("touch") || (event instanceof PointerEvent && event.pointerType === "touch")) ? null : action,
	);
	target.on("move", (event: InteractPointerEvent) => {
		if (event.pointerType !== "touch" || !event.interaction.pointerIsDown || event.interaction.interacting()) return;
		const surface = getSurface(event.pointerId);
		if (surface?.element !== element) return;
		event.interaction.start(surface.kind === "resize"
			? { name: "resize", edges: { right: true, bottom: true } }
			: { name: "drag" }, target, element);
	});
}

interface Geometry {
	item: CanvasItem;
	x: number;
	y: number;
	width: number | undefined;
	height: number | null | undefined;
	minHeight: number | undefined;
}

export function createTouchStructuralGestures({
	getBoard, getElement, cancelHistory, onRestore,
}: {
	getBoard: () => Board;
	getElement: (id: string) => HTMLElement | undefined;
	cancelHistory: (token: number) => void;
	onRestore: () => void;
}) {
	let active: { token: number; board: Board; geometry: Geometry[]; interaction: { stop: () => void } } | null = null;
	const cancel = (): void => {
		const outgoing = active;
		active = null;
		if (!outgoing) return;
		outgoing.interaction.stop();
		for (const state of outgoing.geometry) {
			const { item } = state;
			if (!outgoing.board.items.includes(item)) continue;
			item.x = state.x;
			item.y = state.y;
			if (item.type === "note" || item.type === "group") {
				if (state.width === undefined) delete item.width;
				else item.width = state.width;
			} else if (state.width !== undefined) item.width = state.width;
			if (item.type === "note") {
				if (state.height === undefined) delete item.height;
				else item.height = state.height;
				if (state.minHeight === undefined) delete item.minHeight;
				else item.minHeight = state.minHeight;
			} else if ((item.type === "image" || item.type === "organizer") && state.height != null) item.height = state.height;
			if (getBoard() === outgoing.board) {
				const element = getElement(item.id);
				if (element) updateCanvasItemPresentation(element, item);
			}
		}
		cancelHistory(outgoing.token);
		onRestore();
	};
	return {
		cancel,
		begin: (token: number, interaction: { stop: () => void }): void => {
			cancel();
			const board = getBoard();
			active = { token, board, interaction, geometry: board.items.map(item => ({
				item, x: item.x, y: item.y, width: item.width,
				height: item.type === "group" ? undefined : item.height,
				minHeight: item.type === "note" ? item.minHeight : undefined,
			})) };
		},
		finish: (token: number | null): boolean => {
			if (active?.token !== token) return false;
			active = null;
			return true;
		},
	};
}
