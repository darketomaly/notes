import { expect, test, type BrowserContext, type Locator, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { simulateKeyboard } from "./fixtures/keyboard-viewport";
import {
	createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY,
} from "./fixtures/notes-environment";

test.use({ viewport: { width: 1024, height: 900 } });

const formats = [
	{ style: "dash", label: "Dash", tag: "ul", marker: '"-  "' },
	{ style: "bullet", label: "Bullet", tag: "ul", marker: "disc" },
	{ style: "numbered", label: "Numbered", tag: "ol", marker: "decimal" },
	{ style: "checklist", label: "Checklist", tag: "ul", marker: "none" },
];

async function open(context: BrowserContext, page: Page, html = "Alpha Beta Gamma", embedded = false) {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [{
		id: "list-note", type: "note", x: 30, y: 170, width: 280, htmlContent: html, typingBold: false,
	}, {
		id: "list-group", type: "group", title: "Child", x: 600, y: 170,
		board: { id: "list-child", title: "Child", items: [], connections: [] },
	}];
	await page.clock.install();
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
	const app = embedded ? page.frameLocator("iframe") : page;
	const editor = app.locator('[data-item-id="list-note"] .note-editor');
	await editor.dblclick();
	await expect(editor).toBeFocused();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	await editor.press("Control+End");
	return { app, editor, environment };
}

async function selectContents(element: Locator, backward = false) {
	await element.evaluate((element, backward) => {
		const range = document.createRange();
		range.selectNodeContents(element);
		const selection = window.getSelection();
		if (!selection) throw new Error("Missing native selection.");
		selection.setBaseAndExtent(
			backward ? range.endContainer : range.startContainer, backward ? range.endOffset : range.startOffset,
			backward ? range.startContainer : range.endContainer, backward ? range.startOffset : range.endOffset,
		);
	}, backward);
}

async function clickHidden(button: Locator) {
	await button.evaluate(element => {
		if (!(element instanceof HTMLButtonElement)) throw new Error("Missing formatting button.");
		element.click();
	});
}

for (const viewport of [{ width: 1024, height: 900 }, { width: 390, height: 844 }]) {
	test(`List choices and Default color match Invite height at ${viewport.width}px`, async ({ page, context }) => {
		await page.setViewportSize(viewport);
		const { app, editor, environment } = await open(context, page);
		await page.clock.resume();
		await app.locator("#share-invite-button").click();
		await expect(app.locator("#share-invite-popover")).toBeVisible();
		await app.locator("#share-invite-popover").evaluate(async element => {
			await Promise.all(element.getAnimations().map(animation => animation.finished));
		});
		const height = await app.locator("#share-invite-cancel-action").evaluate(element =>
			element.getBoundingClientRect().height);
		await app.locator("#share-invite-cancel-action").click();
		await editor.dblclick();
		await expect(editor).toBeFocused();
		await selectContents(editor, true);
		const selected = await editor.evaluate(() => window.getSelection()?.toString());
		await app.locator("#text-list-menu-action").click();
		await expect(app.locator("#text-list-menu")).toBeVisible();
		expect(await app.locator("#text-list-menu button").evaluateAll(elements => elements.map(element => ({
			style: element.getAttribute("data-note-list-style"), height: element.getBoundingClientRect().height,
		})))).toEqual(formats.map(format => ({ style: format.style, height })));
		if (viewport.width === 390) expect(height).toBeGreaterThanOrEqual(44);
		await page.keyboard.press("Escape");
		await expect(editor).toBeFocused();
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
		await app.locator("#text-color-action").click();
		await expect(app.locator("#text-color-picker")).toBeVisible();
		expect(await app.locator(".text-color-default").evaluate(element =>
			element.getBoundingClientRect().height)).toBe(height);
		expect(await app.locator(".text-color-swatch").evaluateAll(elements => elements.every(element => {
			const bounds = element.getBoundingClientRect();
			return bounds.width >= 44 && bounds.height >= 44;
		}))).toBe(true);
		await page.keyboard.press("Escape");
		await expect(editor).toBeFocused();
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
		expect(environment.attempts).toHaveLength(0);
	});
}

for (const id of ["text-list-action", "text-list-menu-action"]) {
	test(`double-clicking ${id}'s SVG does not create a canvas note`, async ({ page, context }) => {
		const { app, editor, environment } = await open(context, page);
		const button = app.locator(`#${id}`);
		await button.locator("svg").dblclick();
		await expect(app.locator(".note")).toHaveCount(1);
		await expect(editor).toBeFocused();
		await expect(editor).toHaveText("Alpha Beta Gamma");
		await expect(editor.locator("li")).toHaveCount(0);
		await expect(app.locator("#text-list-menu")).toBeHidden();
		if (id === "text-list-action") {
			await button.click();
			await expect(editor.locator("ul > li")).toHaveText(["Alpha Beta Gamma"]);
		} else {
			await page.clock.runFor(2_500);
			expect(environment.attempts).toHaveLength(0);
			await button.click();
			await expect(app.locator("#text-list-menu")).toBeVisible();
			await page.keyboard.press("Escape");
		}
		await app.locator("#canvas").dblclick({ position: { x: 850, y: 500 } });
		await expect(app.locator(".note")).toHaveCount(2);
	});
}

for (const { style, label, tag, marker } of formats) {
	test(`${label} toolbar choice formats selected paragraphs, continues and saves one canvas edit`, async ({ page, context }) => {
		const initial = '<b>Alpha</b><div><font color="#60a5fa">Beta</font></div><div>Gamma</div>';
		const { app, editor, environment } = await open(context, page, initial);
		await selectContents(editor, true);
		const selected = await editor.evaluate(() => window.getSelection()?.toString());
		await app.locator("#text-list-menu-action").click();
		await app.getByRole("menuitemradio", { name: label, exact: true }).click();
		await expect(editor).toBeFocused();
		await expect(editor.locator(`${tag} > li`)).toHaveText(["Alpha", "Beta", "Gamma"]);
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe(selected);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => ({
			style: row.getAttribute("data-note-list-style"), marker: getComputedStyle(row).listStyleType,
		})))).toEqual(Array.from({ length: 3 }, () => ({ style, marker })));
		expect(await editor.getByText("Alpha", { exact: true }).evaluate(element => Number(getComputedStyle(element).fontWeight) >= 600)).toBe(true);
		await expect(editor.locator("font")).toHaveCSS("color", "rgb(96, 165, 250)");
		await editor.press("Control+z");
		await expect(editor.locator("li")).toHaveCount(0);
		await editor.press("Control+Shift+z");
		await expect(editor.locator("li")).toHaveCount(3);
		await editor.press("Control+End");
		await editor.press("Enter");
		await editor.pressSequentially("Delta");
		await editor.press("Enter");
		await editor.press("Backspace");
		await editor.pressSequentially("Outside");
		await expect(editor.locator("li")).toHaveText(["Alpha", "Beta", "Gamma", "Delta"]);
		expect(await editor.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest("li"))).toBeNull();
		const html = await editor.innerHTML();
		await page.clock.runFor(450);
		await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
		await editor.blur();
		await app.locator("#canvas-home-action").press("Control+z");
		expect(await editor.innerHTML()).toBe(initial);
		await app.locator("#canvas-home-action").press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(html);
		await page.clock.runFor(450);
		await page.reload();
		await expect(editor.locator("li")).toHaveText(["Alpha", "Beta", "Gamma", "Delta"]);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType))).toEqual([marker, marker, marker, marker]);
	});
}

