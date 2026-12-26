import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { contact, touchSession } from "./fixtures/touch-input";
import { assertChromeLayout } from "./fixtures/responsive-chrome";
import { selectCanvasTheme } from "./fixtures/canvas-theme";
import { createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY } from "./fixtures/notes-environment";

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

function fixture() {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [
		{ id: "first", type: "note", x: 20, y: 140, width: 170, height: 80, htmlContent: "First note", typingBold: false },
		{ id: "second", type: "note", x: 20, y: 300, width: 170, height: 80, htmlContent: "Second note", typingBold: false },
		{ id: "group", type: "group", title: "Child", x: 220, y: 140, board: { id: "child", title: "Child", items: [], connections: [] } },
		{ id: "picture", type: "image", x: 225, y: 300, width: 110, height: 90, src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="110" height="90"><rect width="110" height="90" fill="teal"/></svg>')}` },
		{ id: "organizer", type: "organizer", title: "Tasks", x: 20, y: 470, width: 240, height: 180 },
		{ id: "contained", type: "note", x: 30, y: 518, width: 170, height: 60, htmlContent: "Contained note", typingBold: false, parentOrganizerId: "organizer" },
	];
	document.rootBoard.connections = [{ id: "original-edge", fromItemId: "first", toItemId: "second" }];
	return document;
}

async function open(context: BrowserContext, page: Page, initial = fixture()) {
	const environment = await mockBaselineEnvironment(context, initial);
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator('[data-canvas-action="select"]')).toBeEnabled();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return environment;
}

const item = (page: Page, id: string) => page.locator(`.item[data-item-id="${id}"]`);
const action = (page: Page, name: string) => page.locator(`#context-menu button`).getByText(name, { exact: true });
const panel = (page: Page) => page.locator("#item-command-panel");
const toolbar = (page: Page, name: string) => page.locator(`[data-canvas-action="${name}"]`);

async function actions(page: Page, id: string) {
	const target = item(page, id);
	if (await target.locator(".organizer-header").count()) await target.tap({ position: { x: 20, y: 15 } });
	else await target.tap();
	await toolbar(page, "actions").tap();
	await expect(page.locator("#context-menu")).toBeVisible();
}

async function connectionPoint(page: Page, offset = 0) {
	return page.locator(".connection-line").first().evaluate((element, offset) => {
		if (!(element instanceof SVGLineElement)) throw new Error("Missing connection line.");
		const matrix = element.getScreenCTM();
		if (!matrix) throw new Error("Missing connection projection.");
		const midpoint = new DOMPoint((element.x1.baseVal.value + element.x2.baseVal.value) / 2,
			(element.y1.baseVal.value + element.y2.baseVal.value) / 2).matrixTransform(matrix);
		return { x: midpoint.x + offset, y: midpoint.y };
	}, offset);
}

async function saved(page: Page, environment: Awaited<ReturnType<typeof open>>, count: number) {
	await page.clock.runFor(600);
	await expect.poll(() => environment.attempts.filter(attempt => attempt.outcome === "committed").length).toBe(count);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
}

test("Select toggles items, never opens/edits/drags them, and stays view-only", async ({ context, page }) => {
	const environment = await open(context, page);
	const before = await page.locator("#canvas-items-layer").getAttribute("style");
	await toolbar(page, "select").tap();
	await item(page, "first").tap();
	await item(page, "group").tap();
	await expect(page.locator("[data-selection-count]")).toHaveText("2 selected");
	await item(page, "group").tap();
	await expect(page.locator("[data-selection-count]")).toHaveText("1 selected");
	await item(page, "first").tap();
	await item(page, "first").tap();
	await expect(item(page, "first")).not.toHaveClass(/is-editing/);
	const session = await touchSession(context, page);
	await contact(session, "touchStart", [{ x: 90, y: 170, id: 1 }]);
	await contact(session, "touchMove", [{ x: 150, y: 230, id: 1 }]);
	await contact(session, "touchEnd");
	await expect(item(page, "first")).toHaveCSS("left", "20px");
	await page.touchscreen.tap(370, 430);
	await expect(page.locator("[data-selection-count]")).toHaveText("0 selected");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.getByRole("button", { name: "Exit Select", exact: true }).tap();
	await expect(toolbar(page, "select")).toHaveAttribute("aria-pressed", "false");
	await page.clock.runFor(2_500);
	expect(await page.locator("#canvas-items-layer").getAttribute("style")).toBe(before);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	await session.detach();
});

