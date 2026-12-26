import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { simulateKeyboard } from "./fixtures/keyboard-viewport";
import { createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY } from "./fixtures/notes-environment";

test.use({ viewport: { width: 1024, height: 900 } });

function fixture(html = "Alpha Beta Gamma") {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [{
		id: "color-note", type: "note", x: 50, y: 260, width: 280, height: 120,
		htmlContent: html, typingBold: false,
	}, {
		id: "color-group", type: "group", title: "Child", x: 600, y: 160,
		board: { id: "color-child", title: "Child", items: [], connections: [] },
	}];
	return document;
}

async function open(context: BrowserContext, page: Page, html = "Alpha Beta Gamma", embedded = false) {
	await page.clock.install();
	const environment = await mockBaselineEnvironment(context, fixture(html));
	await installBaselineProbe(context);
	await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
	const app = embedded ? page.frameLocator("iframe") : page;
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	const editor = app.locator('[data-item-id="color-note"] .note-editor');
	await editor.dblclick();
	await expect(editor).toBeFocused();
	await expect(app.locator("#text-color-action")).toBeVisible();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return { app, editor, environment };
}

async function select(editor: Locator, start: number, end: number, backward = false) {
	await editor.evaluate((element, { start, end, backward }) => {
		const node = element.firstChild;
		const selection = window.getSelection();
		if (!node || !selection) throw new Error("Missing native note selection.");
		selection.setBaseAndExtent(node, backward ? end : start, node, backward ? start : end);
	}, { start, end, backward });
}

async function renderedText(editor: Locator) {
	return editor.evaluate(element => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		const result: { text: string; color: string; bold: boolean }[] = [];
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			if (!node.parentElement) continue;
			const styles = getComputedStyle(node.parentElement);
			result.push({ text: node.textContent ?? "", color: styles.color, bold: Number(styles.fontWeight) >= 600 });
		}
		return result;
	});
}

async function saved(page: Page, label: Locator, environment: Awaited<ReturnType<typeof open>>["environment"], count: number) {
	await page.clock.runFor(450);
	await expect(label).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(count);
}

