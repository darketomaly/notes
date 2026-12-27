import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe } from "./fixtures/baseline-probe";
import { HOST_ORIGIN, NOTES_ORIGIN, SHARED_QUERY, mockNotesEnvironment } from "./fixtures/notes-environment";

test.use({ viewport: { width: 1280, height: 900 } });

async function open(
	context: BrowserContext, page: Page, html: string,
	{ width = 350, zoom = 1, embedded = false, touch = false } = {},
) {
	const document = createBaselineDocument();
	document.camera = { x: 20, y: 20, zoom };
	document.rootBoard.items = [{
		id: "list-indent-note", type: "note", x: 40, y: 120, width, htmlContent: html, typingBold: false,
	}];
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
	const app = embedded ? page.frameLocator("iframe") : page;
	const editor = app.locator(".note-editor");
	if (touch) {
		await editor.tap({ position: { x: 40, y: 10 } });
		await page.waitForTimeout(100);
		await editor.tap({ position: { x: 40, y: 10 } });
	} else await editor.dblclick({ position: { x: 40, y: 10 } });
	await expect(editor).toBeFocused();
	return { app, editor, environment };
}

async function selectText(editor: Locator, text: string, anchor: number, focus = anchor) {
	await editor.evaluate((element, { text, anchor, focus }) => {
		const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
		const entries: { node: Node; start: number; end: number }[] = [];
		let length = 0;
		for (let node = walker.nextNode(); node; node = walker.nextNode()) {
			const start = length;
			length += node.textContent?.length ?? 0;
			entries.push({ node, start, end: length });
		}
		const start = (element.textContent ?? "").indexOf(text);
		const point = (offset: number) => {
			const absolute = start + offset;
			const entry = entries.find(entry => offset === text.length
				? absolute > entry.start && absolute <= entry.end : absolute >= entry.start && absolute < entry.end);
			if (start < 0 || !entry) throw new Error("Missing native list fixture text.");
			return { node: entry.node, offset: absolute - entry.start };
		};
		const a = point(anchor), f = point(focus);
		window.getSelection()?.setBaseAndExtent(a.node, a.offset, f.node, f.offset);
	}, { text, anchor, focus });
}

async function rows(editor: Locator) {
	return editor.locator("li").evaluateAll(elements => elements.map(element => {
		const ownText = (row: Element) => {
			const copy = row.cloneNode(true);
			if (!(copy instanceof Element)) throw new Error("Missing native list row.");
			for (const list of copy.querySelectorAll("ul, ol")) list.remove();
			return copy.textContent?.trim() ?? "";
		};
		const parent = element.parentElement?.parentElement?.closest("li");
		return { text: ownText(element), parent: parent ? ownText(parent) : null };
	}));
}

async function nativeSelection(editor: Locator) {
	return editor.evaluate(() => {
		const selection = window.getSelection();
		return {
			anchor: selection?.anchorNode?.textContent, anchorOffset: selection?.anchorOffset,
			focus: selection?.focusNode?.textContent, focusOffset: selection?.focusOffset,
			collapsed: selection?.isCollapsed,
		};
	});
}

async function expectNumbers(context: BrowserContext, page: Page, expected: string[]) {
	const session = await context.newCDPSession(page);
	try {
		await expect.poll(async () => {
			const { nodes } = await session.send("Accessibility.getFullAXTree");
			return nodes.filter(node => !node.ignored &&
				(node.role?.value === "ListMarker" || node.role?.value === "StaticText") &&
				/^\d+(?:\.\d+)*\.\s$/.test(String(node.name?.value)))
				.map(node => String(node.name?.value)).sort();
		}).toEqual([...expected].sort());
		const snapshot = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: [] });
		const rendered = snapshot.documents.flatMap(document => document.layout.text.map(index => snapshot.strings[index]));
		for (const marker of expected.filter(marker => marker.trim().slice(0, -1).includes("."))) {
			expect(rendered).toContain(marker.trim().slice(0, -1));
		}
	} finally {
		await session.detach();
	}
}

