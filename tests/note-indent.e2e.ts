import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe } from "./fixtures/baseline-probe";
import { mockNotesEnvironment, HOST_ORIGIN, NOTES_ORIGIN, SHARED_QUERY } from "./fixtures/notes-environment";

test.use({ viewport: { width: 1280, height: 900 } });

const TEXT = "This paragraph wraps across several visual lines and keeps its bold and colored text when the whole paragraph is indented.";
const RICH = `<span>${TEXT.slice(0, 35)}</span><b>${TEXT.slice(35, 65)}</b><font color="#60a5fa">${TEXT.slice(65)}</font>`;

async function open(context: BrowserContext, page: Page, html: string, zoom = 1, embedded = false, width = 350) {
	const document = createBaselineDocument();
	document.camera = { x: 20, y: 20, zoom };
	document.rootBoard.items = [{
		id: "indent-note", type: "note", x: 40, y: 120, width, htmlContent: html, typingBold: false,
	}];
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
	const app = embedded ? page.frameLocator("iframe") : page;
	const editor = app.locator(".note-editor");
	await editor.dblclick();
	await expect(editor).toBeFocused();
	return { app, editor, environment };
}

for (const [width, zoom, embedded] of [[170, 0.5, false], [350, 1, false], [500, 2, true]] as const) {
	test(`Tab stops with usable text space in a ${width}px note at ${zoom * 100}%${embedded ? " embedded" : ""}`, async ({ context, page }) => {
		await installBaselineProbe(context);
		const { editor, app, environment } = await open(context, page, "Indent target", zoom, embedded, width);
		const metrics = await editor.evaluate(element => {
			const style = getComputedStyle(element);
			const font = parseFloat(style.fontSize);
			return { width: parseFloat(style.width), step: font * 1.25, minimum: font * 4 };
		});
		const levels = Math.floor((metrics.width - metrics.minimum) / metrics.step);
		await selectText(editor, "Indent target", 3);
		for (let index = 0; index < levels; index++) await editor.press("Tab");
		const paragraph = editor.locator("[data-note-indent]");
		const bounds = await paragraph.boundingBox();
		const editorBounds = await editor.boundingBox();
		if (!bounds || !editorBounds) throw new Error("Missing indentation width bounds.");
		expect(bounds.width).toBeGreaterThanOrEqual(metrics.minimum * zoom - 0.1);
		expect(bounds.width - metrics.step * zoom).toBeLessThan(metrics.minimum * zoom);
		expect(bounds.x + bounds.width).toBeLessThanOrEqual(editorBounds.x + editorBounds.width + 0.1);
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		const saved = await editor.innerHTML();
		const attempts = environment.attempts.length;
		const transform = await app.locator("#canvas-items-layer").getAttribute("style");
		await selectText(editor, "Indent target", 10, 2);
		const selected = await editor.evaluate(() => window.getSelection()?.toString());
		const before = await editor.evaluate(() => ({
			inputs: window.notesBaseline.inputs.length, broadcasts: window.notesBaseline.broadcasts,
			storage: window.notesBaseline.storage.length, anchor: window.getSelection()?.anchorOffset,
			focus: window.getSelection()?.focusOffset,
		}));
		const original = await paragraph.elementHandle();
		await editor.press("Tab");
		await editor.press("Tab");
		await editor.press("Tab");
		await expect(editor).toBeFocused();
		expect(await editor.innerHTML()).toBe(saved);
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
		expect(await paragraph.evaluate((element, original) => element === original, original)).toBe(true);
		await page.waitForTimeout(550);
		expect(await editor.evaluate(() => ({
			inputs: window.notesBaseline.inputs.length, broadcasts: window.notesBaseline.broadcasts,
			storage: window.notesBaseline.storage.length, anchor: window.getSelection()?.anchorOffset,
			focus: window.getSelection()?.focusOffset,
		}))).toEqual(before);
		expect(environment.attempts).toHaveLength(attempts);
		expect(await app.locator("#canvas-items-layer").getAttribute("style")).toBe(transform);
		await editor.press("Control+z");
		expect(await paragraph.evaluate(element => parseFloat(getComputedStyle(element).width)))
			.toBeCloseTo(bounds.width / zoom + metrics.step, 1);
		await editor.press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(saved);
		await editor.press("Shift+Tab");
		await editor.press("Tab");
		expect(await editor.innerHTML()).toBe(saved);
	});
}

