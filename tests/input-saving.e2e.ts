import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { mockNotesEnvironment, NOTES_ORIGIN, SHARED_QUERY } from "./fixtures/notes-environment";

type EditorKind = "note" | "group" | "organizer";

async function openEditors(context: BrowserContext, page: Page) {
	const document = createBaselineDocument();
	document.rootBoard.items.push({
		id: "input-group", type: "group", title: "Group", x: 700, y: 150, width: 150,
		board: { id: "input-child", title: "Group", items: [], connections: [] },
	}, {
		id: "input-organizer", type: "organizer", title: "Organizer",
		x: 700, y: 400, width: 260, height: 160,
	});
	const environment = await mockBaselineEnvironment(context, document);
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator(".item")).toHaveCount(3);
	return environment;
}

async function beginEditing(page: Page, kind: EditorKind, pause = true) {
	if (kind === "note") {
		await page.locator(".note").dblclick();
	} else {
		await page.locator(`.${kind}-item`).click({ button: "right" });
		await page.locator(`#rename-${kind}-action`).click();
	}
	const editor = page.locator(kind === "note" ? ".note-editor" : `.${kind}-item input`);
	await expect(editor).toBeFocused();
	if (pause) await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return editor;
}

async function waitForSaved(page: Page, environment: Awaited<ReturnType<typeof openEditors>>, count = 1) {
	await expect.poll(() => environment.attempts.map((attempt) => attempt.outcome))
		.toEqual(Array.from({ length: count }, () => "committed"));
	await expect.poll(async () => (await readBaselineProbe(page)).requests
		.filter((request) => request.method === "PUT" && request.parsed !== undefined).length).toBe(count);
}

for (const kind of ["note", "group", "organizer"] as const) {
	test(`continuous ${kind} input starts one save within two seconds without blur`, async ({ context, page }) => {
		const environment = await openEditors(context, page);
		const editor = await beginEditing(page, kind);
		const start = await page.evaluate(() => performance.now());
		for (let input = 1; input <= 10; input += 1) {
			await editor.fill(`Saved ${kind} ${input}`);
			if (input < 10) await page.clock.runFor(200);
		}
		await page.clock.runFor(199);
		expect(environment.attempts).toHaveLength(0);
		await page.clock.runFor(1);
		await waitForSaved(page, environment);
		await expect(editor).toBeFocused();
		const stored = environment.getDocument().rootBoard.items.find((item) => item.type === kind);
		expect(stored).toMatchObject(kind === "note" ? { htmlContent: "Saved note 10" } : { title: `Saved ${kind} 10` });
		if (kind === "group") expect(stored).toMatchObject({ board: { title: "Saved group 10" } });
		const request = (await readBaselineProbe(page)).requests.find((request) => request.method === "PUT");
		expect(request?.start).toBe(start + 2_000);
	});
}

test("idle input saves after 450 ms and unchanged blur does not write again", async ({ context, page }) => {
	const environment = await openEditors(context, page);
	const editor = await beginEditing(page, "note");
	await editor.fill("Acknowledged focused note.");
	await page.clock.runFor(449);
	expect(environment.attempts).toHaveLength(0);
	await page.clock.runFor(1);
	await waitForSaved(page, environment);
	await expect(editor).toBeFocused();
	await editor.blur();
	await page.clock.runFor(2_000);
	expect(environment.attempts).toHaveLength(1);
});

test("blur flushes pending input immediately", async ({ context, page }) => {
	const environment = await openEditors(context, page);
	const editor = await beginEditing(page, "note");
	await editor.fill("Flushed on blur.");
	await page.clock.runFor(100);
	await editor.blur();
	await waitForSaved(page, environment);
	const probe = await readBaselineProbe(page);
	expect(probe.requests.find((request) => request.method === "PUT")?.start).toBe(probe.blurs[0]);
});

test("formatting alone saves rich text while the note remains focused", async ({ context, page }) => {
	const environment = await openEditors(context, page);
	const editor = await beginEditing(page, "note", false);
	const text = await editor.innerText();
	await editor.press("Control+a");
	await page.locator("#bold-action").click();
	await page.clock.runFor(500);
	await waitForSaved(page, environment);
	await expect(editor).toBeFocused();
	const html = await editor.innerHTML();
	expect(html).toMatch(/<(b|strong)>/);
	await expect(editor).toHaveText(text);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
});