for (const embedded of [false, true]) {
	test(`formatting and palette tooltips use the shared modern surface without editing (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const { app, editor, environment } = await open(context, page, "Alpha Beta Gamma", embedded);
		await select(editor, 6, 10, true);
		const html = await editor.innerHTML();
		const transform = await app.locator("#canvas-items-layer").evaluate(element => element.style.transform);
		const tooltip = app.getByRole("tooltip");
		const bold = app.locator("#bold-action");
		const color = app.locator("#text-color-action");
		await app.locator("#board-picker-button").hover();
		await expect(tooltip).toHaveText("Boards");
		const sharedStyle = await tooltip.evaluate(element => {
			const styles = getComputedStyle(element);
			return [styles.backgroundColor, styles.color, styles.borderColor, styles.borderRadius, styles.fontSize, styles.boxShadow];
		});
		await bold.evaluate(element => element.setAttribute("aria-describedby", "text-color-title"));
		for (const [button, label] of [[bold, "Bold"], [color, "Text color"]] as const) {
			await button.hover();
			await expect(tooltip).toHaveText(label);
			await expect(tooltip).toHaveAttribute("data-placement", "above");
			await expect(button).not.toHaveAttribute("title");
			expect(await tooltip.evaluate(element => element.parentElement?.id)).toBe("canvas");
			expect(await tooltip.evaluate(element => {
				const styles = getComputedStyle(element);
				return [styles.backgroundColor, styles.color, styles.borderColor, styles.borderRadius, styles.fontSize, styles.boxShadow];
			})).toEqual(sharedStyle);
			await expect(editor).toBeFocused();
			expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe("Beta");
		}
		await expect(bold).toHaveAttribute("aria-describedby", "text-color-title");
		await color.click();
		await expect(tooltip).toBeHidden();
		const picker = app.locator("#text-color-picker");
		await expect(picker).toBeVisible();
		await expect(picker.getByText("Selected text or new typing", { exact: true })).toHaveCount(0);
		const red = picker.getByRole("menuitemradio", { name: "Red", exact: true });
		await red.hover();
		await expect(tooltip).toHaveText("Red");
		await expect(red).not.toHaveAttribute("title");
		const tooltipZ = await tooltip.evaluate(element => Number(getComputedStyle(element).zIndex));
		expect(tooltipZ).toBeGreaterThan(await picker.evaluate(element => Number(getComputedStyle(element).zIndex)));
		await page.keyboard.press("Escape");
		await expect(tooltip).toBeHidden();
		await editor.press("Alt+F10");
		await expect(tooltip).toHaveText("Bold");
		await expect(bold).toHaveAttribute("aria-describedby", "text-color-title canvas-tooltip");
		await page.keyboard.press("Tab");
		await expect(tooltip).toHaveText("Text color");
		await page.keyboard.press("Enter");
		await expect(picker.getByRole("menuitemradio", { name: "Default", exact: true })).toBeFocused();
		await expect(tooltip).toHaveText("Default");
		await page.keyboard.press("ArrowRight");
		await page.keyboard.press("ArrowRight");
		await expect(tooltip).toHaveText("Red");
		await page.keyboard.press("Escape");
		await expect(tooltip).toBeHidden();
		await expect(editor).toBeFocused();
		expect(await editor.innerHTML()).toBe(html);
		expect(await editor.evaluate(() => {
			const selection = window.getSelection();
			return { anchor: selection?.anchorOffset, focus: selection?.focusOffset, text: selection?.toString() };
		})).toEqual({ anchor: 10, focus: 6, text: "Beta" });
		expect(await app.locator("#canvas-items-layer").evaluate(element => element.style.transform)).toBe(transform);
		await bold.hover();
		await expect(tooltip).toHaveText("Bold");
		await editor.blur();
		await expect(app.locator("#text-toolbar")).toBeHidden();
		await expect(tooltip).toBeHidden();
		await expect(bold).toHaveAttribute("aria-describedby", "text-color-title");
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
		const probe = await app.locator("#canvas").evaluate(() => window.notesBaseline);
		expect(probe.broadcasts).toBe(0);
		expect(probe.storage).toHaveLength(0);
	});
}

for (const embedded of [false, true]) {
	test(`selected text keeps color, Bold, saving and note history (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const { app, editor, environment } = await open(context, page, "Alpha Beta Gamma", embedded);
		const color = app.locator("#text-color-action");
		const picker = app.locator("#text-color-picker");
		expect(await color.evaluate(element => element.parentElement?.id)).toBe("text-toolbar");
		await select(editor, 6, 10);
		await color.click();
		await expect(picker).toBeVisible();
		await expect(editor).toBeFocused();
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe("Beta");
		expect(environment.attempts).toHaveLength(0);
		await picker.getByRole("menuitemradio", { name: "Red", exact: true }).click();
		await expect(editor).toBeFocused();
		await expect(picker).toBeHidden();
		await app.locator("#bold-action").click();
		const text = await renderedText(editor);
		expect(text.find(part => part.text === "Beta")).toMatchObject({ color: "rgb(248, 113, 113)", bold: true });
		expect(text.filter(part => part.text !== "Beta").every(part => part.color === "rgb(245, 245, 245)")).toBe(true);
		const html = await editor.innerHTML();
		await saved(page, app.locator(".canvas-save-status-label"), environment, 1);
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
		await color.click();
		await expect(picker.getByRole("menuitemradio", { name: "Red", exact: true })).toHaveAttribute("aria-checked", "true");
		await page.keyboard.press("Escape");
		await expect(editor).toBeFocused();
		await editor.blur();
		await page.clock.runFor(500);
		expect(environment.attempts).toHaveLength(1);
		await app.locator("#canvas-home-action").press("Control+z");
		await expect(editor).toHaveText("Alpha Beta Gamma");
		expect(await editor.innerHTML()).toBe("Alpha Beta Gamma");
		await saved(page, app.locator(".canvas-save-status-label"), environment, 2);
		await app.locator("#canvas-home-action").press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(html);
		await saved(page, app.locator(".canvas-save-status-label"), environment, 3);
		await page.reload();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		expect(await app.locator(".note-editor").innerHTML()).toBe(html);
		expect(environment.attempts).toHaveLength(3);
	});
}

