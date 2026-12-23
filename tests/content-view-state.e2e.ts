import { expect, test, type Frame, type Locator, type Page } from "@playwright/test";
import { createBaselineDocument, BASELINE_NOTE_TEXT } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import {
	HOST_ORIGIN, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY, SYNC_NAMESPACE, createOwnDocument, mockNotesEnvironment,
} from "./fixtures/notes-environment";

const rootNote = '[data-item-id="baseline-note-0-0"]';
const childNote = '[data-item-id="baseline-note-1-0"]';
const childGroup = '[data-item-id="baseline-group-baseline-board-1"]';

function readCamera(items: Locator) {
	return items.evaluate((element) => {
		const transform = new DOMMatrixReadOnly(getComputedStyle(element).transform);
		return { x: transform.e, y: transform.f, zoom: transform.a };
	});
}

function getApp(page: Page, embedded: boolean): Page | Frame {
	const app = embedded ? page.frames().find((frame) => frame.url().startsWith(NOTES_ORIGIN)) : page;
	if (!app) throw new Error("Missing notes application frame.");
	return app;
}

async function changeZoom(page: Page, app: Page | Frame, delta: number) {
	const previousZoom = (await readCamera(app.locator("#canvas-items-layer"))).zoom;
	await app.locator("#canvas").hover({ position: { x: 350, y: 400 } });
	await page.keyboard.down("Control");
	try {
		await page.mouse.wheel(0, delta);
	} finally {
		await page.keyboard.up("Control");
	}
	await expect.poll(async () => (await readCamera(app.locator("#canvas-items-layer"))).zoom).not.toBe(previousZoom);
	return (await readCamera(app.locator("#canvas-items-layer"))).zoom;
}

async function expectCamera(app: Page | Frame, camera: { x: number; y: number; zoom: number }) {
	for (const field of ["x", "y", "zoom"] as const) {
		await expect.poll(async () => (await readCamera(app.locator("#canvas-items-layer")))[field])
			.toBeCloseTo(camera[field], 5);
	}
}

async function panCamera(page: Page, app: Page | Frame, x: number, y: number) {
	const camera = await readCamera(app.locator("#canvas-items-layer"));
	await app.locator("#canvas").hover({ position: { x: 900, y: 450 } });
	await page.mouse.wheel(x, y);
	// Computed transforms round positions before the next pan delta is added.
	for (const [field, delta] of [["x", x], ["y", y]] as const) {
		await expect.poll(async () => (await readCamera(app.locator("#canvas-items-layer")))[field])
			.toBeCloseTo(camera[field] - delta, 2);
	}
	return readCamera(app.locator("#canvas-items-layer"));
}