test("Select yields to explicit Rename and Add so native editors never inherit selection gestures", async ({ context, page }) => {
	await open(context, page);
	await toolbar(page, "select").tap();
	await item(page, "group").tap();
	await toolbar(page, "actions").tap();
	await page.locator("#rename-group-action").tap();
	await expect(item(page, "group").locator("input")).toBeFocused();
	await expect(toolbar(page, "select")).toHaveAttribute("aria-pressed", "false");
	await page.locator("#editing-done-action").tap();
	await toolbar(page, "select").tap();
	await toolbar(page, "add").tap();
	await page.locator("#create-note-action").tap();
	await expect(page.locator(".note.is-editing .note-editor")).toBeFocused();
	await expect(toolbar(page, "select")).toHaveAttribute("aria-pressed", "false");
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1024, height: 768 }]) {
	test(`touch Edit note remains available and exits Select at ${viewport.width}px`, async ({ context, page }) => {
		await page.setViewportSize(viewport);
		const environment = await open(context, page);
		await toolbar(page, "select").tap();
		await actions(page, "first");
		await action(page, "Edit note").tap();
		await expect(item(page, "first").locator(".note-editor")).toBeFocused();
		await expect(toolbar(page, "select")).toHaveAttribute("aria-pressed", "false");
		await page.locator("#editing-done-action").tap();
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
	});
}

test("marquee selects in world coordinates, while pinch/cancel restores the prior selection", async ({ context, page }) => {
	const environment = await open(context, page);
	await toolbar(page, "select").tap();
	await item(page, "picture").tap();
	const session = await touchSession(context, page);
	const start = { x: 5, y: 100, id: 1 };
	const end = { x: 195, y: 400, id: 1 };
	await contact(session, "touchStart", [start]);
	await contact(session, "touchMove", [end]);
	await expect(page.locator(".selection-marquee")).toBeVisible();
	await expect(page.locator("[data-selection-count]")).toHaveText("2 selected");
	await contact(session, "touchStart", [end, { x: 300, y: 410, id: 2 }]);
	await expect(page.locator(".selection-marquee")).toBeHidden();
	await expect(item(page, "picture")).toHaveClass(/is-selected/);
	await expect(item(page, "first")).not.toHaveClass(/is-selected/);
	await contact(session, "touchMove", [{ ...end, x: 180 }, { x: 325, y: 410, id: 2 }]);
	await page.clock.runFor(16);
	await contact(session, "touchEnd");
	await toolbar(page, "select").tap();
	await page.locator("#zoom-indicator").tap();
	await page.locator("#zoom-reset-action").tap();
	await toolbar(page, "select").tap();
	const cameraBefore = await page.locator("#canvas-items-layer").getAttribute("style");
	await contact(session, "touchStart", [start]);
	await contact(session, "touchMove", [end]);
	await contact(session, "touchCancel");
	await expect(item(page, "picture")).toHaveClass(/is-selected/);
	expect(await page.locator("#canvas-items-layer").getAttribute("style")).toBe(cameraBefore);
	await contact(session, "touchStart", [start]);
	await contact(session, "touchMove", [end]);
	await contact(session, "touchEnd");
	await expect(page.locator(".selection-marquee")).toBeHidden();
	await expect(item(page, "first")).toHaveClass(/is-selected/);
	await expect(item(page, "second")).toHaveClass(/is-selected/);
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	await session.detach();
});

