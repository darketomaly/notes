import { expect, test } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockNotesEnvironment, NOTES_ORIGIN, SHARED_QUERY } from "./fixtures/notes-environment";
import { assertBalancedNavigation, assertChromeLayout, assertInside, createResponsiveDocument, readCanvasView } from "./fixtures/responsive-chrome";
import { mockAssetEnvironment } from "./fixtures/asset-environment";

test.use({ isMobile: true, hasTouch: true });

for (const viewport of [
	{ width: 320, height: 480 }, { width: 360, height: 640 }, { width: 390, height: 844 },
	{ width: 768, height: 1024 }, { width: 1024, height: 768 },
]) {
	test(`chrome stays reachable and view-only at ${viewport.width} x ${viewport.height} and rotation`, async ({ page, context }) => {
		await page.setViewportSize(viewport);
		const environment = await mockBaselineEnvironment(context, createResponsiveDocument());
		await installBaselineProbe(context);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator(".breadcrumbs-current")).toHaveText(/Long ancestor 6/);
		await expect(page.locator(".share-collaborators-avatar")).toHaveCount(5);
		await assertChromeLayout(page);
		const before = await readCanvasView(page);
		await page.setViewportSize({ width: viewport.height, height: viewport.width });
		await assertChromeLayout(page);
		expect(await readCanvasView(page)).toEqual(before);
		await page.locator("#share-invite-button").tap();
		await expect(page.locator("#share-invite-popover")).toBeVisible();
		await assertInside(page, page.locator("#share-invite-popover"));
		await page.locator("#share-link-button").scrollIntoViewIfNeeded();
		await assertInside(page, page.locator("#share-link-button"), true);
		await page.locator("#share-invite-cancel-action").scrollIntoViewIfNeeded();
		await page.locator("#share-invite-cancel-action").tap();
		await page.locator("#zoom-indicator").tap();
		await assertInside(page, page.locator("#zoom-menu"));
		await page.locator("#zoom-indicator").tap();
		await page.locator("#board-breadcrumbs").evaluate(element => { element.scrollLeft = 0; });
		await page.locator(".breadcrumbs-link").first().tap();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	});
}

test("safe-area chrome, full roster and native control scrolling preserve content and view", async ({ page, context }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const environment = await mockBaselineEnvironment(context, createResponsiveDocument());
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".share-roster-trigger")).toHaveText("People (5)");
	await page.locator("#canvas").evaluate(element => {
		for (const [side, value] of Object.entries({ left: 18, right: 18, top: 24, bottom: 20 })) {
			element.style.setProperty(`--canvas-safe-${side}`, `${value}px`);
		}
		window.dispatchEvent(new Event("resize"));
	});
	await assertChromeLayout(page);
	const before = await readCanvasView(page);
	await page.locator(".share-roster-trigger").tap();
	await expect(page.locator("#share-roster-popover")).toBeVisible();
	await expect(page.locator(".share-roster-member")).toHaveCount(5);
	await assertInside(page, page.locator("#share-roster-popover"));
	const roster = page.locator("#share-roster-popover");
	const box = await roster.boundingBox();
	if (!box) throw new Error("Missing roster.");
	const cdp = await context.newCDPSession(page);
	await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: box.x + 100, y: box.y + box.height - 10, id: 1 }] });
	await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: box.x + 100, y: box.y + 20, id: 1 }] });
	await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
	await expect.poll(() => roster.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
	await page.locator(".share-roster-member").last().tap();
	await expect(page.locator("#share-collaborator-username")).toHaveText("baseline-root-4");
	await assertInside(page, page.locator("#share-collaborator-popover"));
	await page.locator("#canvas-home-action").press("Escape");
	await expect(page.locator("#share-collaborator-popover")).toBeHidden();
	expect(await readCanvasView(page)).toEqual({ ...before, selected: [] });
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	await cdp.detach();
});

test("compact breadcrumbs retain an end gutter for short and fully scrolled paths", async ({ page, context }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const environment = await mockBaselineEnvironment(context, createResponsiveDocument());
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".breadcrumbs-current")).toHaveText(/Long ancestor 6/);
	await assertChromeLayout(page);
	for (const home of [false, true]) {
		if (home) {
			await page.locator("#board-breadcrumbs").evaluate(element => { element.scrollLeft = 0; });
			await page.locator(".breadcrumbs-link").first().tap();
			await expect(page.locator(".breadcrumbs-current")).toHaveText("Home");
		}
		const before = await readCanvasView(page);
		await page.locator("#board-breadcrumbs").evaluate(element => { element.scrollLeft = element.scrollWidth; });
		const navigation = await page.locator(".toolbar").boundingBox();
		const current = await page.locator(".breadcrumbs-current").boundingBox();
		if (!navigation || !current) throw new Error("Missing breadcrumb bounds.");
		expect(navigation.x + navigation.width - current.x - current.width).toBeGreaterThanOrEqual(8);
		expect(await readCanvasView(page)).toEqual(before);
	}
	expect(environment.attempts).toHaveLength(0);
});