test("opening/dismissing the palette preserves backward native selection without writes", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await select(editor, 6, 10, true);
	const before = await editor.evaluate(() => {
		const selection = window.getSelection();
		return { anchor: selection?.anchorOffset, focus: selection?.focusOffset, text: selection?.toString() };
	});
	await page.locator("#text-color-action").click();
	await page.keyboard.press("ArrowRight");
	await expect(page.locator('#text-color-picker [data-text-color="#cbd5e1"]')).toBeFocused();
	await expect(page.locator(".note")).toHaveClass(/is-editing/);
	await page.keyboard.press("Escape");
	await expect(editor).toBeFocused();
	expect(await editor.evaluate(() => {
		const selection = window.getSelection();
		return { anchor: selection?.anchorOffset, focus: selection?.focusOffset, text: selection?.toString() };
	})).toEqual(before);
	await page.locator("#text-color-action").click();
	await page.keyboard.press("Tab");
	await expect(page.locator("#text-color-picker")).toBeHidden();
	await expect(editor).toBeFocused();
	await page.clock.runFor(2_500);
	const probe = await readBaselineProbe(page);
	expect(probe.broadcasts).toBe(0);
	expect(probe.storage).toHaveLength(0);
	expect(environment.attempts).toHaveLength(0);
	await expect(page.locator("#canvas-save-status")).toBeHidden();
});

test("caret color changes only new typing and keeps native undo", async ({ page, context }) => {
	const { editor, environment } = await open(context, page, "Alpha");
	await select(editor, 5, 5);
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Blue", exact: true }).click();
	await expect(editor).toHaveCSS("caret-color", "rgb(96, 165, 250)");
	await page.clock.runFor(500);
	expect(await editor.innerHTML()).toBe("Alpha");
	expect(environment.attempts).toHaveLength(0);
	await page.keyboard.insertText(" blue");
	await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
	expect(await renderedText(editor)).toContainEqual({ text: " blue", color: "rgb(96, 165, 250)", bold: false });
	await editor.press("Control+a");
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Default", exact: true }).click();
	await expect(editor).toHaveCSS("caret-color", "rgb(245, 245, 245)");
	expect((await renderedText(editor)).every(part => part.color === "rgb(245, 245, 245)")).toBe(true);
	await saved(page, page.locator(".canvas-save-status-label"), environment, 2);
	await editor.press("Control+z");
	await expect(editor).toBeFocused();
	expect((await renderedText(editor)).some(part => part.color === "rgb(96, 165, 250)")).toBe(true);
	await saved(page, page.locator(".canvas-save-status-label"), environment, 3);
});

