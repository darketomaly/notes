import { expect, test, type Locator } from "@playwright/test";
import {
	HOST_ORIGIN,
	NOTES_ORIGIN,
	OWN_HOME_ID,
	createOwnDocument,
	mockNotesEnvironment,
} from "./fixtures/notes-environment";

function readCamera(items: Locator) {
	return items.evaluate((element) => {
		const transform = new DOMMatrixReadOnly(getComputedStyle(element).transform);
		return { x: transform.e, y: transform.f, zoom: transform.a };
	});
}

for (const embedded of [false, true]) {
	test(`Home and sibling groups restore independent pan and zoom (${embedded ? "embedded" : "standalone"})`, async ({ page, context }) => {
		const ownDocument = createOwnDocument();
		ownDocument.boardPathIds = [OWN_HOME_ID];
		ownDocument.rootBoard.items.push({
			id: "sibling-group",
			type: "group",
			x: 700,
			y: 300,
			title: "Sibling",
			board: { id: "own-sibling", title: "Sibling", items: [], connections: [] },
		});
		await mockNotesEnvironment(context, { ownDocument });
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const canvas = embedded ? page.frameLocator("iframe") : page;
		const items = canvas.locator("#canvas-items-layer");
		const home = canvas.getByRole("button", { name: "Go to your Home", exact: true });
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
		await canvas.locator("#canvas").hover({ position: { x: 900, y: 450 } });
		await page.mouse.wheel(80, 120);
		const homeView = { x: -80, y: -120, zoom: 1 };
		await expect.poll(() => readCamera(items)).toEqual(homeView);

		await canvas.locator('[data-item-id="private-group"]').dblclick();
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await expect.poll(() => readCamera(items)).toEqual({ x: 0, y: 0, zoom: 1 });
		await canvas.locator("#canvas").hover({ position: { x: 350, y: 400 } });
		await page.mouse.wheel(-120, 200);
		await expect.poll(() => readCamera(items)).toEqual({ x: 120, y: -200, zoom: 1 });
		await page.keyboard.down("Control");
		await page.mouse.wheel(0, -200);
		await page.keyboard.up("Control");
		await expect.poll(async () => (await readCamera(items)).zoom).toBeGreaterThan(1);
		const childView = await readCamera(items);
		const childZoomLabel = await canvas.locator("#zoom-indicator").innerText();

		await home.click();
		await expect.poll(() => readCamera(items)).toEqual(homeView);
		await expect(canvas.locator("#zoom-indicator")).toHaveText("100%");
		await canvas.locator('[data-item-id="sibling-group"]').dblclick();
		await expect.poll(() => readCamera(items)).toEqual({ x: 0, y: 0, zoom: 1 });
		await canvas.locator("#canvas").hover({ position: { x: 350, y: 400 } });
		await page.mouse.wheel(180, -90);
		const siblingView = { x: -180, y: 90, zoom: 1 };
		await expect.poll(() => readCamera(items)).toEqual(siblingView);

		await canvas.getByRole("button", { name: "Go to Home", exact: true }).click();
		await expect.poll(() => readCamera(items)).toEqual(homeView);
		await canvas.locator('[data-item-id="private-group"]').dblclick();
		await expect.poll(() => readCamera(items)).toEqual(childView);
		await expect(canvas.locator("#zoom-indicator")).toHaveText(childZoomLabel);
		await home.click();
		await canvas.locator('[data-item-id="sibling-group"]').dblclick();
		await expect.poll(() => readCamera(items)).toEqual(siblingView);
	});
}

test("switching to Home cancels an in-progress group wheel pan", async ({ page, context }) => {
	await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await page.evaluate(async () => {
		const canvas = document.getElementById("canvas");
		const home = document.getElementById("canvas-home-action");
		if (!canvas || !home) {
			throw new Error("Canvas and Home controls must be available.");
		}
		canvas.dispatchEvent(new WheelEvent("wheel", {
			bubbles: true,
			cancelable: true,
			deltaX: 220,
			deltaY: 400,
		}));
		await new Promise<void>((resolve) => requestAnimationFrame(() => {
			home.click();
			resolve();
		}));
		for (let frame = 0; frame < 3; frame += 1) {
			await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
		}
	});
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect.poll(() => readCamera(page.locator("#canvas-items-layer"))).toEqual({
		x: 0, y: 0, zoom: 1,
	});
});