for (const style of ["dash", "bullet", "numbered", "checklist"]) {
	test(`${style} Tab creates a real sublist and retains formatting, checks, native history and saved reload`, async ({ context, page }) => {
		const tag = style === "numbered" ? "ol" : "ul";
		const html = `<${tag}><li data-note-list-style="${style}">Alpha</li>` +
			`<li data-note-list-style="${style}" data-note-checked="true"><b><font color="#60a5fa">Beta</font></b></li>` +
			`<li data-note-list-style="${style}">Gamma</li></${tag}>`;
		const { editor, app } = await open(context, page, html);
		const original = await editor.elementHandle();
		await selectText(editor, "Beta", 2);
		await editor.press("Tab");
		await expect(editor).toBeFocused();
		expect(await rows(editor)).toEqual([
			{ text: "Alpha", parent: null }, { text: "Beta", parent: "Alpha" }, { text: "Gamma", parent: null },
		]);
		await expect(editor.locator(`${tag} > li > ${tag} > li`)).toHaveText("Beta");
		expect(await editor.locator("li").evaluateAll(elements => elements.map(element =>
			[element.getAttribute("data-note-list-style"), element.getAttribute("data-note-checked")]))).toEqual([
			[style, null], [style, "true"], [style, null],
		]);
		expect(await editor.locator("font").getAttribute("color")).toBe("#60a5fa");
		const caret = await nativeSelection(editor);
		expect(await editor.evaluate(() => {
			const selection = window.getSelection();
			return [selection?.focusNode?.textContent, selection?.focusOffset, selection?.isCollapsed];
		})).toEqual(["Beta", 2, true]);
		if (style === "numbered") await expectNumbers(context, page, ["1. ", "1.1. ", "2. "]);
		if (style === "checklist") {
			await expect(app.getByRole("checkbox", { name: "Alpha", exact: true })).not.toBeChecked();
			await expect(app.getByRole("checkbox", { name: "Beta", exact: true })).toBeChecked();
		}
		const nested = await editor.innerHTML();
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(html);
		expect(await nativeSelection(editor)).toEqual(caret);
		await editor.press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(nested);
		expect(await nativeSelection(editor)).toEqual(caret);
		await editor.press("Shift+Tab");
		expect(await editor.innerHTML()).toBe(html);
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(nested);
		await editor.press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(html);
		await selectText(editor, "Beta", 2);
		await editor.press("Tab");
		expect(await editor.evaluate((element, original) => element === original, original)).toBe(true);
		await editor.press("Escape");
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		await page.keyboard.press("Control+z");
		await expect(editor).toHaveJSProperty("innerHTML", html);
		await page.keyboard.press("Control+Shift+z");
		await expect(editor).toHaveJSProperty("innerHTML", nested);
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		await page.reload();
		await expect(editor).toHaveJSProperty("innerHTML", nested);
		if (style === "numbered") await expectNumbers(context, page, ["1. ", "1.1. ", "2. "]);
	});
}

test("numbered children follow the actual parent number, list starts and explicit item values", async ({ context, page }) => {
	const { editor } = await open(context, page,
		"<ol start=3><li>Alpha</li><li value=7>Parent</li><li>Child</li><li>After</li></ol>");
	await selectText(editor, "Child", 2);
	await editor.press("Tab");
	await expectNumbers(context, page, ["3. ", "7. ", "7.1. ", "8. "]);
	await editor.press("Enter");
	await page.keyboard.insertText("Sibling");
	await expectNumbers(context, page, ["3. ", "7. ", "7.1. ", "7.2. ", "8. "]);
});

