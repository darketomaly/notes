import { type Locator, type Page } from "@playwright/test";
import { expect, test } from "./fixtures/native-scale";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { readCanvasCursorAssets, selectCanvasTheme } from "./fixtures/canvas-theme";
import { createOwnDocument, HOST_ORIGIN, NOTES_ORIGIN, OWN_HOME_ID } from "./fixtures/notes-environment";
import { contact, touchSession } from "./fixtures/touch-input";

const CURSOR_IMAGE_SIZE = 24;
const HAND_WRIST_TOP = 20;

function cursor(name: string, fallback: string, theme = "blue"): RegExp {
	return new RegExp(`/cursors/${theme === "blue" ? "" : `${theme}/`}${name}\\.png.* ${fallback}$`);
}

function cursorDocument(zoom = 1) {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.camera = { x: 0, y: 0, zoom };
	document.rootBoard.items = [
		{
			id: "cursor-note", type: "note", x: 80, y: 120, width: 240, height: 120,
			htmlContent: Array.from({ length: 30 }, (_, index) => `<div>Native text row ${index + 1}</div>`).join(""),
			typingBold: false,
		},
		{
			id: "cursor-image", type: "image", x: 450, y: 40, width: 160, height: 140,
			src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="140"><rect width="160" height="140" fill="teal"/></svg>')}`,
		},
		{
			id: "offscreen-note", type: "note", x: 1700, y: 1600,
			htmlContent: "Offscreen", typingBold: false,
		},
	];
	return document;
}

async function bounds(element: Locator) {
	const result = await element.boundingBox();
	if (!result) throw new Error("Missing cursor target bounds.");
	return result;
}

async function pressAtCenter(page: Page, element: Locator) {
	await element.hover();
	const box = await bounds(element);
	const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
	await page.mouse.move(point.x, point.y);
	await page.mouse.down();
	return point;
}

async function readHandCursor(element: Locator, wristTop = HAND_WRIST_TOP) {
	return element.evaluate(async (trigger, wristTop) => {
		const match = /url\(["']?([^"')]+)["']?\)\s+(\d+)\s+(\d+)/.exec(getComputedStyle(trigger).cursor);
		if (!match) throw new Error("Missing native hand cursor URL/hotspot.");
		const image = new Image();
		image.src = match[1];
		await image.decode();
		const surface = document.createElement("canvas");
		surface.width = image.naturalWidth;
		surface.height = image.naturalHeight;
		const context = surface.getContext("2d");
		if (!context) throw new Error("Missing hand cursor image context.");
		context.drawImage(image, 0, 0);
		return {
			wrist: {
				left: -Number(match[2]), top: wristTop - Number(match[3]),
				pixels: Array.from(context.getImageData(0, wristTop, surface.width, surface.height - wristTop).data),
			},
			pose: Array.from(context.getImageData(0, 0, surface.width, wristTop).data),
		};
	}, wristTop);
}