for (const embedded of [false, true]) {
	for (const zoom of [0.5, 1, 2]) {
		test(`Center screen finds the central rendered item without changing zoom or content (${embedded ? "iframe" : "standalone"}, ${zoom * 100}%)`, async ({ page, context }) => {
			const initialDocument = createOwnDocument();
			initialDocument.boardPathIds = [OWN_HOME_ID];
			initialDocument.camera = { x: 3400, y: 2700, zoom };
			initialDocument.selectedItemIds = ["left"];
			initialDocument.rootBoard.items = [
				{ id: "left", type: "note", x: -1000, y: -900, width: 240, height: 100,
					htmlContent: "Left edge", typingBold: false },
				{ id: "central", type: "note", x: 1000, y: 500, width: 600,
					htmlContent: Array.from({ length: 24 }, (_, index) => `<div>Central row ${index + 1}</div>`).join(""),
					typingBold: false },
				{ id: "right", type: "group", x: 3450, y: 2456, width: 150, title: "Nested board",
					board: { id: "nested", title: "Nested board", connections: [], items: [
						{ id: "nested-note", type: "note", x: 1_000_000, y: 1_000_000,
							htmlContent: "Not on the current board", typingBold: false },
					] } },
			];
			const environment = await mockBaselineEnvironment(context, initialDocument);
			await installBaselineProbe(context);
			await page.clock.install();
			await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
			let app = getApp(page, embedded);
			await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
			const target = app.locator('[data-item-id="central"]');
			const point = await target.evaluate(element => {
				if (!(element instanceof HTMLElement)) throw new Error("Missing central note.");
				return { x: element.offsetLeft + element.offsetWidth / 2,
					y: element.offsetTop + element.offsetHeight / 2 };
			});
			const viewport = await app.locator("#canvas").evaluate(element => ({
				x: element.clientWidth / 2, y: element.clientHeight / 2,
			}));
			await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
			await app.locator("#canvas").hover({ position: { x: 700, y: 400 } });
			await page.mouse.wheel(80, 120);
			await app.locator("#zoom-indicator").click();
			const center = app.getByRole("button", { name: "Center screen", exact: true });
			if (zoom === 1) {
				await app.locator("#zoom-reset-action").focus();
				await page.keyboard.press("Tab");
				await expect(center).toBeFocused();
				await page.keyboard.press("Enter");
			} else {
				await center.click();
			}
			await expect(app.locator("#zoom-menu")).toBeHidden();
			const expectedCamera = { x: viewport.x - point.x * zoom, y: viewport.y - point.y * zoom, zoom };
			await expectCamera(app, expectedCamera);
			await page.clock.runFor(2_500);
			await expectCamera(app, expectedCamera);
			await expect(app.locator('[data-item-id="left"]')).toHaveClass(/is-selected/);
			await expect(app.locator(".item")).toHaveCount(3);
			await expect(app.locator("#canvas-save-status")).toBeHidden();
			expect(environment.attempts).toHaveLength(0);
			expect(environment.getDocument()).toEqual(initialDocument);
			const probe = await readBaselineProbe(app);
			expect(probe.broadcasts).toBe(0);
			expect(probe.storage).toHaveLength(0);
			await page.reload();
			app = getApp(page, embedded);
			await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
			await expectCamera(app, expectedCamera);
			expect(environment.attempts).toHaveLength(0);
		});
	}
}

test("Center screen leaves an empty board's camera unchanged", async ({ page, context }) => {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	document.rootBoard.items = [];
	document.camera = { x: -450, y: 300, zoom: 0.75 };
	const environment = await mockBaselineEnvironment(context, document);
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.locator("#zoom-indicator").click();
	await page.getByRole("button", { name: "Center screen", exact: true }).click();
	await expect(page.locator("#zoom-menu")).toBeHidden();
	await expectCamera(page, document.camera);
	await page.clock.runFor(2_500);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
});

test.describe("touch viewer centering", () => {
	test.use({ viewport: { width: 320, height: 480 }, hasTouch: true, isMobile: true });

	test("Center screen remains reachable and view-only without edit access", async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
		await installBaselineProbe(context);
		await page.clock.install();
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
		await page.locator("#zoom-indicator").tap();
		const center = page.getByRole("button", { name: "Center screen", exact: true });
		const bounds = await center.boundingBox();
		if (!bounds) throw new Error("Missing Center screen button.");
		expect(bounds.width).toBeGreaterThanOrEqual(44);
		expect(bounds.height).toBeGreaterThanOrEqual(44);
		expect(bounds.x).toBeGreaterThanOrEqual(0);
		expect(bounds.y).toBeGreaterThanOrEqual(0);
		expect(bounds.x + bounds.width).toBeLessThanOrEqual(320);
		expect(bounds.y + bounds.height).toBeLessThanOrEqual(480);
		await center.tap();
		await expect(page.locator("#zoom-menu")).toBeHidden();
		const alignment = await page.locator('[data-item-id="shared-note"]').evaluate(element => {
			const canvas = document.getElementById("canvas")?.getBoundingClientRect();
			if (!canvas) throw new Error("Missing canvas.");
			const note = element.getBoundingClientRect();
			return { x: note.x + note.width / 2 - canvas.x - canvas.width / 2,
				y: note.y + note.height / 2 - canvas.y - canvas.height / 2 };
		});
		expect(alignment.x).toBeCloseTo(0, 3);
		expect(alignment.y).toBeCloseTo(0, 3);
		await expect(page.locator("#zoom-indicator")).toHaveText("100%");
		await page.clock.runFor(2_500);
		expect(environment.getCloudWrites()).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	});
});

