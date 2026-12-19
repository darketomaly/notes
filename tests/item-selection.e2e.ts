import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { createOwnDocument, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_BOARD_ID, SHARED_QUERY } from "./fixtures/notes-environment";

test.use({ viewport: { width: 1024, height: 900 } });

function fixture() {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [
		{ id: "first", type: "note", x: 80, y: 150, width: 200, height: 80, htmlContent: "First note", typingBold: false },
		{ id: "second", type: "note", x: 80, y: 300, width: 200, height: 80, htmlContent: "Second note", typingBold: false },
		{ id: "picture", type: "image", x: 340, y: 150, width: 120, height: 90, src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="120" height="90" fill="teal"/></svg>')}` },
		{ id: "group", type: "group", title: "Child", x: 520, y: 150, board: { id: "selection-child", title: "Child", items: [], connections: [] } },
		{ id: "organizer", type: "organizer", title: "Tasks", x: 340, y: 320, width: 220, height: 160 },
	];
	return document;
}

async function open(context: BrowserContext, page: Page) {
	await page.clock.install();
	const environment = await mockBaselineEnvironment(context, fixture());
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#share-invite-button")).toBeVisible();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return environment;
}

const item = (page: Page, id: string) => page.locator(`.item[data-item-id="${id}"]`);

async function expectSelection(page: Page, ids: string[]) {
	await expect.poll(() => page.locator(".item.is-selected").evaluateAll(elements =>
		elements.map(element => element.getAttribute("data-item-id")).sort())).toEqual([...ids].sort());
}

async function saved(page: Page, environment: Awaited<ReturnType<typeof open>>, count: number) {
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(count);
}

for (const modifier of ["Control", "Meta"] as const) {
	test(`${modifier}-click toggles mixed items and item chrome without view writes`, async ({ page, context }) => {
		const environment = await open(context, page);
		await item(page, "first").click();
		await page.keyboard.down(modifier);
		try {
			const selected = ["first"];
			for (const id of ["second", "picture", "group", "organizer"]) {
				await item(page, id).click();
				selected.push(id);
				await expectSelection(page, selected);
			}
			for (const id of ["picture", "group", "first"]) {
				await item(page, id).locator(".item-touch-chrome").click();
				selected.splice(selected.indexOf(id), 1);
				await expectSelection(page, selected);
			}
			await item(page, "first").locator(".note-editor").click();
			await expectSelection(page, ["first", "second", "organizer"]);
		} finally {
			await page.keyboard.up(modifier);
		}
		await item(page, "second").click();
		await expectSelection(page, ["second"]);
		await page.mouse.click(950, 700);
		await expectSelection(page, []);
		await page.keyboard.press("Control+z");
		await expect(page.locator(".item")).toHaveCount(5);
		await page.clock.runFor(2_500);
		const probe = await readBaselineProbe(page);
		expect(probe.broadcasts).toBe(0);
		expect(probe.storage).toHaveLength(0);
		expect(environment.attempts).toHaveLength(0);
		await expect(page.locator("#canvas-save-status")).toBeHidden();
	});
}

test("Ctrl-selected notes drag together and undo/redo as one saved action", async ({ page, context }) => {
	const environment = await open(context, page);
	await item(page, "first").click();
	await item(page, "second").click({ modifiers: ["Control"] });
	const first = await item(page, "first").boundingBox();
	const second = await item(page, "second").boundingBox();
	if (!first || !second) throw new Error("Missing selected notes.");
	const start = { x: first.x + 30, y: first.y + 25 };
	await page.mouse.move(start.x, start.y);
	await page.mouse.down();
	await page.mouse.move(start.x + 10, start.y + 8);
	await page.mouse.move(start.x + 40, start.y + 30, { steps: 4 });
	await expectSelection(page, ["first", "second"]);
	await page.mouse.up();
	await expectSelection(page, ["first", "second"]);
	for (const [id, before] of [["first", first], ["second", second]] as const) {
		const after = await item(page, id).boundingBox();
		if (!after) throw new Error("Missing dragged note.");
		expect(after.x).toBeCloseTo(before.x + 40, 2);
		expect(after.y).toBeCloseTo(before.y + 30, 2);
	}
	await saved(page, environment, 1);
	for (const id of ["first", "second"]) {
		const before = fixture().rootBoard.items.find(item => item.id === id);
		const after = environment.getDocument().rootBoard.items.find(item => item.id === id);
		if (!before || !after) throw new Error("Missing saved note.");
		expect({ x: after.x, y: after.y }).toEqual({ x: before.x + 40, y: before.y + 30 });
	}
	await page.keyboard.press("Control+z");
	await saved(page, environment, 2);
	await expect(item(page, "first")).toHaveCSS("left", "80px");
	await expect(item(page, "second")).toHaveCSS("left", "80px");
	await page.keyboard.press("Control+Shift+z");
	await saved(page, environment, 3);
	await expect(item(page, "first")).toHaveCSS("left", "120px");
	await expect(item(page, "second")).toHaveCSS("left", "120px");
	await item(page, "first").click();
	await expectSelection(page, ["first"]);
	expect(environment.attempts).toHaveLength(3);
});

test("Ctrl-selected notes use existing multi-item duplicate/delete history", async ({ page, context }) => {
	const environment = await open(context, page);
	await item(page, "first").click();
	await item(page, "second").click({ modifiers: ["Control"] });
	await page.keyboard.press("Control+d");
	await expect(page.locator(".item")).toHaveCount(7);
	await expect(page.locator(".item.is-selected")).toHaveCount(2);
	await saved(page, environment, 1);
	await page.keyboard.press("Delete");
	await expect(page.locator(".item")).toHaveCount(5);
	await saved(page, environment, 2);
	await page.keyboard.press("Control+z");
	await expect(page.locator(".item")).toHaveCount(7);
	await saved(page, environment, 3);
});

test("modifier clicks leave native note/title editors and toolbar controls separate", async ({ page, context }) => {
	const environment = await open(context, page);
	await item(page, "first").dblclick();
	const editor = item(page, "first").locator(".note-editor");
	await expect(editor).toBeFocused();
	await editor.click({ modifiers: ["Control"] });
	await expect(editor).toBeFocused();
	await expect(item(page, "first")).toHaveClass(/is-editing/);
	await expectSelection(page, ["first"]);
	await page.locator("#zoom-indicator").click({ modifiers: ["Control"] });
	await expect(page.locator("#zoom-menu")).toBeVisible();
	await expectSelection(page, ["first"]);
	await page.locator("#zoom-reset-action").click();
	await item(page, "group").click();
	await page.keyboard.press("F2");
	const title = item(page, "group").locator("input");
	await expect(title).toBeFocused();
	await title.click({ modifiers: ["Control"] });
	await expect(title).toBeFocused();
	await expectSelection(page, ["group"]);
	await title.blur();
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
});

test("read-only viewers can Ctrl-select without gaining mutation access", async ({ page, context }) => {
	const document = fixture();
	document.rootBoard.id = SHARED_BOARD_ID;
	document.rootBoard.title = "Company";
	document.boardPathIds = [SHARED_BOARD_ID];
	await page.clock.install();
	const environment = await mockNotesEnvironment(context, { sharedDocument: document, sharedRole: "viewer" });
	await installBaselineProbe(context);
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await item(page, "first").click();
	await item(page, "picture").click({ modifiers: ["Control"] });
	await expectSelection(page, ["first", "picture"]);
	await page.keyboard.press("Delete");
	await page.keyboard.press("Control+d");
	await expect(page.locator(".item")).toHaveCount(5);
	await page.clock.runFor(2_500);
	expect(environment.getCloudWrites()).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	await expect(page.locator("#canvas-save-status")).toBeHidden();
});