test("transparent cursor assets, clickable holds and cancellation stay native and view-only", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, cursorDocument());
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	const zoom = page.locator("#zoom-indicator");
	await expect(canvas).toHaveCSS("cursor", cursor("normal", "default"));

	const assets = await readCanvasCursorAssets(canvas);
	for (const asset of assets) {
		expect(asset).toMatchObject({ width: CURSOR_IMAGE_SIZE, height: CURSOR_IMAGE_SIZE, cornerAlpha: 0 });
		expect(asset.hotspotX).toBeGreaterThanOrEqual(0);
		expect(asset.hotspotX).toBeLessThan(asset.width);
		expect(asset.hotspotY).toBeGreaterThanOrEqual(0);
		expect(asset.hotspotY).toBeLessThan(asset.height);
		if (!asset.name.endsWith("-held")) expect(asset.hotspotAlpha).toBeGreaterThan(0);
	}

	await zoom.hover();
	await expect(zoom).toHaveCSS("cursor", cursor("click", "pointer"));
	await page.mouse.down();
	await expect(canvas).toHaveAttribute("data-cursor-held", "click");
	await page.mouse.move(20, 100);
	await expect(canvas).toHaveCSS("cursor", cursor("click-held", "pointer"));
	await expect(page.locator('[data-item-id="cursor-note"]')).toHaveCSS("cursor", cursor("click-held", "pointer"));
	await page.mouse.up();
	await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
	await expect(canvas).toHaveCSS("cursor", cursor("normal", "default"));

	for (const interruption of ["pointercancel", "lostpointercapture", "blur"] as const) {
		await zoom.hover();
		await page.mouse.down();
		await expect(canvas).toHaveAttribute("data-cursor-held", "click");
		await canvas.evaluate((element, type) => {
			if (type === "blur") window.dispatchEvent(new Event("blur"));
			else element.dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true }));
		}, interruption);
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await page.mouse.move(20, 100);
		await page.mouse.up();
	}
	await zoom.press("Enter");
	await expect(page.locator("#zoom-menu")).toBeVisible();
	await expect(page.locator("#zoom-reset-action")).toHaveCSS("cursor", cursor("click", "pointer"));
	await page.locator("#zoom-reset-action").press("Enter");
	await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
	await expect(page.locator('[data-canvas-action="undo"]')).toHaveCSS("cursor", cursor("normal", "default"));
	expect(environment.attempts).toHaveLength(0);
});

for (const { selector, held, asset, theme, wristTop } of [
	{ selector: "#zoom-indicator", held: "click", asset: "click-held", theme: "blue", wristTop: HAND_WRIST_TOP },
	{ selector: "#canvas-vertical-scrollbar-thumb", held: "scrollbar", asset: "scrollbar-held", theme: "blue", wristTop: HAND_WRIST_TOP },
	{ selector: "#zoom-indicator", held: "click", asset: "click-held", theme: "pink", wristTop: 18 },
	{ selector: "#canvas-vertical-scrollbar-thumb", held: "scrollbar", asset: "scrollbar-held", theme: "pink", wristTop: 18 },
	{ selector: "#zoom-indicator", held: "click", asset: "click-held", theme: "red", wristTop: 21 },
	{ selector: "#canvas-vertical-scrollbar-thumb", held: "scrollbar", asset: "scrollbar-held", theme: "red", wristTop: 22 },
]) {
	test(`${theme} ${held} hand image is loaded before the first primary press`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, cursorDocument());
		const path = `/cursors/${theme === "blue" ? "" : `${theme}/`}${asset}.png`;
		let requests = 0;
		let releaseImage = () => {};
		const imageGate = new Promise<void>(resolve => { releaseImage = resolve; });
		await context.route(`**${path}`, async route => {
			requests++;
			await imageGate;
			await route.fallback();
		});
		try {
			await page.goto(NOTES_ORIGIN, { waitUntil: "domcontentloaded" });
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			if (theme !== "blue") await selectCanvasTheme(page.locator("#canvas"), theme);
			await expect(page.locator("#canvas")).toHaveAttribute("data-canvas-theme", theme);
			await expect.poll(() => requests).toBe(1);
			const loaded = page.waitForResponse(response => new URL(response.url()).pathname === path);
			releaseImage();
			const response = await loaded;
			expect(response.ok()).toBe(true);
			expect(await response.finished()).toBeNull();
			await expect.poll(() => page.evaluate(path => performance
				.getEntriesByName(new URL(path, location.href).href)
				.some(entry => entry instanceof PerformanceResourceTiming && entry.initiatorType === "link"),
			path)).toBe(true);

			const target = page.locator(selector);
			await target.hover();
			await page.mouse.down();
			await expect(page.locator("#canvas")).toHaveAttribute("data-cursor-held", held);
			await expect(target).toHaveCSS("cursor", cursor(asset, held === "click" ? "pointer" : "grabbing", theme));
			expect(requests).toBe(1);
			await page.mouse.up();
			await expect(page.locator("#canvas")).not.toHaveAttribute("data-cursor-held", /./);
			expect(environment.attempts).toHaveLength(0);
		} finally {
			releaseImage();
		}
	});

	test(`${theme} ${held} hand holds retain pixel-identical wrists without moving the pointer`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, cursorDocument());
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		if (theme !== "blue") await selectCanvasTheme(page.locator("#canvas"), theme);
		await expect(page.locator("#canvas")).toHaveAttribute("data-canvas-theme", theme);
		const target = page.locator(selector);
		await target.hover();
		const hover = await readHandCursor(target, wristTop);
		await page.mouse.down();
		await expect(page.locator("#canvas")).toHaveAttribute("data-cursor-held", held);
		const pressed = await readHandCursor(target, wristTop);
		expect(pressed.wrist).toEqual(hover.wrist);
		expect(pressed.pose).not.toEqual(hover.pose);
		await page.mouse.up();
		await expect(page.locator("#canvas")).not.toHaveAttribute("data-cursor-held", /./);
		expect(await readHandCursor(target, wristTop)).toEqual(hover);
		expect(environment.attempts).toHaveLength(0);
	});
}