for (const embedded of [false, true]) {
	test(`view-only navigation, selection, pan, zoom and URL messages never save or broadcast (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const initialDocument = createBaselineDocument("workspace");
		const environment = await mockBaselineEnvironment(context, initialDocument);
		const errors: Error[] = [];
		page.on("pageerror", (error) => errors.push(error));
		await installBaselineProbe(context);
		await page.clock.install();
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = getApp(page, embedded);
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await app.locator(rootNote).click();
		await expect(app.locator(rootNote)).toHaveClass(/is-selected/);
		await app.locator("#canvas").hover({ position: { x: 900, y: 450 } });
		await page.mouse.wheel(40, 30);
		const homeView = { x: -40, y: -30, zoom: 1 };
		await expect.poll(() => readCamera(app.locator("#canvas-items-layer"))).toEqual(homeView);
		await app.locator(childGroup).dblclick();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Board 1");
		await app.locator("#canvas").hover({ position: { x: 350, y: 400 } });
		await page.keyboard.down("Control");
		await page.mouse.wheel(0, -120);
		await page.keyboard.up("Control");
		await expect.poll(async () => (await readCamera(app.locator("#canvas-items-layer"))).zoom).toBeGreaterThan(1);
		await app.locator("#zoom-indicator").click();
		await app.locator("#zoom-reset-action").click();
		await expect(app.locator("#zoom-indicator")).toHaveText("100%");
		await app.getByRole("button", { name: "Go to Home", exact: true }).click();
		await expect.poll(() => readCamera(app.locator("#canvas-items-layer"))).toEqual(homeView);
		await app.locator(childGroup).dblclick();
		await app.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await page.evaluate(({ embedded, namespace, origin }) => {
			const target = embedded ? document.querySelector("iframe")?.contentWindow : window;
			if (!target) throw new Error("Missing URL-sync target.");
			target.postMessage({ namespace, kind: "set-board", boardId: "baseline-board-2" }, origin);
		}, { embedded, namespace: SYNC_NAMESPACE, origin: NOTES_ORIGIN });
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Board 2");
		expect(new URL(page.url()).searchParams.get("board")).toBe("baseline-board-2");
		await page.clock.runFor(2_500);

		const probe = await readBaselineProbe(app);
		expect(probe.broadcasts).toBe(0);
		expect(probe.storage).toHaveLength(0);
		expect(probe.requests.filter((request) => request.method === "PUT")).toHaveLength(0);
		expect(environment.attempts).toHaveLength(0);
		expect(environment.getDocument()).toEqual(initialDocument);
		expect(errors).toEqual([]);
		await expect(app.locator("#canvas-save-status")).toBeHidden();
	});
}

for (const embedded of [false, true]) {
	for (const initialBoardId of [OWN_HOME_ID, "own-child"]) {
		test(`navigation and per-board camera survive refresh without saving (${embedded ? "iframe" : "standalone"}, ${initialBoardId})`, async ({ page, context }) => {
			const initialDocument = createOwnDocument();
			initialDocument.boardPathIds = initialBoardId === OWN_HOME_ID ? [OWN_HOME_ID] : [OWN_HOME_ID, "own-child"];
			const environment = await mockBaselineEnvironment(context, initialDocument);
			const errors: Error[] = [];
			page.on("pageerror", (error) => errors.push(error));
			await installBaselineProbe(context);
			const initialUrl = new URL(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
			initialUrl.searchParams.set("board", initialBoardId);
			await page.goto(initialUrl.toString());
			let app = getApp(page, embedded);
			await expect(app.locator("#board-breadcrumbs")).toHaveText(initialBoardId === OWN_HOME_ID ? "Home" : "Home/Child");

			const expectUrl = async (boardId: string, title: string) => {
				await expect.poll(() => new URL(page.url()).searchParams.get("board")).toBe(boardId);
				await expect.poll(() => new URL(app.url()).searchParams.get("board")).toBe(boardId);
				await expect.poll(() => new URL(page.url()).searchParams.get("title")).toBe(title);
				await expect.poll(() => new URL(app.url()).searchParams.get("title")).toBe(title);
				expect(environment.attempts).toHaveLength(0);
				expect((await readBaselineProbe(app)).broadcasts).toBe(0);
				await expect(app.locator("#canvas-save-status")).toBeHidden();
			};

			if (initialBoardId === "own-child") {
				await app.getByRole("button", { name: "Go to Home", exact: true }).click();
			} else {
				await app.locator('[data-item-id="private-group"]').dblclick();
			}
			const destinationBoardId = initialBoardId === OWN_HOME_ID ? "own-child" : OWN_HOME_ID;
			await expectUrl(destinationBoardId, destinationBoardId === OWN_HOME_ID ? "Notes | Home" : "Notes | Child");
			await changeZoom(page, app, -120);
			const destinationCamera = await panCamera(page, app, 50, 70);
			await page.reload();
			app = getApp(page, embedded);
			await expect(app.locator("#board-breadcrumbs")).toHaveText(destinationBoardId === OWN_HOME_ID ? "Home" : "Home/Child");
			await expectCamera(app, destinationCamera);
			await expectUrl(destinationBoardId, destinationBoardId === OWN_HOME_ID ? "Notes | Home" : "Notes | Child");

			if (destinationBoardId === "own-child") {
				await app.getByRole("button", { name: "Go to your Home", exact: true }).click();
			} else {
				await app.locator('[data-item-id="private-group"]').dblclick();
			}
			await expectUrl(initialBoardId, initialBoardId === OWN_HOME_ID ? "Notes | Home" : "Notes | Child");
			await changeZoom(page, app, 120);
			const initialCamera = await panCamera(page, app, -90, 40);
			await page.reload();
			app = getApp(page, embedded);
			await expect(app.locator("#board-breadcrumbs")).toHaveText(initialBoardId === OWN_HOME_ID ? "Home" : "Home/Child");
			await expectCamera(app, initialCamera);
			await expectUrl(initialBoardId, initialBoardId === OWN_HOME_ID ? "Notes | Home" : "Notes | Child");
			if (destinationBoardId === "own-child") {
				await app.locator('[data-item-id="private-group"]').dblclick();
			} else {
				await app.getByRole("button", { name: "Go to Home", exact: true }).click();
			}
			await expectCamera(app, destinationCamera);
			expect(environment.getDocument()).toEqual(initialDocument);
			expect(errors).toEqual([]);
		});
	}
}

test("two tabs retain independent camera views across refresh without document writes", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const other = await context.newPage();
	await other.goto(NOTES_ORIGIN);
	await expect(other.locator("#board-breadcrumbs")).toHaveText("Home");
	await changeZoom(page, page, -120);
	const firstCamera = await panCamera(page, page, 50, 70);
	await expect(other.locator("#zoom-indicator")).toHaveText("100%");
	await changeZoom(other, other, 120);
	const otherCamera = await panCamera(other, other, -70, 20);
	for (const [tab, camera] of [[page, firstCamera], [other, otherCamera]] as const) {
		await tab.reload();
		await expect(tab.locator("#board-breadcrumbs")).toHaveText("Home");
		await expectCamera(tab, camera);
		expect((await readBaselineProbe(tab)).broadcasts).toBe(0);
		await expect(tab.locator("#canvas-save-status")).toBeHidden();
	}
	expect(environment.attempts).toHaveLength(0);
});

test("a shared viewer retains their camera without replacing their own Home view", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: createOwnDocument(), sharedRole: "viewer" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await changeZoom(page, page, -120);
	const sharedCamera = await panCamera(page, page, 50, 70);
	await page.reload();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expectCamera(page, sharedCamera);
	await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#zoom-indicator")).toHaveText("100%");
	await expectCamera(page, { x: 0, y: 0, zoom: 1 });
	await changeZoom(page, page, 120);
	const ownCamera = await panCamera(page, page, -70, 20);
	await page.reload();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expectCamera(page, ownCamera);
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expectCamera(page, sharedCamera);
	environment.setSession(true, 8);
	await page.reload();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.locator("#zoom-indicator")).toHaveText("100%");
	await expectCamera(page, { x: 0, y: 0, zoom: 1 });
	expect(environment.getCloudWrites()).toHaveLength(0);
	await expect(page.locator("#canvas-save-status")).toBeHidden();
});

test("blocked camera storage reports once without breaking pan/zoom or causing saves", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await installBaselineProbe(context);
	await context.addInitScript(({ origin }) => {
		if (location.origin !== origin) return;
		Object.defineProperty(window, "sessionStorage", {
			get: () => { throw new DOMException("Blocked camera storage.", "SecurityError"); },
		});
	}, { origin: NOTES_ORIGIN });
	const errors: Error[] = [];
	const warnings: string[] = [];
	page.on("pageerror", (error) => errors.push(error));
	page.on("console", (message) => {
		if (message.type() === "warning" && message.text().startsWith("Could not restore or retain canvas view")) {
			warnings.push(message.text());
		}
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await changeZoom(page, page, -120);
	await changeZoom(page, page, -120);
	await panCamera(page, page, 50, 70);
	await page.locator("#zoom-indicator").click();
	await page.locator("#zoom-reset-action").click();
	await expect(page.locator("#zoom-indicator")).toHaveText("100%");
	expect(warnings).toHaveLength(1);
	expect(errors).toEqual([]);
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
});

for (const broadcast of ["none", "unavailable"] as const) {
	test(`incoming ${broadcast === "none" ? "BroadcastChannel" : "committed fallback"} content preserves the receiver's board, camera, selection and focus`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
		await installBaselineProbe(context, "none", broadcast);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		const receiver = await context.newPage();
		await receiver.goto(NOTES_ORIGIN);
		await expect(receiver.locator("#board-breadcrumbs")).toHaveText("Home");
		await receiver.locator(childGroup).dblclick();
		await receiver.locator("#canvas").hover({ position: { x: 900, y: 450 } });
		await receiver.mouse.wheel(-60, 70);
		const view = { x: 60, y: -70, zoom: 1 };
		await expect.poll(() => readCamera(receiver.locator("#canvas-items-layer"))).toEqual(view);
		await receiver.locator(childNote).click();
		await receiver.locator("#zoom-indicator").focus();
		const renderCount = (await readBaselineProbe(receiver)).itemRenders.length;
		expect(environment.attempts).toHaveLength(0);
		await page.locator(rootNote).dblclick();
		await page.locator(`${rootNote} .note-editor`).fill("Remote content with sender-local view.");
		await page.locator(`${rootNote} .note-editor`).blur();
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect((await readBaselineProbe(receiver)).itemRenders).toHaveLength(renderCount);

		await expect(receiver.locator("#board-breadcrumbs")).toHaveText("Home/Board 1");
		expect(new URL(receiver.url()).searchParams.get("board")).toBe("baseline-board-1");
		expect(await readCamera(receiver.locator("#canvas-items-layer"))).toEqual(view);
		await expect(receiver.locator(`${childNote}.is-selected`)).toBeVisible();
		await expect(receiver.locator("#zoom-indicator")).toBeFocused();
		expect((await readBaselineProbe(receiver)).broadcasts).toBe(0);
		await receiver.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await expect(receiver.locator(`${rootNote} .note-editor`)).toHaveText("Remote content with sender-local view.");
		await expect.poll(() => environment.attempts[0]?.outcome).toBe("committed");
		expect(environment.attempts).toHaveLength(1);
		expect((await readBaselineProbe(receiver)).broadcasts).toBe(0);
	});
}

