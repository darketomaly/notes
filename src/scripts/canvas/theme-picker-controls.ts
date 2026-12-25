import type { CanvasTheme } from "./themes";
import type { createCanvasThemeControls } from "./theme-controls";
import { positionCanvasOverlay } from "./overlay-position";
import { createCanvasOverlayActivationGuard } from "./overlay-activation";

export function createCanvasThemePickerControls({
	canvas, themes, themeControls, canOpen, onOpen,
}: {
	canvas: HTMLElement;
	themes: readonly CanvasTheme[];
	themeControls: Pick<ReturnType<typeof createCanvasThemeControls>, "setTheme">;
	canOpen: () => boolean;
	onOpen: () => void;
}) {
	const button = canvas.querySelector<HTMLButtonElement>("#theme-picker-button");
	const menu = canvas.querySelector<HTMLElement>("#share-theme-picker");
	const choices = Array.from(menu?.querySelectorAll<HTMLButtonElement>("[data-canvas-theme-choice]") ?? []);
	if (!button || !menu || choices.length !== themes.length ||
		themes.some(theme => choices.filter(choice => choice.dataset.canvasThemeChoice === theme.id).length !== 1)) {
		throw new Error("Canvas theme picker controls are missing.");
	}
	const events = new AbortController();
	const recordActivation = createCanvasOverlayActivationGuard(canvas, menu, events.signal);
	const close = (restoreFocus = false): void => {
		if (menu.hidden) return;
		const active = document.activeElement;
		menu.hidden = true;
		button.setAttribute("aria-expanded", "false");
		if (restoreFocus && !button.hidden && !button.disabled) button.focus({ preventScroll: true });
		else if (active instanceof HTMLElement && menu.contains(active)) active.blur();
	};
	const sync = (): void => {
		const available = canOpen();
		button.hidden = !available;
		button.disabled = !available;
		if (!available) close();
		for (const choice of choices) {
			const selected = choice.dataset.canvasThemeChoice === canvas.dataset.canvasTheme;
			choice.setAttribute("aria-checked", String(selected));
			choice.tabIndex = selected ? 0 : -1;
		}
	};
	const open = (keyboard: boolean, last = false): void => {
		sync();
		if (button.disabled) return;
		onOpen();
		menu.hidden = false;
		button.setAttribute("aria-expanded", "true");
		const rect = canvas.getBoundingClientRect();
		const anchor = button.getBoundingClientRect();
		positionCanvasOverlay(canvas, menu, {
			x: anchor.right - rect.left - menu.offsetWidth, y: anchor.bottom - rect.top + 6,
		});
		if (keyboard) {
			const selected = choices.find(choice => choice.getAttribute("aria-checked") === "true");
			(last ? choices[choices.length - 1] : selected ?? choices[0]).focus({ preventScroll: true });
		}
	};
	for (const surface of [button, menu]) {
		for (const name of ["pointerdown", "mousedown"] as const) {
			surface.addEventListener(name, event => {
				if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
				event.stopPropagation();
			}, { signal: events.signal });
		}
	}
	button.addEventListener("click", event => {
		event.stopPropagation();
		if (menu.hidden) open(event.detail === 0);
		else close(event.detail === 0);
	}, { signal: events.signal });
	button.addEventListener("keydown", event => {
		if (event.isComposing || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
		event.preventDefault();
		event.stopPropagation();
		open(true, event.key === "ArrowUp");
	}, { signal: events.signal });
	menu.addEventListener("click", event => {
		const choice = event.target instanceof Element
			? event.target.closest<HTMLButtonElement>("[data-canvas-theme-choice]") : null;
		const theme = choice && menu.contains(choice) ? themes.find(theme => theme.id === choice.dataset.canvasThemeChoice) : null;
		if (!theme || menu.hidden || !canOpen()) return;
		recordActivation(event);
		themeControls.setTheme(theme);
		sync();
		close(event.detail === 0);
	}, { signal: events.signal });
	for (const name of ["click", "dblclick", "contextmenu", "wheel"]) {
		menu.addEventListener(name, event => event.stopPropagation(), { signal: events.signal });
	}
	menu.addEventListener("keydown", event => {
		event.stopPropagation();
		if (event.isComposing) return;
		const index = choices.findIndex(choice => choice === document.activeElement);
		let next: number;
		switch (event.key) {
			case "ArrowDown": next = (index + 1) % choices.length; break;
			case "ArrowUp": next = (index - 1 + choices.length) % choices.length; break;
			case "Home": next = 0; break;
			case "End": next = choices.length - 1; break;
			default: return;
		}
		event.preventDefault();
		for (const [index, choice] of choices.entries()) choice.tabIndex = index === next ? 0 : -1;
		choices[next].focus({ preventScroll: true });
	}, { signal: events.signal });
	menu.addEventListener("focusout", event => {
		if (event.relatedTarget instanceof Node && !menu.contains(event.relatedTarget)) close();
	}, { signal: events.signal });
	document.addEventListener("keydown", event => {
		if (menu.hidden || event.isComposing || event.keyCode === 229) return;
		if (event.key === "Escape") {
			event.preventDefault();
			event.stopPropagation();
			close(menu.contains(document.activeElement));
		} else if (event.key === "Tab" && !menu.contains(document.activeElement)) close();
	}, { capture: true, signal: events.signal });
	document.addEventListener("pointerdown", event => {
		if (event.target instanceof Node && !menu.contains(event.target) && !button.contains(event.target)) close();
	}, { capture: true, signal: events.signal });
	window.addEventListener("blur", () => close(), { signal: events.signal });
	window.addEventListener("pagehide", () => close(), { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") close();
	}, { signal: events.signal });
	sync();
	return { close, sync, dispose: (): void => { close(); events.abort(); } };
}