test("the exact width limit follows live note resizing and configurable pixel spacing", async ({ context, page }) => {
	const { editor, app } = await open(context, page, "Boundary");
	const note = app.locator(".note");
	// Keep this threshold fixture's content box exact; normal note padding is covered above.
	await note.evaluate(element => {
		if (!(element instanceof HTMLElement)) throw new Error("Missing note width.");
		element.style.paddingLeft = "0px";
		element.style.paddingRight = "0px";
		element.style.borderLeftWidth = "0px";
		element.style.borderRightWidth = "0px";
	});
	await editor.evaluate(element => {
		if (!(element instanceof HTMLElement)) throw new Error("Missing native note editor.");
		element.style.setProperty("--note-paragraph-indent", "20px");
		element.style.setProperty("--note-paragraph-min-width", "64px");
	});
	const resize = async (contentWidth: number) => {
		await note.evaluate((element, width) => {
			if (!(element instanceof HTMLElement)) throw new Error("Missing note width.");
			element.style.width = `${width}px`;
		}, contentWidth);
		expect(await editor.evaluate(element => parseFloat(getComputedStyle(element).width))).toBeCloseTo(contentWidth, 2);
	};
	await resize(184);
	await selectText(editor, "Boundary", 4);
	for (let index = 0; index < 6; index++) await editor.press("Tab");
	const paragraph = editor.locator("[data-note-indent]");
	expect(await paragraph.evaluate(element => parseFloat(getComputedStyle(element).width))).toBeCloseTo(64, 2);
	const limit = await editor.innerHTML();
	await editor.press("Tab");
	expect(await editor.innerHTML()).toBe(limit);
	await resize(183.75);
	await editor.press("Tab");
	expect(await editor.innerHTML()).toBe(limit);
	await editor.press("Shift+Tab");
	const outdented = await editor.innerHTML();
	await editor.press("Tab");
	expect(await editor.innerHTML()).toBe(outdented);
	await resize(203.75);
	await editor.press("Tab");
	expect(await paragraph.evaluate(element => parseFloat(getComputedStyle(element).width))).toBeCloseTo(83.75, 2);
	const widened = await editor.innerHTML();
	await editor.press("Tab");
	expect(await editor.innerHTML()).toBe(widened);
	await expect(editor).toBeFocused();
});

test("the width limit respects a narrower paragraph block and its larger native font", async ({ context, page }) => {
	const { editor } = await open(context, page, '<blockquote><p style="font-size:20px">Nested paragraph</p></blockquote>');
	const parent = editor.locator("p");
	const width = await parent.evaluate(element => parseFloat(getComputedStyle(element).width));
	const levels = Math.floor((width - 80) / 25);
	await selectText(editor, "Nested paragraph", 5);
	for (let index = 0; index < levels; index++) await editor.press("Tab");
	const paragraph = editor.locator("[data-note-indent]");
	const remaining = await paragraph.evaluate(element => parseFloat(getComputedStyle(element).width));
	expect(remaining).toBeGreaterThanOrEqual(80);
	expect(remaining - 25).toBeLessThan(80);
	const html = await editor.innerHTML();
	await editor.press("Tab");
	expect(await editor.innerHTML()).toBe(html);
	await expect(editor).toBeFocused();
});

