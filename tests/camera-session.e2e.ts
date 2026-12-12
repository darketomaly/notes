import { expect, test, type Frame, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { HOST_ORIGIN, NOTES_ORIGIN, OWN_HOME_ID } from "./fixtures/notes-environment";

const cameraSessionKey = "notes.canvas.camera.session.v1";

function appFor(page: Page, embedded: boolean): Page | Frame {
	const app = embedded ? page.frames().find((frame) => frame.url().startsWith(NOTES_ORIGIN)) : page;
	if (!app) throw new Error("Missing notes frame.");
	return app;
}

function readCamera(app: Page | Frame) {
	return app.locator("#canvas-items-layer").evaluate((element) => {
		const transform = new DOMMatrixReadOnly(getComputedStyle(element).transform);
		return { x: transform.e, y: transform.f, zoom: transform.a };
	});
}

for (const embedded of [false, true]) {
	test(`refresh flushes a pending middle-pan view before its write timer (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, createBaselineDocument());
		await installBaselineProbe(context);
		await context.addInitScript(({ origin, key }) => {
			if (location.origin !== origin) return;
			Reflect.set(window, "cameraSessionWrites", 0);
			const original = Storage.prototype.setItem;
			Storage.prototype.setItem = function(name, value) {
				if (name === key) {
					const count: unknown = Reflect.get(window, "cameraSessionWrites");
					if (typeof count !== "number") throw new Error("Missing camera write counter.");
					Reflect.set(window, "cameraSessionWrites", count + 1);
				}
				return original.call(this, name, value);
			};
		}, { origin: NOTES_ORIGIN, key: cameraSessionKey });
		await page.clock.install();
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		let app = appFor(page, embedded);
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
		const bounds = await app.locator("#canvas").boundingBox();
		if (!bounds) throw new Error("Missing canvas bounds.");
		await page.mouse.move(bounds.x + 800, bounds.y + 400);
		await page.mouse.down({ button: "middle" });
		await page.mouse.move(bounds.x + 840, bounds.y + 365);
		await page.mouse.up({ button: "middle" });
		const camera = { x: 40, y: -35, zoom: 1 };
		await expect.poll(() => readCamera(app)).toEqual(camera);
		expect(await app.evaluate((key) => sessionStorage.getItem(key), cameraSessionKey)).toBeNull();
		expect(await app.evaluate(() => Reflect.get(window, "cameraSessionWrites"))).toBe(0);
		await page.reload();
		app = appFor(page, embedded);
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect.poll(() => readCamera(app)).toEqual(camera);
		await page.clock.runFor(250);
		expect(await app.evaluate(() => Reflect.get(window, "cameraSessionWrites"))).toBe(0);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(app)).broadcasts).toBe(0);
		await expect(app.locator("#canvas-save-status")).toBeHidden();
	});
}

test("existing zoom-only preferences preserve legacy position until a new camera view is recorded", async ({ page, context }) => {
	const document = createBaselineDocument();
	document.camera = { x: 75, y: -25, zoom: 1 };
	const environment = await mockBaselineEnvironment(context, document);
	await installBaselineProbe(context);
	await context.addInitScript(({ origin, boardId }) => {
		if (location.origin !== origin) return;
		const key = JSON.stringify(["7", "7", "default", boardId, boardId]);
		sessionStorage.setItem("notes.canvas.zoom.session.v1", JSON.stringify([[key, 0.5]]));
	}, { origin: NOTES_ORIGIN, boardId: OWN_HOME_ID });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect.poll(() => readCamera(page)).toEqual({ x: 75, y: -25, zoom: 0.5 });
	await page.locator("#canvas").hover({ position: { x: 900, y: 450 } });
	await page.mouse.wheel(20, 40);
	const camera = { x: 55, y: -65, zoom: 0.5 };
	await expect.poll(() => readCamera(page)).toEqual(camera);
	await page.reload();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect.poll(() => readCamera(page)).toEqual(camera);
	expect(environment.attempts).toHaveLength(0);
});