test("multi-select duplicate/delete each commit once and undo restores the whole action", async ({ context, page }) => {
	const environment = await open(context, page);
	await toolbar(page, "select").tap();
	await item(page, "first").tap();
	await item(page, "second").tap();
	await toolbar(page, "actions").tap();
	await page.locator("#duplicate-selection-action").tap();
	await expect(page.locator(".item")).toHaveCount(8);
	await saved(page, environment, 1);
	await expect(page.locator("[data-selection-count]")).toHaveText("2 selected");
	await toolbar(page, "actions").tap();
	await expect(page.locator("#context-menu").getByRole("button", { name: /^Delete/ })).toHaveText(["Delete"]);
	await action(page, "Delete").tap();
	await expect(page.locator(".item")).toHaveCount(6);
	await saved(page, environment, 2);
	await toolbar(page, "undo").tap();
	await expect(page.locator(".item")).toHaveCount(8);
	await saved(page, environment, 3);
	await toolbar(page, "undo").tap();
	await expect(page.locator(".item")).toHaveCount(6);
	await saved(page, environment, 4);
});

test("internal item Copy/Paste works across boards without system clipboard access", async ({ context, page }) => {
	const environment = await open(context, page);
	await page.evaluate(() => { Object.defineProperty(navigator, "clipboard", { get() { throw new Error("System clipboard must not be used."); } }); });
	await toolbar(page, "add").tap();
	await expect(page.locator("#context-menu")).toBeVisible();
	await expect(action(page, "Paste items here")).toHaveCount(0);
	await expect(page.locator("#create-note-action")).toBeVisible();
	await actions(page, "first");
	await action(page, "Copy item").tap();
	await actions(page, "group");
	await action(page, "Open group").tap();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await toolbar(page, "add").tap();
	await action(page, "Paste items here").tap();
	await expect(page.locator(".note-editor")).toHaveText("First note");
	await saved(page, environment, 1);
	const child = environment.getDocument().rootBoard.items.find(candidate => candidate.type === "group");
	if (child?.type !== "group") throw new Error("Missing child board.");
	expect(child.board.items[0].id).not.toBe("first");
	await toolbar(page, "undo").tap();
	await expect(page.locator(".item")).toHaveCount(0);
	await saved(page, environment, 2);
});

test("item menus retain Move to without the unrequested actions or zoom steps", async ({ context, page }) => {
	const environment = await open(context, page);
	await actions(page, "first");
	for (const name of ["Position / size...", "Organizer / order...", "Connections...", "Automatic note height"]) {
		await expect(action(page, name)).toHaveCount(0);
	}
	await action(page, "Move to...").tap();
	await expect(panel(page).getByRole("button", { name: "Group: Child", exact: true })).toBeVisible();
	await panel(page).getByRole("button", { name: "Close item actions" }).tap();
	await page.locator("#zoom-indicator").tap();
	await expect(page.locator("#zoom-menu button")).toHaveText(["Reset to 100%", "Center screen"]);
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
});