for (const [format, next] of [
	[formats[0], formats[1]], [formats[1], formats[2]], [formats[2], formats[0]],
	[formats[2], formats[3]], [formats[3], formats[0]],
]) {
	test(`${format.label} to ${next.label} changes only the selected row and retains native undo`, async ({ page, context }) => {
		const html = `<${format.tag}>${["First", "Second", "Third"].map(text =>
			`<li data-note-list-style="${format.style}">${text}</li>`).join("")}</${format.tag}>`;
		const { editor } = await open(context, page, html);
		await selectContents(editor.locator("li").nth(1), true);
		await page.locator("#text-list-menu-action").click();
		await page.getByRole("menuitemradio", { name: next.label, exact: true }).click();
		await expect(editor.locator("li")).toHaveText(["First", "Second", "Third"]);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType)))
			.toEqual([format.marker, next.marker, format.marker]);
		expect(await editor.evaluate(() => window.getSelection()?.toString())).toBe("Second");
		await editor.press("Control+z");
		await editor.press("Control+z");
		await expect(editor.locator("li")).toHaveText(["First", "Second", "Third"]);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType)))
			.toEqual([format.marker, format.marker, format.marker]);
		await editor.press("Control+Shift+z");
		await editor.press("Control+Shift+z");
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType)))
			.toEqual([format.marker, next.marker, format.marker]);
	});
}

