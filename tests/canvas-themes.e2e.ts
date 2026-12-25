import { expect, test, type Locator, type Page } from "@playwright/test";
import { createCanvasThemeControls } from "../src/scripts/canvas/theme-controls";
import { DEFAULT_CANVAS_THEME, defineCanvasTheme } from "../src/scripts/canvas/themes";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createTestCanvasTheme, readCanvasCursorAssets, selectCanvasTheme } from "./fixtures/canvas-theme";
import { installBaselineProbe } from "./fixtures/baseline-probe";
import {
	createOwnDocument, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_BOARD_ID, SHARED_QUERY,
} from "./fixtures/notes-environment";

function themeDocument() {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.selectedItemIds = ["theme-note"];
	document.rootBoard.items = [
		{
			id: "theme-note", type: "note", x: 100, y: 150, width: 280,
			htmlContent: '<ul><li data-note-list-style="checklist" data-note-checked="true"><font color="#60a5fa">Blue text</font></li></ul>',
			typingBold: false,
		},
		{ id: "theme-target", type: "note", x: 520, y: 150, htmlContent: "Target", typingBold: false },
		{ id: "offscreen", type: "note", x: 1700, y: 1600, htmlContent: "Offscreen", typingBold: false },
	];
	document.rootBoard.connections = [{ id: "theme-edge", fromItemId: "theme-note", toItemId: "theme-target" }];
	return document;
}

async function neutralPresentation(canvas: Locator) {
	return canvas.evaluate(element => {
		const read = (selector: string) => {
			const target = document.querySelector(selector);
			if (!target) throw new Error(`Missing theme fixture ${selector}.`);
			const style = getComputedStyle(target);
			return { background: style.background, color: style.color };
		};
		return {
			body: read("body"), canvas: read("#canvas"), note: read('[data-item-id="theme-note"]'),
			toolbar: read(".toolbar"), popover: read("#share-invite-popover"), tooltip: read("#canvas-tooltip"),
			palette: read('[data-text-color="#60a5fa"] > span'),
			text: read('[data-item-id="theme-note"] font'),
			transform: element.querySelector("#canvas-items-layer")?.getAttribute("style"),
		};
	});
}

async function createCursorPng(page: Page, size: number) {
	const png = await page.evaluate(size => {
		const image = document.createElement("canvas");
		image.width = image.height = size;
		const context = image.getContext("2d");
		if (!context) throw new Error("Missing test cursor image context.");
		context.fillStyle = "#a83671";
		context.fillRect(2, 2, size - 4, size - 4);
		return image.toDataURL("image/png").split(",")[1];
	}, size);
	return Buffer.from(png, "base64");
}