for (const layout of ["breaks", "paragraphs", "inline formatting"]) {
	test(`mixed checklist nesting preserves ${layout}, other rows and native Undo caret`, async ({ context, page }) => {
		const checklist = '<ul><li data-note-list-style="checklist" data-note-checked="true"><b>Custom cursor</b></li>' +
			'<li data-note-list-style="checklist" data-note-checked="true"><b>Optional frost, pink and demon theme</b></li>' +
			'<li data-note-list-style="checklist"><b>Add center button</b></li></ul>';
		const prefix = layout === "paragraphs"
			? '<div>// Conquer All</div><div><br></div><ul><li data-note-list-style="checklist">Other board</li></ul>' +
				'<div><br></div><div>// Notes tool</div><div><br></div>'
			: '// Conquer All<br><br><ul><li data-note-list-style="checklist">Other board</li></ul>' +
				'<br>// Notes tool<br><br>';
		const content = prefix + checklist + (layout === "paragraphs" ? "<div><br></div>" : "<br>");
		const html = layout === "inline formatting" ? `<font color="#60a5fa">${content}</font>` : content;
		const { editor, app } = await open(context, page, html);
		const before = await editor.innerHTML();
		const expected = await editor.evaluate(element => {
			const copy = element.cloneNode(true);
			if (!(copy instanceof Element)) throw new Error("Missing mixed checklist fixture.");
			const list = copy.querySelectorAll("ul")[1];
			const nested = document.createElement("ul");
			nested.append(list.children[1]);
			list.firstElementChild?.append(nested);
			return copy.innerHTML;
		});
		await editor.getByText("Optional frost, pink and demon theme", { exact: true }).click();
		const caret = await nativeSelection(editor);
		const top = await editor.getByText("Custom cursor", { exact: true }).boundingBox();
		if (!top) throw new Error("Missing first checklist row.");
		await editor.press("Tab");
		expect(await editor.innerHTML()).toBe(expected);
		expect(await nativeSelection(editor)).toEqual(caret);
		expect(await rows(editor)).toEqual([
			{ text: "Other board", parent: null }, { text: "Custom cursor", parent: null },
			{ text: "Optional frost, pink and demon theme", parent: "Custom cursor" },
			{ text: "Add center button", parent: null },
		]);
		expect((await editor.getByText("Custom cursor", { exact: true }).boundingBox())?.y).toBeCloseTo(top.y, 1);
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(before);
		expect(await nativeSelection(editor)).toEqual(caret);
		await editor.press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(expected);
		expect(await nativeSelection(editor)).toEqual(caret);
		await editor.press("Shift+Tab");
		expect(await editor.innerHTML()).toBe(before);
		expect(await nativeSelection(editor)).toEqual(caret);
		await editor.press("Tab");
		await editor.press("Escape");
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		await page.reload();
		await expect(editor).toHaveJSProperty("innerHTML", expected);
	});
}

test("native list Undo and Redo restore backward selections without stealing ordinary typing undo", async ({ context, page }) => {
	const html = "<div>// Notes tool</div><div><br></div><ul><li>Alpha</li><li>Beta</li><li>Gamma</li></ul>";
	const { editor } = await open(context, page, html);
	await selectText(editor, "Beta", 3, 1);
	const selected = await nativeSelection(editor);
	await editor.press("Tab");
	await editor.press("Control+z");
	expect(await nativeSelection(editor)).toEqual(selected);
	expect(await editor.innerHTML()).toBe(html);
	await editor.press("Control+Shift+z");
	expect(await nativeSelection(editor)).toEqual(selected);
	await selectText(editor, "Beta", 2);
	const nested = await editor.innerHTML();
	await page.keyboard.insertText("X");
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(nested);
	expect(await nativeSelection(editor)).toMatchObject({ collapsed: true, focus: "Beta", focusOffset: 2 });
	await editor.press("Control+z");
	expect(await nativeSelection(editor)).toEqual(selected);
	await editor.evaluate(element => {
		const list = element.querySelector("ul");
		if (!list) throw new Error("Missing native list paste fixture.");
		const range = document.createRange();
		range.selectNode(list);
		range.setEnd(list, list.childNodes.length);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
		document.execCommand("insertHTML", false, "<ul><li>Alpha</li><li>Pasted</li><li>Gamma</li></ul>");
	});
	await selectText(editor, "Pasted", 3);
	await page.keyboard.insertText("X");
	await editor.press("Control+z");
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
	expect(await nativeSelection(editor)).not.toEqual(selected);
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toContain("Alpha");
});

