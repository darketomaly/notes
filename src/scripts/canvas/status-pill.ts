export type CanvasStatusPillTone = "neutral" | "success" | "error";
export type CanvasStatusPillIcon = "none" | "check" | "cross";

interface CreateCanvasStatusPillControllerOptions {
	element: HTMLElement;
	defaultHideAfterMs: number;
}

interface ShowCanvasStatusPillOptions {
	message: string;
	tone?: CanvasStatusPillTone;
	icon?: CanvasStatusPillIcon;
	hideAfterMs?: number;
}

export interface CanvasStatusPillController {
	show: (options: ShowCanvasStatusPillOptions) => void;
	clear: () => void;
	dispose: () => void;
}

export function createCanvasStatusPillController({
	element,
	defaultHideAfterMs,
}: CreateCanvasStatusPillControllerOptions): CanvasStatusPillController {
	let hideHandle: ReturnType<typeof setTimeout> | null = null;

	const clearHideTimer = (): void => {
		if (hideHandle === null) {
			return;
		}
		clearTimeout(hideHandle);
		hideHandle = null;
	};

	const clear = (): void => {
		clearHideTimer();
		element.classList.remove("is-visible");
	};

	const show = ({
		message,
		tone = "neutral",
		icon = "none",
		hideAfterMs = defaultHideAfterMs,
	}: ShowCanvasStatusPillOptions): void => {
		element.textContent = message;
		element.dataset.tone = tone;
		element.dataset.icon = icon;
		element.classList.remove("is-visible");
		void element.offsetWidth;
		element.classList.add("is-visible");

		clearHideTimer();
		if (hideAfterMs <= 0) {
			return;
		}
		hideHandle = setTimeout(() => {
			element.classList.remove("is-visible");
			hideHandle = null;
		}, hideAfterMs);
	};

	return {
		show,
		clear,
		dispose: () => {
			clear();
		},
	};
}