test("Frost, Barbie and Demon choices change artwork and highlights without changing neutral surfaces or content", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, themeDocument());
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
	await expect(canvas).not.toHaveAttribute("aria-keyshortcuts");
	await page.locator("#theme-picker-button").click();
	await expect(page.getByRole("menuitemradio")).toHaveText(["Frost", "Barbie", "Demon"]);
	await expect(page.getByRole("menuitemradio", { name: "Frost" })).toHaveAttribute("aria-checked", "true");
	await page.locator("#theme-picker-button").click();
	const note = page.locator('[data-item-id="theme-note"]');
	const original = await note.evaluateHandle(element => element);
	const before = await neutralPresentation(canvas);
	const cursors = await readCanvasCursorAssets(canvas);
	const preloads = await page.locator("link[data-canvas-cursor-preload]").evaluateAll(links =>
		links.map(link => link.getAttribute("href")));
	for (const { id, glow, checked, colorPixels, size, normalHotspot } of [
		{ id: "pink", glow: "168, 54, 113", checked: "161, 59, 117", colorPixels: "pinkPixels", size: 24, normalHotspot: "5 2" },
		{ id: "red", glow: "168, 54, 54", checked: "161, 59, 59", colorPixels: "redPixels", size: 31, normalHotspot: "7 2" },
	] as const) {
		await selectCanvasTheme(canvas, id);
		await expect(canvas).toHaveAttribute("data-canvas-theme", id);
		await page.keyboard.press("Space");
		await expect(canvas).toHaveAttribute("data-canvas-theme", id);
		await expect(note).toHaveCSS("border-color", `rgba(${glow}, 0.78)`);
		await expect(page.locator(".connection-line")).toHaveCSS("stroke", `rgba(${glow}, 0.72)`);
		await expect(page.locator(".connection-arrowhead")).toHaveCSS("fill", `rgba(${glow}, 0.72)`);
		await expect(note.locator(".note-checklist-checkbox")).toHaveCSS("background-color", `rgb(${checked})`);
		expect(await page.locator("#canvas-vertical-scrollbar-thumb").evaluate(element =>
			getComputedStyle(element).backgroundImage)).toContain(glow);
		expect(await neutralPresentation(canvas)).toEqual(before);
		expect(await note.evaluate((element, previous) => element === previous, original)).toBe(true);
		for (const asset of await readCanvasCursorAssets(canvas)) {
			const filename = asset.name === "default" ? "normal" : asset.name === "scrollbar" ? "scrollbar-hover" : asset.name;
			const imageSize = id === "red" && ["click", "click-held", "scrollbar", "scrollbar-held"].includes(asset.name)
				? 37 : size;
			expect(asset.path).toBe(`/cursors/${id}/${filename}.png`);
			expect(asset).toMatchObject({ width: imageSize, height: imageSize, borderAlpha: 0 });
			expect(asset.opaquePixels).toBeGreaterThan(50);
			expect(asset[colorPixels]).toBeGreaterThan(0);
			expect(asset.hotspotX).toBeGreaterThanOrEqual(0);
			expect(asset.hotspotX).toBeLessThan(imageSize);
			expect(asset.hotspotY).toBeGreaterThanOrEqual(0);
			expect(asset.hotspotY).toBeLessThan(imageSize);
			if (!asset.name.endsWith("-held")) expect(asset.hotspotAlpha).toBeGreaterThan(0);
		}
		await expect(canvas).toHaveCSS("cursor", new RegExp(`/cursors/${id}/normal\\.png.* ${normalHotspot}, default$`));
		await expect(canvas).toHaveCSS("--canvas-cursor-edge-inset",
			await canvas.evaluate(() => `${Math.ceil(24 * Math.max(1, devicePixelRatio))}px`));
		expect(await page.locator("link[data-canvas-cursor-preload]").evaluateAll(links =>
			links.map(link => link.getAttribute("href")))).toEqual([
			`/cursors/${id}/click-held.png`, `/cursors/${id}/scrollbar-held.png`,
		]);
	}
	await selectCanvasTheme(canvas, "blue");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
	expect(await readCanvasCursorAssets(canvas)).toEqual(cursors);
	expect(await page.locator("link[data-canvas-cursor-preload]").evaluateAll(links =>
		links.map(link => link.getAttribute("href")))).toEqual(preloads);
	await page.keyboard.down("Space");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
	await page.keyboard.up("Space");
	for (const modifier of ["Control", "Meta", "Alt", "Shift"]) {
		await page.keyboard.press(`${modifier}+Space`);
		await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
	}
	for (const id of ["pink", "red", "blue"]) {
		await selectCanvasTheme(canvas, id);
		await expect(canvas).toHaveAttribute("data-canvas-theme", id);
	}
	await expect(note).toHaveCSS("border-color", "rgba(36, 74, 114, 0.78)");
	expect(environment.attempts).toHaveLength(0);
	expect(await page.evaluate(() => [window.notesBaseline.broadcasts, window.notesBaseline.storage.length])).toEqual([0, 0]);
	await selectCanvasTheme(canvas, "red");
	await page.reload();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
});