test("canvas and note scrollbar tracks/thumbs retain the grip across target boundaries without saving", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, cursorDocument());
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	const note = page.locator('[data-item-id="cursor-note"]');
	const editor = note.locator(".note-editor");
	for (const thumb of [
		note.locator(".canvas-vertical-scrollbar-thumb"),
		page.locator("#canvas-vertical-scrollbar-thumb"),
		page.locator("#canvas-horizontal-scrollbar-thumb"),
	]) {
		await thumb.hover();
		await expect(thumb).toHaveCSS("cursor", cursor("scrollbar-hover", "grab"));
		const point = await pressAtCenter(page, thumb);
		await expect(canvas).toHaveAttribute("data-cursor-held", "scrollbar");
		await page.mouse.move(point.x - 30, point.y + 12, { steps: 3 });
		await expect(canvas).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing"));
		await expect(page.locator("#zoom-indicator")).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing"));
		await page.mouse.up();
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await expect(thumb).not.toHaveClass(/is-dragging/);
	}
	expect(await editor.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
	const track = page.locator("#canvas-horizontal-scrollbar");
	const trackBox = await bounds(track);
	await page.mouse.move(trackBox.x + trackBox.width - 2, trackBox.y + trackBox.height / 2);
	await expect(track).toHaveCSS("cursor", cursor("scrollbar-hover", "grab"));
	await page.mouse.down();
	await expect(canvas).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing"));
	await page.mouse.up();
	await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
	await page.mouse.move(20, 100);
	await page.mouse.down({ button: "middle" });
	await expect(canvas).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing"));
	await expect(page.locator("#zoom-indicator")).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing"));
	await page.mouse.up({ button: "middle" });
	await expect(canvas).toHaveCSS("cursor", cursor("normal", "default"));
	expect(environment.attempts).toHaveLength(0);
});