test("navigation while content is pending saves that content once without dirtying the new view", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.locator(childGroup).dblclick();
	await page.locator(childNote).dblclick();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	const gate = environment.blockNextSave();
	try {
		await page.locator(`${childNote} .note-editor`).fill("Pending child content, independent Home view.");
		await page.getByRole("button", { name: "Go to your Home", exact: true }).click({ force: true });
		await gate.requested;
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		gate.release();
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		await page.locator(childGroup).dblclick({ force: true });
		await expect(page.locator(`${childNote} .note-editor`)).toHaveText("Pending child content, independent Home view.");
		await page.clock.runFor(2_500);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.attempts).toHaveLength(1);
		expect((await readBaselineProbe(page)).broadcasts).toBe(1);
		const group = environment.getDocument().rootBoard.items.find((item) =>
			item.type === "group" && item.board.id === "baseline-board-1");
		if (!group || group.type !== "group") throw new Error("Missing saved child board.");
		expect(group.board.items[0]).toMatchObject({ htmlContent: "Pending child content, independent Home view." });
	} finally { gate.release(); }
});

test("unrelated peer content preserves an active editor and its board without recreating items", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const receiver = await context.newPage();
	await receiver.goto(NOTES_ORIGIN);
	await expect(receiver.locator("#board-breadcrumbs")).toHaveText("Home");
	await receiver.locator(childGroup).dblclick();
	await receiver.locator(childNote).dblclick();
	const renderCount = (await readBaselineProbe(receiver)).itemRenders.length;
	await page.locator(rootNote).dblclick();
	await page.locator(`${rootNote} .note-editor`).fill("Deferred root content.");
	await page.locator(`${rootNote} .note-editor`).blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	await expect(receiver.locator(`${childNote} .note-editor`)).toBeFocused();
	await expect(receiver.locator(`${childNote} .note-editor`)).toHaveText(BASELINE_NOTE_TEXT);
	expect((await readBaselineProbe(receiver)).itemRenders).toHaveLength(renderCount);
	await receiver.locator(`${childNote} .note-editor`).blur();
	expect((await readBaselineProbe(receiver)).itemRenders).toHaveLength(renderCount);
	await expect(receiver.locator("#board-breadcrumbs")).toHaveText("Home/Board 1");
	expect(new URL(receiver.url()).searchParams.get("board")).toBe("baseline-board-1");
	await receiver.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect(receiver.locator(`${rootNote} .note-editor`)).toHaveText("Deferred root content.");
	expect(environment.attempts).toHaveLength(1);
	expect(new URL(receiver.url()).searchParams.get("board")).toBe(OWN_HOME_ID);
});