test("theme switching leaves scrollbar tracks, thumbs and chrome geometry unchanged", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, themeDocument());
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.evaluate(() => document.fonts.ready);
	const canvas = page.locator("#canvas");
	await expect(page.locator("#canvas-vertical-scrollbar")).toHaveClass(/is-visible/);
	await expect(page.locator("#canvas-horizontal-scrollbar")).toHaveClass(/is-visible/);
	const geometry = () => canvas.evaluate(async element => {
		const targets = [
			"#canvas-vertical-scrollbar", "#canvas-vertical-scrollbar-thumb",
			"#canvas-horizontal-scrollbar", "#canvas-horizontal-scrollbar-thumb",
			".toolbar", "#zoom-indicator",
		].map(selector => {
			const target = element.querySelector(selector);
			if (!target) throw new Error(`Missing theme geometry target ${selector}.`);
			return target;
		});
		await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
		await Promise.all(targets.flatMap(target => target.getAnimations().map(animation => animation.finished)));
		return targets.map(target => {
			const { x, y, width, height } = target.getBoundingClientRect();
			return { x, y, width, height };
		});
	});
	const original = await geometry();
	for (const theme of ["pink", "red", "blue"]) {
		await selectCanvasTheme(canvas, theme);
		await expect(canvas).toHaveAttribute("data-canvas-theme", theme);
		expect(await geometry()).toEqual(original);
	}
	expect(environment.attempts).toHaveLength(0);
});

test("theme picker supports keyboard selection, shared tooltips and dismissal without click-through", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, themeDocument());
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	const button = page.getByRole("button", { name: "Themes", exact: true });
	const menu = page.getByRole("menu", { name: "Themes" });
	await expect(page.locator("#board-picker-button + #theme-picker-button")).toBeVisible();
	await button.hover();
	await expect(page.locator("#canvas-tooltip")).toHaveText("Themes");
	await expect(page.locator("#canvas [title], #canvas svg title")).toHaveCount(0);
	await button.press("Enter");
	await expect(page.getByRole("menuitemradio", { name: "Frost" })).toBeFocused();
	for (const [key, name] of [["ArrowDown", "Barbie"], ["ArrowUp", "Frost"], ["End", "Demon"], ["Home", "Frost"]]) {
		await page.keyboard.press(key);
		await expect(page.getByRole("menuitemradio", { name })).toBeFocused();
	}
	await page.keyboard.press("Escape");
	await expect(menu).toBeHidden();
	await expect(button).toBeFocused();
	await expect(page.locator('[data-item-id="theme-note"]')).toHaveClass(/is-selected/);
	await button.press("ArrowDown");
	await page.keyboard.press("End");
	await page.keyboard.press("Space");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "red");
	await expect(menu).toBeHidden();
	await expect(button).toBeFocused();
	await button.press("Enter");
	await expect(page.getByRole("menuitemradio", { name: "Demon" })).toBeFocused();
	await page.keyboard.press("Tab");
	await expect(menu).toBeHidden();
	await button.click();
	await page.getByRole("menuitemradio", { name: "Demon" }).dblclick();
	await expect(menu).toBeHidden();
	await expect(page.locator(".item")).toHaveCount(3);
	await button.click();
	await canvas.click({ position: { x: 20, y: 100 } });
	await expect(menu).toBeHidden();
	expect(environment.attempts).toHaveLength(0);
});

