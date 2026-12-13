import { expect, test, type BrowserContext, type CDPSession, type Frame, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import {
	createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID,
	SHARED_BOARD_ID, SHARED_QUERY,
} from "./fixtures/notes-environment";

test.use({ viewport: { width: 1024, height: 900 }, hasTouch: true, isMobile: true });
test.beforeEach(async ({ page }) => { await page.clock.install(); });

function documentFixture() {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items.push({
		id: "organizer", type: "organizer", x: 700, y: 180, width: 240, height: 220, title: "Organizer",
	});
	const note = document.rootBoard.items[0];
	if (note.type !== "note") throw new Error("Missing fixture note.");
	note.width = 240;
	note.height = 140;
	note.htmlContent = "Native scrolling and editing. ".repeat(100);
	return document;
}

async function camera(app: Page | Frame) {
	return app.locator("#canvas-items-layer").evaluate(element => {
		const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
		return { x: matrix.e, y: matrix.f, zoom: matrix.a };
	});
}

async function bounds(app: Page | Frame) {
	const box = await app.locator("#canvas").boundingBox();
	if (!box) throw new Error("Missing canvas bounds.");
	return box;
}

const touchTargets = new WeakMap<CDPSession, Page | Frame>();

async function touchSession(context: BrowserContext, page: Page, app: Page | Frame = page) {
	const cdp = await context.newCDPSession(page);
	touchTargets.set(cdp, app);
	return cdp;
}

async function contact(cdp: CDPSession, type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel",
	points: { x: number; y: number; id: number }[] = []) {
	const app = touchTargets.get(cdp);
	if (!app) throw new Error("Missing native touch target.");
	// CDP acknowledges queued input before Chromium delivers its native DOM event.
	await app.evaluate(type => {
		Reflect.set(window, "__notesTouchDelivery", new Promise<void>(resolve => {
			document.addEventListener(type.toLowerCase(), () => resolve(), { once: true, passive: true });
		}));
	}, type);
	await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
	await app.evaluate(async () => {
		await Reflect.get(window, "__notesTouchDelivery");
		Reflect.deleteProperty(window, "__notesTouchDelivery");
	});
}

async function doubleTap(page: Page, x: number, y: number) {
	await page.touchscreen.tap(x, y);
	await page.touchscreen.tap(x, y);
}

function notesFrame(page: Page): Frame {
	const frame = page.frames().find(candidate => candidate.url().startsWith(NOTES_ORIGIN));
	if (!frame) throw new Error("Missing Notes frame.");
	return frame;
}

async function ownHomeReady(app: Page | Frame) {
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(app.locator("#canvas-no-access-state")).toBeHidden();
	await expect(app.locator("#share-invite-button")).toBeVisible();
	await pauseClock("clock" in app ? app : app.page());
}

async function pauseClock(page: Page) {
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
}

for (const embedded of [false, true]) {
	test(`native background pan/pinch, navigation and refresh stay view-only (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, documentFixture());
		await installBaselineProbe(context);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		let app: Page | Frame = embedded ? notesFrame(page) : page;
		await ownHomeReady(app);
		const box = await bounds(app);
		const cdp = await touchSession(context, page, app);
		const start = { x: box.x + 600, y: box.y + 600, id: 1 };
		await contact(cdp, "touchStart", [start]);
		await contact(cdp, "touchMove", [{ ...start, x: start.x + 40, y: start.y - 30 }]);
		await contact(cdp, "touchEnd");
		await expect.poll(() => camera(app)).toEqual({ x: 40, y: -30, zoom: 1 });
		const first = { x: box.x + 400, y: box.y + 650, id: 1 };
		const second = { x: box.x + 500, y: box.y + 650, id: 2 };
		await contact(cdp, "touchStart", [first, second]);
		await contact(cdp, "touchMove", [
			{ ...first, x: first.x + 20, y: first.y + 25 },
			{ ...second, x: second.x - 20, y: second.y + 25 },
		]);
		await page.clock.runFor(16);
		await contact(cdp, "touchEnd");
		const view = await camera(app);
		expect(view.zoom).toBeCloseTo(0.6);
		expect(410 * view.zoom + view.x).toBeCloseTo(450);
		expect(680 * view.zoom + view.y).toBeCloseTo(675);
		const group = await app.locator('[data-item-id="private-group"]').boundingBox();
		if (!group) throw new Error("Missing group.");
		await doubleTap(page, group.x + group.width / 2, group.y + group.height / 2);
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await app.getByRole("button", { name: "Go to your Home", exact: true }).tap();
		await ownHomeReady(app);
		expect(await camera(app)).toEqual(view);
		await page.clock.runFor(2_500);
		await expect.poll(() => app.evaluate(() => sessionStorage.getItem("notes.canvas.camera.session.v1"))).not.toBeNull();
		await page.reload();
		app = embedded ? notesFrame(page) : page;
		await ownHomeReady(app);
		expect(await camera(app)).toEqual(view);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(app)).broadcasts).toBe(0);
		await expect(app.locator("#canvas-save-status")).toBeHidden();
		await cdp.detach();
	});
}

test("double tap creates one focused note and ordinary touch buttons never create behind chrome", async ({ page, context }) => {
	const document = documentFixture();
	document.rootBoard.items = [];
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(NOTES_ORIGIN);
	await ownHomeReady(page);
	await doubleTap(page, 400, 300);
	const note = page.locator(".note");
	await expect(note).toHaveCount(1);
	await expect(note).toHaveClass(/is-editing/);
	await expect(note.locator(".note-editor")).toBeFocused();
	await note.locator(".note-editor").fill("Exactly once");
	await note.locator(".note-editor").blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(1);
	await page.locator("#zoom-indicator").tap();
	await expect(page.locator("#zoom-menu")).toBeVisible();
	await page.locator("#zoom-reset-action").tap();
	await page.locator("#share-invite-button").tap();
	await expect(page.locator("#share-invite-popover")).toBeVisible();
	await page.locator("#share-invite-cancel-action").tap();
	await expect(note).toHaveCount(1);
	expect(environment.attempts).toHaveLength(1);
	await page.locator("#canvas-home-action").press("Control+z");
	await expect(note).toHaveCount(0);
});

test("inactive note body scrolls natively, double tap edits, and active text retains native ownership", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, documentFixture());
	await page.goto(NOTES_ORIGIN);
	await ownHomeReady(page);
	const note = page.locator('[data-item-id="private-note"]');
	const editor = note.locator(".note-editor");
	const box = await editor.boundingBox();
	if (!box) throw new Error("Missing editor.");
	const originalCamera = await camera(page);
	const originalItem = await note.boundingBox();
	const cdp = await touchSession(context, page);
	const finger = { x: box.x + 80, y: box.y + 90, id: 1 };
	await contact(cdp, "touchStart", [finger]);
	await contact(cdp, "touchMove", [{ ...finger, y: finger.y - 60 }]);
	await contact(cdp, "touchEnd");
	await expect.poll(() => editor.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
	expect(await camera(page)).toEqual(originalCamera);
	expect(await note.boundingBox()).toEqual(originalItem);
	await doubleTap(page, box.x + 50, box.y + 50);
	await expect(note).toHaveClass(/is-editing/);
	await expect(editor).toBeFocused();
	expect(await editor.evaluate(element => {
		const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
		element.dispatchEvent(event);
		return event.defaultPrevented;
	})).toBe(false);
	const ancestry = await editor.evaluate(element => {
		const actions = [];
		let ancestor: Element | null = element;
		while (ancestor) { actions.push(getComputedStyle(ancestor).touchAction); ancestor = ancestor.parentElement; }
		return actions;
	});
	expect(ancestry).not.toContain("none");
	await contact(cdp, "touchStart", [finger]);
	await contact(cdp, "touchMove", [{ ...finger, y: finger.y - 50 }]);
	await contact(cdp, "touchEnd");
	expect(await camera(page)).toEqual(originalCamera);
	await expect(page.locator("#context-menu")).toBeHidden();
	expect(environment.attempts).toHaveLength(0);
	await cdp.detach();
});

test("organizer header double tap renames once while group double tap only opens", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, documentFixture());
	await page.goto(NOTES_ORIGIN);
	await ownHomeReady(page);
	await doubleTap(page, 780, 198);
	const organizer = page.locator('[data-item-id="organizer"]');
	await expect(organizer).toHaveClass(/is-editing/);
	await expect(organizer.locator("input")).toBeFocused();
	await organizer.locator("input").fill("Renamed");
	await organizer.locator("input").blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(1);
	await doubleTap(page, 570, 220);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	expect(environment.attempts).toHaveLength(1);
});

test("500 ms long press opens one menu without drag, creation or a follow-up click", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, documentFixture());
	await page.goto(NOTES_ORIGIN);
	await ownHomeReady(page);
	const cdp = await touchSession(context, page);
	const note = page.locator('[data-item-id="private-note"]');
	const original = await note.boundingBox();
	await contact(cdp, "touchStart", [{ x: 260, y: 203, id: 1 }]);
	await page.clock.runFor(499);
	await expect(page.locator("#context-menu")).toBeHidden();
	await page.clock.runFor(1);
	await expect(page.locator("#context-menu")).toBeVisible();
	await contact(cdp, "touchMove", [{ x: 280, y: 203, id: 1 }]);
	await contact(cdp, "touchEnd");
	expect(await note.boundingBox()).toEqual(original);
	await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(3);
	expect(environment.attempts).toHaveLength(0);
	await page.locator("#zoom-indicator").tap();
	await expect(page.locator("#zoom-menu")).toBeVisible();
	await cdp.detach();
});

for (const action of ["drag", "resize"] as const) {
	test(`second native contact cancels provisional ${action} geometry before pinch`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, documentFixture());
		await installBaselineProbe(context);
		await page.goto(NOTES_ORIGIN);
		await ownHomeReady(page);
		const note = page.locator('[data-item-id="private-note"]');
		await page.touchscreen.tap(260, 230);
		await expect(note).toHaveClass(/is-selected/);
		const original = await note.boundingBox();
		if (!original) throw new Error("Missing note.");
		const cdp = await touchSession(context, page);
		const handle = await note.locator(".item-resize-handle").boundingBox();
		if (!handle) throw new Error("Missing handle.");
		const start = action === "drag" ? { x: original.x + 60, y: original.y + 3, id: 1 }
			: { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2, id: 1 };
		await contact(cdp, "touchStart", [start]);
		await contact(cdp, "touchMove", [{ ...start, x: start.x + 15, y: start.y + 12 }]);
		const moved = { ...start, x: start.x + 45, y: start.y + 35 };
		await contact(cdp, "touchMove", [moved]);
		await expect.poll(() => note.boundingBox()).not.toEqual(original);
		const second = { x: 650, y: 650, id: 2 };
		await contact(cdp, "touchStart", [moved, second]);
		await expect.poll(() => note.boundingBox()).toEqual(original);
		const before = await camera(page);
		await contact(cdp, "touchMove", [moved, { ...second, x: second.x + 30 }]);
		await page.clock.runFor(16);
		await expect.poll(async () => (await camera(page)).zoom).not.toBe(before.zoom);
		await contact(cdp, "touchEnd");
		await expect(page.locator("#context-menu")).toBeHidden();
		await page.clock.runFor(2_500);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
		await page.locator("#canvas-home-action").press("Control+z");
		expect(environment.attempts).toHaveLength(0);
		await cdp.detach();
	});
}

test("pointer cancellation and navigation cancel pending activation in the outgoing board", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, documentFixture());
	await page.goto(`${HOST_ORIGIN}/tools/note`);
	const app = notesFrame(page);
	await ownHomeReady(app);
	const cdp = await touchSession(context, page, app);
	await contact(cdp, "touchStart", [{ x: 650, y: 600, id: 1 }]);
	await contact(cdp, "touchCancel");
	await page.clock.runFor(600);
	await expect(app.locator("#context-menu")).toBeHidden();
	await contact(cdp, "touchStart", [{ x: 650, y: 600, id: 1 }]);
	await page.evaluate(() => {
		const frame = document.querySelector("iframe");
		if (!frame?.contentWindow) throw new Error("Missing Notes frame.");
		frame.contentWindow.postMessage({
			namespace: "notes-canvas-url-sync.v1", kind: "set-board", boardId: "own-child", pageTitle: "Child",
		}, "*");
	});
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await page.clock.runFor(600);
	await contact(cdp, "touchEnd");
	await expect(app.locator("#context-menu")).toBeHidden();
	await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(0);
	expect(environment.attempts).toHaveLength(0);
	await cdp.detach();
});

test("native pen resizing keeps the existing action and one history/save boundary", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, documentFixture());
	await page.goto(NOTES_ORIGIN);
	await ownHomeReady(page);
	const note = page.locator('[data-item-id="private-note"]');
	await note.click({ position: { x: 50, y: 30 } });
	const original = await note.boundingBox();
	const handle = await note.locator(".item-resize-handle").boundingBox();
	if (!original || !handle) throw new Error("Missing resize target.");
	const cdp = await touchSession(context, page);
	const point = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
	await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...point, pointerType: "pen", button: "left", buttons: 1, clickCount: 1 });
	for (const delta of [10, 40]) {
		await cdp.send("Input.dispatchMouseEvent", {
			type: "mouseMoved", x: point.x + delta, y: point.y + delta / 2, pointerType: "pen", buttons: 1,
		});
	}
	await expect.poll(() => note.boundingBox()).toEqual({ ...original, width: original.width + 40, height: original.height + 20 });
	await cdp.send("Input.dispatchMouseEvent", {
		type: "mouseReleased", x: point.x + 40, y: point.y + 20, pointerType: "pen", button: "left", buttons: 0, clickCount: 1,
	});
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(1);
	await page.locator("#canvas-home-action").press("Control+z");
	await expect.poll(() => note.boundingBox()).toEqual(original);
	await page.clock.runFor(450);
	await expect.poll(() => environment.attempts.length).toBe(2);
	await cdp.detach();
});

test("a real mouse click interrupts held touch without being suppressed", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, documentFixture());
	await page.goto(NOTES_ORIGIN);
	await ownHomeReady(page);
	const note = page.locator('[data-item-id="private-note"]');
	const cdp = await touchSession(context, page);
	await contact(cdp, "touchStart", [{ x: 260, y: 203, id: 1 }]);
	await page.mouse.click(260, 203);
	await expect(note).toHaveClass(/is-selected/);
	await contact(cdp, "touchEnd");
	await page.clock.runFor(2_500);
	await expect(note).not.toHaveClass(/is-editing/);
	await expect(page.locator("#context-menu")).toBeHidden();
	expect(environment.attempts).toHaveLength(0);
	await cdp.detach();
});

test("read-only shared touch navigation/pinch cannot edit and logout cancels a held contact", async ({ page, context }) => {
	const document = documentFixture();
	document.rootBoard.id = SHARED_BOARD_ID;
	document.rootBoard.title = "Company";
	document.boardPathIds = [SHARED_BOARD_ID];
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer", sharedDocument: document });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await pauseClock(page);
	await doubleTap(page, 400, 500);
	await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(3);
	await doubleTap(page, 260, 240);
	await expect(page.locator(".note")).not.toHaveClass(/is-editing/);
	const cdp = await touchSession(context, page);
	await contact(cdp, "touchStart", [{ x: 500, y: 650, id: 1 }, { x: 600, y: 650, id: 2 }]);
	await contact(cdp, "touchMove", [{ x: 480, y: 650, id: 1 }, { x: 620, y: 650, id: 2 }]);
	await page.clock.runFor(16);
	expect((await camera(page)).zoom).toBeCloseTo(1.4);
	await contact(cdp, "touchEnd");
	await contact(cdp, "touchStart", [{ x: 700, y: 650, id: 1 }]);
	environment.setSession(false);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
	await page.clock.runFor(600);
	await contact(cdp, "touchEnd");
	await expect(page.locator("#context-menu")).toBeHidden();
	expect(environment.getCloudWrites()).toHaveLength(0);
	await cdp.detach();
});