for (const profile of [
	{ name: "phone", viewport: { width: 390, height: 844 }, touch: true, scale: 3 },
	{ name: "tablet", viewport: { width: 1024, height: 768 }, touch: true, scale: 2 },
	{ name: "desktop", viewport: { width: 1280, height: 720 }, touch: false, scale: 1 },
]) {
	test.describe(`balanced navigation ${profile.name}`, () => {
		test.use({ viewport: profile.viewport, isMobile: profile.touch, hasTouch: profile.touch, deviceScaleFactor: profile.scale });
		test("painted Home/text gutters match for short, punctuation and scrolled titles", async ({ page, context }) => {
			const punctuation = createBaselineDocument();
			punctuation.rootBoard.title = "Planning today!";
			await installBaselineProbe(context);
			for (const fixture of [createBaselineDocument(), punctuation, createResponsiveDocument()]) {
				const environment = await mockBaselineEnvironment(context, fixture);
				await page.goto(NOTES_ORIGIN);
				await expect(page.locator("#canvas-no-access-state")).toBeHidden();
				await expect(page.locator(".breadcrumbs-current")).toBeVisible();
				await page.locator("#board-breadcrumbs").evaluate(element => { element.scrollLeft = element.scrollWidth; });
				await page.mouse.move(0, 0);
				const before = await readCanvasView(page);
				await assertBalancedNavigation(page);
				expect(await readCanvasView(page)).toEqual(before);
				expect(environment.attempts).toHaveLength(0);
				expect((await readBaselineProbe(page)).broadcasts).toBe(0);
			}
		});
	});
}

test.describe("navigation initialization", () => {
	test.use({ viewport: { width: 1280, height: 720 }, isMobile: false, hasTouch: false });
	test("grapheme setup waits for a clipped Unicode title and is reused across layouts", async ({ page, context }) => {
		await page.addInitScript(() => {
			Object.defineProperty(Intl, "Segmenter", {
				value: new Proxy(Intl.Segmenter, {
					construct(target, argumentsList, newTarget) {
						performance.mark("notes-test:grapheme-setup");
						return Reflect.construct(target, argumentsList, newTarget);
					},
				}),
			});
		});
		const fixture = createBaselineDocument();
		const title = "Cafe\u0301 \u{1f469}\u200d\u{1f4bb} planning ".repeat(12);
		fixture.rootBoard.items.push({
			id: "unicode-group", type: "group", title, x: 300, y: 180, width: 180,
			board: { id: "unicode-board", title, items: [], connections: [] },
		});
		const environment = await mockBaselineEnvironment(context, fixture);
		await installBaselineProbe(context);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator(".breadcrumbs-current")).toHaveText("Home");
		await assertBalancedNavigation(page);
		expect(await page.evaluate(() => performance.getEntriesByName("notes-test:grapheme-setup").length)).toBe(0);
		await page.locator(".group-item").dblclick();
		await expect(page.locator(".breadcrumbs-current")).toHaveText(title);
		expect(await page.locator(".breadcrumbs-current").evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
		await assertBalancedNavigation(page);
		expect(await page.evaluate(() => performance.getEntriesByName("notes-test:grapheme-setup").length)).toBe(1);
		await page.setViewportSize({ width: 1100, height: 720 });
		await assertBalancedNavigation(page);
		expect(await page.evaluate(() => performance.getEntriesByName("notes-test:grapheme-setup").length)).toBe(1);
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(page)).broadcasts).toBe(0);
	});
});

test("unavailable glyph measurement keeps navigation, editing and saving usable", async ({ page, context }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.addInitScript(() => {
		Object.defineProperty(HTMLCanvasElement.prototype, "getContext", { value: () => null });
	});
	const warnings: string[] = [];
	const errors: string[] = [];
	page.on("console", message => {
		if (message.type() === "warning" && message.text().startsWith("Navigation text measurement")) warnings.push(message.text());
	});
	page.on("pageerror", error => errors.push(error.message));
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await page.locator(".note-editor").dblclick();
	await page.locator(".note-editor").fill("Still editable without glyph measurement");
	await page.locator(".note-editor").blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({
		htmlContent: expect.stringContaining("Still editable without glyph measurement"),
	});
	expect(warnings).toHaveLength(1);
	expect(errors).toEqual([]);
});