test("pointer theme choices preserve a focused note and its backward native selection", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, themeDocument());
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	const editor = page.locator('[data-item-id="theme-note"] .note-editor');
	await editor.dblclick();
	const retained = await editor.evaluateHandle(element => element);
	const html = await editor.innerHTML();
	await editor.evaluate(element => {
		const text = element.querySelector("font")?.firstChild;
		if (!text) throw new Error("Missing theme selection text.");
		window.getSelection()?.setBaseAndExtent(text, 7, text, 2);
		element.dataset.themePickerBlurs = "0";
		element.addEventListener("blur", () => {
			element.dataset.themePickerBlurs = String(Number(element.dataset.themePickerBlurs) + 1);
		});
	});
	for (const id of ["pink", "red", "blue"]) {
		await selectCanvasTheme(canvas, id);
		await expect(editor).toBeFocused();
		await expect(editor).toHaveAttribute("data-theme-picker-blurs", "0");
		expect(await editor.evaluate((element, previous) => element === previous, retained)).toBe(true);
		expect(await editor.innerHTML()).toBe(html);
		expect(await editor.evaluate(() => {
			const selection = window.getSelection();
			return [selection?.anchorOffset, selection?.focusOffset, selection?.toString()];
		})).toEqual([7, 2, "ue te"]);
	}
	expect(environment.attempts).toHaveLength(0);
	expect(await page.evaluate(() => [window.notesBaseline.broadcasts, window.notesBaseline.storage.length])).toEqual([0, 0]);
});

test.describe("touch theme picker", () => {
	test.use({ hasTouch: true, isMobile: true });
	for (const viewport of [{ width: 288, height: 396 }, { width: 768, height: 1024 }]) {
		test(`palette controls remain bounded and touch-sized at ${viewport.width}px and after rotation`, async ({ page, context }) => {
			await page.setViewportSize(viewport);
			const environment = await mockBaselineEnvironment(context, themeDocument());
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			const canvas = page.locator("#canvas");
			const button = page.locator("#theme-picker-button");
			const menu = page.locator("#share-theme-picker");
			const before = await canvas.locator("#canvas-items-layer").getAttribute("style");
			await button.tap();
			for (const control of [button, ...await menu.getByRole("menuitemradio").all()]) {
				const box = await control.boundingBox();
				if (!box) throw new Error("Missing touch theme control.");
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
			}
			await page.setViewportSize({ width: viewport.height, height: viewport.width });
			await expect.poll(() => menu.evaluate(element => {
				const box = element.getBoundingClientRect();
				return box.left >= 8 && box.top >= 8 && box.right <= innerWidth - 8 && box.bottom <= innerHeight - 8;
			})).toBe(true);
			await menu.getByRole("menuitemradio", { name: "Barbie" }).tap();
			await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
			await expect(menu).toBeHidden();
			expect(await canvas.locator("#canvas-items-layer").getAttribute("style")).toBe(before);
			expect(environment.attempts).toHaveLength(0);
		});
	}
});

