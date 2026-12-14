import type { Frame, Page } from "@playwright/test";

export async function simulateKeyboard(page: Page | Frame, height: number, offsetTop = 0) {
	await page.evaluate(({ height, offsetTop }) => {
		const viewport = window.visualViewport;
		if (!viewport) throw new Error("Visual viewport is unavailable.");
		Object.defineProperties(viewport, {
			height: { configurable: true, value: height },
			offsetTop: { configurable: true, value: offsetTop },
		});
		viewport.dispatchEvent(new Event("resize"));
	}, { height, offsetTop });
}