test("an empty note paints the chosen caret color before typing without saving", async ({ page, context }) => {
	const { editor, environment } = await open(context, page, "");
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Blue", exact: true }).click();
	await expect(editor).toHaveCSS("caret-color", "rgb(96, 165, 250)");
	await editor.evaluate(element => element.style.setProperty("caret-animation", "manual"));
	const screenshot = await editor.screenshot({ caret: "initial", scale: "css" });
	const bluePixels = await editor.evaluate(async (_, base64) => {
		const image = new Image();
		image.src = `data:image/png;base64,${base64}`;
		await image.decode();
		const canvas = document.createElement("canvas");
		canvas.width = image.width;
		canvas.height = image.height;
		const context = canvas.getContext("2d");
		if (!context) throw new Error("Caret screenshot pixel inspection is unavailable.");
		context.drawImage(image, 0, 0);
		const pixels = context.getImageData(0, 0, image.width, image.height).data;
		let count = 0;
		for (let offset = 0; offset < pixels.length; offset += 4) {
			if (pixels[offset] === 96 && pixels[offset + 1] === 165 && pixels[offset + 2] === 250) count++;
		}
		return count;
	}, screenshot.toString("base64"));
	expect(bluePixels).toBeGreaterThanOrEqual(8);
	await editor.evaluate(element => element.style.removeProperty("caret-animation"));
	expect(await editor.innerHTML()).toBe("");
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
	const probe = await readBaselineProbe(page);
	expect(probe.broadcasts).toBe(0);
	expect(probe.storage).toHaveLength(0);
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Default", exact: true }).click();
	await expect(editor).toHaveCSS("caret-color", "rgb(245, 245, 245)");
	await page.keyboard.insertText("plain");
	await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
	expect(await renderedText(editor)).toContainEqual({ text: "plain", color: "rgb(245, 245, 245)", bold: false });
});