test.describe("Move to submenu appearance", () => {
	test.use({ hasTouch: false, isMobile: false });
	for (const viewport of [{ width: 1280, height: 720 }, { width: 320, height: 480 }]) {
		test(`right-click Move to matches Invite styles at ${viewport.width}px`, async ({ context, page }) => {
			await page.setViewportSize(viewport);
			const environment = await mockBaselineEnvironment(context, fixture());
			await installBaselineProbe(context);
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			const appearance = (selector: string) => page.locator(selector).evaluate(async element => {
				await Promise.all(element.getAnimations().map(animation => animation.finished));
				const style = getComputedStyle(element);
				return {
					height: element.getBoundingClientRect().height,
					surface: [style.padding, style.borderWidth, style.borderColor, style.borderStyle,
						style.borderRadius, style.backgroundColor, style.boxShadow],
					text: [style.color, style.fontFamily, style.fontSize, style.fontWeight,
						style.lineHeight, style.letterSpacing],
					outline: style.outline,
				};
			});
			for (const theme of ["blue", "pink", "red"]) {
				if (theme !== "blue") await selectCanvasTheme(page.locator("#canvas"), theme);
				await item(page, "first").click({ button: "right" });
				await action(page, "Move to...").click();
				await expect(panel(page)).toBeVisible();
				const close = panel(page).getByRole("button", { name: "Close item actions" });
				const destination = panel(page).getByRole("button", { name: "Group: Child", exact: true });
				const destinationSelector = "#item-command-panel [data-command-body] > button";
				await page.mouse.move(0, 0);
				await close.evaluate(button => button.blur());
				const normal = await appearance(destinationSelector);
				expect(await appearance("[data-command-close]")).toEqual(normal);
				const surface = (await appearance("#item-command-panel")).surface;
				const title = (await appearance("#item-command-title")).text;
				if (viewport.width === 320) {
					for (const control of [close, destination]) {
						const bounds = await control.boundingBox();
						if (!bounds) throw new Error("Missing Move to control.");
						expect(bounds.width).toBeGreaterThanOrEqual(44);
						expect(bounds.height).toBeGreaterThanOrEqual(44);
					}
				}
				await destination.hover();
				const hovered = await appearance(destinationSelector);
				expect(hovered).not.toEqual(normal);
				await close.hover();
				expect(await appearance("[data-command-close]")).toEqual(hovered);
				await page.mouse.move(0, 0);
				await close.focus();
				await page.keyboard.press("Tab");
				await expect(destination).toBeFocused();
				const focused = await appearance(destinationSelector);
				await page.keyboard.press("Shift+Tab");
				await expect(close).toBeFocused();
				expect(await appearance("[data-command-close]")).toEqual(focused);
				await page.keyboard.press("Escape");
				await expect(panel(page)).toBeHidden();
				await page.locator("#share-invite-button").click();
				await expect(page.locator("#share-invite-popover")).toBeVisible();
				expect((await appearance("#share-invite-popover")).surface).toEqual(surface);
				expect((await appearance("#share-invite-title")).text).toEqual(title);
				const cancel = page.locator("#share-invite-cancel-action");
				expect(await appearance("#share-invite-cancel-action")).toEqual(normal);
				await cancel.hover();
				expect(await appearance("#share-invite-cancel-action")).toEqual(hovered);
				await page.mouse.move(0, 0);
				await page.locator("#share-link-button").focus();
				await page.keyboard.press("Tab");
				await expect(cancel).toBeFocused();
				expect(await appearance("#share-invite-cancel-action")).toEqual(focused);
				await cancel.press("Enter");
				await expect(page.locator("#share-invite-popover")).toBeHidden();
			}
			expect(environment.attempts).toHaveLength(0);
			const probe = await readBaselineProbe(page);
			expect(probe.broadcasts).toBe(0);
			expect(probe.storage).toHaveLength(0);
		});
	}
});

test("Move to carries an organizer's children/internal links and provides an ancestor return route", async ({ context, page }) => {
	const initial = fixture();
	const first = initial.rootBoard.items[0];
	if (first.type !== "note") throw new Error("Missing fixture note.");
	first.parentOrganizerId = "organizer";
	initial.rootBoard.connections.push({ id: "inside", fromItemId: "first", toItemId: "contained" });
	const environment = await open(context, page, initial);
	await actions(page, "organizer");
	await action(page, "Move to...").tap();
	await panel(page).getByRole("button", { name: "Group: Child", exact: true }).tap();
	await expect(item(page, "organizer")).toHaveCount(0);
	await saved(page, environment, 1);
	await actions(page, "group");
	await action(page, "Open group").tap();
	await expect(page.locator(".item")).toHaveCount(3);
	await expect(page.locator(".connection-line")).toHaveCount(1);
	await actions(page, "organizer");
	await action(page, "Move to...").tap();
	await panel(page).getByRole("button", { name: "Ancestor: Home", exact: true }).tap();
	await expect(page.locator(".item")).toHaveCount(0);
	await saved(page, environment, 2);
	await page.getByRole("button", { name: "Go to your Home", exact: true }).tap();
	await expect(item(page, "organizer")).toBeVisible();
	await expect(item(page, "contained")).toBeVisible();
	await expect(page.locator(".connection-line")).toHaveCount(1);
});

