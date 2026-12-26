import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { CANVAS_DOCUMENT_VERSION } from "../src/scripts/canvas/document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createOwnDocument, mockNotesEnvironment, NOTES_ORIGIN, SHARED_QUERY, SHARED_BOARD_ID } from "./fixtures/notes-environment";

function fixture() {
	const document = createOwnDocument();
	document.boardPathIds = [document.rootBoard.id];
	document.rootBoard.items = [
		{ id: "note", type: "note", x: 20, y: 150, width: 180, height: 90, htmlContent: "<b>Note body</b>", typingBold: false },
		{ id: "image", type: "image", x: 220, y: 150, width: 140, height: 100,
			src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="140" height="100"><rect width="140" height="100" fill="teal"/></svg>')}` },
		{ id: "organizer", type: "organizer", title: "Tasks", x: 20, y: 420, width: 260, height: 180 },
	];
	document.rootBoard.connections = [{ id: "edge", fromItemId: "note", toItemId: "image" }];
	return document;
}

const item = (page: Page, id: string) => page.locator(`.item[data-item-id="${id}"]`);
const title = (page: Page, id: string) => item(page, id).locator(".item-title-header input");
const editAction = (page: Page) => page.locator("[data-item-title-action='edit']");
const deleteAction = (page: Page) => page.locator("[data-item-title-action='delete']");

for (const type of ["note", "image"] as const) {
	for (const zoom of [0.5, 2]) {
		test(`${type} title growth pushes branched collisions and organizers at ${zoom * 100}%`, async ({ browser }) => {
			const mobile = zoom === 0.5;
			const context = await browser.newContext({
				viewport: mobile ? { width: 390, height: 844 } : { width: 1024, height: 900 },
				hasTouch: mobile, isMobile: mobile,
			});
			try {
				const page = await context.newPage();
				const document = fixture();
				document.camera = { x: 30, y: 40, zoom };
				const source = document.rootBoard.items.find(candidate => candidate.type === type)!;
				source.x = 20;
				source.y = 140;
				source.width = 240;
				if (source.type === "note" && zoom === 2) {
					source.minHeight = source.height ?? 46;
					source.height = null;
				}
				const bottom = source.y + (source.type === "note" ? source.height ?? source.minHeight ?? 46 : source.type === "image" ? source.height : 0);
				const note = (id: string, x: number, y: number) => ({
					id, type: "note" as const, x, y, width: 100, height: 46, htmlContent: id, typingBold: false,
				});
				document.rootBoard.items = [
					note("tail", 20, bottom + 186),
					note("left", 20, bottom + 12),
					note("right", 160, bottom + 12),
					note("above", 20, 60),
					note("overlap", 20, bottom - 20),
					note("lateral", 300, bottom + 12),
					note("distant", 20, 1_000),
					{ id: "obstacle", type: "organizer", title: "Obstacle", x: 20, y: bottom + 70, width: 240, height: 104 },
					{ ...note("child", 30, bottom + 118), parentOrganizerId: "obstacle" },
					source,
				];
				document.rootBoard.connections = [{ id: "edge", fromItemId: source.id, toItemId: "left" }];
				const environment = await mockBaselineEnvironment(context, document);
				await page.clock.install();
				await page.goto(NOTES_ORIGIN);
				await expect(item(page, source.id)).toBeVisible();
				const body = item(page, source.id).locator(type === "note" ? ".note-editor" : "img");
				const originalBody = await body.elementHandle();
				const bodyBounds = await body.boundingBox();
				const before = await page.locator("#canvas-items-layer > .item").evaluateAll(elements =>
					Object.fromEntries(elements.map(element => {
						if (!(element instanceof HTMLElement)) throw new Error("Missing item.");
						return [element.dataset.itemId!, parseFloat(element.style.top)];
					})));
				const connection = page.locator(".connection-line").first();
				const endpoint = await connection.getAttribute("y2");
				const moved = new Set(["left", "right", "obstacle", "child", "tail"]);
				if (mobile) {
					await item(page, source.id).tap();
					await page.locator("[data-canvas-action='actions']").tap();
				} else await item(page, source.id).click({ button: "right", position: { x: 20, y: 20 } });
				await editAction(page).click();
				await expect(title(page, source.id)).toHaveValue("");
				for (const [id, y] of Object.entries(before)) {
					await expect(item(page, id)).toHaveCSS("top", `${y + (moved.has(id) ? 38 : 0)}px`);
				}
				await page.clock.runFor(650);
				await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === "left")?.y)
					.toBe(before.left + 38);
				await title(page, source.id).fill("Growing title");
				for (const [id, y] of Object.entries(before)) {
					await expect(item(page, id)).toHaveCSS("top", `${y + (moved.has(id) ? 38 : 0)}px`);
				}
				await expect(title(page, source.id)).toBeFocused();
				expect(await originalBody!.evaluate(node => node.isConnected)).toBe(true);
				expect((await body.boundingBox())!.height).toBe(bodyBounds!.height);
				expect(await connection.getAttribute("y2")).not.toBe(endpoint);
				await title(page, source.id).press("Enter");
				await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === source.id))
					.toMatchObject({ title: "Growing title" });
				for (const candidate of environment.getDocument().rootBoard.items) {
					expect(candidate.y).toBe(before[candidate.id] + (moved.has(candidate.id) ? 38 : 0));
				}
				if (mobile) await page.locator("[data-canvas-action='undo']").tap();
				else await page.locator("#canvas-home-action").press("Control+z");
				await expect(title(page, source.id)).toHaveCount(0);
				for (const [id, y] of Object.entries(before)) await expect(item(page, id)).toHaveCSS("top", `${y}px`);
				if (mobile) await page.locator("[data-canvas-action='redo']").tap();
				else await page.locator("#canvas-home-action").press("Control+Shift+z");
				await expect(title(page, source.id)).toHaveValue("Growing title");
				for (const [id, y] of Object.entries(before)) {
					await expect(item(page, id)).toHaveCSS("top", `${y + (moved.has(id) ? 38 : 0)}px`);
				}
				await item(page, source.id).locator(".item-title-header").dblclick();
				await title(page, source.id).fill("Renamed title");
				await title(page, source.id).press("Enter");
				if (mobile) {
					await item(page, source.id).tap();
					await page.locator("[data-canvas-action='actions']").tap();
				} else await item(page, source.id).click({ button: "right", position: { x: 20, y: 20 } });
				await deleteAction(page).click();
				for (const [id, y] of Object.entries(before)) {
					await expect(item(page, id)).toHaveCSS("top", `${y + (moved.has(id) ? 38 : 0)}px`);
				}
				await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === source.id))
					.toMatchObject({ title: undefined });
				await page.reload();
				await expect(title(page, source.id)).toHaveCount(0);
				for (const [id, y] of Object.entries(before)) {
					await expect(item(page, id)).toHaveCSS("top", `${y + (moved.has(id) ? 38 : 0)}px`);
				}
			} finally { await context.close(); }
		});
	}

	test(`${type} title growth expands its organizer and pushes external items`, async ({ context, page }) => {
		const document = fixture();
		const source = document.rootBoard.items.find(candidate => candidate.type === type)!;
		if (source.type !== "note" && source.type !== "image") throw new Error("Missing titled item.");
		source.x = 30;
		source.y = 188;
		source.parentOrganizerId = "parent";
		const height = source.type === "note" ? source.height! : source.height;
		const organizerHeight = 38 + 10 + height + 14 + 46 + 10;
		const siblingY = source.y + height + 14;
		const belowY = 140 + organizerHeight + 12;
		document.rootBoard.items = [
			{ id: "parent", type: "organizer", title: "Parent", x: 20, y: 140, width: 260, height: organizerHeight },
			source,
			{ id: "sibling", type: "note", x: 30, y: siblingY, width: 180, height: 46,
				htmlContent: "Sibling", typingBold: false, parentOrganizerId: "parent" },
			{ id: "below", type: "note", x: 20, y: belowY, width: 180, height: 46, htmlContent: "Below", typingBold: false },
		];
		document.rootBoard.connections = [];
		const environment = await mockBaselineEnvironment(context, document);
		await page.goto(NOTES_ORIGIN);
		await menu(page, source.id);
		await editAction(page).click();
		await expect(title(page, source.id)).toHaveValue("");
		await expect(item(page, "parent")).toHaveCSS("height", `${organizerHeight + 38}px`);
		await expect(item(page, "sibling")).toHaveCSS("top", `${siblingY + 38}px`);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
		await title(page, source.id).fill("Contained title");
		await expect(item(page, "parent")).toHaveCSS("height", `${organizerHeight + 38}px`);
		await expect(item(page, "sibling")).toHaveCSS("top", `${siblingY + 38}px`);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
		await title(page, source.id).press("Enter");
		await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === "below")?.y).toBe(belowY + 38);
		await page.locator("#canvas-home-action").press("Control+z");
		await expect(title(page, source.id)).toHaveCount(0);
		await expect(item(page, "parent")).toHaveCSS("height", `${organizerHeight}px`);
		await expect(item(page, "sibling")).toHaveCSS("top", `${siblingY}px`);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY}px`);
		await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === "parent"))
			.toMatchObject({ height: organizerHeight });
		await page.locator("#canvas-home-action").press("Control+Shift+z");
		await expect(title(page, source.id)).toHaveValue("Contained title");
		await expect(item(page, "parent")).toHaveCSS("height", `${organizerHeight + 38}px`);
		await expect(item(page, "sibling")).toHaveCSS("top", `${siblingY + 38}px`);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
		await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === "below")?.y).toBe(belowY + 38);
		await page.reload();
		await expect(item(page, "parent")).toHaveCSS("height", `${organizerHeight + 38}px`);
		await expect(item(page, "sibling")).toHaveCSS("top", `${siblingY + 38}px`);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
	});

	test(`empty ${type} title immediately pushes and saves nearby items without typing`, async ({ context, page }) => {
		const document = fixture();
		const source = document.rootBoard.items.find(candidate => candidate.type === type)!;
		if (source.type !== "note" && source.type !== "image") throw new Error("Missing titled item.");
		const belowY = source.y + (source.height ?? 46) + 12;
		document.rootBoard.items = [
			source,
			{ id: "below", type: "note", x: source.x, y: belowY, width: 180, height: 46, htmlContent: "Below", typingBold: false },
		];
		document.rootBoard.connections = [];
		const environment = await mockBaselineEnvironment(context, document);
		await page.clock.install();
		await page.goto(NOTES_ORIGIN);
		await menu(page, source.id);
		await editAction(page).click();
		await expect(title(page, source.id)).toHaveValue("");
		await expect(title(page, source.id)).toBeFocused();
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
		await page.clock.runFor(650);
		await expect.poll(() => environment.getDocument().rootBoard.items.find(candidate => candidate.id === "below")?.y).toBe(belowY + 38);
		await title(page, source.id).press("Escape");
		await expect(title(page, source.id)).toHaveCount(0);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
		await page.clock.runFor(650);
		expect(environment.attempts).toHaveLength(1);
		await page.locator("#canvas-home-action").press("Control+z");
		await expect(item(page, "below")).toHaveCSS("top", `${belowY}px`);
		await page.clock.runFor(650);
		await page.locator("#canvas-home-action").press("Control+Shift+z");
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
		await expect(title(page, source.id)).toHaveCount(0);
		await page.clock.runFor(650);
		await page.reload();
		await expect(title(page, source.id)).toHaveCount(0);
		await expect(item(page, "below")).toHaveCSS("top", `${belowY + 38}px`);
	});
}

async function open(context: BrowserContext, page: Page) {
	const environment = await mockNotesEnvironment(context, { ownDocument: fixture() });
	await page.goto(NOTES_ORIGIN);
	await expect(item(page, "note")).toBeVisible();
	return environment;
}

async function menu(page: Page, id: string, touch = false) {
	if (touch) {
		await item(page, id).tap({ position: { x: 40, y: 55 } });
		await page.locator("[data-canvas-action='actions']").tap();
	} else await item(page, id).click({ button: "right", position: { x: 40, y: 55 } });
	await expect(page.locator("#context-menu")).toBeVisible();
}

async function titleStyle(page: Page, id: string) {
	return item(page, id).locator(".item-title-header").evaluate(header => {
		const styles = getComputedStyle(header);
		const input = getComputedStyle(header.querySelector("input")!);
		return {
			height: header.getBoundingClientRect().height, padding: styles.padding, background: styles.backgroundColor,
			border: styles.borderBottom, font: input.font, weight: input.fontWeight, spacing: input.letterSpacing, color: input.color,
		};
	});
}

for (const id of ["note", "image"]) {
	test(`${id} pending title edit finishes before Home navigation and remains undoable`, async ({ context, page }) => {
		const document = fixture();
		const child = { id: "child", title: "Child", items: document.rootBoard.items, connections: document.rootBoard.connections };
		document.rootBoard.items = [{ id: "group", type: "group", x: 200, y: 200, title: "Child", board: child }];
		document.rootBoard.connections = [];
		document.boardPathIds = [document.rootBoard.id, child.id];
		const environment = await mockNotesEnvironment(context, { ownDocument: document });
		await page.goto(`${NOTES_ORIGIN}/?board=${child.id}`);
		await menu(page, id);
		await editAction(page).click();
		await title(page, id).fill("Nested heading");
		const home = page.locator("#canvas-home-action");
		await home.click();
		await expect(item(page, "group")).toBeVisible();
		await expect(item(page, id)).toHaveCount(0);
		await home.press("Control+z");
		await expect(item(page, id)).toBeVisible();
		await expect(title(page, id)).toHaveCount(0);
		await home.press("Control+Shift+z");
		await expect(title(page, id)).toHaveValue("Nested heading");
		await expect.poll(() => environment.getCloudWrites().at(-1)?.document.rootBoard.items[0])
			.toMatchObject({ board: { items: expect.arrayContaining([expect.objectContaining({ id, title: "Nested heading" })]) } });
	});

	test(`${id} native title undo stays in the input and toolbar undo finishes its pending edit`, async ({ context, page }) => {
		await page.setViewportSize({ width: 700, height: 840 });
		const document = fixture();
		const source = document.rootBoard.items.find(candidate => candidate.id === id);
		if (!source || (source.type !== "note" && source.type !== "image")) throw new Error("Missing titled item.");
		source.title = "Original";
		await mockNotesEnvironment(context, { ownDocument: document });
		await page.goto(NOTES_ORIGIN);
		await item(page, id).locator(".item-title-header").dblclick();
		await title(page, id).press("End");
		await title(page, id).pressSequentially("!");
		const undo = page.locator("[data-canvas-action='undo']");
		await expect(undo).toBeEnabled();
		await title(page, id).press("Control+z");
		await expect(title(page, id)).toHaveValue("Original");
		await expect(title(page, id)).toBeFocused();
		await expect(undo).toBeDisabled();
		await title(page, id).press("Control+Shift+z");
		await expect(title(page, id)).toHaveValue("Original!");
		await expect(title(page, id)).toBeFocused();
		await expect(undo).toBeEnabled();
		await undo.click();
		await expect(title(page, id)).toHaveValue("Original");
		await expect(title(page, id)).toBeDisabled();
		await expect(undo).toBeDisabled();
		await page.locator("[data-canvas-action='redo']").click();
		await expect(title(page, id)).toHaveValue("Original!");
	});

	test(`${id} title edit sessions undo and redo adding, renaming and clearing`, async ({ context, page }) => {
		const environment = await open(context, page);
		const body = item(page, id).locator(id === "note" ? ".note-editor" : "img");
		const bodyNode = await body.elementHandle();
		const bodyBounds = await body.boundingBox();
		await menu(page, id);
		await editAction(page).click();
		await title(page, id).fill("First title");
		await title(page, id).press("Enter");
		await item(page, id).locator(".item-title-header").dblclick();
		await title(page, id).fill("Renamed title");
		await title(page, id).press("Escape");
		await item(page, id).locator(".item-title-header").dblclick();
		await title(page, id).fill("");
		await page.locator("#canvas-home-action").focus();
		await expect(title(page, id)).toHaveCount(0);

		const history = page.locator("#canvas-home-action");
		await history.press("Control+z");
		await expect(title(page, id)).toHaveValue("Renamed title");
		await history.press("Control+z");
		await expect(title(page, id)).toHaveValue("First title");
		await history.press("Control+z");
		await expect(title(page, id)).toHaveCount(0);
		await history.press("Control+Shift+z");
		await expect(title(page, id)).toHaveValue("First title");
		await history.press("Control+Shift+z");
		await expect(title(page, id)).toHaveValue("Renamed title");

		await item(page, id).locator(".item-title-header").dblclick();
		await title(page, id).press("Enter");
		await history.press("Control+y");
		await expect(title(page, id)).toHaveCount(0);
		await history.press("Control+z");
		await expect(title(page, id)).toHaveValue("Renamed title");
		expect(await bodyNode!.evaluate(node => node.isConnected)).toBe(true);
		expect((await body.boundingBox())!.height).toBe(bodyBounds!.height);
		await expect.poll(() => environment.getCloudWrites().at(-1)?.document.rootBoard.items.find(candidate => candidate.id === id))
			.toMatchObject({ title: "Renamed title" });
		await page.reload();
		await expect(title(page, id)).toHaveValue("Renamed title");
	});

	test(`${id} title menu, native editing, shared style, deletion history and reload`, async ({ context, page }) => {
		const environment = await open(context, page);
		const body = item(page, "note").locator(".note-editor");
		const image = item(page, "image").locator("img");
		const bodyNode = await body.elementHandle();
		const imageNode = await image.elementHandle();
		const imageSource = await image.getAttribute("src");
		const bodySize = await (id === "note" ? body : image).boundingBox();
		const original = await item(page, id).boundingBox();
		await menu(page, id);
		await expect(editAction(page)).toHaveText("Add title");
		await expect(deleteAction(page)).toBeHidden();
		await editAction(page).click();
		await expect(title(page, id)).toBeFocused();
		await title(page, id).fill("Project title");
		await expect.poll(() => environment.getCloudWrites().some(write =>
			write.document.rootBoard.items.some(candidate => candidate.id === id && "title" in candidate && candidate.title === "Project title"))).toBe(true);
		await title(page, id).press("Enter");
		await expect(title(page, id)).toBeDisabled();
		expect(await titleStyle(page, id)).toEqual(await titleStyle(page, "organizer"));
		expect((await item(page, id).boundingBox())!.height - original!.height).toBe(38);
		expect((await (id === "note" ? body : image).boundingBox())!.height).toBe(bodySize!.height);
		expect(await bodyNode!.evaluate(node => node === document.querySelector(".note-editor"))).toBe(true);
		expect(await imageNode!.evaluate(node => node === document.querySelector(".image-item img"))).toBe(true);
		await menu(page, id);
		await expect(editAction(page)).toHaveText("Edit title");
		await expect(deleteAction(page)).toHaveText("Delete title");
		await editAction(page).click();
		await expect(title(page, id)).toBeFocused();
		await title(page, id).fill("Edited title");
		await title(page, id).press("Escape");
		await item(page, id).locator(".item-title-header").dblclick();
		await expect(title(page, id)).toBeFocused();
		await title(page, id).press("Enter");
		await menu(page, id);
		await deleteAction(page).click();
		await expect(title(page, id)).toHaveCount(0);
		await page.locator("#canvas-home-action").press("Control+z");
		await expect(title(page, id)).toHaveValue("Edited title");
		await page.locator("#canvas-home-action").press("Control+Shift+z");
		await expect(title(page, id)).toHaveCount(0);
		await menu(page, id);
		await expect(editAction(page)).toHaveText("Add title");
		await editAction(page).click();
		await title(page, id).fill("Saved title");
		await title(page, id).press("Enter");
		await expect.poll(() => environment.getCloudWrites().at(-1)?.document.rootBoard.items.find(candidate => candidate.id === id)).toMatchObject({ title: "Saved title" });
		expect(environment.getCloudWrites().at(-1)?.document.version).toBe(CANVAS_DOCUMENT_VERSION);
		await page.reload();
		await expect(title(page, id)).toHaveValue("Saved title");
		await expect(body).toHaveJSProperty("innerHTML", "<b>Note body</b>");
		await expect(image).toHaveAttribute("src", imageSource!);
	});

	test(`${id} empty title with unchanged geometry creates no content or save`, async ({ context, page }) => {
		const environment = await open(context, page);
		const original = await item(page, id).boundingBox();
		await menu(page, id);
		await editAction(page).click();
		await title(page, id).press("Escape");
		await expect(title(page, id)).toHaveCount(0);
		expect(await item(page, id).boundingBox()).toEqual(original);
		await menu(page, id);
		await expect(editAction(page)).toHaveText("Add title");
		await expect(deleteAction(page)).toBeHidden();
		await page.waitForTimeout(650);
		expect(environment.getCloudWrites()).toHaveLength(0);
	});

	test(`${id} touch title double-tap and Done retain native body ownership`, async ({ browser }) => {
		const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
		try {
			const phone = await mobile.newPage();
			await open(mobile, phone);
			await menu(phone, id, true);
			await editAction(phone).tap();
			await expect(title(phone, id)).toBeFocused();
			await expect(phone.locator("#bold-action")).toBeHidden();
			await title(phone, id).fill("Touch title");
			await phone.locator("#editing-done-action").tap();
			await phone.locator("[data-canvas-action='undo']").tap();
			await expect(title(phone, id)).toHaveCount(0);
			await phone.locator("[data-canvas-action='redo']").tap();
			await expect(title(phone, id)).toHaveValue("Touch title");
			await item(phone, id).locator(".item-title-header").tap();
			await item(phone, id).locator(".item-title-header").tap();
			await expect(title(phone, id)).toBeFocused();
			await title(phone, id).fill("New touch title");
			await phone.touchscreen.tap(370, 360);
			await expect(title(phone, id)).toBeDisabled();
			await expect(title(phone, id)).toHaveValue("New touch title");
			if (id === "note") {
				await item(phone, id).locator(".note-editor").tap();
				await item(phone, id).locator(".note-editor").tap();
				await expect(item(phone, id).locator(".note-editor")).toBeFocused();
			}
		} finally { await mobile.close(); }
	});
}

test("note title and body edits remain separate undo entries", async ({ context, page }) => {
	await open(context, page);
	await menu(page, "note");
	await editAction(page).click();
	await title(page, "note").fill("Heading");
	await title(page, "note").press("Enter");
	const body = item(page, "note").locator(".note-editor");
	await body.dblclick();
	await body.fill("Changed body");
	const history = page.locator("#canvas-home-action");
	await history.focus();
	await history.press("Control+z");
	await expect(body).toHaveJSProperty("innerHTML", "<b>Note body</b>");
	await expect(title(page, "note")).toHaveValue("Heading");
	await history.press("Control+z");
	await expect(title(page, "note")).toHaveCount(0);
	await history.press("Control+Shift+z");
	await expect(title(page, "note")).toHaveValue("Heading");
	await expect(body).toHaveJSProperty("innerHTML", "<b>Note body</b>");
	await history.press("Control+Shift+z");
	await expect(body).toHaveText("Changed body");
});

test("clearing an existing title removes it without inventing an untitled label", async ({ context, page }) => {
	await open(context, page);
	await menu(page, "note");
	await editAction(page).click();
	await title(page, "note").fill("Plan");
	await title(page, "note").press("Enter");
	await item(page, "note").locator(".item-title-header").dblclick();
	await title(page, "note").fill("   ");
	await title(page, "note").press("Enter");
	await expect(title(page, "note")).toHaveCount(0);
	await menu(page, "note");
	await expect(editAction(page)).toHaveText("Add title");
	await expect(deleteAction(page)).toBeHidden();
});

test("title editing does not enable note-body input and keeps native composition provisional", async ({ context, page }) => {
	const environment = await open(context, page);
	await page.clock.install();
	await menu(page, "note");
	await editAction(page).click();
	await title(page, "note").evaluate(input => {
		input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
		if (!(input instanceof HTMLInputElement)) throw new Error("Missing title input.");
		input.value = "Provisional title";
		input.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
	});
	await item(page, "note").locator(".note-editor").evaluate(editor => {
		editor.innerHTML = "Inactive text must not save";
		editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
	});
	await page.clock.runFor(650);
	expect(environment.getCloudWrites()).toHaveLength(0);
	await expect(page.locator("[data-canvas-action='undo']")).toBeDisabled();
	await title(page, "note").evaluate(input => {
		input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
	});
	await page.clock.runFor(650);
	await expect.poll(() => environment.getCloudWrites().at(-1)?.document.rootBoard.items[0]).toMatchObject({
		title: "Provisional title", htmlContent: "<b>Note body</b>",
	});
	await title(page, "note").press("Enter");
	await page.locator("#canvas-home-action").press("Control+z");
	await expect(title(page, "note")).toHaveCount(0);
	await expect(item(page, "note").locator(".note-editor")).toHaveJSProperty("innerHTML", "<b>Note body</b>");
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await page.reload();
	await expect(item(page, "note").locator(".note-editor")).toHaveJSProperty("innerHTML", "<b>Note body</b>");
});

test("shared viewers cannot add, delete or edit note/image titles", async ({ context, page }) => {
	const document = fixture();
	document.rootBoard.id = SHARED_BOARD_ID;
	document.boardPathIds = [SHARED_BOARD_ID];
	for (const candidate of document.rootBoard.items) {
		if (candidate.type === "note" || candidate.type === "image") candidate.title = "Read only title";
	}
	const environment = await mockNotesEnvironment(context, { sharedDocument: document, sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	for (const id of ["note", "image"]) {
		await expect(title(page, id)).toHaveValue("Read only title");
		await item(page, id).locator(".item-title-header").dblclick();
		await expect(title(page, id)).toBeDisabled();
		await item(page, id).click({ button: "right" });
		await expect(editAction(page)).toBeHidden();
		await expect(deleteAction(page)).toBeHidden();
	}
	expect(environment.getCloudWrites()).toHaveLength(0);
});
