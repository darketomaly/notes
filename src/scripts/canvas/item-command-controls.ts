import type { ContextMenuState } from "./context-menu";
import type { CanvasItem, Point } from "./model";
import { createItemCommandActions, type ItemCommandActionsOptions } from "./item-command-actions";
import { positionCanvasOverlay } from "./overlay-position";

interface ItemCommandControlsOptions extends ItemCommandActionsOptions {
	canvas: HTMLElement;
	getScope: () => string | null;
	getTargets: () => Set<string>;
	closeMenu: () => void;
	copy: (ids: Set<string>) => boolean;
	canPaste: () => boolean;
	paste: (point: Point) => void;
	edit: (item: CanvasItem) => void;
}

export function createItemCommandControls(options: ItemCommandControlsOptions) {
	const { canvas, getBoard, getScope, getTargets, closeMenu } = options;
	const menu = canvas.querySelector<HTMLElement>("[data-item-commands]");
	const panel = canvas.querySelector<HTMLElement>("#item-command-panel");
	const title = panel?.querySelector<HTMLElement>("h2");
	const body = panel?.querySelector<HTMLElement>("[data-command-body]");
	const error = panel?.querySelector<HTMLElement>("[data-command-error]");
	if (!menu || !panel || !title || !body || !error) throw new Error("Missing item command controls.");
	const events = new AbortController();
	const actions = createItemCommandActions(options);
	let scope: string | null = null;
	let targets = new Map<string, CanvasItem>();
	const close = (): void => {
		panel.hidden = true;
		body.replaceChildren();
		error.hidden = true;
		scope = null;
		targets.clear();
	};
	const current = (): boolean => scope !== null && scope === getScope() &&
		[...targets.values()].every(item => getBoard().items.includes(item));
	const showPanel = (): void => {
		panel.hidden = false;
		const rect = canvas.getBoundingClientRect();
		positionCanvasOverlay(canvas, panel, { x: (rect.width - panel.offsetWidth) / 2, y: 80 });
		panel.querySelector<HTMLButtonElement>("[data-command-close]")?.focus({ preventScroll: true });
	};
	const perform = (action: () => void): void => {
		try {
			if (!current()) throw new Error("The board or selected items have changed. Reopen Actions.");
			action();
		} catch (reason) {
			console.error("Could not complete the canvas item action.", reason);
			error.textContent = reason instanceof Error ? reason.message : "The action failed. Please try again.";
			error.hidden = false;
		}
	};
	const button = (parent: HTMLElement, label: string, action: () => void, disabled = false): HTMLButtonElement => {
		const control = document.createElement("button");
		control.type = "button";
		control.textContent = label;
		control.disabled = disabled;
		control.addEventListener("click", event => { event.stopPropagation(); action(); });
		parent.appendChild(control);
		return control;
	};
	const open = (label: string, ids: Set<string>, build: () => void): void => {
		closeMenu();
		close();
		scope = getScope();
		targets = new Map(getBoard().items.filter(item => ids.has(item.id)).map(item => [item.id, item]));
		title.textContent = label;
		build();
		showPanel();
	};
	for (const name of ["pointerdown", "mousedown", "click", "dblclick", "contextmenu", "wheel"]) {
		panel.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	panel.querySelector("[data-command-close]")?.addEventListener("click", close, { signal: events.signal });
	document.addEventListener("pointerdown", event => {
		if (event.target instanceof Node && !panel.contains(event.target) && !canvas.querySelector("#context-menu")?.contains(event.target)) close();
	}, { signal: events.signal });
	document.addEventListener("keydown", event => { if (event.key === "Escape") close(); }, { signal: events.signal });
	window.addEventListener("blur", close, { signal: events.signal });
	window.addEventListener("pagehide", close, { signal: events.signal });
	document.addEventListener("visibilitychange", () => { if (document.visibilityState !== "visible") close(); }, { signal: events.signal });
	return {
		refreshMenu: (state: ContextMenuState): void => {
			menu.replaceChildren();
			if (!getScope() || state.type === "connection") return;
			const ids = getTargets();
			const item = ids.size === 1 ? getBoard().items.find(candidate => ids.has(candidate.id)) : null;
			if (state.type === "canvas") {
				if (options.canPaste()) button(menu, "Paste items here", () => { options.paste(state.point); closeMenu(); });
				return;
			}
			if (!ids.size) return;
			if (item && (item.type === "note" || item.type === "group")) {
				const edit = button(menu, item.type === "group" ? "Open group" : "Edit note", () => { closeMenu(); options.edit(item); });
				if (item.type === "note") edit.classList.add("item-command-edit-note");
			}
			button(menu, ids.size > 1 ? "Copy selected items" : "Copy item", () => { options.copy(ids); closeMenu(); });
			button(menu, "Move to...", () => open("Move to", ids, () => {
				const destinations = actions.moveDestinations(ids);
				if (!destinations.length) body.textContent = "No editable group or ancestor destinations.";
				for (const target of destinations) {
					const control = button(body, target.label, () => perform(() => { actions.move(ids, target.board.id); close(); }));
					control.className = "canvas-action-button";
				}
			}));
		},
		close,
		sync: (): void => { if (!panel.hidden && !current()) close(); },
		dispose: (): void => { close(); events.abort(); },
	};
}