test("mixed plain/list paragraphs become one numbered list, and the main action toggles the chosen style", async ({ page, context }) => {
	const { editor, environment } = await open(context, page,
		'<div>Plain</div><ul><li data-note-list-style="bullet">Round</li></ul><div>After</div>');
	await selectContents(editor);
	await page.locator("#text-list-menu-action").click();
	await page.getByRole("menuitemradio", { name: "Numbered", exact: true }).click();
	await expect(editor.locator("ol > li")).toHaveText(["Plain", "Round", "After"]);
	await page.locator("#text-list-action").click();
	await expect(editor.locator("li")).toHaveCount(0);
	await page.locator("#text-list-action").click();
	await expect(editor.locator("ol > li")).toHaveText(["Plain", "Round", "After"]);
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	const writes = environment.attempts.length;
	const html = await editor.innerHTML();
	await page.locator("#text-list-menu-action").click();
	await expect(page.getByRole("menuitemradio", { name: "Numbered", exact: true })).toHaveAttribute("aria-checked", "true");
	await page.getByRole("menuitemradio", { name: "Numbered", exact: true }).click();
	await page.clock.runFor(2_500);
	expect(await editor.innerHTML()).toBe(html);
	expect(environment.attempts).toHaveLength(writes);
});

for (const dropdown of [false, true]) {
	test(`${dropdown ? "dropdown Numbered" : "main Dash"} starts an empty list without losing caret-only Bold or Color`, async ({ page, context }) => {
		const { editor } = await open(context, page, "");
		await page.locator("#text-color-action").click();
		await page.getByRole("menuitemradio", { name: "Blue", exact: true }).click();
		await page.locator("#bold-action").click();
		if (dropdown) {
			await page.locator("#text-list-menu-action").click();
			await page.getByRole("menuitemradio", { name: "Numbered", exact: true }).click();
		} else await page.locator("#text-list-action").click();
		await page.keyboard.insertText("Blue bold");
		await expect(editor.locator("li")).toHaveText(["Blue bold"]);
		expect(await editor.locator("li").evaluate(element => {
			const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
			if (!text?.parentElement) throw new Error("Missing formatted text.");
			const style = getComputedStyle(text.parentElement);
			return { color: style.color, bold: Number(style.fontWeight) >= 600, marker: getComputedStyle(element).listStyleType };
		})).toEqual({ color: "rgb(96, 165, 250)", bold: true, marker: dropdown ? "decimal" : '"-  "' });
	});
}

test("keyboard list application retains editing until formatting focus leaves, then commits one history entry", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await selectContents(editor, true);
	await editor.press("Alt+F10");
	await page.keyboard.press("Tab");
	await page.keyboard.press("Tab");
	await page.keyboard.press("Tab");
	await page.keyboard.press("Enter");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("ArrowDown");
	await page.keyboard.press("Enter");
	await expect(editor.locator("ol > li")).toHaveText(["Alpha Beta Gamma"]);
	await expect(editor).toBeFocused();
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	await editor.press("Alt+F10");
	await page.locator("#canvas-home-action").focus();
	await expect(page.locator("#text-toolbar")).toBeHidden();
	await page.locator("#canvas-home-action").press("Control+z");
	await expect(editor.locator("li")).toHaveCount(0);
	expect(await editor.innerHTML()).toBe("Alpha Beta Gamma");
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(2);
});