test("Add, Undo, Redo and selected Actions reuse content/history boundaries without click-through", async ({ page, context }) => {
	await page.setViewportSize({ width: 360, height: 640 });
	const fixture = createBaselineDocument();
	fixture.rootBoard.items = [];
	const environment = await mockBaselineEnvironment(context, fixture);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".canvas-action-toolbar")).toBeVisible();
	await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeDisabled();
	await page.getByRole("button", { name: "Add", exact: true }).tap();
	expect(environment.attempts).toHaveLength(0);
	await page.locator("#create-note-action").tap();
	await expect(page.locator(".note")).toHaveCount(1);
	await expect(page.locator(".note-editor")).toBeFocused();
	await page.locator(".note-editor").fill("Created from Add");
	await page.locator(".note-editor").blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	await page.getByRole("button", { name: "Undo", exact: true }).tap();
	await expect(page.locator(".note-editor")).toHaveText("");
	await page.getByRole("button", { name: "Undo", exact: true }).tap();
	await expect(page.locator(".note")).toHaveCount(0);
	await page.getByRole("button", { name: "Redo", exact: true }).tap();
	await expect(page.locator(".note")).toHaveCount(1);
	await page.getByRole("button", { name: "Redo", exact: true }).tap();
	await expect(page.locator(".note-editor")).toHaveText("Created from Add");
	await page.locator(".note").tap();
	await expect(page.locator(".note")).toHaveClass(/is-selected/);
	await page.getByRole("button", { name: "Actions", exact: true }).tap();
	await assertInside(page, page.locator("#context-menu"));
	await page.locator("#duplicate-selection-action").tap();
	await expect(page.locator(".note")).toHaveCount(2);
	await page.getByRole("button", { name: "Actions", exact: true }).tap();
	await page.locator("#delete-selection-action").tap();
	await expect(page.locator(".note")).toHaveCount(1);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items).toHaveLength(1);
});

for (const viewport of [{ width: 320, height: 640 }, { width: 1024, height: 768 }]) {
	test(`action controls stay bottom-left through Saving and Saved at ${viewport.width} x ${viewport.height}`, async ({ page, context }) => {
		await page.setViewportSize(viewport);
		const fixture = createBaselineDocument();
		fixture.rootBoard.items = [];
		const environment = await mockBaselineEnvironment(context, fixture);
		await page.goto(NOTES_ORIGIN);
		const actions = page.locator(".canvas-action-toolbar");
		await expect(actions).toBeVisible();
		await assertChromeLayout(page);
		const before = await actions.boundingBox();
		if (!before) throw new Error("Missing canvas action bounds.");
		const held = environment.blockNextSave();
		try {
			await page.getByRole("button", { name: "Add", exact: true }).tap();
			await page.locator("#create-note-action").tap();
			await held.requested;
			await expect(page.locator(".canvas-save-status-label")).toHaveText("Saving... | Do not close");
			expect(await actions.boundingBox()).toEqual(before);
			await assertChromeLayout(page);
		} finally { held.release(); }
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(await actions.boundingBox()).toEqual(before);
		await page.getByRole("button", { name: "Undo", exact: true }).tap();
		await expect(page.locator(".note")).toHaveCount(0);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(await actions.boundingBox()).toEqual(before);
		await page.getByRole("button", { name: "Redo", exact: true }).tap();
		await expect(page.locator(".note")).toHaveCount(1);
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(await actions.boundingBox()).toEqual(before);
	});
}

test("short Home navigation and sharing stay on one row on narrow portrait and landscape", async ({ page, context }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const fixture = createBaselineDocument();
	const environment = await mockBaselineEnvironment(context, fixture);
	environment.setGrants(fixture.rootBoard.id, []);
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#share-toolbar")).toBeVisible();
	const before = await readCanvasView(page);
	for (const viewport of [{ width: 320, height: 480 }, { width: 480, height: 320 }]) {
		await page.setViewportSize(viewport);
		await expect.poll(() => page.locator(".canvas-top-chrome").evaluate(element => {
			const navigation = element.querySelector(".toolbar")?.getBoundingClientRect();
			const sharing = element.querySelector(".share-toolbar")?.getBoundingClientRect();
			if (!navigation || !sharing) throw new Error("Missing header controls.");
			return Math.abs(navigation.top - sharing.top);
		})).toBe(0);
		await assertChromeLayout(page);
		expect(await readCanvasView(page)).toEqual(before);
	}
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
});