for (const embedded of [false, true]) {
	test(`caret follows recolored text at the empty right edge (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const { app, editor, environment } = await open(context, page, "Alpha", embedded);
		const color = app.locator("#text-color-action");
		const picker = app.locator("#text-color-picker");
		await editor.press("Control+a");
		await color.click();
		await picker.getByRole("menuitemradio", { name: "Red", exact: true }).click();
		await editor.press("ArrowRight");
		await expect(editor).toHaveCSS("caret-color", "rgb(248, 113, 113)");
		expect(await editor.evaluate(() => window.getSelection()?.isCollapsed)).toBe(true);
		await editor.press("Enter");
		await expect(editor).toHaveCSS("caret-color", "rgb(248, 113, 113)");
		const html = await editor.innerHTML();
		await saved(page, app.locator(".canvas-save-status-label"), environment, 1);
		await color.click();
		await picker.getByRole("menuitemradio", { name: "Default", exact: true }).click();
		await expect(editor).toHaveCSS("caret-color", "rgb(245, 245, 245)");
		expect(await editor.innerHTML()).toBe(html);
		await page.clock.runFor(500);
		expect(environment.attempts).toHaveLength(1);
		await page.keyboard.insertText("plain");
		await saved(page, app.locator(".canvas-save-status-label"), environment, 2);
		expect(await renderedText(editor)).toContainEqual({ text: "plain", color: "rgb(245, 245, 245)", bold: false });
		await editor.press("ArrowUp");
		await editor.press("Home");
		await expect(editor).toHaveCSS("caret-color", "rgb(248, 113, 113)");
		await editor.press("ArrowDown");
		await editor.press("End");
		await expect(editor).toHaveCSS("caret-color", "rgb(245, 245, 245)");
		await page.clock.runFor(500);
		expect(environment.attempts).toHaveLength(2);
		await editor.blur();
		expect(await editor.evaluate(element => element.style.getPropertyValue("--note-caret-color"))).toBe("");
	});
}

test("Default resets only text color and retains existing Bold", async ({ page, context }) => {
	const { editor, environment } = await open(context, page, "<b>Bold</b> plain");
	await editor.press("Control+a");
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Purple", exact: true }).click();
	await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
	await page.locator("#text-color-action").click();
	await page.getByRole("menuitemradio", { name: "Default", exact: true }).click();
	expect(await renderedText(editor)).toContainEqual({ text: "Bold", color: "rgb(245, 245, 245)", bold: true });
	expect((await renderedText(editor)).every(part => part.color === "rgb(245, 245, 245)")).toBe(true);
	await saved(page, page.locator(".canvas-save-status-label"), environment, 2);
	await expect(editor).toBeFocused();
});

test("Alt+F10 and keyboard palette focus do not finish editing before a color is applied", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await select(editor, 6, 10);
	await editor.press("Alt+F10");
	await expect(page.locator("#bold-action")).toBeFocused();
	await expect(page.locator(".note")).toHaveClass(/is-editing/);
	await page.keyboard.press("Tab");
	await expect(page.locator("#text-color-action")).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(page.getByRole("menuitemradio", { name: "Default", exact: true })).toBeFocused();
	await page.keyboard.press("ArrowRight");
	await page.keyboard.press("ArrowRight");
	await expect(page.getByRole("menuitemradio", { name: "Red", exact: true })).toBeFocused();
	await page.keyboard.press("Enter");
	await expect(editor).toBeFocused();
	expect((await renderedText(editor)).find(part => part.text === "Beta")?.color).toBe("rgb(248, 113, 113)");
	await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
	await editor.press("Alt+F10");
	await page.keyboard.press("Shift+Tab");
	await expect(page.locator(".note")).not.toHaveClass(/is-editing/);
	await page.clock.runFor(500);
	expect(environment.attempts).toHaveLength(1);
	await page.keyboard.press("Control+z");
	expect(await editor.innerHTML()).toBe("Alpha Beta Gamma");
	await saved(page, page.locator(".canvas-save-status-label"), environment, 2);
});

test("composition closes the palette and disables color without reading provisional text", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await select(editor, 6, 10);
	await page.locator("#text-color-action").click();
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
		await expect(page.locator("#text-color-picker")).toBeHidden();
		await expect(page.locator("#text-color-action")).toBeDisabled();
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
		await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
		await expect(page.locator("#text-color-action")).toBeEnabled();
		await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
		await expect(editor).toBeFocused();
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	} finally {
		await ime.detach();
	}
});

test("read-only access cannot open or apply text color", async ({ page, context }) => {
	await page.clock.install();
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await page.locator(".note").dblclick();
	await expect(page.locator("#text-toolbar")).toBeHidden();
	await page.locator("#text-color-action").evaluate(element => {
		if (!(element instanceof HTMLButtonElement)) throw new Error("Missing color button.");
		element.click();
	});
	await page.locator('#text-color-picker [data-text-color="#f87171"]').evaluate(element => {
		if (!(element instanceof HTMLButtonElement)) throw new Error("Missing color choice.");
		element.click();
	});
	await page.clock.runFor(2_500);
	await expect(page.locator(".note-editor")).toHaveText("Shared company note");
	expect(environment.getCloudWrites()).toHaveLength(0);
});

for (const destination of ["board", "logout"] as const) {
	test(`${destination} closes a keyboard-owned palette and rejects stale choices`, async ({ page, context }) => {
		const { editor, environment } = await open(context, page);
		await select(editor, 6, 10);
		await editor.press("Alt+F10");
		await page.keyboard.press("Tab");
		await page.keyboard.press("Enter");
		await expect(page.getByRole("menuitemradio", { name: "Default", exact: true })).toBeFocused();
		if (destination === "board") {
			await page.locator('[data-item-id="color-group"]').dblclick();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		} else {
			environment.setSession(false);
			await page.clock.runFor(30_001);
			await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		}
		await expect(page.locator("#text-color-picker")).toBeHidden();
		await page.locator('#text-color-picker [data-text-color="#f87171"]').evaluate(element => {
			if (!(element instanceof HTMLButtonElement)) throw new Error("Missing color choice.");
			element.click();
		});
		await page.clock.runFor(2_500);
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Alpha Beta Gamma" });
		expect(environment.attempts).toHaveLength(0);
	});
}

test("a rejected native formatting command reports failure without changing content", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await select(editor, 6, 10);
	await page.locator("#text-color-action").click();
	await page.evaluate(() => {
		const execute = document.execCommand.bind(document);
		document.execCommand = (command, showUI, value) => command === "foreColor" ? false : execute(command, showUI, value);
	});
	await page.getByRole("menuitemradio", { name: "Red", exact: true }).click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Could not change text color. Please select text and try again.");
	await expect(page.locator("#canvas-source-status")).toHaveAttribute("data-tone", "error");
	expect(await editor.innerHTML()).toBe("Alpha Beta Gamma");
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
});

test.describe("compact native text color", () => {
	test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
	test("keyboard Bold and Done retain the native selection and finish one editing history entry", async ({ page, context }) => {
		const { editor, environment } = await open(context, page);
		await select(editor, 6, 10);
		await editor.press("Alt+F10");
		await expect(page.locator("#bold-action")).toBeFocused();
		await page.keyboard.press("Enter");
		await expect(editor).toBeFocused();
		expect((await renderedText(editor)).find(part => part.text === "Beta")?.bold).toBe(true);
		await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
		await editor.press("Alt+F10");
		await page.keyboard.press("Tab");
		await page.keyboard.press("Tab");
		await expect(page.locator("#text-list-action")).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(page.locator("#text-list-menu-action")).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(page.locator("#editing-done-action")).toBeFocused();
		await expect(page.getByRole("tooltip")).toHaveText("Done editing");
		await expect(page.locator(".note")).toHaveClass(/is-editing/);
		await page.keyboard.press("Enter");
		await expect(page.locator(".note")).not.toHaveClass(/is-editing/);
		await expect(page.locator("#text-toolbar")).toBeHidden();
		await expect(page.getByRole("tooltip")).toBeHidden();
		await page.clock.runFor(500);
		expect(environment.attempts).toHaveLength(1);
		await page.locator("#canvas-home-action").press("Control+z");
		expect(await editor.innerHTML()).toBe("Alpha Beta Gamma");
		await saved(page, page.locator(".canvas-save-status-label"), environment, 2);
	});

	test("touch palette stays bounded above docked Bold/Color/Done and retains native selection", async ({ page, context }) => {
		const { editor, environment } = await open(context, page);
		await select(editor, 6, 10);
		const geometry = await page.locator(".note").evaluate(element => {
			if (!(element instanceof HTMLElement)) throw new Error("Missing note.");
			return { x: element.style.left, y: element.style.top, width: element.style.width, height: element.style.height };
		});
		await simulateKeyboard(page, 300);
		await page.clock.runFor(100);
		await expect(page.locator("#text-toolbar")).toHaveClass(/is-docked/);
		for (const id of ["bold-action", "text-color-action", "text-list-action", "text-list-menu-action", "editing-done-action"]) {
			const box = await page.locator(`#${id}`).boundingBox();
			if (!box) throw new Error("Missing native formatting control.");
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.height).toBeGreaterThanOrEqual(44);
			expect(box.y + box.height).toBeLessThanOrEqual(301);
		}
		await page.locator("#text-color-action").tap();
		const picker = page.locator("#text-color-picker");
		const box = await picker.boundingBox();
		if (!box) throw new Error("Missing touch color palette.");
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(390);
		expect(box.y).toBeGreaterThanOrEqual(0);
		expect(box.y + box.height).toBeLessThanOrEqual(301);
		const blue = picker.getByRole("menuitemradio", { name: "Blue", exact: true });
		await blue.scrollIntoViewIfNeeded();
		const swatch = await blue.boundingBox();
		if (!swatch) throw new Error("Missing touch color choice.");
		expect(swatch.width).toBeGreaterThanOrEqual(44);
		expect(swatch.height).toBeGreaterThanOrEqual(44);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
		await blue.tap();
		await expect(editor).toBeFocused();
		expect((await renderedText(editor)).find(part => part.text === "Beta")?.color).toBe("rgb(96, 165, 250)");
		expect(await page.locator(".note").evaluate(element => {
			if (!(element instanceof HTMLElement)) throw new Error("Missing note.");
			return { x: element.style.left, y: element.style.top, width: element.style.width, height: element.style.height };
		})).toEqual(geometry);
		await saved(page, page.locator(".canvas-save-status-label"), environment, 1);
		await page.locator("#editing-done-action").tap();
		await expect(editor).not.toBeFocused();
		await page.clock.runFor(500);
		expect(environment.attempts).toHaveLength(1);
	});
});
