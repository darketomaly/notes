import { getCanvasVisibleBounds } from "./overlay-position";

const TOOLTIP_ABOVE_GAP = 6;
const TOOLTIP_BELOW_GAP = 14;
const TOOLTIP_ARROW_INSET = 8;
const TOOLTIP_TRIGGERS = ".share-link-button, .share-collaborators-avatar-trigger, .board-picker-button";

export function createShareTooltipControls(canvas: HTMLElement, toolbar: HTMLElement) {
	const tooltip = canvas.querySelector<HTMLElement>("#share-toolbar-tooltip");
	if (!tooltip) throw new Error("Sharing tooltip is missing.");
	const events = new AbortController();
	let activeTrigger: HTMLButtonElement | null = null;

	const hide = (): void => {
		activeTrigger?.removeAttribute("aria-describedby");
		activeTrigger = null;
		tooltip.hidden = true;
		tooltip.textContent = "";
	};
	const position = (): void => {
		if (!activeTrigger) return;
		const anchor = activeTrigger.getBoundingClientRect();
		if (!activeTrigger.isConnected || toolbar.hidden || activeTrigger.disabled || !anchor.width || !anchor.height) {
			hide();
			return;
		}
		const bounds = getCanvasVisibleBounds(canvas);
		const canvasRect = canvas.getBoundingClientRect();
		tooltip.style.maxWidth = `${Math.max(0, bounds.right - bounds.left)}px`;
		const width = tooltip.offsetWidth;
		const height = tooltip.offsetHeight;
		const center = anchor.left + anchor.width / 2 - canvasRect.left;
		const above = anchor.top - canvasRect.top - height - TOOLTIP_ABOVE_GAP;
		const fitsAbove = above >= bounds.top;
		const top = fitsAbove ? above : anchor.bottom - canvasRect.top + TOOLTIP_BELOW_GAP;
		const left = Math.max(bounds.left, Math.min(center - width / 2, bounds.right - width));
		tooltip.style.left = `${left}px`;
		tooltip.style.top = `${Math.max(bounds.top, Math.min(top, bounds.bottom - height))}px`;
		tooltip.style.setProperty("--share-tooltip-arrow-x",
			`${Math.max(TOOLTIP_ARROW_INSET, Math.min(center - left, width - TOOLTIP_ARROW_INSET))}px`);
		tooltip.dataset.placement = fitsAbove ? "above" : "below";
	};
	const show = (trigger: HTMLButtonElement): void => {
		if (trigger !== activeTrigger) hide();
		activeTrigger = trigger;
		tooltip.textContent = trigger.getAttribute("aria-label");
		tooltip.hidden = false;
		trigger.setAttribute("aria-describedby", tooltip.id);
		position();
	};
	const getTrigger = (target: EventTarget | null): HTMLButtonElement | null => {
		const trigger = target instanceof Element ? target.closest(TOOLTIP_TRIGGERS) : null;
		return trigger instanceof HTMLButtonElement && toolbar.contains(trigger) ? trigger : null;
	};

	toolbar.addEventListener("pointerover", event => {
		if (event.pointerType === "touch") return;
		const trigger = getTrigger(event.target);
		if (trigger && trigger !== getTrigger(event.relatedTarget)) show(trigger);
	}, { signal: events.signal });
	toolbar.addEventListener("pointerout", event => {
		const trigger = getTrigger(event.target);
		if (trigger === activeTrigger && trigger !== getTrigger(event.relatedTarget) && !trigger?.matches(":focus-visible")) hide();
	}, { signal: events.signal });
	toolbar.addEventListener("focusin", event => {
		const trigger = getTrigger(event.target);
		if (trigger?.matches(":focus-visible")) show(trigger);
	}, { signal: events.signal });
	toolbar.addEventListener("focusout", event => {
		const trigger = getTrigger(event.target);
		if (trigger === activeTrigger && !trigger?.matches(":hover")) hide();
	}, { signal: events.signal });
	toolbar.addEventListener("click", hide, { signal: events.signal });
	document.addEventListener("pointerdown", hide, { capture: true, signal: events.signal });
	document.addEventListener("keydown", event => {
		if (event.key === "Escape") hide();
	}, { signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") hide();
	}, { signal: events.signal });
	window.addEventListener("blur", hide, { signal: events.signal });
	window.addEventListener("pagehide", hide, { signal: events.signal });
	return {
		hide,
		refresh: position,
		dispose: (): void => { hide(); events.abort(); },
	};
}