test("navigation and collaborators wrap only at their measured content boundary", async ({ page, context }) => {
	await page.setViewportSize({ width: 600, height: 800 });
	const fixture = createBaselineDocument();
	fixture.rootBoard.title = "Planning workspace for the team";
	const environment = await mockBaselineEnvironment(context, fixture);
	await installBaselineProbe(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".share-roster-trigger")).toHaveText("People (5)");
	await assertChromeLayout(page);
	const before = await readCanvasView(page);
	const boundary = await page.locator(".canvas-top-chrome").evaluate(element => {
		const navigation = element.querySelector(".toolbar")?.getBoundingClientRect();
		const sharing = element.querySelector(".share-toolbar")?.getBoundingClientRect();
		if (!navigation || !sharing) throw new Error("Missing header controls.");
		return Math.ceil(innerWidth - element.getBoundingClientRect().width + navigation.width + sharing.width +
			parseFloat(getComputedStyle(element).columnGap));
	});
	expect(boundary).toBeGreaterThan(322);
	expect(boundary).toBeLessThan(758);
	for (const [width, sameRow] of [[boundary + 2, true], [boundary - 2, false], [boundary + 2, true]] as const) {
		await page.setViewportSize({ width, height: 800 });
		await expect.poll(() => page.locator(".canvas-top-chrome").evaluate(element => {
			const navigation = element.querySelector(".toolbar")?.getBoundingClientRect();
			const sharing = element.querySelector(".share-toolbar")?.getBoundingClientRect();
			if (!navigation || !sharing) throw new Error("Missing header controls.");
			return Math.abs(navigation.top - sharing.top) < 1;
		})).toBe(sameRow);
		await assertChromeLayout(page);
		expect(await readCanvasView(page)).toEqual(before);
	}
	expect(environment.attempts).toHaveLength(0);
	expect((await readBaselineProbe(page)).broadcasts).toBe(0);
});

test("narrow saving failure leaves Retry and Download reachable beside zoom", async ({ page, context }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	await page.clock.install();
	await page.addInitScript(() => { Math.random = () => 0; });
	const fixture = createBaselineDocument();
	fixture.rootBoard.items[0].x = 70;
	fixture.rootBoard.items[0].y = 170;
	const environment = await mockBaselineEnvironment(context, fixture);
	await page.goto(NOTES_ORIGIN);
	await page.locator(".note-editor").dblclick();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	environment.setSavesUnavailable(true);
	await page.locator(".note-editor").fill("Recoverable mobile edit");
	await page.clock.runFor(450);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Save failed");
	await assertChromeLayout(page);
	await assertInside(page, page.getByRole("button", { name: "Retry saving notes" }), true);
	await assertInside(page, page.getByRole("button", { name: "Download unsaved notes" }), true);
	const download = page.waitForEvent("download");
	await page.getByRole("button", { name: "Download unsaved notes" }).tap();
	expect((await download).suggestedFilename()).toBe("notes-unsaved-recovery.json");
	environment.setSavesUnavailable(false);
	await page.getByRole("button", { name: "Retry saving notes" }).tap();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
});

