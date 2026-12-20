import { getCanvasVisibleBounds } from "./overlay-position";

const TOOLTIP_ABOVE_GAP = 6;
const TOOLTIP_BELOW_GAP = 14;
const TOOLTIP_ARROW_INSET = 8;
const TOOLTIP_TRIGGERS = "[data-tooltip]";

export function createCanvasTooltipControls(canvas: HTMLElement) {
	const tooltip = canvas.querySelector<HTMLElement>("#canvas-tooltip");
	if (!tooltip) throw new Error("Canvas tooltip is missing.");
	const events = new AbortController();
	const observer = new MutationObserver(() => position());
	let activeTrigger: HTMLElement | null = null;

	const describe = (trigger: HTMLElement, visible: boolean): void => {
		const ids = (trigger.getAttribute("aria-describedby") ?? "").split(/\s+/)
			.filter(id => id && id !== tooltip.id);
		if (visible) ids.push(tooltip.id);
		if (ids.length) trigger.setAttribute("aria-describedby", ids.join(" "));
		else trigger.removeAttribute("aria-describedby");
	};
	const hide = (): void => {
		observer.disconnect();
		if (activeTrigger) describe(activeTrigger, false);
		activeTrigger = null;
		tooltip.hidden = true;
		tooltip.textContent = "";
	};
	const position = (): void => {
		if (!activeTrigger) return;
		const label = activeTrigger.dataset.tooltip || activeTrigger.getAttribute("aria-label");
		const anchor = activeTrigger.getBoundingClientRect();
		if (!label || !activeTrigger.isConnected || activeTrigger.matches(":disabled") ||
			activeTrigger.closest("[hidden], [inert], [aria-hidden='true']") ||
			getComputedStyle(activeTrigger).visibility !== "visible" || !anchor.width || !anchor.height) {
			hide();
			return;
		}
		if (tooltip.textContent !== label) tooltip.textContent = label;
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
		tooltip.style.setProperty("--canvas-tooltip-arrow-x",
			`${Math.max(TOOLTIP_ARROW_INSET, Math.min(center - left, width - TOOLTIP_ARROW_INSET))}px`);
		tooltip.dataset.placement = fitsAbove ? "above" : "below";
	};
	const show = (trigger: HTMLElement): void => {
		if (trigger !== activeTrigger) hide();
		activeTrigger = trigger;
		tooltip.hidden = false;
		describe(trigger, true);
		observer.disconnect();
		for (let element: HTMLElement | null = trigger; element; element = element.parentElement) {
			observer.observe(element, {
				attributes: true,
				attributeFilter: ["hidden", "disabled", "inert", "aria-hidden", "class", "data-tooltip", "aria-label"],
				childList: true,
			});
			if (element === canvas) break;
		}
		position();
	};
	const getTrigger = (target: EventTarget | null): HTMLElement | null => {
		const trigger = target instanceof Element ? target.closest(TOOLTIP_TRIGGERS) : null;
		return trigger instanceof HTMLElement && canvas.contains(trigger) ? trigger : null;
	};

	canvas.addEventListener("pointerover", event => {
		if (event.pointerType === "touch") return;
		const trigger = getTrigger(event.target);
		const focused = getTrigger(document.activeElement);
		if (focused && focused !== trigger && focused.matches(":focus-visible")) return;
		if (trigger && trigger !== getTrigger(event.relatedTarget)) show(trigger);
	}, { capture: true, signal: events.signal });
	canvas.addEventListener("pointermove", event => {
		if (event.pointerType === "touch") return;
		const trigger = getTrigger(event.target);
		if (trigger && trigger !== activeTrigger) show(trigger);
	}, { capture: true, signal: events.signal });
	canvas.addEventListener("pointerout", event => {
		const trigger = getTrigger(event.target);
		if (trigger === activeTrigger && trigger !== getTrigger(event.relatedTarget) && !trigger?.matches(":focus-visible")) hide();
	}, { capture: true, signal: events.signal });
	canvas.addEventListener("focusin", event => {
		const trigger = getTrigger(event.target);
		if (trigger?.matches(":focus-visible")) show(trigger);
	}, { capture: true, signal: events.signal });
	canvas.addEventListener("focusout", event => {
		const trigger = getTrigger(event.target);
		if (trigger === activeTrigger && !trigger?.matches(":hover")) hide();
	}, { capture: true, signal: events.signal });
	canvas.addEventListener("click", hide, { capture: true, signal: events.signal });
	canvas.addEventListener("scroll", position, { capture: true, signal: events.signal });
	document.addEventListener("pointerdown", hide, { capture: true, signal: events.signal });
	document.addEventListener("keydown", event => {
		if (event.key === "Escape") hide();
	}, { capture: true, signal: events.signal });
	document.addEventListener("compositionstart", hide, { capture: true, signal: events.signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState !== "visible") hide();
	}, { signal: events.signal });
	window.addEventListener("blur", hide, { signal: events.signal });
	window.addEventListener("pagehide", hide, { signal: events.signal });
	return {
		hide,
		hideWithin: (element: HTMLElement): void => {
			if (activeTrigger && element.contains(activeTrigger)) hide();
		},
		refresh: position,
		dispose: (): void => { hide(); events.abort(); },
	};
}