for (const initial of ["First paragraph", ""]) {
	test(`limit Enter then Shift+Tab keeps the caret in the new ${initial ? "text continuation" : "empty continuation"} paragraph`, async ({ context, page }) => {
		const { editor, app } = await open(context, page, initial);
		await editor.press("Control+End");
		const metrics = await editor.evaluate(element => {
			const style = getComputedStyle(element);
			const font = parseFloat(style.fontSize);
			return {
				levels: Math.floor((parseFloat(style.width) - font * 4) / (font * 1.25)),
				step: font * 1.25, minimum: font * 4,
			};
		});
		for (let index = 0; index < metrics.levels; index++) await editor.press("Tab");
		const paragraphs = editor.locator(".note-paragraph:not(:has(.note-paragraph))");
		const limitBounds = await paragraphs.last().boundingBox();
		const editorBounds = await editor.boundingBox();
		if (!limitBounds || !editorBounds) throw new Error("Missing limited paragraph bounds.");
		expect(limitBounds.x).toBeCloseTo(editorBounds.x + metrics.levels * metrics.step, 1);
		expect(limitBounds.width).toBeGreaterThanOrEqual(metrics.minimum);
		expect(limitBounds.x + limitBounds.width).toBeLessThanOrEqual(editorBounds.x + editorBounds.width + 0.1);
		const limitHTML = await editor.innerHTML();
		await editor.press("Tab");
		expect(await editor.innerHTML()).toBe(limitHTML);
		await editor.press("Enter");
		const first = paragraphs.first();
		const last = paragraphs.last();
		const continuedHTML = await editor.innerHTML();
		const firstHTML = await first.innerHTML();
		const firstBounds = await first.boundingBox();
		const lastBounds = await last.boundingBox();
		if (!firstBounds || !lastBounds) throw new Error("Missing continuation paragraph bounds.");
		await editor.press("Shift+Tab");
		await expect(editor).toBeFocused();
		expect(await last.evaluate(element => {
			const selection = window.getSelection();
			return selection?.isCollapsed && element.contains(selection.focusNode);
		}), await editor.innerHTML()).toBe(true);
		const outdented = await last.boundingBox();
		if (!outdented) throw new Error("Missing outdented continuation.");
		expect(outdented.x).toBeCloseTo(lastBounds.x - metrics.step, 1);
		expect(outdented.y).toBeCloseTo(lastBounds.y, 1);
		expect(await first.boundingBox()).toEqual(firstBounds);
		expect(await first.innerHTML()).toBe(firstHTML);
		const outdentedHTML = await editor.innerHTML();
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(continuedHTML);
		await editor.press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(outdentedHTML);
		await editor.press("Backspace");
		await expect(editor).toBeFocused();
		const twiceOutdented = await last.boundingBox();
		if (!twiceOutdented) throw new Error("Missing repeated outdent bounds.");
		expect(twiceOutdented.x).toBeCloseTo(outdented.x - metrics.step, 1);
		expect(twiceOutdented.y).toBeCloseTo(lastBounds.y, 1);
		expect(await first.innerHTML()).toBe(firstHTML);
		await page.keyboard.insertText("Continued here");
		await expect(last).toHaveText("Continued here");
		expect(await first.innerHTML()).toBe(firstHTML);
		const caret = await characterBounds(editor, "Continued here");
		expect(caret.x).toBeCloseTo(twiceOutdented.x, 1);
		expect(caret.y).toBeCloseTo(twiceOutdented.y, 0);
		await editor.press("Escape");
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		const saved = await editor.innerHTML();
		await page.reload();
		await expect(editor).toHaveJSProperty("innerHTML", saved);
	});
}

test("a legacy empty paragraph outdents to zero with native undo and no residual offset", async ({ context, page }) => {
	const { editor, app } = await open(context, page,
		'<span data-note-indent style="--note-indent-level:3"><br></span>');
	const editorBounds = await editor.boundingBox();
	if (!editorBounds) throw new Error("Missing empty editor bounds.");
	const initial = await editor.innerHTML();
	const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
	await editor.press("Shift+Tab");
	const paragraphs = editor.locator(".note-paragraph:not(:has(.note-paragraph))");
	const twice = await paragraphs.last().boundingBox();
	if (!twice) throw new Error("Missing legacy outdent bounds.");
	expect(twice.x).toBeCloseTo(editorBounds.x + step * 2, 1);
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(initial);
	await editor.press("Control+Shift+z");
	await editor.press("Backspace");
	const once = await paragraphs.last().boundingBox();
	if (!once) throw new Error("Missing single-indent bounds.");
	expect(once.x).toBeCloseTo(editorBounds.x + step, 1);
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	await editor.press("Escape");
	await expect(editor).toHaveJSProperty("innerHTML", "");
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	await editor.dblclick();
	await expect(editor).toBeFocused();
	await page.keyboard.insertText("No indentation");
	expect((await characterBounds(editor, "No indentation")).x).toBeCloseTo(editorBounds.x, 1);
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	await page.reload();
	expect((await characterBounds(editor, "No indentation")).x).toBeCloseTo(editorBounds.x, 1);
});

