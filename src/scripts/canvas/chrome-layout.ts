import { getCanvasVisibleBounds, positionCanvasOverlay } from "./overlay-position";

export function createCanvasChromeLayout(canvas: HTMLElement, onLayout: (size: { width: number; height: number }) => void) {
	const top = canvas.querySelector<HTMLElement>(".canvas-top-chrome");
	const navigation = top?.querySelector<HTMLElement>(".toolbar");
	const homeIcon = navigation?.querySelector<SVGSVGElement>(".canvas-home-button svg");
	const homePath = homeIcon?.querySelector("path");
	const textMeasurements = document.createElement("canvas").getContext("2d");
	if (!textMeasurements) console.warn("Navigation text measurement is unavailable; keeping baseline spacing.");
	let segments: Intl.Segmenter | null = null;
	const footer = canvas.querySelector<HTMLElement>(".canvas-chrome-footer");
	const verticalScrollbar = canvas.querySelector<HTMLElement>(".canvas-vertical-scrollbar");
	const horizontalScrollbar = canvas.querySelector<HTMLElement>(".canvas-horizontal-scrollbar");
	const overlays = Array.from(canvas.querySelectorAll<HTMLElement>(
		"#context-menu, #zoom-menu, #item-command-panel, #share-invite-popover, #share-collaborator-popover, #share-roster-popover, #share-board-picker, #share-theme-picker",
	));
	let frame: number | null = null;
	const balanceNavigation = (): void => {
		const title = navigation?.querySelector<HTMLElement>(".breadcrumbs-current");
		if (!navigation || !homeIcon || !homePath || !title || !textMeasurements) return;
		const icon = homeIcon.getBoundingClientRect();
		const border = navigation.getBoundingClientRect();
		const viewBox = homeIcon.viewBox.baseVal;
		const path = homePath.getBBox();
		const stroke = parseFloat(getComputedStyle(homePath).strokeWidth);
		const left = Math.floor(icon.left - border.left +
			(path.x - stroke / 2 - viewBox.x) * icon.width / viewBox.width);
		const styles = getComputedStyle(title);
		textMeasurements.font = `${styles.fontStyle} ${styles.fontWeight} ${styles.fontSize} ${styles.fontFamily}`;
		textMeasurements.textAlign = "left";
		textMeasurements.direction = styles.direction === "rtl" ? "rtl" : "ltr";
		const spacing = parseFloat(styles.letterSpacing) || 0;
		if ("letterSpacing" in textMeasurements) textMeasurements.letterSpacing = `${spacing}px`;
		let text = title.textContent ?? "";
		if (title.scrollWidth > title.clientWidth && styles.display !== "flex") {
			segments ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
			const letters = Array.from(segments.segment(text), letter => letter.segment);
			let start = 0;
			let end = letters.length;
			while (start < end) {
				const middle = Math.ceil((start + end) / 2);
				if (textMeasurements.measureText(letters.slice(0, middle).join("") + "\u2026").width <= title.clientWidth) start = middle;
				else end = middle - 1;
			}
			text = letters.slice(0, start).join("") + "\u2026";
		}
		const measured = textMeasurements.measureText(text);
		const trailing = Math.max(0, title.getBoundingClientRect().width - measured.actualBoundingBoxRight);
		navigation.style.paddingRight = `${Math.max(0, left - parseFloat(getComputedStyle(navigation).borderRightWidth) - trailing)}px`;
	};
	const refresh = (): void => {
		frame = null;
		const rect = canvas.getBoundingClientRect();
		const bounds = getCanvasVisibleBounds(canvas);
		if (top && footer) {
			const vertical = verticalScrollbar?.getBoundingClientRect();
			const horizontal = horizontalScrollbar?.getBoundingClientRect();
			for (const surface of [top, footer]) {
				surface.style.left = `${bounds.left}px`;
				surface.style.right = `${Math.max(8, rect.width - bounds.right, vertical ? rect.right - vertical.left + 8 : 0)}px`;
			}
			top.style.top = `${bounds.top}px`;
			footer.style.bottom = `${Math.max(8, rect.height - bounds.bottom, horizontal ? rect.bottom - horizontal.top + 8 : 0)}px`;
		}
		balanceNavigation();
		for (const overlay of overlays) {
			if (overlay.hidden) continue;
			const sharing = overlay.id.startsWith("share-");
			positionCanvasOverlay(canvas, overlay, sharing
				? { x: bounds.right - overlay.offsetWidth, y: top ? top.getBoundingClientRect().bottom - rect.top + 6 : bounds.top }
				: { x: parseFloat(overlay.style.left) || bounds.left, y: parseFloat(overlay.style.top) || bounds.top });
		}
		onLayout(rect);
	};
	const schedule = (): void => {
		if (frame === null) frame = requestAnimationFrame(refresh);
	};
	const resize = new ResizeObserver(schedule);
	resize.observe(canvas);
	if (top) resize.observe(top);
	if (navigation) resize.observe(navigation);
	if (footer) resize.observe(footer);
	const mutations = new MutationObserver(schedule);
	for (const overlay of overlays) mutations.observe(overlay, { attributes: true, attributeFilter: ["hidden"], childList: true, subtree: true });
	if (navigation) mutations.observe(navigation, { childList: true, characterData: true, subtree: true });
	const events = new AbortController();
	window.addEventListener("resize", schedule, { signal: events.signal });
	window.visualViewport?.addEventListener("resize", schedule, { signal: events.signal });
	window.visualViewport?.addEventListener("scroll", schedule, { signal: events.signal });
	document.fonts.addEventListener("loadingdone", schedule, { signal: events.signal });
	schedule();
	return {
		refresh: schedule,
		dispose: (): void => {
			resize.disconnect();
			mutations.disconnect();
			events.abort();
			if (frame !== null) cancelAnimationFrame(frame);
		},
	};
}
