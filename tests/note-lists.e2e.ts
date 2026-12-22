import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createOwnDocument, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY } from "./fixtures/notes-environment";

const listShortcuts = [
	{ name: "dash", shortcut: "- ", tag: "ul", marker: '"-  "' },
	{ name: "bullet-symbol", shortcut: "\u2022 ", tag: "ul", marker: "disc" },
	{ name: "numbered", shortcut: "1. ", tag: "ol", marker: "decimal" },
];

async function expectMarkers(context: BrowserContext, page: Page, expected: string[]) {
	const session = await context.newCDPSession(page);
	try {
		await expect.poll(async () => {
			const { nodes } = await session.send("Accessibility.getFullAXTree");
			return nodes.filter(node => node.role?.value === "ListMarker").map(node => node.name?.value);
		}).toEqual(expected);
	} finally {
		await session.detach();
	}
}

async function open(context: BrowserContext, page: Page, html = "", touch = false) {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [{
		id: "list-note", type: "note", x: 30, y: 170, width: 280,
		htmlContent: html, typingBold: false,
	}];
	const environment = await mockBaselineEnvironment(context, document);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	const editor = page.locator(".note-editor");
	await expect(editor).toHaveAttribute("contenteditable", "false");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	if (touch) {
		await editor.tap();
		await page.clock.runFor(100);
		await editor.tap();
	} else {
		await editor.dblclick();
	}
	await expect(editor).toBeFocused();
	await editor.press("Control+End");
	return { editor, environment };
}

for (const { name, shortcut, tag, marker } of listShortcuts) {
	test(`${name} lists continue, exit, save and share one canvas history entry`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		const original = await editor.elementHandle();
		await editor.pressSequentially(`${shortcut}First`);
		await expect(editor.locator(`${tag} > li`)).toHaveText(["First"]);
		expect(await editor.locator("li").evaluate(element => {
			if (!element.parentElement) throw new Error("Missing list container.");
			const styles = getComputedStyle(element.parentElement);
			return { marker: getComputedStyle(element).listStyleType, indent: parseFloat(styles.paddingInlineStart) / parseFloat(styles.fontSize), margin: styles.marginBlock };
		})).toEqual({ marker, indent: 1.25, margin: "0px" });
		await editor.press("Enter");
		await editor.pressSequentially("Second");
		await editor.press("Enter");
		await expect(editor.locator("li")).toHaveCount(3);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType)))
			.toEqual([marker, marker, marker]);
		if (tag === "ol") await expectMarkers(context, page, ["1. ", "2. ", "3. "]);
		if (name === "bullet-symbol") await expectMarkers(context, page, ["\u2022 ", "\u2022 ", "\u2022 "]);
		await editor.press("Enter");
		await expect(editor.locator("li")).toHaveText(["First", "Second"]);
		if (tag === "ol") await expectMarkers(context, page, ["1. ", "2. "]);
		await editor.pressSequentially("Outside");
		expect(await editor.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest("li"))).toBeNull();
		const html = await editor.innerHTML();
		await page.clock.runFor(450);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
		expect(await editor.evaluate((element, original) => element === original, original)).toBe(true);
		await editor.blur();
		await page.locator("#canvas-home-action").press("Control+z");
		await expect(editor).toBeEmpty();
		await page.locator("#canvas-home-action").press("Control+Shift+z");
		expect(await editor.innerHTML()).toBe(html);
		await page.clock.runFor(450);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		await page.reload();
		await expect(page.locator(".note-editor li")).toHaveText(["First", "Second"]);
		expect(await page.locator(".note-editor").innerHTML()).toBe(html);
		expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType)))
			.toEqual([marker, marker]);
		if (tag === "ol") await expectMarkers(context, page, ["1. ", "2. "]);
		if (name === "bullet-symbol") await expectMarkers(context, page, ["\u2022 ", "\u2022 "]);
	});
}

for (const html of ["Intro<div>-</div>", "Intro<br>-", "Intro\n-", "<p>Intro</p><p><b>-</b></p>", "Intro<br><b>1</b><i>.</i>"]) {
	test(`shortcut respects the current paragraph (${JSON.stringify(html)})`, async ({ context, page }) => {
		const { editor } = await open(context, page, html);
		await editor.press("Space");
		await editor.pressSequentially("Entry");
		await expect(editor.locator("li")).toHaveText(["Entry"]);
		expect(await editor.innerText()).toContain("Intro");
	});
}