test("structural undo and redo restore their board with its latest view, without navigation-only writes", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createOwnDocument());
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await page.locator("#canvas").hover({ position: { x: 900, y: 450 } });
	await page.mouse.wheel(-120, 80);
	const childView = { x: 120, y: -80, zoom: 1 };
	await expect.poll(() => readCamera(page.locator("#canvas-items-layer"))).toEqual(childView);
	await page.locator("#canvas").dblclick({ position: { x: 400, y: 300 } });
	await expect(page.locator(".note-editor")).toBeFocused();
	await page.locator(".note-editor").blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(1);

	const home = page.getByRole("button", { name: "Go to your Home", exact: true });
	await home.click();
	await page.locator("#canvas").hover({ position: { x: 900, y: 450 } });
	await page.mouse.wheel(40, 30);
	const homeView = { x: -40, y: -30, zoom: 1 };
	await expect.poll(() => readCamera(page.locator("#canvas-items-layer"))).toEqual(homeView);
	await home.press("Control+z");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await expect(page.locator(".note")).toHaveCount(0);
	expect(await readCamera(page.locator("#canvas-items-layer"))).toEqual(childView);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(2);

	await home.click();
	expect(await readCamera(page.locator("#canvas-items-layer"))).toEqual(homeView);
	await home.press("Control+Shift+z");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await expect(page.locator(".note")).toHaveCount(1);
	expect(await readCamera(page.locator("#canvas-items-layer"))).toEqual(childView);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(3);
	expect((await readBaselineProbe(page)).broadcasts).toBe(3);
});