for (const embedded of [false, true]) {
	test(`list menu keyboard, shared tooltips and Color switching preserve native selection without writes (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const { app, editor, environment } = await open(context, page, "Alpha Beta Gamma", embedded);
		await selectContents(editor, true);
		await app.locator("#text-list-action").hover();
		await expect(app.getByRole("tooltip")).toHaveText("Dash list");
		await editor.press("Alt+F10");
		await page.keyboard.press("Tab");
		await page.keyboard.press("Tab");
		await expect(app.locator("#text-list-action")).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(app.locator("#text-list-menu-action")).toBeFocused();
		await expect(app.getByRole("tooltip")).toHaveText("List styles");
		await page.keyboard.press("ArrowDown");
		await expect(app.getByRole("menuitemradio", { name: "Dash", exact: true })).toBeFocused();
		await page.keyboard.press("End");
		await expect(app.getByRole("menuitemradio", { name: "Checklist", exact: true })).toBeFocused();
		await expect(app.getByRole("tooltip")).toHaveText("Checklist");
		await page.keyboard.press("ArrowUp");
		await expect(app.getByRole("menuitemradio", { name: "Numbered", exact: true })).toBeFocused();
		await expect(app.getByRole("tooltip")).toHaveText("Numbered list");
		await page.keyboard.press("ArrowUp");
		await expect(app.getByRole("menuitemradio", { name: "Bullet", exact: true })).toBeFocused();
		await page.keyboard.press("Tab");
		await expect(editor).toBeFocused();
		await expect(app.locator("#text-list-menu")).toBeHidden();
		expect(await editor.evaluate(() => {
			const selection = window.getSelection();
			return { text: selection?.toString(), backward: selection?.anchorOffset === 1 && selection?.focusOffset === 0 };
		})).toEqual({ text: "Alpha Beta Gamma", backward: true });
		await app.locator("#text-list-menu-action").click();
		await app.locator("#text-color-action").click();
		await expect(app.locator("#text-list-menu")).toBeHidden();
		await expect(app.locator("#text-color-picker")).toBeVisible();
		await app.locator("#text-list-menu-action").click();
		await expect(app.locator("#text-color-picker")).toBeHidden();
		await expect(app.locator("#text-list-menu")).toBeVisible();
		await page.keyboard.press("Escape");
		await expect(editor).toBeFocused();
		await expect(app.locator(".note")).toHaveClass(/is-editing/);
		await expect(app.locator("#canvas [title]")).toHaveCount(0);
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
	});
}

test("composition disables both list buttons and rejects a stale style choice", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await page.locator("#text-list-menu-action").click();
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2 });
		await expect(page.locator("#text-list-menu")).toBeHidden();
		await expect(page.locator("#text-list-action")).toBeDisabled();
		await expect(page.locator("#text-list-menu-action")).toBeDisabled();
		await clickHidden(page.locator('[data-note-list-style="numbered"]'));
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
		await expect(editor.locator("li")).toHaveCount(0);
		await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
		await expect(page.locator("#text-list-action")).toBeEnabled();
	} finally {
		await ime.detach();
	}
});

for (const destination of ["board", "logout"] as const) {
	test(`${destination} clears the list menu and fences stale choices`, async ({ page, context }) => {
		const { editor, environment } = await open(context, page);
		await selectContents(editor);
		await page.locator("#text-list-menu-action").click();
		if (destination === "board") {
			await page.locator('[data-item-id="list-group"]').dblclick();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		} else {
			environment.setSession(false);
			await page.clock.runFor(30_001);
			await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		}
		await expect(page.locator("#text-list-menu")).toBeHidden();
		await clickHidden(page.locator('[data-note-list-style="numbered"]'));
		await page.clock.runFor(2_500);
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Alpha Beta Gamma" });
		expect(environment.attempts).toHaveLength(0);
	});
}

test("rejected list commands show an error without changing the note", async ({ page, context }) => {
	const { editor, environment } = await open(context, page);
	await page.evaluate(() => {
		const execute = document.execCommand.bind(document);
		document.execCommand = (command, ui, value) => command === "insertUnorderedList" ? false : execute(command, ui, value);
	});
	await page.locator("#text-list-action").click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Could not change the list. Your text has been kept.");
	expect(await editor.innerHTML()).toBe("Alpha Beta Gamma");
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
});

test("viewers cannot apply list actions through hidden controls", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const editor = page.locator(".note-editor");
	await expect(editor).toHaveText("Shared company note");
	await editor.dblclick();
	await clickHidden(page.locator("#text-list-action"));
	await clickHidden(page.locator("#text-list-menu-action"));
	await clickHidden(page.locator('[data-note-list-style="numbered"]'));
	await expect(page.locator("#text-list-menu")).toBeHidden();
	await expect(editor.locator("li")).toHaveCount(0);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test.describe("touch list toolbar", () => {
	test.use({ viewport: { width: 288, height: 600 }, isMobile: true, hasTouch: true });
	test("split controls and scrollable choices retain 44px targets in a short keyboard viewport", async ({ page, context }) => {
		const { editor, environment } = await open(context, page);
		await selectContents(editor, true);
		await simulateKeyboard(page, 300);
		await page.clock.runFor(100);
		await expect(page.locator("#text-toolbar")).toHaveClass(/is-docked/);
		for (const id of ["bold-action", "text-color-action", "text-list-action", "text-list-menu-action", "editing-done-action"]) {
			const box = await page.locator(`#${id}`).boundingBox();
			if (!box) throw new Error("Missing editing action.");
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.height).toBeGreaterThanOrEqual(44);
			expect(box.x).toBeGreaterThanOrEqual(0);
			expect(box.x + box.width).toBeLessThanOrEqual(288);
			expect(box.y + box.height).toBeLessThanOrEqual(301);
		}
		await page.locator("#text-list-menu-action").tap();
		const menu = page.locator("#text-list-menu");
		const box = await menu.boundingBox();
		if (!box) throw new Error("Missing list menu.");
		expect(box.x).toBeGreaterThanOrEqual(0);
		expect(box.x + box.width).toBeLessThanOrEqual(288);
		expect(box.y).toBeGreaterThanOrEqual(0);
		expect(box.y + box.height).toBeLessThanOrEqual(301);
		const numbered = menu.getByRole("menuitemradio", { name: "Numbered", exact: true });
		await numbered.scrollIntoViewIfNeeded();
		expect((await numbered.boundingBox())?.height).toBeGreaterThanOrEqual(44);
		await numbered.tap();
		await expect(editor).toBeFocused();
		await expect(editor.locator("ol > li")).toHaveText(["Alpha Beta Gamma"]);
		await page.locator("#editing-done-action").tap();
		await expect(editor).not.toBeFocused();
		await expect(page.locator("#text-toolbar")).toBeHidden();
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	});
});