for (const { shortcut, batched } of [
	{ shortcut: "- ", batched: false },
	{ shortcut: "- ", batched: true },
	{ shortcut: "1. ", batched: false },
	{ shortcut: "1. ", batched: true },
	{ shortcut: "\u2022 ", batched: true },
]) {
	test(`native formatting, soft breaks and Backspace survive ${batched ? "batched" : "typed"} ${JSON.stringify(shortcut)} conversion`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		await page.locator("#text-color-action").click();
		await page.getByRole("menuitemradio", { name: "Blue", exact: true }).click();
		await page.locator("#bold-action").click();
		if (batched) await page.keyboard.insertText(shortcut);
		else await editor.pressSequentially(shortcut);
		await expect(editor.locator("li")).toHaveText([""]);
		await editor.pressSequentially("Bold blue");
		expect(await editor.locator("li").evaluate(element => {
			const text = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode();
			if (!text?.parentElement) throw new Error("Missing list text.");
			const styles = getComputedStyle(text.parentElement);
			return { bold: Number(styles.fontWeight) >= 600, color: styles.color };
		})).toEqual({ bold: true, color: "rgb(96, 165, 250)" });
		await editor.press("Shift+Enter");
		await editor.pressSequentially("same row");
		await expect(editor.locator("li")).toHaveCount(1);
		await expect(editor.locator("li")).toContainText("same row");
		await editor.press("Enter");
		await expect(editor.locator("li")).toHaveCount(2);
		await editor.press("Backspace");
		await expect(editor.locator("li")).toHaveCount(1);
		expect(await editor.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest("li"))).toBeNull();
		await editor.pressSequentially("plain");
		await page.clock.runFor(450);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	});
}

for (const { name, shortcut, marker } of listShortcuts) {
	test(`native undo restores the ${name} shortcut and redo restores its list style`, async ({ context, page }) => {
		const { editor } = await open(context, page);
		await editor.pressSequentially(shortcut);
		await expect(editor.locator("li")).toHaveCount(1);
		await editor.press("Control+z");
		await expect(editor.locator("li")).toHaveText([shortcut.trimEnd()]);
		await editor.press("Control+z");
		await expect(editor.locator("ul, ol")).toHaveCount(0);
		await expect(editor).toHaveText(shortcut.trimEnd());
		await editor.press("Control+Shift+z");
		await editor.press("Control+Shift+z");
		await expect(editor.locator("li")).toHaveCount(1);
		expect(await editor.locator("li").evaluate(row => getComputedStyle(row).listStyleType)).toBe(marker);
		await editor.pressSequentially("Entry");
		await expect(editor.locator("li")).toHaveText(["Entry"]);
	});
}

for (const { name, shortcut, marker } of listShortcuts) {
	test(`an empty ${name} list survives blur/reload and empty Enter removes its marker`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		await editor.pressSequentially(shortcut);
		await expect(editor.locator("li")).toHaveCount(1);
		await editor.blur();
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		const html = await editor.innerHTML();
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
		await page.reload();
		await expect(page.locator(".note-editor li")).toHaveCount(1);
		expect(await page.locator(".note-editor li").evaluate(row => getComputedStyle(row).listStyleType)).toBe(marker);
		await page.locator(".note-editor").dblclick();
		await page.keyboard.press("Control+End");
		await page.keyboard.press("Enter");
		await expect(page.locator(".note-editor li")).toHaveCount(0);
		await page.keyboard.type("Plain text");
		await expect(page.locator(".note-editor")).toHaveText("Plain text");
	});

	test(`Backspace exits an empty ${name} row in place, without affecting ordinary deletion`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		await editor.pressSequentially(`${shortcut}Firstx`);
		await editor.press("Backspace");
		await expect(editor.locator("li")).toHaveText(["First"]);
		await editor.press("Enter");
		const emptyRowTop = await editor.locator("li").last().evaluate(row => row.getBoundingClientRect().top);
		await editor.press("Backspace");
		await expect(editor.locator("li")).toHaveText(["First"]);
		expect(await editor.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest("li"))).toBeNull();
		expect(await editor.evaluate(element => element.lastElementChild?.getBoundingClientRect().top)).toBeCloseTo(emptyRowTop, 0);
		await editor.press("Enter");
		await editor.pressSequentially("Outside");
		await expect(editor.locator("li")).toHaveText(["First"]);
		expect(await editor.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest("li"))).toBeNull();
		await page.clock.runFor(450);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	});

	test(`Backspace exits a newly batched empty ${name} list without returning to a previous line`, async ({ context, page }) => {
		const { editor } = await open(context, page);
		await page.keyboard.insertText(shortcut);
		await expect(editor.locator("li")).toHaveText([""]);
		await editor.press("Backspace");
		await expect(editor.locator("li")).toHaveCount(0);
		await editor.pressSequentially("Outside");
		await expect(editor).toHaveText("Outside");
	});
}