test("list nesting retains a native selection crossing its enclosing inline heading", async ({ context, page }) => {
	const html = '<font color="#60a5fa">// Notes tool<br><br><ul><li>Alpha</li><li>Beta</li><li>Gamma</li></ul><br></font>';
	const { editor } = await open(context, page, html);
	await editor.evaluate(element => {
		const heading = element.querySelector("font")?.firstChild;
		const beta = element.querySelectorAll("li")[1].firstChild;
		if (!heading || !beta) throw new Error("Missing mixed inline selection fixture.");
		window.getSelection()?.setBaseAndExtent(heading, 2, beta, 3);
	});
	const selected = await nativeSelection(editor);
	await editor.press("Tab");
	expect(await nativeSelection(editor)).toEqual(selected);
	expect((await rows(editor)).find(row => row.text === "Beta")?.parent).toBe("Alpha");
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
	expect(await nativeSelection(editor)).toEqual(selected);
	await editor.press("Control+Shift+z");
	expect(await nativeSelection(editor)).toEqual(selected);
});

for (const [marked, zoom] of [[true, 0.5], [false, 2]] as const) {
	test(`nested numbered markers grow right at two digits (${marked ? "marked" : "legacy"}, ${zoom * 100}%)`, async ({ context, page }) => {
		const style = marked ? ' data-note-list-style="numbered"' : "";
		const html = `<ol start=3><li${style}>Parent<ol start=9><li${style}>Ninth</li>` +
			`<li${style}>Tenth<ol start=9><li${style}>Grand ninth</li><li${style}>Grand tenth</li>` +
			'</ol><ul><li data-note-list-style="dash">Dash</li><li data-note-list-style="bullet">Bullet</li>' +
			'<li data-note-list-style="checklist">Check</li></ul></li></ol></li></ol>';
		const { editor, environment } = await open(context, page, html, { zoom });
		const before = await editor.innerHTML();
		await expectNumbers(context, page, ["3. ", "3.9. ", "3.10. ", "3.10.9. ", "3.10.10. "]);
		const session = await context.newCDPSession(page);
		try {
			const snapshot = await session.send("DOMSnapshot.captureSnapshot", { computedStyles: [] });
			const markers = snapshot.documents.flatMap(document => {
				const names = document.nodes.nodeName;
				if (!names) throw new Error("Missing native marker node names.");
				const groups = new Map<number, { text: string; left: number; right: number }>();
				document.layout.nodeIndex.forEach((node, index) => {
					if (snapshot.strings[names[node]] !== "::marker") return;
					const [left, , width] = document.layout.bounds[index];
					const marker = groups.get(node) ?? { text: "", left: Infinity, right: -Infinity };
					marker.text += snapshot.strings[document.layout.text[index]] ?? "";
					marker.left = Math.min(marker.left, left);
					marker.right = Math.max(marker.right, left + width);
					groups.set(node, marker);
				});
				return [...groups.values()];
			});
			for (const [nine, ten] of [["3.9. ", "3.10. "], ["3.10.9. ", "3.10.10. "]]) {
				const first = markers.find(marker => marker.text === nine);
				const second = markers.find(marker => marker.text === ten);
				if (!first || !second) throw new Error("Missing rendered native number markers.");
				expect(second.left).toBeCloseTo(first.left, 2);
				expect(second.right).toBeGreaterThan(first.right);
			}
			const root = markers.find(marker => marker.text === "3. ");
			const rootBounds = await editor.locator(":scope > ol > li").boundingBox();
			if (!root || !rootBounds) throw new Error("Missing root numbered-row bounds.");
			expect(root.left).toBeLessThan(rootBounds.x);
			const nonNumbered = markers.filter(marker => marker.text.trim() && !/^\d/.test(marker.text));
			const rowLefts = await editor.locator('li[data-note-list-style="dash"], li[data-note-list-style="bullet"]')
				.evaluateAll(rows => rows.map(row => row.getBoundingClientRect().left));
			expect(nonNumbered).toHaveLength(2);
			nonNumbered.forEach((marker, index) => expect(marker.right).toBeLessThanOrEqual(rowLefts[index] + 0.1));
		} finally {
			await session.detach();
		}
		const textLeft = await editor.locator("ol > li > ol > li").evaluateAll(rows =>
			rows.slice(0, 2).map(row => {
				const text = row.firstChild;
				if (!text) throw new Error("Missing native numbered-row text.");
				const range = document.createRange();
				range.selectNodeContents(text);
				return range.getBoundingClientRect().left;
			}));
		expect(textLeft[1]).toBeGreaterThan(textLeft[0]);
		expect(await editor.innerHTML()).toBe(before);
		await expect(editor).toBeFocused();
		expect(environment.attempts).toHaveLength(0);
	});
}