async function selectText(editor: Locator, text: string, anchor: number, focus = anchor) {
	await editor.evaluate((editor, { text, anchor, focus }) => {
		const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
		const entries: { node: Node; start: number; end: number }[] = [];
		let length = 0;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			entries.push({ node, start: length, end: length + (node.textContent?.length ?? 0) });
			length += node.textContent?.length ?? 0;
		}
		const start = (editor.textContent ?? "").indexOf(text);
		const point = (offset: number) => {
			const absolute = start + offset;
			const entry = entries.find(entry => offset === text.length
				? absolute > entry.start && absolute <= entry.end
				: absolute >= entry.start && absolute < entry.end);
			if (start < 0 || !entry) throw new Error("Missing indentation fixture text.");
			return { node: entry.node, offset: start + offset - entry.start };
		};
		const a = point(anchor);
		const f = point(focus);
		window.getSelection()?.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
	}, { text, anchor, focus });
}

async function characterBounds(editor: Locator, text: string, offset = 0) {
	return editor.evaluate((editor, { text, offset }) => {
		const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
		let remaining = (editor.textContent ?? "").indexOf(text) + offset;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const length = node.textContent?.length ?? 0;
			if (remaining >= length) {
				remaining -= length;
				continue;
			}
			const range = document.createRange();
			range.setStart(node, remaining);
			range.setEnd(node, remaining + 1);
			const rect = range.getBoundingClientRect();
			return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
		}
		throw new Error("Missing indentation fixture character.");
	}, { text, offset });
}

for (const [name, html] of [
	["legacy newlines", `Earlier\n\n${RICH}\nLater`],
	["soft breaks", `Earlier<br><br>${RICH}<br>Later`],
	["nested blocks", `<p>Earlier</p><div><p>${RICH}</p><p>Later</p></div>`],
] as const) {
	test(`Tab indents the triple-click paragraph with ${name}, not neighboring text`, async ({ context, page }) => {
		const { editor, app } = await open(context, page, html);
		const original = await editor.elementHandle();
		const transform = await app.locator("#canvas-items-layer").getAttribute("style");
		const before = await characterBounds(editor, TEXT);
		const earlier = await characterBounds(editor, "Earlier");
		await selectText(editor, TEXT, 45);
		await editor.press("Tab");
		await expect(editor).toBeFocused();
		await expect(editor.locator("[data-note-indent]")).toHaveText(TEXT);
		expect(await editor.locator("b").textContent()).toBe(TEXT.slice(35, 65));
		expect(await editor.locator("font").getAttribute("color")).toBe("#60a5fa");
		const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
		const after = await characterBounds(editor, TEXT);
		expect(after.x - before.x).toBeCloseTo(step, 1);
		expect(after.y).toBeCloseTo(before.y, 1);
		expect(await characterBounds(editor, "Earlier")).toEqual(earlier);
		expect(await app.locator("#canvas-items-layer").getAttribute("style")).toBe(transform);
		expect(await editor.evaluate((element, original) => element === original, original)).toBe(true);
		const last = await characterBounds(editor, TEXT, TEXT.length - 5);
		await page.mouse.click(last.x + 0.1, last.y + last.height / 2, { clickCount: 3 });
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(TEXT);
	});
}