for (const axis of ["vertical", "horizontal"]) {
	test(`embedded ${axis} scrollbar isolates cursor updates and cancels on native capture loss`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, cursorDocument());
		await page.goto(`${HOST_ORIGIN}/tools/note`);
		if (process.env.NOTES_TEST_HOST_ORIGIN) {
			await expect(page.locator("[data-tool-embed]")).toHaveClass(/is-loaded/);
		}
		const app = page.frameLocator("iframe");
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		const session = await context.newCDPSession(page);
		try {
			await expect.poll(async () => {
				const { targetInfos } = await session.send("Target.getTargets");
				return targetInfos.some(target =>
					target.type === "iframe" && target.url.startsWith(`${NOTES_ORIGIN}/`));
			}).toBe(true);
		} finally {
			await session.detach();
		}
		const canvas = app.locator("#canvas");
		const track = app.locator(`#canvas-${axis}-scrollbar`);
		const thumb = app.locator(`#canvas-${axis}-scrollbar-thumb`);
		await track.evaluate(element => {
			element.addEventListener("pointerdown", event => {
				if (event instanceof PointerEvent) element.dataset.testPointerId = String(event.pointerId);
			});
		});
		const isCaptured = () => track.evaluate(element =>
			element.hasPointerCapture(Number(element.dataset.testPointerId)));

		await pressAtCenter(page, thumb);
		await expect(canvas).toHaveAttribute("data-cursor-held", "scrollbar");
		expect(await isCaptured()).toBe(true);
		await expect(thumb).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing"));
		await page.mouse.up();
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await expect(thumb).not.toHaveClass(/is-dragging/);
		await expect(thumb).toHaveCSS("cursor", cursor("scrollbar-hover", "grab"));
		expect(await isCaptured()).toBe(false);

		const editor = app.locator('[data-item-id="cursor-note"] .note-editor');
		await editor.dblclick();
		await expect(editor).toBeFocused();
		const start = await pressAtCenter(page, thumb);
		await expect(editor).toBeFocused();
		await track.evaluate(element => {
			element.addEventListener("pointermove", event => {
				element.dataset.testCaptureTarget = String(event.target === element);
			}, { once: true });
		});
		await page.mouse.move(start.x - 30, start.y + 12);
		await expect(track).toHaveAttribute("data-test-capture-target", "true");
		expect(await isCaptured()).toBe(true);
		await track.evaluate(element =>
			element.releasePointerCapture(Number(element.dataset.testPointerId)));
		const transform = await app.locator("#canvas-items-layer").getAttribute("style");
		await page.mouse.move(start.x - 40, start.y + 24);
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await expect(thumb).not.toHaveClass(/is-dragging/);
		expect(await app.locator("#canvas-items-layer").getAttribute("style")).toBe(transform);
		await expect(editor).toBeFocused();
		await page.mouse.up();

		await thumb.hover();
		const thumbBox = await bounds(thumb);
		const frameBox = await page.locator("iframe").evaluate(element => {
			const box = element.getBoundingClientRect();
			return { x: box.x + element.clientLeft, y: box.y + element.clientTop, top: box.y };
		});
		const capturedFrame = page.frames().find(frame => frame.url().startsWith(`${NOTES_ORIGIN}/`));
		if (!capturedFrame) throw new Error("Missing isolated Notes frame.");
		const heldPoint = {
			x: thumbBox.x + thumbBox.width / 2 - frameBox.x,
			y: thumbBox.y + thumbBox.height / 2 - frameBox.y,
		};
		const outsideY = frameBox.top - 4 - frameBox.y;
		// DevTools re-hit-tests root-page input instead of honoring cross-renderer capture.
		const input = await context.newCDPSession(capturedFrame);
		try {
			await input.send("Input.dispatchMouseEvent", {
				type: "mousePressed", ...heldPoint, button: "left", buttons: 1, clickCount: 1,
			});
			expect(await isCaptured()).toBe(true);
			for (let step = 1; step <= 5; step++) {
				await input.send("Input.dispatchMouseEvent", {
					type: "mouseMoved", x: heldPoint.x,
					y: heldPoint.y + (outsideY - heldPoint.y) * step / 5,
					button: "left", buttons: 1,
				});
			}
			await input.send("Input.dispatchMouseEvent", {
				type: "mouseReleased", x: heldPoint.x, y: outsideY,
				button: "left", buttons: 0, clickCount: 1,
			});
		} finally {
			await input.detach();
		}
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await expect(thumb).not.toHaveClass(/is-dragging/);
		expect(await isCaptured()).toBe(false);
		await thumb.hover();
		await expect(thumb).toHaveCSS("cursor", cursor("scrollbar-hover", "grab"));
		expect(environment.attempts).toHaveLength(0);
	});
}