test("numbered grandchildren continue natively and empty Backspace outdents one level without leaving the list", async ({ context, page }) => {
	const { editor } = await open(context, page,
		"<ol><li>Alpha</li><li>Parent</li><li>Child</li><li>Grandchild</li><li>After</li></ol>");
	await selectText(editor, "Child", 5);
	await editor.press("Tab");
	await selectText(editor, "Grandchild", 10);
	await editor.press("Tab");
	await editor.press("Tab");
	await expectNumbers(context, page, ["1. ", "2. ", "2.1. ", "2.1.1. ", "3. "]);
	await editor.press("Enter");
	await page.keyboard.insertText("Sibling");
	await expectNumbers(context, page, ["1. ", "2. ", "2.1. ", "2.1.1. ", "2.1.2. ", "3. "]);
	await editor.press("Enter");
	await editor.press("Backspace");
	expect((await rows(editor)).find(row => row.text === "")?.parent).toBe("Parent");
	await editor.press("Backspace");
	expect((await rows(editor)).find(row => row.text === "")?.parent).toBeNull();
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	await page.keyboard.insertText("Outdented");
	expect((await rows(editor)).find(row => row.text === "Outdented")?.parent).toBeNull();
});

test("outdent carries children and following siblings without reordering text or losing markers", async ({ context, page }) => {
	const html = "<ol><li>Parent<ol><li>First</li><li>Middle<ol><li>Grandchild</li></ol></li>" +
		"<li>Last</li></ol></li><li>After</li></ol>";
	const { editor } = await open(context, page, html);
	const before = await editor.textContent();
	await selectText(editor, "Middle", 0);
	await editor.press("Backspace");
	expect(await rows(editor)).toEqual([
		{ text: "Parent", parent: null }, { text: "First", parent: "Parent" },
		{ text: "Middle", parent: null }, { text: "Grandchild", parent: "Middle" },
		{ text: "Last", parent: "Middle" }, { text: "After", parent: null },
	]);
	expect(await editor.textContent()).toBe(before);
	await expectNumbers(context, page, ["1. ", "1.1. ", "2. ", "2.1. ", "2.2. ", "3. "]);
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
});

test("mixed markers stay on their own rows and native legacy sibling sublists normalize only on formatting", async ({ context, page }) => {
	const html = '<ul><li data-note-list-style="bullet">Parent</li><ul><li data-note-list-style="checklist" ' +
		'data-note-checked="true">Child</li></ul><li data-note-list-style="dash">Target</li></ul>';
	const { editor } = await open(context, page, html);
	await selectText(editor, "Target", 2);
	await editor.press("Tab");
	await expect(editor.locator("ul > ul")).toHaveCount(0);
	expect(await rows(editor)).toEqual([
		{ text: "Parent", parent: null }, { text: "Child", parent: "Parent" }, { text: "Target", parent: "Parent" },
	]);
	expect(await editor.locator("li").evaluateAll(elements => elements.map(element =>
		[element.getAttribute("data-note-list-style"), element.getAttribute("data-note-checked")]))).toEqual([
		["bullet", null], ["checklist", "true"], ["dash", null],
	]);
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
});