for (const [zoom, embedded] of [[0.5, false], [2, true]] as const) {
	test(`repeated Tab keeps native caret formatting, undo and saved reload at ${zoom * 100}%${embedded ? " embedded" : ""}`, async ({ context, page }) => {
		const initial = `Earlier<br>${RICH}<br>Later`;
		const { editor, app, environment } = await open(context, page, initial, zoom, embedded);
		await selectText(editor, TEXT, 45);
		await editor.press("Tab");
		const once = await editor.innerHTML();
		const onceBounds = await characterBounds(editor, TEXT);
		await editor.press("Tab");
		const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
		expect((await characterBounds(editor, TEXT)).x - onceBounds.x).toBeCloseTo(step * zoom, 1);
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(once);
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(initial);
		await editor.press("Control+Shift+z");
		await editor.press("Control+Shift+z");
		await selectText(editor, TEXT, 45);
		await editor.press("Tab");
		await page.keyboard.insertText("INSERT");
		expect(await editor.locator("b").textContent()).toBe(`${TEXT.slice(35, 45)}INSERT${TEXT.slice(45, 65)}`);
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		const saved = await editor.innerHTML();
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: saved });
		await editor.press("Escape");
		await page.keyboard.press("Control+z");
		await expect(editor).toHaveJSProperty("innerHTML", initial);
		await page.keyboard.press("Control+Shift+z");
		await expect(editor).toHaveJSProperty("innerHTML", saved);
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		await page.reload();
		await expect(editor).toHaveJSProperty("innerHTML", saved);
	});
}

test("Tab preserves backward selection and indents only its focus paragraph", async ({ context, page }) => {
	const { editor } = await open(context, page, "First paragraph<br>Second paragraph");
	await selectText(editor, "First paragraphSecond paragraph", 22, 3);
	const selected = await editor.evaluate(() => window.getSelection()?.toString());
	await editor.press("Tab");
	await expect(editor.locator("[data-note-indent]")).toHaveText("First paragraph");
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
	expect(await editor.evaluate(() => {
		const selection = window.getSelection();
		return selection?.anchorNode?.textContent === "Second paragraph" && selection.focusNode?.textContent === "First paragraph";
	})).toBe(true);
	await expect(editor).toBeFocused();
});

test("Tab indents a middle blank paragraph without adding a line or moving its neighbors", async ({ context, page }) => {
	const { editor } = await open(context, page, "Earlier<br><br>Later");
	const earlier = await characterBounds(editor, "Earlier");
	const later = await characterBounds(editor, "Later");
	await editor.evaluate(element => window.getSelection()?.collapse(element, 2));
	await editor.press("Tab");
	await expect(editor.locator("[data-note-indent]")).toHaveCount(1);
	await expect(editor).toBeFocused();
	expect(await characterBounds(editor, "Earlier")).toEqual(earlier);
	expect(await characterBounds(editor, "Later")).toEqual(later);
	await page.keyboard.insertText("Middle");
	await expect(editor.locator("[data-note-indent]")).toHaveText("Middle");
	expect(await characterBounds(editor, "Later")).toEqual(later);
});

test("native Enter creates another paragraph, and Tab changes only that paragraph's indentation", async ({ context, page }) => {
	const { editor } = await open(context, page, "First paragraph");
	await editor.press("Control+End");
	await editor.press("Tab");
	await editor.press("Enter");
	await page.keyboard.insertText("Second paragraph");
	const first = await characterBounds(editor, "First paragraph");
	const second = await characterBounds(editor, "Second paragraph");
	await editor.press("Tab");
	const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
	expect(await characterBounds(editor, "First paragraph")).toEqual(first);
	expect((await characterBounds(editor, "Second paragraph")).x - second.x).toBeCloseTo(step, 1);
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	expect((await characterBounds(editor, "Second paragraph")).x).toBeCloseTo(second.x, 1);
	expect(await characterBounds(editor, "First paragraph")).toEqual(first);
});

test("Enter retains all indentation levels at the end of rich text", async ({ context, page }) => {
	const { editor, app } = await open(context, page, RICH);
	await selectText(editor, TEXT, TEXT.length);
	await editor.press("Tab");
	await editor.press("Tab");
	await editor.press("Tab");
	const first = await characterBounds(editor, TEXT);
	await editor.press("Enter");
	await page.keyboard.insertText("Continued paragraph");
	expect((await characterBounds(editor, "Continued paragraph")).x, await editor.innerHTML()).toBeCloseTo(first.x, 1);
	await editor.press("Enter");
	await page.keyboard.insertText("Third paragraph");
	expect((await characterBounds(editor, "Third paragraph")).x).toBeCloseTo(first.x, 1);
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	const saved = await editor.innerHTML();
	await page.reload();
	await expect(editor).toHaveJSProperty("innerHTML", saved);
});