test("Connect retains explicit cancellation and camera movement before tapping a target", async ({ context, page }) => {
	const environment = await open(context, page);
	await actions(page, "first");
	await page.locator("#connect-note-action").tap();
	await expect(page.locator("[data-connection-status]")).toBeVisible();
	await page.getByRole("button", { name: "Cancel", exact: true }).tap();
	await expect(page.locator("[data-connection-status]")).toBeHidden();
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
	await actions(page, "first");
	await page.locator("#connect-note-action").tap();
	const session = await touchSession(context, page);
	await contact(session, "touchStart", [{ x: 345, y: 430, id: 1 }, { x: 345, y: 550, id: 2 }]);
	await contact(session, "touchMove", [{ x: 340, y: 425, id: 1 }, { x: 350, y: 575, id: 2 }]);
	await page.clock.runFor(16);
	await contact(session, "touchEnd");
	await expect(page.locator("[data-connection-status]")).toBeVisible();
	await item(page, "picture").tap();
	await expect(page.locator(".connection-line")).toHaveCount(2);
	await saved(page, environment, 1);
	await toolbar(page, "undo").tap();
	await expect(page.locator(".connection-line")).toHaveCount(1);
	await saved(page, environment, 2);
	await session.detach();
});

test("Select and multi-item actions work inside the iframe without reloading it", async ({ context, page }) => {
	const environment = await mockBaselineEnvironment(context, fixture());
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(`${HOST_ORIGIN}/tools/note`);
	const app = page.frames().find(frame => frame.url().startsWith(NOTES_ORIGIN));
	if (!app) throw new Error("Missing Notes frame.");
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	const timeOrigin = await app.evaluate(() => performance.timeOrigin);
	await app.locator('[data-canvas-action="select"]').tap();
	await app.locator('[data-item-id="first"]').tap();
	await app.locator('[data-item-id="second"]').tap();
	await expect(app.locator("[data-selection-count]")).toHaveText("2 selected");
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(app)).broadcasts).toBe(0);
	await app.locator('[data-canvas-action="actions"]').tap();
	await app.locator("#duplicate-selection-action").tap();
	await expect(app.locator(".item")).toHaveCount(8);
	await page.clock.runFor(600);
	await expect.poll(() => environment.attempts.filter(attempt => attempt.outcome === "committed").length).toBe(1);
	expect(await app.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
	test(`selection feedback stays centered through Saving and Saved at ${viewport.width} x ${viewport.height}`, async ({ context, page }) => {
		await page.setViewportSize(viewport);
		const environment = await open(context, page);
		await toolbar(page, "select").tap();
		await item(page, "first").tap();
		const status = page.locator("[data-selection-status]");
		const before = await status.boundingBox();
		const controls = await page.locator(".canvas-action-toolbar").boundingBox();
		if (!before || !controls) throw new Error("Missing selection feedback bounds.");
		const held = environment.blockNextSave();
		try {
			await toolbar(page, "actions").tap();
			await page.locator("#duplicate-selection-action").tap();
			await page.clock.runFor(600);
			await held.requested;
			await expect(page.locator(".canvas-save-status-label")).toHaveText("Saving... | Do not close");
			const saving = await status.boundingBox();
			if (!saving) throw new Error("Missing saving selection feedback.");
			expect(Math.abs(saving.x + saving.width / 2 - before.x - before.width / 2)).toBeLessThanOrEqual(1);
			expect(await page.locator(".canvas-action-toolbar").boundingBox()).toEqual(controls);
			await assertChromeLayout(page);
		} finally { held.release(); }
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		const after = await status.boundingBox();
		if (!after) throw new Error("Missing saved selection feedback.");
		expect(Math.abs(after.x + after.width / 2 - before.x - before.width / 2)).toBeLessThanOrEqual(1);
		await assertChromeLayout(page);
	});
}

