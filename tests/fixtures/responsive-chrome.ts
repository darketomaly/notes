import { expect, type Frame, type Locator, type Page } from "@playwright/test";
import { createCanvasDocumentSnapshot } from "../../src/scripts/canvas/document";
import type { Board } from "../../src/scripts/canvas/model";
import { OWN_HOME_ID } from "./notes-environment";

export function createResponsiveDocument() {
	const root: Board = { id: OWN_HOME_ID, title: "Home", items: [], connections: [] };
	const path = [root.id];
	let board = root;
	for (let depth = 1; depth <= 6; depth++) {
		const child: Board = { id: `responsive-${depth}`, title: `Long ancestor ${depth} with a descriptive board title`, items: [], connections: [] };
		board.items.push({ id: `group-${depth}`, type: "group", x: 100, y: 150, title: child.title, board: child });
		board = child;
		path.push(board.id);
	}
	board.items.push({ id: "responsive-note", type: "note", x: 80, y: 180, width: 170, height: 100, htmlContent: "Responsive text", typingBold: false });
	return createCanvasDocumentSnapshot({
		rootBoard: root, boardPathIds: path, selectedItemIds: ["responsive-note"],
		camera: { x: 10, y: -20, zoom: 1 },
		metadata: { ownerId: "7", workspaceId: "default", updatedAt: "2026-01-01T00:00:00.000Z" },
	});
}

export async function assertInside(app: Page | Frame, locator: Locator, touchTarget = false) {
	await expect.poll(async () => {
		const canvas = await app.locator("#canvas").boundingBox();
		const box = await locator.boundingBox();
		return Boolean(canvas && box && box.x >= canvas.x - 1 && box.y >= canvas.y - 1 &&
			box.x + box.width <= canvas.x + canvas.width + 1 && box.y + box.height <= canvas.y + canvas.height + 1 &&
			(!touchTarget || box.width >= 44 && box.height >= 44));
	}).toBe(true);
	const canvas = await app.locator("#canvas").boundingBox();
	const box = await locator.boundingBox();
	if (!canvas || !box) throw new Error("Missing visible chrome bounds.");
	expect(box.x).toBeGreaterThanOrEqual(canvas.x - 1);
	expect(box.y).toBeGreaterThanOrEqual(canvas.y - 1);
	expect(box.x + box.width).toBeLessThanOrEqual(canvas.x + canvas.width + 1);
	expect(box.y + box.height).toBeLessThanOrEqual(canvas.y + canvas.height + 1);
	if (touchTarget) {
		expect(box.width).toBeGreaterThanOrEqual(44);
		expect(box.height).toBeGreaterThanOrEqual(44);
	}
}

export async function assertChromeLayout(app: Page | Frame) {
	await expect(app.locator("#canvas-no-access-state")).toBeHidden();
	for (const selector of ["#canvas-home-action", "#share-invite-button", "#theme-picker-button", "#zoom-indicator"]) {
		await assertInside(app, app.locator(selector), true);
	}
	for (const button of await app.locator(".canvas-action-toolbar button:visible").all()) await assertInside(app, button, true);
	const navigation = await app.locator(".toolbar").boundingBox();
	const sharing = await app.locator("#share-toolbar").boundingBox();
	if (!navigation || !sharing) throw new Error("Missing navigation or sharing.");
	expect(navigation.x + navigation.width <= sharing.x + 1 || navigation.y + navigation.height <= sharing.y + 1).toBe(true);
	const top = await app.locator(".canvas-top-chrome").boundingBox();
	const footer = await app.locator(".canvas-chrome-footer").boundingBox();
	const vertical = await app.locator("#canvas-vertical-scrollbar").boundingBox();
	const horizontal = await app.locator("#canvas-horizontal-scrollbar").boundingBox();
	if (!top || !footer || !vertical || !horizontal) throw new Error("Missing chrome or scrollbar bounds.");
	expect(top.x + top.width).toBeLessThanOrEqual(vertical.x);
	expect(footer.x + footer.width).toBeLessThanOrEqual(vertical.x);
	expect(footer.y + footer.height).toBeLessThanOrEqual(horizontal.y);
	const buttons = await app.locator(".canvas-chrome-footer button:visible").evaluateAll(elements => elements.map(element => {
		const rect = element.getBoundingClientRect();
		return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
	}));
	for (let first = 0; first < buttons.length; first++) {
		for (const second of buttons.slice(first + 1)) {
			const one = buttons[first];
			expect(one.right <= second.left + 1 || second.right <= one.left + 1 || one.bottom <= second.top + 1 || second.bottom <= one.top + 1).toBe(true);
		}
	}
	expect(await app.evaluate(() => ({
		width: document.documentElement.scrollWidth <= innerWidth,
		height: document.documentElement.scrollHeight <= innerHeight,
	}))).toEqual({ width: true, height: true });
}

export async function readCanvasView(app: Page | Frame) {
	return app.evaluate(() => {
		const layer = document.getElementById("canvas-items-layer");
		if (!layer) throw new Error("Missing items layer.");
		return {
			transform: getComputedStyle(layer).transform,
			selected: Array.from(layer.querySelectorAll<HTMLElement>(".is-selected"), element => element.dataset.itemId),
			origin: performance.timeOrigin, url: location.href,
		};
	});
}

export async function assertBalancedNavigation(app: Page | Frame) {
	await app.evaluate(() => document.fonts.ready.then(() => undefined));
	const navigation = app.locator(".toolbar");
	await navigation.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
	const screenshot = await navigation.screenshot({ scale: "css", animations: "disabled" });
	const gutters = await app.evaluate(async base64 => {
		const image = new Image();
		image.src = `data:image/png;base64,${base64}`;
		await image.decode();
		const canvas = document.createElement("canvas");
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Screenshot pixel inspection is unavailable.");
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		const navigation = document.querySelector(".toolbar")?.getBoundingClientRect();
		const icon = document.querySelector(".canvas-home-button svg")?.getBoundingClientRect();
		if (!navigation || !icon) throw new Error("Missing navigation icon bounds.");
		const center = icon.top - navigation.top + icon.height / 2;
		let first = image.width;
		let last = -1;
		for (let y = Math.max(1, Math.floor(center - 10)); y < Math.min(image.height - 1, Math.ceil(center + 10)); y++) {
			for (let x = 1; x < image.width - 1; x++) {
				const offset = (y * image.width + x) * 4;
				if (Math.min(pixels[offset], pixels[offset + 1], pixels[offset + 2]) <= 50) continue;
				first = Math.min(first, x);
				last = Math.max(last, x);
			}
		}
		if (last < first) throw new Error("Missing painted icon/text pixels.");
		// Screenshots round fractional layout bounds; compare the painted borders instead.
		const row = Math.max(1, Math.min(image.height - 2, Math.floor(center)));
		const brightness = (x: number): number => {
			const offset = (row * image.width + x) * 4;
			return pixels[offset] + pixels[offset + 1] + pixels[offset + 2];
		};
		let leftBorder = 0;
		let rightBorder = image.width - 1;
		for (let x = 0; x < 4; x++) {
			if (brightness(x) > brightness(leftBorder)) leftBorder = x;
			const right = image.width - 1 - x;
			if (brightness(right) > brightness(rightBorder)) rightBorder = right;
		}
		return {
			left: first - leftBorder, right: rightBorder - last,
			title: document.querySelector(".breadcrumbs-current")?.textContent,
			imageWidth: image.width, layoutWidth: navigation.width,
		};
	}, screenshot.toString("base64"));
	expect(Math.abs(gutters.left - gutters.right), JSON.stringify(gutters)).toBeLessThanOrEqual(1);
}