test("Shift+Tab and paragraph-start Backspace each remove one level without deleting text", async ({ context, page }) => {
	const { editor } = await open(context, page, `Earlier<br>${RICH}<br>Later`);
	const start = await characterBounds(editor, TEXT);
	await selectText(editor, TEXT, 45);
	await editor.press("Tab");
	await editor.press("Tab");
	await editor.press("Tab");
	const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	expect((await characterBounds(editor, TEXT)).x - start.x).toBeCloseTo(step * 2, 1);
	await selectText(editor, TEXT, 0);
	await editor.press("Backspace");
	expect((await characterBounds(editor, TEXT)).x - start.x).toBeCloseTo(step, 1);
	await editor.press("Backspace");
	expect((await characterBounds(editor, TEXT)).x).toBeCloseTo(start.x, 1);
	expect(await editor.textContent()).toBe(`Earlier${TEXT}Later`);
	await expect(editor.locator("[data-note-indent]")).toHaveCount(0);
});

test("outdent retains backward rich-text selection, native undo and saved canvas history", async ({ context, page }) => {
	const initial = `Earlier<br>${RICH}<br>Later`;
	const { editor, app } = await open(context, page, initial);
	await selectText(editor, TEXT, 45);
	await editor.press("Tab");
	await editor.press("Tab");
	await selectText(editor, TEXT, 70, 40);
	const selected = await editor.evaluate(() => window.getSelection()?.toString());
	const indented = await editor.innerHTML();
	await editor.press("Shift+Tab");
	const outdented = await editor.innerHTML();
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
	expect(await editor.evaluate((_, text) => {
		const selection = window.getSelection();
		return selection?.anchorNode?.textContent === text.slice(65) && selection?.focusNode?.textContent === text.slice(35, 65);
	}, TEXT)).toBe(true);
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(indented);
	await editor.press("Control+Shift+z");
	expect(await editor.innerHTML()).toBe(outdented);
	await editor.press("Escape");
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	await page.keyboard.press("Control+z");
	await expect(editor).toHaveJSProperty("innerHTML", initial);
	await page.keyboard.press("Control+Shift+z");
	await expect(editor).toHaveJSProperty("innerHTML", outdented);
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	await page.reload();
	await expect(editor).toHaveJSProperty("innerHTML", outdented);
});

for (const initial of ["Plain paragraph", ""]) {
	test(`zero-level Shift+Tab preserves ${initial ? "backward selection" : "an empty caret"} without writes or history`, async ({ context, page }) => {
		await installBaselineProbe(context);
		const { editor, app, environment } = await open(context, page, initial);
		const ignoreShiftTab = async () => {
			if (initial) await selectText(editor, initial, 10, 2);
			const before = await editor.evaluateHandle(element => {
				const selection = window.getSelection();
				if (!selection) throw new Error("Missing native note selection.");
				return {
					html: element.innerHTML, anchor: selection.anchorNode, focus: selection.focusNode,
					anchorOffset: selection.anchorOffset, focusOffset: selection.focusOffset,
					inputs: window.notesBaseline.inputs.length, broadcasts: window.notesBaseline.broadcasts,
					storage: window.notesBaseline.storage.length,
				};
			});
			const attempts = environment.attempts.length;
			await editor.press("Shift+Tab");
			await editor.press("Shift+Tab");
			await expect(editor).toBeFocused();
			await page.waitForTimeout(550);
			expect(await editor.evaluate((element, before) => {
				const selection = window.getSelection();
				return element.innerHTML === before.html && selection?.anchorNode === before.anchor &&
					selection?.focusNode === before.focus && selection?.anchorOffset === before.anchorOffset &&
					selection?.focusOffset === before.focusOffset && window.notesBaseline.inputs.length === before.inputs &&
					window.notesBaseline.broadcasts === before.broadcasts && window.notesBaseline.storage.length === before.storage;
			}, before)).toBe(true);
			expect(environment.attempts).toHaveLength(attempts);
			await before.dispose();
		};
		await ignoreShiftTab();
		await editor.press("Tab");
		const indented = await editor.innerHTML();
		await editor.press("Shift+Tab");
		const outdented = await editor.innerHTML();
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		await ignoreShiftTab();
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(indented);
		await editor.press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(outdented);
	});
}