for (const zoom of [0.25, 0.5, 1, 2]) {
	for (const gesture of ["tap", "long press"] as const) {
		test(`${gesture} directly deletes a connection with a finger-sized target at ${zoom * 100}%`, async ({ context, page }) => {
			const initial = fixture();
			initial.rootBoard.items = [
				{ id: "first", type: "note", x: 70 / zoom, y: 150 / zoom, width: 170, height: 80, htmlContent: "First", typingBold: false },
				{ id: "second", type: "note", x: 70 / zoom, y: 450 / zoom, width: 170, height: 80, htmlContent: "Second", typingBold: false },
			];
			initial.camera = { x: 0, y: 0, zoom };
			const environment = await open(context, page, initial);
			if (zoom === 1 && gesture === "tap") await toolbar(page, "select").tap();
			const line = page.locator(".connection-line");
			const point = await connectionPoint(page, 18);
			const session = await touchSession(context, page);
			if (gesture === "tap") await page.touchscreen.tap(point.x, point.y);
			else {
				await contact(session, "touchStart", [{ ...point, id: 1 }]);
				await page.clock.runFor(500);
				await expect(page.locator("#delete-connection-action")).toBeVisible();
				await contact(session, "touchEnd");
			}
			await expect(page.locator("#delete-connection-action")).toBeVisible();
			expect(environment.attempts).toHaveLength(0);
			await page.locator("#delete-connection-action").tap();
			await expect(line).toHaveCount(0);
			await saved(page, environment, 1);
			await toolbar(page, "undo").tap();
			await expect(line).toHaveCount(1);
			await saved(page, environment, 2);
			await toolbar(page, "redo").tap();
			await saved(page, environment, 3);
			await page.reload();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			await expect(line).toHaveCount(0);
			await expect(page.locator(".note")).toHaveCount(2);
			await session.detach();
		});
	}
}

test("connection cancellation and movement yield to the camera without opening actions or writing content", async ({ context, page }) => {
	const environment = await open(context, page);
	const point = await connectionPoint(page, 18);
	const layer = page.locator("#canvas-items-layer");
	const before = await layer.getAttribute("style");
	const session = await touchSession(context, page);
	await contact(session, "touchStart", [{ ...point, id: 1 }]);
	await contact(session, "touchCancel");
	await page.clock.runFor(600);
	await expect(page.locator("#context-menu")).toBeHidden();
	expect(await layer.getAttribute("style")).toBe(before);
	await contact(session, "touchStart", [{ ...point, id: 1 }]);
	await contact(session, "touchMove", [{ x: point.x + 40, y: point.y + 30, id: 1 }]);
	await page.clock.runFor(16);
	await contact(session, "touchEnd");
	await page.clock.runFor(600);
	await expect(page.locator("#context-menu")).toBeHidden();
	expect(await layer.getAttribute("style")).not.toBe(before);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	await expect(page.locator(".connection-line")).toHaveCount(1);
	await session.detach();
});