for (const { deviceScaleFactor, embedded, theme = "blue", cursorSize = CURSOR_IMAGE_SIZE } of [
	{ deviceScaleFactor: 1, embedded: false },
	{ deviceScaleFactor: 1.25, embedded: false },
	{ deviceScaleFactor: 2, embedded: false },
	{ deviceScaleFactor: 2, embedded: true },
	{ deviceScaleFactor: 1, embedded: false, theme: "red", cursorSize: 37 },
	{ deviceScaleFactor: 2, embedded: true, theme: "red", cursorSize: 37 },
]) {
	test.describe(`${theme} scrollbar cursor boundaries at DPR ${deviceScaleFactor}, embedded ${embedded}`, () => {
		test.use({ deviceScaleFactor });

		test("the entire scaled hover/held cursor fits at every canvas scrollbar endpoint", async ({ page, context }) => {
			const environment = await mockBaselineEnvironment(context, cursorDocument());
			await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
			if (embedded && process.env.NOTES_TEST_HOST_ORIGIN) {
				await expect(page.locator("[data-tool-embed]")).toHaveClass(/is-loaded/);
			}
			const app = embedded ? page.frameLocator("iframe") : page;
			await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
			const canvas = app.locator("#canvas");
			if (theme === "red") {
				await canvas.click({ position: { x: 20, y: 100 } });
				await selectCanvasTheme(canvas, theme);
				await expect(canvas).toHaveAttribute("data-canvas-theme", "red");
			}
			for (const viewport of [{ width: 1280, height: 720 }, { width: 900, height: 600 }]) {
				await page.setViewportSize(viewport);
				await expect(canvas).toHaveCSS("--canvas-cursor-edge-inset",
					`${Math.ceil(24 * Math.max(1, deviceScaleFactor))}px`);
				await expect.poll(() => canvas.evaluate((element, cursorSize) => {
					const scale = Math.max(1, window.devicePixelRatio);
					const style = getComputedStyle(element);
					const hotspots = ["--canvas-cursor-scrollbar", "--canvas-cursor-scrollbar-held"].map(name => {
						const match = /\)\s+(\d+)\s+(\d+),/.exec(style.getPropertyValue(name));
						if (!match) throw new Error("Missing scrollbar cursor hotspot.");
						return [Number(match[1]), Number(match[2])];
					});
					const cursorBounds: { left: number; top: number; right: number; bottom: number }[] = [];
					for (const selector of ["#canvas-vertical-scrollbar", "#canvas-horizontal-scrollbar"]) {
						const track = element.querySelector(selector);
						if (!(track instanceof HTMLElement)) throw new Error("Missing canvas scrollbar.");
						const box = track.getBoundingClientRect();
						const points = selector.includes("vertical")
							? [{ x: box.left, y: box.top }, { x: box.right, y: box.bottom }]
							: [{ x: box.left, y: box.bottom }, { x: box.right, y: box.top }];
						for (const point of points) {
							for (const [hotspotX, hotspotY] of hotspots) {
								cursorBounds.push({
									left: point.x - hotspotX * scale,
									top: point.y - hotspotY * scale,
									right: point.x + (cursorSize - hotspotX) * scale,
									bottom: point.y + (cursorSize - hotspotY) * scale,
								});
							}
						}
					}
					return cursorBounds.every(box => box.left >= 0 && box.top >= 0 &&
						box.right <= window.innerWidth && box.bottom <= window.innerHeight);
				}, cursorSize)).toBe(true);
				for (const selector of ["#canvas-vertical-scrollbar", "#canvas-horizontal-scrollbar"]) {
					const track = app.locator(selector);
					await expect(track).toHaveClass(/is-visible/);
					const box = await bounds(track);
					await track.hover({ position: { x: box.width / 2, y: box.height / 2 } });
					await expect.poll(() => track.evaluate(element => element.matches(":hover"))).toBe(true);
					await expect(track).toHaveCSS("cursor", cursor("scrollbar-hover", "grab", theme));
					await page.mouse.down();
					await expect(canvas).toHaveCSS("cursor", cursor("scrollbar-held", "grabbing", theme));
					await page.mouse.up();
					await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
				}
			}
			expect(environment.attempts).toHaveLength(0);
		});
	});
}