test("paragraph-start Backspace at zero indentation still joins native paragraphs", async ({ context, page }) => {
	const { editor } = await open(context, page, "Earlier<div>Later</div>");
	const earlier = await characterBounds(editor, "Earlier");
	await selectText(editor, "Later", 0);
	await editor.press("Backspace");
	await expect(editor).toHaveText("EarlierLater");
	const later = await characterBounds(editor, "Later");
	expect(later.y).toBeCloseTo(earlier.y, 1);
	expect(later.x).toBeGreaterThan(earlier.x);
	await expect(editor).toBeFocused();
});

test("ordinary Backspace remains native and exhausted Shift+Tab keeps focus", async ({ context, page }) => {
	const { editor } = await open(context, page, "Plain paragraph");
	await editor.press("Control+End");
	await editor.press("Tab");
	const x = (await characterBounds(editor, "Plain")).x;
	await editor.press("Backspace");
	await expect(editor).toHaveText("Plain paragrap");
	expect((await characterBounds(editor, "Plain")).x).toBe(x);
	await selectText(editor, "Plain paragrap", 5, 0);
	await editor.press("Backspace");
	await expect(editor).toHaveText(" paragrap");
	expect((await characterBounds(editor, " paragrap", 1)).x).toBeGreaterThanOrEqual(x);
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
});

test("empty paragraphs outdent one level per Backspace without joining the previous paragraph", async ({ context, page }) => {
	const { editor } = await open(context, page, "Earlier<br><br>Later");
	const later = await characterBounds(editor, "Later");
	await editor.evaluate(element => window.getSelection()?.collapse(element, 2));
	await editor.press("Tab");
	await editor.press("Tab");
	await editor.press("Backspace");
	await editor.press("Backspace");
	await expect(editor).toBeFocused();
	await expect(editor.locator("[data-note-indent]"), await editor.innerHTML()).toHaveCount(0);
	expect(await characterBounds(editor, "Later")).toEqual(later);
	await page.keyboard.insertText("Middle");
	await expect(editor).toHaveText("EarlierMiddleLater");
	expect(await characterBounds(editor, "Later")).toEqual(later);
});

test("legacy nested indentation outdents without losing its existing level or rich text", async ({ context, page }) => {
	const html = `<span data-note-indent><span data-note-indent>${RICH}</span></span>`;
	const { editor } = await open(context, page, html);
	const initial = await editor.innerHTML();
	const before = await characterBounds(editor, TEXT);
	const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
	await selectText(editor, TEXT, 45);
	await editor.press("Shift+Tab");
	expect((await characterBounds(editor, TEXT)).x).toBeCloseTo(before.x - step, 1);
	expect(await editor.locator("b").textContent()).toBe(TEXT.slice(35, 65));
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(initial);
	await editor.press("Control+Shift+z");
	await editor.press("Enter");
	await page.keyboard.insertText("Continued");
	expect((await characterBounds(editor, "Continued")).x).toBeCloseTo(before.x - step, 1);
});

test("outdenting a soft-break paragraph inside a shared indent leaves neighboring paragraphs in place", async ({ context, page }) => {
	const { editor } = await open(context, page, "<span data-note-indent>First<br>Second<br>Third</span>");
	const first = await characterBounds(editor, "First");
	const second = await characterBounds(editor, "Second");
	const third = await characterBounds(editor, "Third");
	await selectText(editor, "Second", 3);
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	const step = await editor.evaluate(element => parseFloat(getComputedStyle(element).fontSize) * 1.25);
	expect((await characterBounds(editor, "Second")).x, await editor.innerHTML()).toBeCloseTo(second.x - step, 1);
	expect((await characterBounds(editor, "Second")).y).toBeCloseTo(second.y, 1);
	expect(await characterBounds(editor, "First")).toEqual(first);
	expect(await characterBounds(editor, "Third")).toEqual(third);
});

