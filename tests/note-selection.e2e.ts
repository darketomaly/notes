import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { NOTES_ORIGIN } from "./fixtures/notes-environment";

test.use({ viewport: { width: 1280, height: 900 } });

const TARGET_TEXT = "Select only this line, not the earlier paragraphs. This paragraph wraps so its second visual line must retain the correct selection boundary.";
const NOTE_HTML = [
	"Earlier text must not be selected.\n\n",
	"<span style='color: #60a5fa'>Another heading</span>\n\n",
	`<span>${TARGET_TEXT.slice(0, 55)}</span><b>${TARGET_TEXT.slice(55)}</b>`,
	"\nLater text must not be selected either.",
].join("");

async function open(context: BrowserContext, page: Page, zoom = 1, html = NOTE_HTML, height = 300) {
	const document = createBaselineDocument();
	document.camera = { x: 20, y: 20, zoom };
	document.rootBoard.items = [{
		id: "selection-note", type: "note", x: 60, y: 110, width: 540, height,
		htmlContent: html, typingBold: false,
	}];
	const environment = await mockBaselineEnvironment(context, document);
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	const editor = page.locator(".note-editor");
	await editor.dblclick();
	await expect(editor).toBeFocused();
	return { editor, environment };
}

async function textPoint(editor: Locator, offset: number, text = TARGET_TEXT) {
	return editor.evaluate((element, { offset, text }) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		const nodes: { node: Node; start: number; end: number }[] = [];
		let length = 0;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const start = length;
			length += node.textContent?.length ?? 0;
			nodes.push({ node, start, end: length });
		}
		const start = (element.textContent ?? "").indexOf(text);
		if (start < 0) throw new Error("Missing selection fixture text.");
		const rectAt = (offset: number) => {
			const entry = nodes.find(entry => start + offset >= entry.start && start + offset < entry.end);
			if (!entry) throw new Error("Missing selection fixture character.");
			const range = document.createRange();
			range.setStart(entry.node, start + offset - entry.start);
			range.setEnd(entry.node, start + offset - entry.start + 1);
			return range.getBoundingClientRect();
		};
		const rect = rectAt(offset);
		let lineStart = offset;
		let lineEnd = offset + 1;
		while (lineStart > 0 && Math.abs(rectAt(lineStart - 1).top - rect.top) < 1) lineStart--;
		while (lineEnd < text.length && Math.abs(rectAt(lineEnd).top - rect.top) < 1) lineEnd++;
		return { x: rect.left + 0.1, y: rect.top + rect.height / 2, top: rect.top, bottom: rect.bottom, lineStart, lineEnd };
	}, { offset, text });
}

for (const zoom of [0.5, 1, 2]) {
	for (const side of ["left", "right"] as const) {
		test(`outside ${side} mouse drag follows the wrapped visual row at ${zoom * 100}%`, async ({ context, page }) => {
			const { editor, environment } = await open(context, page, zoom);
			const html = await editor.innerHTML();
			const transform = await page.locator("#canvas-items-layer").evaluate(element => element.style.transform);
			const note = await page.locator(".note").boundingBox();
			if (!note) throw new Error("Missing selection fixture note.");
			const offset = TARGET_TEXT.length - 8;
			const start = await textPoint(editor, offset);
			expect(start.lineStart).toBeGreaterThan(0);
			await page.mouse.move(start.x, start.y);
			await page.mouse.down();
			const anchor = await editor.evaluate(() => {
				const selection = window.getSelection();
				return { text: selection?.anchorNode?.textContent, offset: selection?.anchorOffset };
			});
			const outsideX = side === "left" ? note.x - 30 : note.x + note.width + 30;
			const expected = side === "left" ? TARGET_TEXT.slice(start.lineStart, offset) : TARGET_TEXT.slice(offset, start.lineEnd);
			await page.mouse.move(outsideX, start.y, { steps: 12 });
			await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toBe(expected);
			if (zoom === 1 && side === "left") {
				const inside = await textPoint(editor, offset - 2);
				await page.mouse.move(inside.x, inside.y, { steps: 3 });
				await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toBe(TARGET_TEXT.slice(offset - 2, offset));
				await page.mouse.move(outsideX, start.y, { steps: 8 });
				await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toBe(expected);
			}
			await page.mouse.up();
			await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toBe(expected);
			expect(await editor.evaluate(() => {
				const selection = window.getSelection();
				return { text: selection?.anchorNode?.textContent, offset: selection?.anchorOffset };
			})).toEqual(anchor);
			await expect(editor).toBeFocused();
			expect(await editor.innerHTML()).toBe(html);
			expect(await page.locator("#canvas-items-layer").evaluate(element => element.style.transform)).toBe(transform);
			expect(environment.attempts).toHaveLength(0);
			expect((await readBaselineProbe(page)).broadcasts).toBe(0);
			await editor.press("ArrowRight");
			const inside = await textPoint(editor, offset - 2);
			await page.mouse.move(inside.x, inside.y);
			await page.mouse.down();
			await page.mouse.move(start.x, start.y, { steps: 3 });
			await page.mouse.up();
			expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(TARGET_TEXT.slice(offset - 2, offset));
		});
	}
}

