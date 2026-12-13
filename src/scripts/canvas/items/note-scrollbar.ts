const NOTE_SCROLLBAR_MIN_THUMB_HEIGHT_PX = 18;

interface NoteScrollbarMetrics {
	scrollRange: number;
	maxThumbTravelPx: number;
	thumbHeightPx: number;
}

interface NoteScrollbarDragState {
	pointerId: number;
	pointerStartY: number;
	thumbStartOffsetPx: number;
	frozenMetrics: NoteScrollbarMetrics;
}

export interface NoteVerticalScrollbarControls {
	refresh: () => void;
	dispose: () => void;
}

export function attachNoteVerticalScrollbar(
	note: HTMLElement,
	editor: HTMLElement,
): NoteVerticalScrollbarControls {
	const scrollbar = document.createElement("div");
	scrollbar.className = "canvas-vertical-scrollbar note-vertical-scrollbar";
	scrollbar.setAttribute("aria-hidden", "true");
	const thumb = document.createElement("div");
	thumb.className = "canvas-vertical-scrollbar-thumb";
	scrollbar.appendChild(thumb);
	note.appendChild(scrollbar);

	let metrics: NoteScrollbarMetrics | null = null;
	let dragState: NoteScrollbarDragState | null = null;
	let refreshFrame: number | null = null;

	const clamp = (value: number, minimum: number, maximum: number): number =>
		Math.min(Math.max(value, minimum), maximum);

	const getThumbOffsetForScrollTop = (
		currentMetrics: NoteScrollbarMetrics,
		scrollTop: number,
	): number => {
		if (currentMetrics.scrollRange <= 0 || currentMetrics.maxThumbTravelPx <= 0) {
			return 0;
		}

		const clampedScrollTop = clamp(scrollTop, 0, currentMetrics.scrollRange);
		return (
			(clampedScrollTop / currentMetrics.scrollRange) * currentMetrics.maxThumbTravelPx
		);
	};

	const setScrollFromThumbOffset = (
		thumbOffsetPx: number,
		metricsOverride?: NoteScrollbarMetrics,
	): void => {
		const activeMetrics = metricsOverride ?? metrics;
		if (!activeMetrics || activeMetrics.scrollRange <= 0) {
			return;
		}

		const clampedOffset = clamp(thumbOffsetPx, 0, activeMetrics.maxThumbTravelPx);
		const progress =
			activeMetrics.maxThumbTravelPx <= 0
				? 0
				: clampedOffset / activeMetrics.maxThumbTravelPx;
		editor.scrollTop = progress * activeMetrics.scrollRange;
	};

	const setVisible = (visible: boolean): void => {
		scrollbar.classList.toggle("is-visible", visible);
	};

	const render = (metricsOverride?: NoteScrollbarMetrics): void => {
		const activeMetrics = metricsOverride ?? metrics;
		if (!activeMetrics) {
			setVisible(false);
			thumb.style.height = "0px";
			thumb.style.transform = "translateY(0px)";
			return;
		}

		setVisible(true);
		thumb.style.height = `${activeMetrics.thumbHeightPx}px`;
		thumb.style.transform = `translateY(${getThumbOffsetForScrollTop(activeMetrics, editor.scrollTop)}px)`;
	};

	const computeMetrics = (): NoteScrollbarMetrics | null => {
		if (!note.classList.contains("is-height-locked")) {
			return null;
		}

		const scrollRange = editor.scrollHeight - editor.clientHeight;
		const trackHeight = scrollbar.clientHeight;
		if (scrollRange <= 0 || trackHeight <= 0) {
			return null;
		}

		const thumbHeightPx = clamp(
			(editor.clientHeight / editor.scrollHeight) * trackHeight,
			NOTE_SCROLLBAR_MIN_THUMB_HEIGHT_PX,
			trackHeight,
		);
		const maxThumbTravelPx = Math.max(0, trackHeight - thumbHeightPx);
		return {
			scrollRange,
			maxThumbTravelPx,
			thumbHeightPx,
		};
	};

	const refresh = (): void => {
		if (dragState) {
			return;
		}
		metrics = computeMetrics();
		render();
	};

	const scheduleRefresh = (): void => {
		if (refreshFrame != null) {
			return;
		}

		refreshFrame = window.requestAnimationFrame(() => {
			refreshFrame = null;
			refresh();
		});
	};

	const blockPointer = (event: Event): void => {
		event.preventDefault();
		event.stopPropagation();
	};

	const endDrag = (pointerId?: number): void => {
		if (!dragState) {
			return;
		}
		if (typeof pointerId === "number" && pointerId !== dragState.pointerId) {
			return;
		}

		dragState = null;
		thumb.classList.remove("is-dragging");
		metrics = computeMetrics();
		render();
	};

	const beginDrag = (
		pointerEvent: PointerEvent,
		thumbStartOffsetPx: number,
		metricsSnapshot: NoteScrollbarMetrics,
	): void => {
		dragState = {
			pointerId: pointerEvent.pointerId,
			pointerStartY: pointerEvent.clientY,
			thumbStartOffsetPx,
			frozenMetrics: { ...metricsSnapshot },
		};
		thumb.classList.add("is-dragging");
		scrollbar.setPointerCapture(pointerEvent.pointerId);
	};

	thumb.addEventListener("pointerdown", (event) => {
		blockPointer(event);
		if (!metrics) {
			metrics = computeMetrics();
		}
		if (!metrics) {
			return;
		}

		beginDrag(event, getThumbOffsetForScrollTop(metrics, editor.scrollTop), metrics);
	});

	scrollbar.addEventListener("pointerdown", (event) => {
		blockPointer(event);
		if (event.target === thumb) {
			return;
		}

		if (!metrics) {
			metrics = computeMetrics();
		}
		if (!metrics) {
			return;
		}

		const scrollbarBounds = scrollbar.getBoundingClientRect();
		const targetThumbOffset =
			event.clientY - scrollbarBounds.top - metrics.thumbHeightPx * 0.5;
		setScrollFromThumbOffset(targetThumbOffset, metrics);
		beginDrag(
			event,
			getThumbOffsetForScrollTop(metrics, editor.scrollTop),
			metrics,
		);
		render(metrics);
	});

	scrollbar.addEventListener("pointermove", (event) => {
		if (!dragState || event.pointerId !== dragState.pointerId) {
			return;
		}

		blockPointer(event);
		const dragDeltaY = event.clientY - dragState.pointerStartY;
		setScrollFromThumbOffset(
			dragState.thumbStartOffsetPx + dragDeltaY,
			dragState.frozenMetrics,
		);
		render(dragState.frozenMetrics);
	});

	scrollbar.addEventListener("pointerup", (event) => {
		blockPointer(event);
		endDrag(event.pointerId);
	});

	scrollbar.addEventListener("pointercancel", (event) => {
		blockPointer(event);
		endDrag(event.pointerId);
	});

	scrollbar.addEventListener("lostpointercapture", (event) => {
		endDrag((event as PointerEvent).pointerId);
	});

	scrollbar.addEventListener(
		"wheel",
		(event) => {
			blockPointer(event);
			editor.scrollTop += event.deltaY;
		},
		{ passive: false },
	);

	scrollbar.addEventListener("click", blockPointer);
	scrollbar.addEventListener("dblclick", blockPointer);

	editor.addEventListener("scroll", () => {
		render(dragState?.frozenMetrics);
	});

	const refreshObserver = new MutationObserver(() => {
		scheduleRefresh();
	});
	refreshObserver.observe(note, {
		attributes: true,
		attributeFilter: ["class", "style"],
	});
	refreshObserver.observe(editor, {
		childList: true,
		subtree: true,
		characterData: true,
	});

	const resizeObserver = new ResizeObserver(() => {
		scheduleRefresh();
	});
	resizeObserver.observe(note);
	resizeObserver.observe(editor);

	scheduleRefresh();

	return {
		refresh: scheduleRefresh,
		dispose: () => {
			refreshObserver.disconnect();
			resizeObserver.disconnect();
			if (refreshFrame !== null) cancelAnimationFrame(refreshFrame);
		},
	};
}