for (const [width, zoom, embedded] of [[170, 0.5, false], [350, 1, false], [500, 2, true]] as const) {
	test(`list Tab respects live text width at ${width}px and ${zoom * 100}%${embedded ? " embedded" : ""}`, async ({ context, page }) => {
		await installBaselineProbe(context);
		let chain = "<li>Deepest</li>";
		for (let level = 22; level >= 0; level--) chain = `<li>Parent ${level}<ul>${chain}</ul></li>`;
		const { editor, app, environment } = await open(context, page, `<ul>${chain}<li>Target</li></ul>`,
			{ width, zoom, embedded });
		await selectText(editor, "Target", 3);
		const metrics = await editor.locator("li").last().evaluate(element => {
			const font = parseFloat(getComputedStyle(element).fontSize);
			return { width: parseFloat(getComputedStyle(element).width), step: font * 1.25, minimum: font * 4 };
		});
		const levels = Math.floor((metrics.width - metrics.minimum) / metrics.step);
		for (let level = 0; level < levels; level++) await editor.press("Tab");
		const target = editor.locator("li").last();
		const bounds = await target.boundingBox();
		const editorBounds = await editor.boundingBox();
		if (!bounds || !editorBounds) throw new Error("Missing native list bounds.");
		expect(bounds.width).toBeGreaterThanOrEqual(metrics.minimum * zoom - 0.1);
		expect(bounds.x + bounds.width).toBeLessThanOrEqual(editorBounds.x + editorBounds.width + 0.1);
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		const before = await editor.innerHTML();
		const attempts = environment.attempts.length;
		const input = await editor.evaluate(() => window.notesBaseline.inputs.length);
		await editor.press("Tab");
		await editor.press("Tab");
		await expect(editor).toBeFocused();
		expect(await editor.innerHTML()).toBe(before);
		await page.waitForTimeout(550);
		expect(environment.attempts).toHaveLength(attempts);
		expect(await editor.evaluate(() => window.notesBaseline.inputs.length)).toBe(input);
		await editor.press("Shift+Tab");
		expect(await target.evaluate(element => parseFloat(getComputedStyle(element).width)))
			.toBeCloseTo(bounds.width / zoom + metrics.step, 1);
	});
}

test("unavailable parents and zero-level outdent preserve selection and produce no input or saves", async ({ context, page }) => {
	await installBaselineProbe(context);
	const html = "<ul><li>First</li><li>Second</li></ul>";
	const { editor, environment } = await open(context, page, html);
	await selectText(editor, "First", 4, 1);
	const before = await editor.evaluate(() => ({
		text: window.getSelection()?.toString(), anchor: window.getSelection()?.anchorOffset,
		focus: window.getSelection()?.focusOffset, inputs: window.notesBaseline.inputs.length,
		broadcasts: window.notesBaseline.broadcasts, storage: window.notesBaseline.storage.length,
	}));
	await editor.press("Tab");
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	expect(await editor.innerHTML()).toBe(html);
	await page.waitForTimeout(550);
	expect(await editor.evaluate(() => ({
		text: window.getSelection()?.toString(), anchor: window.getSelection()?.anchorOffset,
		focus: window.getSelection()?.focusOffset, inputs: window.notesBaseline.inputs.length,
		broadcasts: window.notesBaseline.broadcasts, storage: window.notesBaseline.storage.length,
	}))).toEqual(before);
	expect(environment.attempts).toHaveLength(0);
});

for (const [name, html] of [
	["a narrower existing sublist", '<ul><li>Parent<ul style="padding-inline-start:80px"><li>Existing</li></ul></li><li>Target</li></ul>'],
	["the moved row's descendants", "<ul><li>Parent</li><li>Target<ul><li>Child<ul><li>Grandchild<ul><li>Great</li></ul></li></ul></li></ul></li></ul>"],
	["previously indented paragraph content", '<ul><li>Parent</li><li><span class="note-paragraph" data-note-indent-root data-note-indent style="--note-indent-level:3">Target</span></li></ul>'],
] as const) {
	test(`Tab preserves usable width for ${name}`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page, html, { width: 170 });
		await selectText(editor, "Target", 2);
		const before = await editor.innerHTML();
		await editor.press("Tab");
		await expect(editor).toBeFocused();
		expect(await editor.innerHTML()).toBe(before);
		expect(environment.attempts).toHaveLength(0);
	});
}

test("list nesting preserves caret-only rich typing and ordinary native text undo", async ({ context, page }) => {
	const html = '<ul><li>Alpha</li><li><b><font color="#60a5fa">Beta</font></b></li></ul>';
	const { editor } = await open(context, page, html);
	await selectText(editor, "Beta", 2);
	await editor.press("Tab");
	const nested = await editor.innerHTML();
	await page.keyboard.insertText("X");
	await expect(editor.locator("b font")).toHaveText("BeXta");
	expect(await editor.locator("font").getAttribute("color")).toBe("#60a5fa");
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(nested);
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
});