test.describe("desktop item and connection actions", () => {
	test.use({ viewport: { width: 1024, height: 768 }, isMobile: false, hasTouch: false });
	test("blank canvas Paste is absent until items are copied and remains available after pasting", async ({ context, page }) => {
		const environment = await open(context, page);
		await page.mouse.click(600, 300, { button: "right" });
		await expect(page.locator("#context-menu")).toBeVisible();
		await expect(action(page, "Paste items here")).toHaveCount(0);
		await expect(page.locator("#create-note-action")).toBeVisible();
		await item(page, "first").click({ button: "right" });
		await action(page, "Copy item").click();
		await page.mouse.click(600, 300, { button: "right" });
		await expect(action(page, "Paste items here")).toBeVisible();
		await expect(action(page, "Paste items here")).toBeEnabled();
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
		await action(page, "Paste items here").click();
		await expect(page.locator(".item")).toHaveCount(7);
		await expect(page.locator(".note-editor").getByText("First note", { exact: true })).toHaveCount(2);
		await saved(page, environment, 1);
		await page.mouse.click(600, 430, { button: "right" });
		await expect(action(page, "Paste items here")).toBeVisible();
		await expect(action(page, "Paste items here")).toBeEnabled();
	});
	for (const [id, type] of [["first", "note"], ["picture", "image"], ["group", "group"], ["organizer", "organizer"]]) {
		test(`one Delete action removes the right-clicked ${type} without a selection and supports undo/redo/reload`, async ({ context, page }) => {
			const environment = await open(context, page);
			await item(page, id).click({ button: "right", position: { x: 20, y: 15 } });
			const menu = page.locator("#context-menu");
			await expect(menu).toBeVisible();
			await expect(page.locator(".item.is-selected")).toHaveCount(0);
			await expect(menu.getByRole("button", { name: /^Delete/ })).toHaveText(["Delete"]);
			await action(page, "Delete").click();
			await expect(item(page, id)).toHaveCount(0);
			await expect(page.locator(".item")).toHaveCount(5);
			await expect(page.locator(".connection-line")).toHaveCount(id === "first" ? 0 : 1);
			await saved(page, environment, 1);
			await page.keyboard.press("Control+z");
			await expect(item(page, id)).toBeVisible();
			await expect(page.locator(".item")).toHaveCount(6);
			await expect(page.locator(".connection-line")).toHaveCount(1);
			await saved(page, environment, 2);
			await page.keyboard.press("Control+Shift+z");
			await expect(item(page, id)).toHaveCount(0);
			await saved(page, environment, 3);
			await page.reload();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			await expect(item(page, id)).toHaveCount(0);
			await expect(page.locator(".item")).toHaveCount(5);
		});
	}
	for (const count of [1, 2]) {
		test(`Delete targets the ${count}-item selection even when right-clicking an unselected item`, async ({ context, page }) => {
			const environment = await open(context, page);
			await item(page, "first").click();
			if (count === 2) await item(page, "second").click({ modifiers: ["Control"] });
			await expect(page.locator(".item.is-selected")).toHaveCount(count);
			await item(page, "group").click({ button: "right", position: { x: 20, y: 15 } });
			await expect(page.locator(".item.is-selected")).toHaveCount(count);
			await expect(item(page, "group")).not.toHaveClass(/is-selected/);
			await expect(page.locator("#context-menu").getByRole("button", { name: /^Delete/ })).toHaveText(["Delete"]);
			await action(page, "Delete").click();
			await expect(item(page, "first")).toHaveCount(0);
			await expect(item(page, "second")).toHaveCount(count === 2 ? 0 : 1);
			await expect(item(page, "group")).toBeVisible();
			await saved(page, environment, 1);
			await page.keyboard.press("Control+z");
			await expect(page.locator(".item")).toHaveCount(6);
			await expect(page.locator(".connection-line")).toHaveCount(1);
			await saved(page, environment, 2);
		});
	}
	for (const viewport of [{ width: 1024, height: 768 }, { width: 390, height: 844 }]) {
		test(`desktop menus omit Edit note while retaining double-click editing at ${viewport.width}px`, async ({ context, page }) => {
			await page.setViewportSize(viewport);
			const environment = await open(context, page);
			await item(page, "first").click({ button: "right" });
			await expect(page.locator("#context-menu")).toBeVisible();
			await expect(action(page, "Edit note")).toBeHidden();
			await expect(page.getByRole("button", { name: "Edit note", exact: true })).toHaveCount(0);
			await expect(action(page, "Move to...")).toBeVisible();
			await action(page, "Copy item").click();
			await item(page, "group").click({ button: "right" });
			await expect(action(page, "Open group")).toBeVisible();
			await action(page, "Copy item").click();
			await item(page, "first").locator(".note-editor").dblclick();
			await expect(item(page, "first").locator(".note-editor")).toBeFocused();
			await page.clock.runFor(2_500);
			expect(environment.attempts).toHaveLength(0);
		});
	}
	test("right click retains direct deletion and rendered undo/redo", async ({ context, page }) => {
		const environment = await open(context, page);
		const point = await connectionPoint(page, 6);
		await page.mouse.click(point.x, point.y, { button: "right" });
		await page.locator("#delete-connection-action").click();
		await expect(page.locator(".connection-line")).toHaveCount(0);
		await saved(page, environment, 1);
		await page.keyboard.press("Control+z");
		await expect(page.locator(".connection-line")).toHaveCount(1);
		await saved(page, environment, 2);
		await page.keyboard.press("Control+Shift+z");
		await expect(page.locator(".connection-line")).toHaveCount(0);
		await saved(page, environment, 3);
	});
});

