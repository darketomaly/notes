import { expect, test, type Page } from "@playwright/test";
import { CANVAS_DOCUMENT_VERSION, createCanvasDocumentSnapshot } from "../src/scripts/canvas/document";
import { createOwnDocument, NOTES_ORIGIN, SHARED_QUERY, SHARED_BOARD_ID } from "./fixtures/notes-environment";
import { mockAssetEnvironment, type ImageFilePayload } from "./fixtures/asset-environment";

async function imageFile(page: Page): Promise<ImageFilePayload> {
	const data = await page.evaluate(() => {
		const canvas = document.createElement("canvas");
		canvas.width = 20;
		canvas.height = 10;
		canvas.getContext("2d")!.fillRect(0, 0, 20, 10);
		return canvas.toDataURL("image/png").split(",")[1];
	});
	return { name: "image.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
}

async function createImage(page: Page, file: ImageFilePayload) {
	await page.locator("#canvas").click({ button: "right", position: { x: 380, y: 380 } });
	const chooser = page.waitForEvent("filechooser");
	await page.locator("#create-image-action").click();
	await (await chooser).setFiles(file);
}

async function setup(page: Page, sharedRole?: "viewer" | "editor") {
	await page.goto("http://127.0.0.1:4387");
	const file = await imageFile(page);
	const document = sharedRole ? createCanvasDocumentSnapshot({
		rootBoard: { id: SHARED_BOARD_ID, title: "Company", items: [], connections: [] },
		boardPathIds: [SHARED_BOARD_ID],
	}) : createOwnDocument();
	document.boardPathIds = [document.rootBoard.id];
	return { file, document };
}

test("new cloud images commit only finalized references, reload, duplicate and resize without reupload", async ({ page, context }) => {
	const { file, document } = await setup(page);
	const environment = await mockAssetEnvironment(context, { file, document });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const held = environment.holdNext("finalize");
	await createImage(page, file);
	await held.requested;
	await expect(page.locator("#canvas-asset-upload")).toContainText("Finalizing image");
	await expect(page.locator(".image-item")).toHaveCount(0);
	expect(environment.getCloudWrites()).toHaveLength(0);
	held.release();
	await expect(page.locator(".image-item")).toHaveCount(1);
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	const saved = environment.getDocument();
	const image = saved.rootBoard.items.find(item => item.type === "image")!;
	expect(image).toMatchObject({ assetId: expect.any(String), width: 100, height: 80 });
	expect(image.src).toBeUndefined();
	expect(saved.version).toBe(CANVAS_DOCUMENT_VERSION);
	await expect(page.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
	await page.reload();
	await expect(page.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
	await page.locator(".image-item").click();
	await page.locator("#canvas-home-action").press("Control+c");
	await page.locator("#canvas-home-action").press("Control+v");
	await expect(page.locator(".image-item")).toHaveCount(2);
	await expect.poll(() => environment.getDocument().rootBoard.items.filter(item => item.type === "image").length).toBe(2);
	const target = page.locator(".image-item").last();
	await target.hover();
	const bounds = await target.locator(".item-resize-handle").boundingBox();
	if (!bounds) throw new Error("Missing image resize handle.");
	await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
	await page.mouse.down();
	await page.mouse.move(bounds.x + bounds.width / 2 + 40, bounds.y + bounds.height / 2 + 30, { steps: 3 });
	await page.mouse.up();
	await expect.poll(() => environment.getDocument().rootBoard.items.filter(item => item.type === "image").some(item => item.width > 120)).toBe(true);
	expect(environment.requests.filter(request => request.method === "PUT")).toHaveLength(1);
	expect(environment.requests.filter(request => request.method === "GET")).toHaveLength(2);
	expect(environment.rows.size).toBe(1);
});

test("group background replacement keeps the old background until finalization and reloads the stable reference", async ({ page, context }) => {
	const { file, document } = await setup(page);
	const group = document.rootBoard.items.find(item => item.type === "group")!;
	group.backgroundImageUrl = `data:image/png;base64,${file.buffer.toString("base64")}`;
	const environment = await mockAssetEnvironment(context, { file, document });
	await page.goto(NOTES_ORIGIN);
	const held = environment.holdNext("finalize");
	await page.locator('[data-item-id="private-group"]').click({ button: "right" });
	const chooser = page.waitForEvent("filechooser");
	await page.locator("#replace-group-bg-action").click();
	await (await chooser).setFiles(file);
	await held.requested;
	expect(environment.getCloudWrites()).toHaveLength(0);
	held.release();
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	const savedGroup = environment.getDocument().rootBoard.items.find(item => item.type === "group")!;
	expect(savedGroup.backgroundAssetId).toBeTruthy();
	expect(savedGroup.backgroundImageUrl).toBeUndefined();
	await page.locator("#canvas-home-action").press("Control+z");
	await expect.poll(() => environment.getCloudWrites().length).toBe(2);
	expect(environment.getDocument().rootBoard.items.find(item => item.type === "group")!)
		.toMatchObject({ backgroundImageUrl: group.backgroundImageUrl });
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await expect.poll(() => environment.getCloudWrites().length).toBe(3);
	expect(environment.getDocument().rootBoard.items.find(item => item.type === "group")!.backgroundAssetId)
		.toBe(savedGroup.backgroundAssetId);
	await page.reload();
	await expect(page.locator('[data-item-id="private-group"]')).toHaveAttribute("data-asset-state", "ready");
	expect(environment.requests.filter(request => request.method === "PUT")).toHaveLength(1);
});

test("retrying a lost finalize acknowledgement keeps the same upload and creates exactly one item", async ({ page, context }) => {
	const { file, document } = await setup(page);
	const environment = await mockAssetEnvironment(context, { file, document });
	environment.invalidNextFinalize();
	await page.goto(NOTES_ORIGIN);
	await createImage(page, file);
	await expect(page.locator("#canvas-asset-upload")).toHaveAttribute("data-state", "failed");
	await expect(page.locator(".image-item")).toHaveCount(0);
	await page.locator("[data-asset-upload-retry]").click();
	await expect(page.locator(".image-item")).toHaveCount(1);
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	expect(environment.rows.size).toBe(1);
	expect(environment.requests.filter(request => request.method === "PUT")).toHaveLength(1);
	expect(environment.requests.filter(request => request.path.endsWith("/finalize"))).toHaveLength(2);
});

for (const transition of ["board", "account", "logout", "cancel", "Home"] as const) {
	test(`late upload completion cannot attach after ${transition}`, async ({ page, context }) => {
		const sharedRole = transition === "Home" ? "editor" : undefined;
		const { file, document } = await setup(page, sharedRole);
		const environment = await mockAssetEnvironment(context, { file, document, sharedRole });
		await page.goto(sharedRole ? `${NOTES_ORIGIN}/?${SHARED_QUERY}` : NOTES_ORIGIN);
		const held = environment.holdNext("finalize");
		await createImage(page, file);
		await held.requested;
		if (transition === "board") {
			await page.locator('[data-item-id="private-group"]').dblclick();
			await expect(page.locator("#board-breadcrumbs")).toContainText("Child");
		} else if (transition === "account" || transition === "logout") {
			environment.setSession(transition === "account", 8);
			await page.evaluate(() => window.dispatchEvent(new Event("focus")));
			await expect(page.locator("#canvas-asset-upload")).toBeHidden();
		} else if (transition === "Home") {
			await page.locator("#canvas-home-action").click();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		} else await page.locator("[data-asset-upload-cancel]").click();
		held.release();
		await expect(page.locator("#canvas-asset-upload")).toBeHidden();
		await page.waitForTimeout(700);
		await expect(page.locator(".image-item")).toHaveCount(0);
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}

test("deleting a group while its replacement upload is held cannot attach the late background", async ({ page, context }) => {
	const { file, document } = await setup(page);
	const environment = await mockAssetEnvironment(context, { file, document });
	await page.goto(NOTES_ORIGIN);
	const group = page.locator('[data-item-id="private-group"]');
	await group.click();
	await group.click({ button: "right" });
	const held = environment.holdNext("finalize");
	const chooser = page.waitForEvent("filechooser");
	await page.locator("#replace-group-bg-action").click();
	await (await chooser).setFiles(file);
	await held.requested;
	await page.locator("#canvas-home-action").press("Delete");
	await expect(group).toHaveCount(0);
	await expect(page.locator("#canvas-asset-upload")).toBeHidden();
	held.release();
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	expect(environment.getDocument().rootBoard.items.some(item => item.type === "group")).toBe(false);
});

test("local file previews remain in memory until the covering document acknowledgement", async ({ page, context }) => {
	const { file, document } = await setup(page);
	const environment = await mockAssetEnvironment(context, { file, document });
	await page.goto(NOTES_ORIGIN);
	const held = environment.blockNextSave();
	await createImage(page, file);
	await held.requested;
	await expect(page.locator(".image-item img")).toHaveAttribute("src", /^blob:/);
	expect(environment.requests.some(request => request.method === "GET")).toBe(false);
	expect(JSON.stringify(environment.getDocument())).not.toContain("blob:");
	held.release();
	await expect.poll(() => environment.requests.filter(request => request.method === "GET").length).toBe(1);
	await expect(page.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
});

test("native group transfers and undo/redo retain the same reference without uploading again", async ({ page, context }) => {
	const { file, document } = await setup(page);
	await page.addInitScript(() => {
		const revoked = new Set<string>();
		Object.defineProperty(window, "revokedAssetUrls", { value: revoked });
		const revoke = URL.revokeObjectURL;
		URL.revokeObjectURL = url => { revoked.add(url); revoke.call(URL, url); };
	});
	const assetId = crypto.randomUUID();
	document.rootBoard.items.push({
		id: "moving-image", type: "image", x: 250, y: 350, width: 100, height: 80, assetId,
	});
	const environment = await mockAssetEnvironment(context, { file, document });
	await page.goto(NOTES_ORIGIN);
	const image = page.locator('[data-item-id="moving-image"]');
	const group = page.locator('[data-item-id="private-group"]');
	await expect(image).toHaveAttribute("data-asset-state", "ready");
	const previousSource = await image.locator("img").getAttribute("src");
	expect(previousSource).toMatch(/^blob:/);
	await image.dragTo(group);
	await expect(image).toHaveCount(0);
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	const transferred = environment.getDocument().rootBoard.items.find(item => item.type === "group")!;
	expect(transferred.board.items[0]).toMatchObject({ id: "moving-image", assetId });
	await group.dblclick();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await expect(image).toHaveAttribute("data-asset-state", "ready");
	expect(await page.evaluate(url => {
		const revoked: unknown = Reflect.get(window, "revokedAssetUrls");
		return revoked instanceof Set && revoked.has(url);
	}, previousSource)).toBe(true);
	await page.locator("#canvas-home-action").press("Control+z");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect.poll(() => environment.getCloudWrites().length).toBe(2);
	expect(environment.getDocument().rootBoard.items.find(item => item.id === "moving-image")).toMatchObject({ assetId });
	await page.locator("#canvas-home-action").press("Control+Shift+z");
	await expect.poll(() => environment.getCloudWrites().length).toBe(3);
	expect(environment.getDocument().rootBoard.items.find(item => item.type === "group")!.board.items[0])
		.toMatchObject({ id: "moving-image", assetId });
	await group.dblclick();
	await expect(image).toHaveAttribute("data-asset-state", "ready");
	await page.reload();
	await expect(image).toHaveAttribute("data-asset-state", "ready");
	expect(environment.requests.every(request => request.method === "GET")).toBe(true);
});

test("private image reads are limited to four concurrent requests", async ({ page, context }) => {
	const { file, document } = await setup(page);
	for (let index = 0; index < 6; index++) {
		document.rootBoard.items.push({
			id: `bounded-image-${index}`, type: "image", x: 100 + index * 100, y: 350,
			width: 100, height: 80, assetId: crypto.randomUUID(),
		});
	}
	const environment = await mockAssetEnvironment(context, { file, document });
	const held = environment.blockAllReads();
	await page.goto(NOTES_ORIGIN);
	const reads = () => environment.requests.filter(request => request.method === "GET").length;
	await expect.poll(reads).toBe(4);
	await page.waitForTimeout(100);
	expect(reads()).toBe(4);
	held.release();
	await expect(page.locator('.image-item[data-asset-state="ready"]')).toHaveCount(6);
	expect(reads()).toBe(6);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("denied asset reads never fall back to a retained legacy original and are explicitly retryable", async ({ page, context }) => {
	const { file, document } = await setup(page);
	const id = crypto.randomUUID();
	document.rootBoard.items.push({
		id: "private-image", type: "image", x: 300, y: 350, width: 100, height: 80,
		assetId: id, src: `data:image/png;base64,${file.buffer.toString("base64")}`,
	});
	const environment = await mockAssetEnvironment(context, { file, document });
	environment.rejectReads(true);
	await page.goto(NOTES_ORIGIN);
	const image = page.locator('[data-item-id="private-image"]');
	await expect(image).toHaveAttribute("data-asset-state", "failed");
	await expect(image.locator("img")).not.toHaveAttribute("src");
	environment.rejectReads(false);
	await image.getByRole("button", { name: "Retry" }).click();
	await expect(image).toHaveAttribute("data-asset-state", "ready");
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("a shared editor uploads to the resolved owner and a shared viewer reads committed references", async ({ page, context }) => {
	const { file, document } = await setup(page, "editor");
	const environment = await mockAssetEnvironment(context, { file, document, sharedRole: "editor" });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await createImage(page, file);
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	expect(environment.getCloudWrites()[0].ownerUserId).toBe(42);
	await expect(page.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
	const viewer = await context.browser()!.newContext();
	try {
		const viewerEnvironment = await mockAssetEnvironment(viewer, { file, document: environment.getDocument(), sharedRole: "viewer" });
		const viewerPage = await viewer.newPage();
		await viewerPage.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		await expect(viewerPage.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
		await viewerPage.locator("#canvas").click({ button: "right", position: { x: 500, y: 400 } });
		await viewerPage.locator("#create-image-action").click();
		await expect(viewerPage.locator("#canvas-asset-upload")).toBeHidden();
		expect(viewerEnvironment.getCloudWrites()).toHaveLength(0);
		expect(viewerEnvironment.requests.every(request => request.method === "GET")).toBe(true);
	} finally { await viewer.close(); }
});

test("localhost still creates reloadable data-URL images without asset API requests", async ({ page }) => {
	const requests: string[] = [];
	page.on("request", request => { if (request.url().includes("/v1/notes/assets")) requests.push(request.url()); });
	await page.goto("http://127.0.0.1:4387");
	await page.evaluate(() => localStorage.removeItem("notes.canvas.document.development"));
	await page.reload();
	const file = await imageFile(page);
	await createImage(page, file);
	await expect(page.locator(".image-item")).toHaveCount(1);
	await expect(page.locator("#canvas-save-status")).toContainText("Saved locally");
	await page.reload();
	await expect(page.locator(".image-item img")).toHaveAttribute("src", /^data:image\/png/);
	expect(requests).toEqual([]);
});

test("disabling private uploads still renders references and preserves legacy creation", async ({ page, context }) => {
	test.skip(process.env.NOTES_TEST_ASSET_CREATION_DISABLED !== "true", "Requires a separate flag-disabled build.");
	const { file, document } = await setup(page);
	const assetId = crypto.randomUUID();
	document.rootBoard.items.push({
		id: "existing-private-image", type: "image", x: 200, y: 400, width: 100, height: 80, assetId,
	});
	const environment = await mockAssetEnvironment(context, { file, document });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator('[data-item-id="existing-private-image"]')).toHaveAttribute("data-asset-state", "ready");
	await createImage(page, file);
	await expect(page.locator(".image-item")).toHaveCount(2);
	await expect.poll(() => environment.getCloudWrites().length).toBe(1);
	const images = environment.getDocument().rootBoard.items.filter(item => item.type === "image");
	expect(images.find(item => item.id === "existing-private-image")).toMatchObject({ assetId });
	expect(images.find(item => item.id !== "existing-private-image")).toMatchObject({ src: expect.stringMatching(/^data:image\/png/) });
	expect(environment.requests.every(request => request.method === "GET")).toBe(true);
});