test("empty paragraphs keep their indentation and caret-only Bold/Color through typing and reload", async ({ context, page }) => {
	const { editor, app } = await open(context, page, "");
	await app.locator("#bold-action").click();
	await app.locator("#text-color-action").click();
	await app.locator('.text-color-swatch[data-text-color="#60a5fa"]').click();
	await editor.press("Tab");
	await expect(editor.locator("[data-note-indent]")).toHaveCount(1);
	await expect(editor).toBeFocused();
	await page.keyboard.insertText("Typed");
	expect(await editor.evaluate(element => {
		const node = element.querySelector("b, strong");
		return { text: node?.textContent, color: node ? getComputedStyle(node).color : null };
	})).toEqual({ text: "Typed", color: "rgb(96, 165, 250)" });
	await editor.press("Control+a");
	await editor.press("Backspace");
	await editor.press("Tab");
	await editor.press("Escape");
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	const saved = await editor.innerHTML();
	expect(saved).toContain("data-note-indent");
	await page.reload();
	await expect(editor).toHaveJSProperty("innerHTML", saved);
});

test("first list-row Tab and root Shift+Tab keep editing without nesting or writes", async ({ context, page }) => {
	const html = '<ul><li data-note-list-style="checklist" data-note-checked="true">Checked row</li><li>Next row</li></ul>';
	const { editor, environment } = await open(context, page, html);
	await selectText(editor, "Checked row", 3);
	await editor.press("Tab");
	expect(await editor.innerHTML()).toBe(html);
	await editor.press("Shift+Tab");
	expect(await editor.innerHTML()).toBe(html);
	await expect(editor.locator("[data-note-indent]")).toHaveCount(0);
	await expect(editor).toBeFocused();
	expect(environment.attempts).toHaveLength(0);
});

test("Tab cannot indent or save provisional native composition", async ({ context, page }) => {
	const { editor, environment } = await open(context, page, "Plain paragraph");
	await editor.press("Control+End");
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
		await editor.evaluate(element =>
			element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
		await expect(editor.locator("[data-note-indent]")).toHaveCount(0);
		await expect(editor).toBeFocused();
		expect(environment.attempts).toHaveLength(0);
		await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
	} finally {
		await ime.detach();
	}
});

test("rejected native indentation keeps content, focus and selection and shows an explicit error", async ({ context, page }) => {
	const { editor, app, environment } = await open(context, page, "Keep this paragraph");
	await selectText(editor, "Keep this paragraph", 9, 3);
	const selected = await editor.evaluate(() => window.getSelection()?.toString());
	await page.evaluate(() => {
		const execute = document.execCommand.bind(document);
		document.execCommand = (command, ui, value) => command === "insertHTML" ? false : execute(command, ui, value);
	});
	await editor.press("Tab");
	await expect(app.locator("#canvas-source-status")).toHaveText("Could not change the paragraph indentation. Your text has been kept.");
	await expect(editor).toBeFocused();
	expect(await editor.innerHTML()).toBe("Keep this paragraph");
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
	expect(environment.attempts).toHaveLength(0);
});

test("read-only scope blocks even a forged active native note editor", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const editor = page.locator(".note-editor");
	await expect(editor).toHaveText("Shared company note");
	await editor.evaluate(element => {
		if (!(element instanceof HTMLElement)) throw new Error("Missing native note editor.");
		element.contentEditable = "true";
		element.closest(".note")?.classList.add("is-editing");
		element.focus();
		const range = document.createRange();
		range.selectNodeContents(element);
		range.collapse(true);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
	});
	await expect(editor.locator("[data-note-indent]")).toHaveCount(0);
	expect(environment.getCloudWrites()).toHaveLength(0);
});
