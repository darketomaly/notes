import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createOwnDocument, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY } from "./fixtures/notes-environment";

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
	if (touch) {
		await editor.tap();
		await page.clock.runFor(100);
		await editor.tap();
	} else {
		await editor.dblclick();
	}
	await expect(editor).toBeFocused();
	await editor.press("Control+End");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return { editor, environment };
}

test("dash lists continue, exit, save and share one canvas history entry", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	const original = await editor.elementHandle();
	await editor.pressSequentially("- First");
	await expect(editor.locator("ul > li")).toHaveText(["First"]);
	expect(await editor.locator("ul").evaluate(element => {
		const styles = getComputedStyle(element);
		return { marker: styles.listStyleType, indent: parseFloat(styles.paddingInlineStart) / parseFloat(styles.fontSize), margin: styles.marginBlock };
	})).toEqual({ marker: '"-  "', indent: 1.25, margin: "0px" });
	await editor.press("Enter");
	await editor.pressSequentially("Second");
	await editor.press("Enter");
	await expect(editor.locator("li")).toHaveCount(3);
	await editor.press("Enter");
	await expect(editor.locator("li")).toHaveText(["First", "Second"]);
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
});

for (const html of ["Intro<div>-</div>", "Intro<br>-", "Intro\n-", "<p>Intro</p><p><b>-</b></p>"]) {
	test(`shortcut respects the current paragraph (${JSON.stringify(html)})`, async ({ context, page }) => {
		const { editor } = await open(context, page, html);
		await editor.press("Space");
		await editor.pressSequentially("Entry");
		await expect(editor.locator("li")).toHaveText(["Entry"]);
		expect(await editor.innerText()).toContain("Intro");
		await expect(editor.locator("li")).not.toContainText("-");
	});
}

for (const batched of [false, true]) {
	test(`native formatting, soft breaks and Backspace survive ${batched ? "batched" : "typed"} list conversion`, async ({ context, page }) => {
		const { editor, environment } = await open(context, page);
		await page.locator("#text-color-action").click();
		await page.getByRole("menuitemradio", { name: "Blue", exact: true }).click();
		await page.locator("#bold-action").click();
		if (batched) await page.keyboard.insertText("- ");
		else await editor.pressSequentially("- ");
		await expect(editor.locator("li")).toHaveCount(1);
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
		await editor.pressSequentially("plain");
		await page.clock.runFor(450);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	});
}

test("native undo restores the shortcut and redo restores the list", async ({ context, page }) => {
	const { editor } = await open(context, page);
	await editor.pressSequentially("- ");
	await expect(editor.locator("li")).toHaveCount(1);
	await editor.press("Control+z");
	await expect(editor.locator("li")).toHaveText(["-"]);
	await editor.press("Control+z");
	await expect(editor.locator("ul")).toHaveCount(0);
	await expect(editor).toHaveText("-");
	await editor.press("Control+Shift+z");
	await editor.press("Control+Shift+z");
	await expect(editor.locator("li")).toHaveCount(1);
	await editor.pressSequentially("Entry");
	await expect(editor.locator("li")).toHaveText(["Entry"]);
});

test("an empty list survives blur/reload and empty Enter removes its marker", async ({ context, page }) => {
	const { editor, environment } = await open(context, page);
	await editor.pressSequentially("- ");
	await expect(editor.locator("ul > li")).toHaveCount(1);
	await editor.blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	const html = await editor.innerHTML();
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
	await page.reload();
	await expect(page.locator(".note-editor ul > li")).toHaveCount(1);
	await page.locator(".note-editor").dblclick();
	await page.keyboard.press("Control+End");
	await page.keyboard.press("Enter");
	await expect(page.locator(".note-editor li")).toHaveCount(0);
	await page.keyboard.type("Plain text");
	await expect(page.locator(".note-editor")).toHaveText("Plain text");
});

test("ordinary hyphens, pasted markers, selected replacements and existing lists stay native", async ({ context, page }) => {
	const { editor } = await open(context, page);
	for (const text of ["Not - ", " - ", "-- ", "1. ", "[ ] "]) {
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
	test("batched keyboard text starts a list and Done retains the saved HTML", async ({ context, page }) => {
		const { editor, environment } = await open(context, page, "", true);
		await page.keyboard.insertText("- ");
		await page.keyboard.insertText("First");
		await editor.press("Enter");
		await page.keyboard.insertText("Second");
		await editor.press("Enter");
		await editor.press("Enter");
		await page.keyboard.insertText("Outside");
		await expect(editor.locator("li")).toHaveText(["First", "Second"]);
		await page.locator("#editing-done-action").tap();
		await expect(editor).not.toBeFocused();
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: await editor.innerHTML() });
	});
});