test("horizontal selection in a scrolled fixed-height note retains native scroll and keyboard selection", async ({ context, page }) => {
	const html = `<div>${"Earlier paragraph<br>".repeat(20)}</div><div>${TARGET_TEXT}</div><div>${"Later paragraph<br>".repeat(20)}</div>`;
	const { editor, environment } = await open(context, page, 1, html, 150);
	await editor.evaluate(element => {
		const target = element.children[1];
		if (!(target instanceof HTMLElement)) throw new Error("Missing scrolled paragraph.");
		element.scrollTop = target.offsetTop - 10;
	});
	const before = await editor.evaluate(element => element.scrollTop);
	const start = await textPoint(editor, TARGET_TEXT.length - 8);
	const box = await editor.boundingBox();
	if (!box) throw new Error("Missing scrolled editor.");
	expect(start.y).toBeGreaterThan(box.y);
	expect(start.y).toBeLessThan(box.y + box.height);
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(box.x - 30, start.y, { steps: 8 });
	await page.mouse.up();
	await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString()))
		.toBe(TARGET_TEXT.slice(start.lineStart, TARGET_TEXT.length - 8));
	expect(await editor.evaluate(element => element.scrollTop)).toBe(before);
	await editor.press("Control+Home");
	await editor.press("Control+Shift+End");
	expect(await editor.evaluate(element => window.getSelection()?.toString().replaceAll("\n", "") ===
		element.textContent?.replaceAll("\n", ""))).toBe(true);
	await page.mouse.click(start.x, start.y, { clickCount: 3 });
	expect(await editor.evaluate(element => {
		const selection = window.getSelection();
		return selection?.getRangeAt(0).commonAncestorContainer === element;
	})).toBe(true);
	expect(environment.attempts).toHaveLength(0);
});

test("dragging above a fixed-height editor retains native vertical selection autoscroll", async ({ context, page }) => {
	const html = `<div>${"Earlier paragraph<br>".repeat(20)}</div><div>${TARGET_TEXT}</div><div>${"Later paragraph<br>".repeat(20)}</div>`;
	const { editor, environment } = await open(context, page, 1, html, 150);
	await editor.evaluate(element => {
		const target = element.children[1];
		if (!(target instanceof HTMLElement)) throw new Error("Missing scrolled paragraph.");
		element.scrollTop = target.offsetTop - 10;
	});
	const before = await editor.evaluate(element => element.scrollTop);
	const start = await textPoint(editor, TARGET_TEXT.length - 8);
	const box = await editor.boundingBox();
	if (!box) throw new Error("Missing scrolled editor.");
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(box.x + 40, box.y - 30, { steps: 8 });
	await expect.poll(() => editor.evaluate(element => element.scrollTop)).toBeLessThan(before);
	await page.mouse.up();
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toContain("Earlier paragraph");
	await expect(editor).toBeFocused();
	expect(environment.attempts).toHaveLength(0);
});

for (const zoom of [0.5, 1, 2]) {
	test(`downward selection beside a note includes the pointed line's lower half at ${zoom * 100}%`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page, zoom);
		const html = await editor.innerHTML();
		const start = await textPoint(editor, 5, "Earlier text must not be selected.");
		const target = await textPoint(editor, TARGET_TEXT.length - 8);
		const box = await editor.boundingBox();
		if (!box) throw new Error("Missing selection fixture editor.");
		await page.mouse.move(start.x, start.y);
		await page.mouse.down();
		await page.mouse.move(box.x - 30, target.bottom - 1, { steps: 12 });
		await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toMatch(/selection boundary\.$/);
		await page.mouse.up();
		await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toMatch(/selection boundary\.$/);
		expect(await editor.evaluate(() => window.getSelection()?.toString())).not.toContain("Later text");
		await expect(editor).toBeFocused();
		expect(await editor.innerHTML()).toBe(html);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	});
}

test("selection continues to the final text near and far below a non-overflowing editor", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	const html = await editor.innerHTML();
	const start = await textPoint(editor, 5, "Earlier text must not be selected.");
	const box = await editor.boundingBox();
	if (!box) throw new Error("Missing selection fixture editor.");
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	for (const distance of [4, 30, 250]) {
		await page.mouse.move(box.x - 30, box.y + box.height + distance, { steps: 8 });
		await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toMatch(/Later text must not be selected either\.$/);
	}
	await page.mouse.up();
	await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toMatch(/Later text must not be selected either\.$/);
	await expect(editor).toBeFocused();
	expect(await editor.innerHTML()).toBe(html);
	expect(environment.attempts).toHaveLength(0);
});

test("dragging below an overflowing editor retains native autoscroll and grows the selection", async ({ context, page }) => {
	const html = `<div>${"Earlier paragraph<br>".repeat(20)}</div><div>${TARGET_TEXT}</div><div>${"Later paragraph<br>".repeat(20)}</div>`;
	const { editor, environment } = await open(context, page, 1, html, 150);
	await editor.evaluate(element => {
		const target = element.children[1];
		if (!(target instanceof HTMLElement)) throw new Error("Missing scrolled paragraph.");
		element.scrollTop = target.offsetTop - 10;
	});
	const before = await editor.evaluate(element => element.scrollTop);
	const start = await textPoint(editor, 5);
	const box = await editor.boundingBox();
	if (!box) throw new Error("Missing scrolled editor.");
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(box.x + 40, box.y + box.height + 100, { steps: 8 });
	await expect.poll(() => editor.evaluate(element => element.scrollTop)).toBeGreaterThan(before + box.height);
	await expect.poll(() => editor.evaluate(() => window.getSelection()?.toString())).toContain("Later paragraph");
	await page.mouse.up();
	await expect(editor).toBeFocused();
	expect(environment.attempts).toHaveLength(0);
});