test("viewers can Select and marquee but cannot mutate through the toolbar", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await toolbar(page, "select").tap();
	await page.locator(".note").tap();
	await expect(page.locator("[data-selection-count]")).toHaveText("1 selected");
	await expect(toolbar(page, "actions")).toBeDisabled();
	await expect(toolbar(page, "add")).toBeDisabled();
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("logout cancels modes/panels and clears the internal clipboard before another account", async ({ context, page }) => {
	const environment = await open(context, page);
	await actions(page, "first");
	await action(page, "Copy item").tap();
	await actions(page, "first");
	await action(page, "Move to...").tap();
	environment.setSession(false);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await page.clock.runFor(100);
	await expect(page.locator("#canvas-no-access-state")).toBeVisible();
	await expect(panel(page)).toBeHidden();
	environment.setSession(true, 8);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await page.clock.runFor(100);
	await expect(toolbar(page, "add")).toBeEnabled();
	await toolbar(page, "add").tap();
	await expect(page.locator("#context-menu")).toBeVisible();
	await expect(action(page, "Paste items here")).toHaveCount(0);
	expect(environment.attempts).toHaveLength(0);
});

test("selection/count/footer and a scrollable panel stay reachable at the minimum frame width", async ({ context, page }) => {
	await page.setViewportSize({ width: 288, height: 396 });
	const initial = fixture();
	for (let index = 0; index < 12; index++) initial.rootBoard.items.push({
		id: `destination-${index}`, type: "group", title: `Destination ${index}`, x: 220, y: 140,
		board: { id: `board-${index}`, title: `Destination ${index}`, items: [], connections: [] },
	});
	await open(context, page, initial);
	await toolbar(page, "select").tap();
	await item(page, "first").tap();
	await toolbar(page, "actions").tap();
	await action(page, "Move to...").tap();
	for (const control of [toolbar(page, "select"), toolbar(page, "actions"), panel(page).getByRole("button", { name: "Close item actions" })]) {
		const bounds = await control.boundingBox();
		if (!bounds) throw new Error("Missing touch control.");
		expect(bounds.width).toBeGreaterThanOrEqual(44);
		expect(bounds.height).toBeGreaterThanOrEqual(44);
		expect(bounds.x).toBeGreaterThanOrEqual(0);
		expect(bounds.x + bounds.width).toBeLessThanOrEqual(288);
		expect(bounds.y + bounds.height).toBeLessThanOrEqual(396);
	}
	expect(await panel(page).evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true);
	await panel(page).getByRole("button", { name: "Group: Destination 11", exact: true }).tap();
	await expect(panel(page)).toBeHidden();
	await expect(item(page, "first")).toHaveCount(0);
});