test("empty-parent replacement restores original list attributes through native undo and redo", async ({ context, page }) => {
	const html = '<ul class="kept-list" style="padding-inline-start:25px" contenteditable="true">' +
		'<li data-note-list-style="checklist"><br><ul><li data-note-list-style="checklist" ' +
		'data-note-checked="true">Child</li><li data-note-list-style="checklist"><br></li></ul></li></ul>';
	const { editor } = await open(context, page, html);
	await editor.evaluate(element => window.getSelection()?.collapse(element.querySelectorAll("li")[2], 0));
	await editor.press("Shift+Tab");
	await expect(editor).toBeFocused();
	expect((await rows(editor)).filter(row => !row.text).map(row => row.parent)).toEqual([null, null]);
	const root = editor.locator("ul").first();
	await expect(root).toHaveAttribute("style", "padding-inline-start:25px");
	expect(await root.getAttribute("contenteditable")).not.toBe("false");
	const outdented = await editor.innerHTML();
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
	await editor.press("Control+Shift+z");
	expect(await editor.innerHTML()).toBe(outdented);
});

for (const style of ["dash", "bullet", "numbered", "checklist"]) {
	test(`empty nested ${style} Enter outdents once before the native root exit`, async ({ context, page }) => {
		const tag = style === "numbered" ? "ol" : "ul";
		const html = `<${tag}><li data-note-list-style="${style}">Parent<${tag}>` +
			`<li data-note-list-style="${style}">Child</li><li data-note-list-style="${style}"><br></li>` +
			`</${tag}></li><li data-note-list-style="${style}">After</li></${tag}>`;
		const { editor } = await open(context, page, html);
		await editor.evaluate(element => window.getSelection()?.collapse(element.querySelectorAll("li")[2], 0));
		await editor.press("Enter");
		await expect(editor).toBeFocused();
		expect((await rows(editor)).map(row => [row.text, row.parent])).toEqual([
			["Parent", null], ["Child", "Parent"], ["", null], ["After", null],
		]);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => row.getAttribute("data-note-list-style"))))
			.toEqual([style, style, style, style]);
		expect(await editor.locator("ul > ul, ul > ol, ol > ul, ol > ol").count()).toBe(0);
		await editor.press("Control+z");
		expect(await editor.innerHTML()).toBe(html);
		await editor.press("Control+Shift+z");
		await editor.evaluate(element => window.getSelection()?.collapse(element.querySelectorAll("li")[2], 0));
		await editor.press("Enter");
		expect(await editor.locator("li").count()).toBe(3);
	});
}

test("list indentation changes only the focus row and preserves backward native selection", async ({ context, page }) => {
	const { editor } = await open(context, page, "<ul><li>Alpha</li><li><b>Beta</b></li><li>Gamma</li></ul>");
	await selectText(editor, "BetaGamma", 7, 2);
	const selected = await editor.evaluate(() => window.getSelection()?.toString());
	await editor.press("Tab");
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
	expect(await editor.evaluate(() => {
		const selection = window.getSelection();
		return [selection?.anchorNode?.textContent, selection?.anchorOffset, selection?.focusNode?.textContent, selection?.focusOffset];
	})).toEqual(["Gamma", 3, "Beta", 2]);
	expect((await rows(editor)).find(row => row.text === "Beta")?.parent).toBe("Alpha");
	expect((await rows(editor)).find(row => row.text === "Gamma")?.parent).toBeNull();
	await editor.press("Shift+Tab");
	expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
});

for (const failure of ["rejected", "throwing"]) {
	test(`${failure} native list insertion keeps HTML, selection and focus with an explicit error`, async ({ context, page }) => {
		const html = '<ul style="padding-inline-start:25px" contenteditable="true"><li>Alpha</li><li>Beta</li></ul>';
		const { editor, app, environment } = await open(context, page, html);
		await selectText(editor, "Beta", 3, 1);
		const selected = await editor.evaluate(() => window.getSelection()?.toString());
		await page.evaluate(failure => {
			const execute = document.execCommand.bind(document);
			document.execCommand = (command, ui, value) => {
				if (command !== "insertHTML") return execute(command, ui, value);
				if (failure === "throwing") throw new Error("Native insertion unavailable.");
				return false;
			};
		}, failure);
		await editor.press("Tab");
		await expect(app.locator("#canvas-source-status")).toHaveText("Could not change the list indentation. Your text has been kept.");
		expect(await editor.innerHTML()).toBe(html);
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
		await expect(editor).toBeFocused();
		expect(environment.attempts).toHaveLength(0);
	});
}