test("theme menu closes for other header panels, lifecycle interruption, navigation and logout", async ({ page, context }) => {
	const document = themeDocument();
	document.rootBoard.items.push({
		id: "theme-group", type: "group", x: 520, y: 320, title: "Group",
		board: { id: "theme-child", title: "Group", items: [], connections: [] },
	});
	const environment = await mockNotesEnvironment(context, { ownDocument: document });
	await context.route("**/v1/notes/boards**", route => route.fulfill({
		json: { contractVersion: "notes-accessible-boards.v1", boards: [], nextCursor: null },
	}));
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	const button = page.locator("#theme-picker-button");
	const menu = page.locator("#share-theme-picker");
	await selectCanvasTheme(canvas, "red");
	await button.click();
	await page.evaluate(() => window.dispatchEvent(new Event("blur")));
	await expect(menu).toBeHidden();
	await button.click();
	await page.locator("#board-picker-button").click();
	await expect(menu).toBeHidden();
	await expect(page.locator("#share-board-picker")).toBeVisible();
	await button.click();
	await expect(page.locator("#share-board-picker")).toBeHidden();
	await page.locator("#share-invite-button").click();
	await expect(menu).toBeHidden();
	await expect(page.locator("#share-invite-popover")).toBeVisible();
	await button.click();
	await expect(page.locator("#share-invite-popover")).toBeHidden();
	await page.locator('[data-item-id="theme-group"]').dblclick();
	await expect(page.locator(".breadcrumbs-current")).toHaveText("Group");
	await expect(menu).toBeHidden();
	await expect(canvas).toHaveAttribute("data-canvas-theme", "red");
	await button.click();
	environment.setSession(false);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(button).toBeHidden();
	await expect(menu).toBeHidden();
	await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("Space remains native in note/title editing, composition, checkboxes, buttons and search", async ({ page, context }) => {
	const document = themeDocument();
	document.rootBoard.items.push({
		id: "theme-group", type: "group", x: 520, y: 320, title: "Group",
		board: { id: "theme-child", title: "Group", items: [], connections: [] },
	});
	await mockBaselineEnvironment(context, document);
	await context.route("**/v1/notes/boards**", route => route.fulfill({
		json: { contractVersion: "notes-accessible-boards.v1", boards: [], nextCursor: null },
	}));
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	await selectCanvasTheme(canvas, "pink");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
	const editor = page.locator('[data-item-id="theme-note"] .note-editor');
	await editor.dblclick();
	await expect(editor).toBeFocused();
	await editor.press("End");
	await editor.press("Space");
	expect(await editor.textContent()).toMatch(/\s$/);
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
	await editor.dispatchEvent("compositionstart");
	await editor.press("Space");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
	await editor.dispatchEvent("compositionend");
	await editor.evaluate(element => element.blur());
	const checkbox = page.locator('[data-item-id="theme-note"] .note-checklist-checkbox');
	await checkbox.focus();
	await checkbox.press("Space");
	await expect(checkbox).not.toBeChecked();
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
	await page.locator("#zoom-indicator").press("Space");
	await expect(page.locator("#zoom-menu")).toBeVisible();
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
	await page.locator("#zoom-reset-action").press("Space");
	await page.locator("#board-picker-button").click();
	const search = page.locator("#board-picker-search");
	await search.fill("Blue");
	await search.press("Space");
	await expect(search).toHaveValue("Blue ");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
	await search.press("Escape");
	await page.locator('[data-item-id="theme-group"]').click();
	await page.keyboard.press("F2");
	const title = page.locator('[data-item-id="theme-group"] input');
	await expect(title).toBeFocused();
	await title.press("End");
	await title.press("Space");
	await expect(title).toHaveValue("Group ");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "pink");
});

test("shared viewers can pick themes without gaining edit access or writing content", async ({ page, context }) => {
	const document = themeDocument();
	document.rootBoard.id = SHARED_BOARD_ID;
	document.rootBoard.title = "Company";
	document.boardPathIds = [SHARED_BOARD_ID];
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer", sharedDocument: document });
	await installBaselineProbe(context);
	await page.goto(`${NOTES_ORIGIN}?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.locator('[data-item-id="theme-note"] .note-checklist-checkbox')).toBeDisabled();
	await selectCanvasTheme(page.locator("#canvas"), "pink");
	await expect(page.locator("#canvas")).toHaveAttribute("data-canvas-theme", "pink");
	await expect(page.locator(".connection-line")).toHaveCSS("stroke", "rgba(168, 54, 113, 0.72)");
	await expect(page.locator('[data-item-id="theme-note"] .note-checklist-checkbox')).toBeDisabled();
	await expect(page.locator('[data-item-id="theme-note"] .note-editor')).toHaveAttribute("contenteditable", "false");
	await selectCanvasTheme(page.locator("#canvas"), "red");
	await expect(page.locator("#canvas")).toHaveAttribute("data-canvas-theme", "red");
	await expect(page.locator(".connection-line")).toHaveCSS("stroke", "rgba(168, 54, 54, 0.72)");
	await expect(page.locator('[data-item-id="theme-note"] .note-checklist-checkbox')).toBeDisabled();
	await expect(page.locator('[data-item-id="theme-note"] .note-editor')).toHaveAttribute("contenteditable", "false");
	expect(environment.getCloudWrites()).toHaveLength(0);
	expect(await page.evaluate(() => [window.notesBaseline.broadcasts, window.notesBaseline.storage.length])).toEqual([0, 0]);
});

test("runtime themes change highlights and cursors without replacing content or gray surfaces", async ({ page, context }) => {
	await page.setViewportSize({ width: 760, height: 720 });
	const environment = await mockBaselineEnvironment(context, themeDocument());
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const canvas = page.locator("#canvas");
	const note = page.locator('[data-item-id="theme-note"]');
	const editor = note.locator(".note-editor");
	const checkbox = note.locator(".note-checklist-checkbox");
	const connection = page.locator(".connection-line");
	const thumb = page.locator("#canvas-vertical-scrollbar-thumb");
	await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
	await expect(note).toHaveCSS("border-color", "rgba(36, 74, 114, 0.78)");
	await expect(connection).toHaveCSS("stroke", "rgba(36, 74, 114, 0.72)");
	await expect(checkbox).toHaveCSS("background-color", "rgb(53, 103, 158)");
	const defaultThumb = await thumb.evaluate(element => getComputedStyle(element).backgroundImage);
	expect(defaultThumb).toContain("36, 74, 114");

	await editor.dblclick();
	await expect(editor).toBeFocused();
	const retained = await editor.evaluateHandle(element => element);
	const html = await editor.innerHTML();
	await editor.evaluate(element => {
		const text = element.querySelector("font")?.firstChild;
		if (!text) throw new Error("Missing native colored text.");
		const selection = window.getSelection();
		if (!selection) throw new Error("Missing native selection.");
		selection.setBaseAndExtent(text, 7, text, 2);
	});
	const before = await neutralPresentation(canvas);
	const definition = createTestCanvasTheme();
	const pink = defineCanvasTheme(definition);
	const png = await createCursorPng(page, pink.cursorSize);
	const preloadRequests: string[] = [];
	await context.route("**/cursors/theme-fixture/*.png", async route => {
		preloadRequests.push(new URL(route.request().url()).pathname);
		await route.fulfill({ contentType: "image/png", body: png });
	});
	const options = await canvas.evaluateHandle((canvas, theme) => {
		if (!(canvas instanceof HTMLElement)) throw new Error("Missing canvas theme target.");
		return { canvas, theme };
	}, DEFAULT_CANVAS_THEME);
	const controls = await page.evaluateHandle(createCanvasThemeControls, options);
	await controls.evaluate((controller, theme) => controller.setTheme(theme), pink);
	await expect(canvas).toHaveAttribute("data-canvas-theme", pink.id);
	await expect(note).toHaveCSS("border-color", "rgba(168, 54, 113, 0.78)");
	await expect(connection).toHaveCSS("stroke", "rgba(168, 54, 113, 0.72)");
	await expect(page.locator(".connection-arrowhead")).toHaveCSS("fill", "rgba(168, 54, 113, 0.72)");
	await expect(checkbox).toHaveCSS("background-color", "rgb(161, 59, 117)");
	expect(await thumb.evaluate(element => getComputedStyle(element).backgroundImage)).toContain("168, 54, 113");
	expect(await thumb.evaluate(element => getComputedStyle(element).boxShadow)).toContain("168, 54, 113");
	expect(await neutralPresentation(canvas)).toEqual(before);
	expect(await editor.evaluate((element, original) => element === original, retained)).toBe(true);
	await expect(editor).toBeFocused();
	expect(await editor.innerHTML()).toBe(html);
	expect(await page.evaluate(() => {
		const selection = window.getSelection();
		return selection ? [selection.anchorOffset, selection.focusOffset] : null;
	})).toEqual([7, 2]);
	await expect.poll(() => pink.cursorPreloads.every(image => preloadRequests.includes(image))).toBe(true);
	await editor.evaluate(element => element.blur());

	const zoom = page.locator("#zoom-indicator");
	await zoom.hover();
	await expect(zoom).toHaveCSS("cursor", /theme-fixture\/click\.png.* 6 2, pointer$/);
	await page.mouse.down();
	await expect(zoom).toHaveCSS("cursor", /theme-fixture\/click-held\.png.* 6 2, pointer$/);
	await page.mouse.move(20, 100);
	await page.mouse.up();
	await expect(canvas).toHaveCSS("cursor", /theme-fixture\/normal\.png.* 3 2, default$/);
	await page.locator('[data-canvas-action="select"]').click();
	await expect(page.locator('[data-canvas-action="select"]')).toHaveCSS("border-color", "rgb(255, 142, 210)");
	await expect(page.locator('[data-canvas-action="select"]')).toHaveCSS("background-color", "rgb(101, 51, 79)");
	await page.keyboard.press("Tab");
	await page.locator("#canvas-home-action").focus();
	await expect(page.locator("#canvas-home-action")).toHaveCSS("outline-color", "rgb(255, 142, 210)");
	await controls.evaluate((controller, theme) => controller.setTheme(theme), DEFAULT_CANVAS_THEME);
	await expect(canvas).toHaveAttribute("data-canvas-theme", "blue");
	await expect(connection).toHaveCSS("stroke", "rgba(36, 74, 114, 0.72)");
	await expect(checkbox).toHaveCSS("background-color", "rgb(53, 103, 158)");
	expect(await thumb.evaluate(element => getComputedStyle(element).backgroundImage)).toBe(defaultThumb);
	await controls.evaluate(controller => controller.dispose());
	expect(environment.attempts).toHaveLength(0);
	expect(await page.evaluate(() => [window.notesBaseline.broadcasts, window.notesBaseline.storage.length])).toEqual([0, 0]);
});

test.describe("theme cursor dimensions", () => {
	test.use({ deviceScaleFactor: 2 });

	test("different cursor dimensions retain fixed DPR spacing and release their owned preload lifecycle", async ({ page, context }) => {
		await mockBaselineEnvironment(context, themeDocument());
		await context.route(NOTES_ORIGIN, route => route.fulfill({ contentType: "text/html", body: "<html><head></head><body></body></html>" }));
		await page.goto(NOTES_ORIGIN);
		const png = await createCursorPng(page, 32);
		await context.route("**/cursors/theme-fixture/*.png", route => route.fulfill({ contentType: "image/png", body: png }));
		const options = await page.evaluateHandle(theme => {
			const canvas = document.createElement("div");
			canvas.className = "canvas";
			document.body.appendChild(canvas);
			let refreshes = 0;
			return { canvas, theme, onDidChange: () => { refreshes++; }, count: () => refreshes };
		}, DEFAULT_CANVAS_THEME);
		const controls = await page.evaluateHandle(createCanvasThemeControls, options);
		await expect(page.locator("link[data-canvas-cursor-preload]")).toHaveCount(2);
		await controls.evaluate((controller, theme) => controller.setTheme(theme), defineCanvasTheme(createTestCanvasTheme(32)));
		expect(await options.evaluate(options => options.canvas.style.getPropertyValue("--canvas-cursor-edge-inset"))).toBe("48px");
		expect(await options.evaluate(options => options.count())).toBe(2);
		await controls.evaluate((controller, theme) => controller.setTheme(theme), DEFAULT_CANVAS_THEME);
		expect(await options.evaluate(options => options.canvas.style.getPropertyValue("--canvas-cursor-edge-inset"))).toBe("48px");
		await controls.evaluate(controller => controller.dispose());
		await expect(page.locator("link[data-canvas-cursor-preload]")).toHaveCount(0);
		const refreshes = await options.evaluate(options => options.count());
		await page.setViewportSize({ width: 900, height: 600 });
		expect(await options.evaluate(options => options.count())).toBe(refreshes);
		await expect(controls.evaluate((controller, theme) => controller.setTheme(theme), DEFAULT_CANVAS_THEME))
			.rejects.toThrow("Canvas theme controls are disposed.");
		await options.evaluate(options => options.canvas.remove());
	});
});