test("touch Add opens the native image picker and bounded upload Retry/Cancel survive rotation", async ({ page, context }) => {
	await page.setViewportSize({ width: 320, height: 480 });
	const data = await page.evaluate(() => {
		const image = document.createElement("canvas");
		image.width = 20;
		image.height = 10;
		const drawing = image.getContext("2d");
		if (!drawing) throw new Error("Missing image drawing context.");
		drawing.fillRect(0, 0, 20, 10);
		return image.toDataURL("image/png").split(",")[1];
	});
	const file = { name: "image.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
	const fixture = createBaselineDocument();
	fixture.rootBoard.items = [];
	const environment = await mockAssetEnvironment(context, { document: fixture, file });
	await page.goto(NOTES_ORIGIN);
	const held = environment.holdNext("finalize");
	environment.invalidNextFinalize();
	try {
		await page.getByRole("button", { name: "Add", exact: true }).tap();
		const chooser = page.waitForEvent("filechooser");
		await page.locator("#create-image-action").tap();
		await (await chooser).setFiles(file);
		await held.requested;
		await assertInside(page, page.locator("#canvas-asset-upload"));
		await assertInside(page, page.locator("[data-asset-upload-cancel]"), true);
		await assertChromeLayout(page);
		await page.setViewportSize({ width: 480, height: 320 });
		await assertInside(page, page.locator("#canvas-asset-upload"));
		await assertInside(page, page.locator("[data-asset-upload-cancel]"), true);
		held.release();
		await expect(page.locator("#canvas-asset-upload")).toHaveAttribute("data-state", "failed");
		await assertInside(page, page.locator("[data-asset-upload-retry]"), true);
		await page.locator("[data-asset-upload-retry]").tap();
		await expect(page.locator(".image-item")).toHaveCount(1);
		await expect.poll(() => environment.getCloudWrites().length).toBe(1);
		expect(environment.requests.filter(request => request.method === "PUT")).toHaveLength(1);
	} finally { held.release(); }
});

test("formatting stays bounded after rotation and touch Bold retains the native editor selection", async ({ page, context }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	const fixture = createBaselineDocument();
	fixture.rootBoard.items[0].x = 70;
	fixture.rootBoard.items[0].y = 180;
	const environment = await mockBaselineEnvironment(context, fixture);
	await page.goto(NOTES_ORIGIN);
	const editor = page.locator(".note-editor");
	await editor.dblclick();
	await expect(editor).toBeFocused();
	await editor.evaluate(element => {
		const text = element.firstChild;
		if (!text) throw new Error("Missing native editor text.");
		const range = new Range();
		range.setStart(text, 0);
		range.setEnd(text, 9);
		const selection = getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	});
	const before = await readCanvasView(page);
	await page.setViewportSize({ width: 844, height: 390 });
	await assertInside(page, page.locator("#text-toolbar"));
	await assertInside(page, page.locator("#bold-action"), true);
	await page.locator("#bold-action").tap();
	await expect(editor).toBeFocused();
	await expect(editor.locator("b, strong")).toHaveText("Synthetic");
	expect(await readCanvasView(page)).toEqual(before);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: expect.stringContaining("Synthetic") });
});

test.describe("desktop roster contract", () => {
	test.use({ isMobile: false, hasTouch: false, viewport: { width: 1280, height: 720 } });
	test("five desktop avatars and clickable overflow expose every scoped principal after resizing", async ({ page, context }) => {
		const fixture = createResponsiveDocument();
		const environment = await mockBaselineEnvironment(context, fixture);
		environment.setGrants(fixture.rootBoard.id, Array.from({ length: 10 }, (_, index) => ({
			grantId: String(900 + index), workspaceId: "default", scopeRootBoardId: fixture.rootBoard.id,
			role: "editor", principalUserId: 100 + index, principalLogin: `roster-user-${index}`, principalAvatarUrl: null,
			createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", revokedAt: null,
		})));
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator(".share-collaborators-avatar")).toHaveCount(5);
		await expect(page.locator(".share-collaborators-overflow")).toHaveText("+5");
		await expect(page.locator(".share-roster-trigger")).toBeHidden();
		await page.locator(".share-collaborators-overflow").click();
		await expect(page.locator(".share-roster-member")).toHaveCount(10);
		await page.locator(".share-roster-member").last().click();
		await expect(page.locator("#share-collaborator-username")).toHaveText("roster-user-9");
		const requests = environment.grantRequests.length;
		await page.setViewportSize({ width: 320, height: 480 });
		await assertInside(page, page.locator("#share-collaborator-popover"));
		await expect(page.locator(".share-roster-trigger")).toHaveText("People (10)");
		expect(environment.grantRequests).toHaveLength(requests);
		expect(environment.attempts).toHaveLength(0);
	});
});

for (const mode of ["viewer", "logged-out"] as const) {
	test(`responsive action controls cannot bypass ${mode} access`, async ({ page, context }) => {
		await page.setViewportSize({ width: 320, height: 480 });
		const environment = await mockNotesEnvironment(context, { authenticated: mode !== "logged-out", sharedRole: mode === "viewer" ? "viewer" : null });
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		if (mode === "viewer") {
			await expect(page.locator("#canvas-no-access-state")).toBeHidden();
			await expect(page.getByRole("button", { name: "Add", exact: true })).toBeDisabled();
			await assertInside(page, page.locator("#share-invite-button"), true);
			await expect(page.locator("#share-invite-button")).toHaveAttribute("aria-label", "Share board");
			await page.locator("#share-invite-button").tap();
			await assertInside(page, page.locator("#share-link-button"), true);
			await expect(page.locator("[data-share-invite-fields]")).toBeHidden();
			await expect(page.locator("#share-invite-submit-action")).toBeDisabled();
		} else {
			await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
			await expect(page.locator(".canvas-action-toolbar")).toBeHidden();
			await expect(page.locator("#share-toolbar")).toBeHidden();
		}
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}