test("caret-only bold intent saves without changing text or requiring blur", async ({ context, page }) => {
	const environment = await openEditors(context, page);
	const editor = await beginEditing(page, "note", false);
	const html = await editor.innerHTML();
	await editor.press("Control+End");
	await page.locator("#bold-action").click();
	await page.clock.runFor(500);
	await waitForSaved(page, environment);
	await expect(editor).toBeFocused();
	expect(await editor.innerHTML()).toBe(html);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html, typingBold: true });
	await editor.blur();
	await page.clock.runFor(2_000);
	expect(environment.attempts).toHaveLength(1);
});

for (const kind of ["note", "group"] as const) {
	test(`native ${kind} composition excludes provisional text and saves the committed input`, async ({ context, page }) => {
		const environment = await openEditors(context, page);
		const editor = await beginEditing(page, kind);
		if (kind === "note") await editor.fill("Committed before composition.");
		await editor.press("Control+a");
		const ime = await context.newCDPSession(page);
		try {
			await ime.send("Input.imeSetComposition", {
				text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2,
			});
			await page.clock.runFor(2_500);
			if (kind === "note") {
				await waitForSaved(page, environment);
				expect(environment.getDocument().rootBoard.items[0])
					.toMatchObject({ htmlContent: "Committed before composition." });
			} else {
				expect(environment.attempts).toHaveLength(0);
			}
			await editor.dispatchEvent("keydown", { key: kind === "note" ? "Escape" : "Enter" });
			await expect(editor).toBeFocused();
			await ime.send("Input.insertText", { text: "\u65e5\u672c\u8a9e" });
			await page.clock.runFor(450);
			await waitForSaved(page, environment, kind === "note" ? 2 : 1);
			await expect(editor).toBeFocused();
			expect(environment.getDocument().rootBoard.items.find((item) => item.type === kind))
				.toMatchObject(kind === "note" ? { htmlContent: "\u65e5\u672c\u8a9e" } : { title: "\u65e5\u672c\u8a9e" });
		} finally {
			await ime.detach();
		}
	});
}

test("intentional blank lines survive focused saving, blur and reload", async ({ context, page }) => {
	const environment = await openEditors(context, page);
	const editor = await beginEditing(page, "note");
	await editor.fill("");
	await editor.press("Enter");
	await editor.press("Enter");
	const html = await editor.innerHTML();
	expect(html).not.toBe("");
	await page.clock.runFor(450);
	await waitForSaved(page, environment);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: html });
	await editor.blur();
	await page.reload();
	await expect(page.locator(".note-editor")).toHaveCount(1);
	expect(await page.locator(".note-editor").innerHTML()).toBe(html);
	expect(environment.attempts).toHaveLength(1);
});

test("the newest focused input drains after an in-flight save", async ({ context, page }) => {
	const environment = await openEditors(context, page);
	const editor = await beginEditing(page, "note");
	const gate = environment.blockNextSave();
	try {
		await editor.fill("First immutable input.");
		await page.clock.runFor(450);
		await gate.requested;
		await editor.fill("Superseded input.");
		await editor.fill("Newest input.");
		gate.release();
		await waitForSaved(page, environment, 2);
		await expect(editor).toBeFocused();
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Newest input." });
		await page.clock.runFor(2_000);
		expect(environment.attempts).toHaveLength(2);
	} finally {
		gate.release();
	}
});

test("read-only programmatic input never enqueues a cloud write", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.clock.install();
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	const editor = page.locator(".note-editor");
	await expect(editor).toHaveText("Shared company note");
	await page.locator(".note").dblclick();
	await expect(editor).toHaveAttribute("contenteditable", "false");
	await editor.evaluate((element) => {
		element.innerHTML = "Unauthorized input.";
		element.dispatchEvent(new InputEvent("input", { bubbles: true }));
	});
	await page.clock.runFor(2_500);
	expect(environment.getCloudWrites()).toHaveLength(0);
});