test("an unexpected native row replacement reports its changed state and remains undoable", async ({ context, page }) => {
	const html = "<ul><li>Alpha</li><li>Beta</li></ul>";
	const { editor, app } = await open(context, page, html);
	await selectText(editor, "Beta", 2);
	await page.evaluate(() => {
		const execute = document.execCommand.bind(document);
		document.execCommand = (command, ui, value) => execute(command, ui,
			command === "insertHTML" ? "<ul><li>Alpha</li></ul>" : value);
	});
	await editor.press("Tab");
	await expect(app.locator("#canvas-source-status"))
		.toHaveText("The list changed, but its native selection could not be restored.");
	await expect(editor.locator("li")).toHaveCount(1);
	await editor.press("Control+z");
	expect(await editor.innerHTML()).toBe(html);
	await expect(editor).toBeFocused();
});

test("composition cannot mutate list nesting", async ({ context, page }) => {
	const html = "<ul><li>Alpha</li><li>Beta</li></ul>";
	const { editor } = await open(context, page, html);
	await selectText(editor, "Beta", 4);
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
		await editor.evaluate(element => element.dispatchEvent(new KeyboardEvent("keydown",
			{ key: "Tab", bubbles: true, cancelable: true })));
		await expect(editor.locator("li > ul")).toHaveCount(0);
		await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
	} finally {
		await ime.detach();
	}
});

test("read-only scope blocks list commands even with a forged editable DOM", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const editor = page.locator(".note-editor");
	await expect(editor).toHaveText("Shared company note");
	await editor.evaluate(element => {
		if (!(element instanceof HTMLElement)) throw new Error("Missing viewer note.");
		element.innerHTML = "<ul><li>Alpha</li><li>Beta</li></ul>";
		element.contentEditable = "true";
		element.closest(".note")?.classList.add("is-editing");
		element.focus();
		const text = element.querySelectorAll("li")[1].firstChild;
		window.getSelection()?.collapse(text, 2);
		element.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
	});
	await expect(editor.locator("li > ul")).toHaveCount(0);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test.describe("touch list nesting", () => {
	test.use({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
	test("checked rows and empty continuation retain native editing, checkbox alignment and Done saving", async ({ context, page }) => {
		const { editor, app } = await open(context, page,
			'<ul><li data-note-list-style="checklist"><br></li><li data-note-list-style="checklist" ' +
			'data-note-checked="true">Child</li></ul>', { touch: true });
		await selectText(editor, "Child", 5);
		await editor.press("Tab");
		await expect(app.getByRole("checkbox", { name: "Child", exact: true })).toBeChecked();
		const parent = app.getByRole("checkbox", { name: "Checklist item", exact: true });
		const child = app.getByRole("checkbox", { name: "Child", exact: true });
		const parentBounds = await parent.boundingBox(), childBounds = await child.boundingBox();
		if (!parentBounds || !childBounds) throw new Error("Missing nested checklist controls.");
		expect(childBounds.x).toBeGreaterThan(parentBounds.x);
		expect(childBounds.y).toBeGreaterThan(parentBounds.y);
		await editor.press("Enter");
		await expect(app.getByRole("checkbox", { name: "Checklist item", exact: true })).toHaveCount(2);
		await editor.press("Backspace");
		await expect(editor).toBeFocused();
		expect((await rows(editor)).filter(row => row.text === "").map(row => row.parent),
			await editor.innerHTML()).toEqual([null, null]);
		await page.keyboard.insertText("Root again");
		await app.locator("#editing-done-action").tap();
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		const saved = await editor.innerHTML();
		await page.reload();
		await expect(editor).toHaveJSProperty("innerHTML", saved);
		await expect(app.getByRole("checkbox", { name: "Child", exact: true })).toBeChecked();
	});
});