for (const type of ["note", "image"] as const) {
	for (const zoom of [0.5, 2]) {
		test(`${type} resize and drag cursors retain screen-space artwork at ${zoom * 100}% zoom`, async ({ page, context }) => {
			const initialDocument = cursorDocument(zoom);
			initialDocument.rootBoard.items = initialDocument.rootBoard.items.filter(item =>
				item.id === `cursor-${type}` || item.id === "offscreen-note");
			const environment = await mockBaselineEnvironment(context, initialDocument);
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			const canvas = page.locator("#canvas");
			const item = page.locator(`[data-item-id="cursor-${type}"]`);
			await item.hover();
			await expect(item).toHaveCSS("cursor", cursor("move", "move"));
			const original = await bounds(item);
			const handle = item.locator(".item-resize-handle");
			await handle.hover();
			await expect(handle).toHaveCSS("cursor", cursor("resize", "nwse-resize"));
			const resizePoint = await pressAtCenter(page, handle);
			await page.mouse.move(resizePoint.x + 20, resizePoint.y + 15, { steps: 3 });
			await expect(canvas).toHaveCSS("cursor", cursor("resize", "nwse-resize"));
			await page.mouse.up();
			await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
			const resized = await bounds(item);
			expect(resized.x).toBeCloseTo(original.x, 1);
			expect(resized.y).toBeCloseTo(original.y, 1);
			expect(resized.width).toBeCloseTo(original.width + 20, 1);
			expect(resized.height).toBeCloseTo(original.height + 15, 1);
			await expect.poll(() => environment.attempts.filter(attempt => attempt.outcome === "committed").length).toBe(1);

			const dragPoint = await pressAtCenter(page, item);
			await page.mouse.move(dragPoint.x + 35, dragPoint.y + 25, { steps: 3 });
			await expect(canvas).toHaveCSS("cursor", cursor("move", "move"));
			await expect(page.locator("#zoom-indicator")).toHaveCSS("cursor", cursor("move", "move"));
			await page.mouse.up();
			await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
			const moved = await bounds(item);
			expect(moved.x).toBeCloseTo(resized.x + 35, 1);
			expect(moved.y).toBeCloseTo(resized.y + 25, 1);
			await expect.poll(() => environment.attempts.filter(attempt => attempt.outcome === "committed").length).toBe(2);
			expect(await page.evaluate(() => document.documentElement.style.cursor)).toBe("");
		});
	}
}

test.describe("native cursor exclusions", () => {
	test.use({ hasTouch: true, viewport: { width: 390, height: 720 } });

	test("text editing, native search, Select and touch presses do not acquire mouse holds", async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, cursorDocument());
		await context.route("**/v1/notes/boards**", route => route.fulfill({
			json: { contractVersion: "notes-accessible-boards.v1", boards: [], nextCursor: null },
		}));
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		const canvas = page.locator("#canvas");
		const editor = page.locator('[data-item-id="cursor-note"] .note-editor');
		await editor.dblclick();
		await expect(editor).toBeFocused();
		await expect(editor).toHaveCSS("cursor", "text");
		await pressAtCenter(page, editor);
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await page.mouse.up();
		await page.locator("#editing-done-action").click();

		const zoom = await bounds(page.locator("#zoom-indicator"));
		const session = await touchSession(context, page);
		await contact(session, "touchStart", [{ x: zoom.x + zoom.width / 2, y: zoom.y + zoom.height / 2, id: 1 }]);
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await contact(session, "touchEnd");
		await expect(page.locator("#zoom-menu")).toBeVisible();
		await page.locator("#zoom-reset-action").click();
		await page.locator("#board-picker-button").click();
		await expect(page.locator("#board-picker-search")).toHaveCSS("cursor", "text");
		await page.locator("#board-picker-search").press("Escape");

		await page.locator('[data-canvas-action="select"]').click();
		await expect(page.locator('[data-item-id="cursor-note"]')).toHaveCSS("cursor", "crosshair");
		await expect(page.locator("[data-selection-status] button")).toHaveCSS("cursor", cursor("click", "pointer"));
		await pressAtCenter(page, editor);
		await expect(canvas).not.toHaveAttribute("data-cursor-held", /./);
		await page.mouse.up();
		expect(environment.attempts).toHaveLength(0);
	});
});