test("adjacent dash and round-bullet rows keep distinct styles through continuation and reload", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	for (const text of ["- Dash", "\u2022 Round"]) {
		await editor.pressSequentially(text);
		await editor.press("Enter");
		await editor.press("Enter");
	}
	await editor.pressSequentially("- Dash again");
	await expect(editor.locator("li")).toHaveText(["Dash", "Round", "Dash again"]);
	const expected = ['"-  "', "disc", '"-  "'];
	expect(await editor.locator("li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType))).toEqual(expected);
	await editor.blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	await page.reload();
	await expect(page.locator(".note-editor li")).toHaveText(["Dash", "Round", "Dash again"]);
	expect(await page.locator(".note-editor li").evaluateAll(rows => rows.map(row => getComputedStyle(row).listStyleType))).toEqual(expected);
});

test("Backspace leaves an empty middle row between its surviving list siblings", async ({ context, page }) => {
	const { editor } = await open(context, page, "<ol><li>First</li><li><br></li><li>Last</li></ol>");
	await editor.locator("li").nth(1).evaluate(row => {
		const range = document.createRange();
		range.selectNodeContents(row);
		range.collapse(true);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
	});
	await editor.press("Backspace");
	await expect(editor.locator("li")).toHaveText(["First", "Last"]);
	expect(await editor.evaluate(() => window.getSelection()?.anchorNode?.parentElement?.closest("li"))).toBeNull();
	await editor.pressSequentially("Between");
	await expect(editor.locator("ol + div")).toHaveText("Between");
	await expect(editor.locator("li")).toHaveText(["First", "Last"]);
});

test("a rejected empty-row exit keeps the row and reports failure instead of deleting backward", async ({ context, page }) => {
	const { editor, environment } = await open(context, page, "<ul><li>First</li><li><br></li></ul>");
	const html = await editor.innerHTML();
	await editor.evaluate(() => {
		const original = document.execCommand.bind(document);
		document.execCommand = (command, ui, value) => command === "insertParagraph" ? false : original(command, ui, value);
	});
	await editor.press("Backspace");
	expect(await editor.innerHTML()).toBe(html);
	await expect(page.locator("#canvas-source-status")).toContainText("Could not remove the empty list row");
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
});

test("ordinary hyphens, pasted markers, selected replacements and existing lists stay native", async ({ context, page }) => {
	const { editor } = await open(context, page);
	for (const text of ["Not - ", " - ", "-- ", "Not 1. ", "2. ", "[ ] "]) {
		await editor.fill("");
		await editor.pressSequentially(text);
		await expect(editor.locator("ul, ol")).toHaveCount(0);
	}
	await editor.fill("");
	expect(await editor.evaluate(element => {
		const allowed = element.dispatchEvent(new InputEvent("beforeinput", {
			bubbles: true, cancelable: true, inputType: "insertFromPaste", data: "- ",
		}));
		if (allowed) document.execCommand("insertHTML", false, "- ");
		return allowed;
	})).toBe(true);
	await expect(editor.locator("ul, ol")).toHaveCount(0);
	await expect(editor).toHaveText("- ");
	await editor.fill("-");
	await editor.press("Control+a");
	await editor.press("Space");
	await expect(editor.locator("ul, ol")).toHaveCount(0);
	await editor.fill("");
	await page.keyboard.insertText("- ");
	await expect(editor.locator("li")).toHaveCount(1);
	await editor.pressSequentially("- ");
	await expect(editor.locator("li ul")).toHaveCount(0);
	await expect(editor.locator("li")).toHaveText(["- "]);
});

test("composition is not converted and a failed native command keeps the marker with feedback", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	await editor.fill("-");
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	await editor.press("Control+a");
	const ime = await context.newCDPSession(page);
	try {
		await ime.send("Input.imeSetComposition", { text: "- ", selectionStart: 2, selectionEnd: 2 });
		await expect(editor.locator("li")).toHaveCount(0);
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(1);
		await ime.send("Input.insertText", { text: "-" });
	} finally {
		await ime.detach();
	}
	await editor.evaluate(() => {
		const original = document.execCommand.bind(document);
		document.execCommand = (command, ui, value) => command === "insertUnorderedList" ? false : original(command, ui, value);
	});
	await editor.press("Control+End");
	await editor.press("Space");
	await expect(editor).toHaveText("- ");
	await expect(editor.locator("ul")).toHaveCount(0);
	await expect(page.locator("#canvas-source-status")).toContainText("Could not start a list");
});

test("viewers cannot start lists through synthetic text insertion", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const editor = page.locator(".note-editor");
	await expect(editor).toHaveText("Shared company note");
	await editor.dblclick();
	await editor.evaluate(element => {
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(element);
		range.collapse(false);
		selection?.removeAllRanges();
		selection?.addRange(range);
		element.dispatchEvent(new InputEvent("beforeinput", {
			bubbles: true, cancelable: true, inputType: "insertText", data: "- ",
		}));
	});
	await expect(editor.locator("ul")).toHaveCount(0);
	await expect(editor).toHaveText("Shared company note");
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test.describe("touch note lists", () => {
	test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	for (const { name, shortcut, tag } of listShortcuts) {
		test(`batched ${name} keyboard text starts a list and Done retains the saved HTML`, async ({ context, page }) => {
			const { editor, environment } = await open(context, page, "", true);
			await page.keyboard.insertText(shortcut);
			await page.keyboard.insertText("First");
			await editor.press("Enter");
			await page.keyboard.insertText("Second");
			await editor.press("Enter");
			await editor.press("Backspace");
			await page.keyboard.insertText("Outside");
			await expect(editor.locator(`${tag} > li`)).toHaveText(["First", "Second"]);
			await page.locator("#editing-done-action").tap();
			await expect(editor).not.toBeFocused();
			await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
			expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
		});
	}
});
