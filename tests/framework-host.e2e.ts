import { type Page } from "@playwright/test";
import { expect, test } from "./fixtures/native-scale";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { simulateKeyboard } from "./fixtures/keyboard-viewport";
import { assertChromeLayout, assertInside, createResponsiveDocument, readCanvasView } from "./fixtures/responsive-chrome";
import { mockAssetEnvironment } from "./fixtures/asset-environment";
import { contact, touchSession } from "./fixtures/touch-input";
import {
	createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_BOARD_ID, SHARED_QUERY,
	SYNC_NAMESPACE,
} from "./fixtures/notes-environment";

declare global {
	interface Window {
		notesHostCopiedUrl?: string;
	}
}

const siteOrigin = process.env.NOTES_TEST_HOST_ORIGIN;
test.skip(!siteOrigin, "Requires the separately built framework-site loopback server.");

async function appFrame(page: Page) {
	await expect(page.locator("[data-tool-embed]")).toHaveClass(/is-loaded/);
	await expect.poll(() => page.frames().some(candidate => candidate.url().startsWith(NOTES_ORIGIN))).toBe(true);
	const frame = page.frames().find(candidate => candidate.url().startsWith(NOTES_ORIGIN));
	if (!frame) throw new Error("Missing real ToolEmbed Notes frame.");
	return frame;
}

test.describe("server-rendered embed links", () => {
	test.use({ javaScriptEnabled: false });
	for (const route of ["note", "notes"]) {
		test(`real ${route} ToolEmbed starts at the requested board before host scripts run`, async ({ page, context }) => {
			await mockNotesEnvironment(context, { authenticated: false });
			const documentRequests: string[] = [];
			page.on("request", request => {
				if (request.url().startsWith(NOTES_ORIGIN) && request.resourceType() === "document") {
					documentRequests.push(request.url());
				}
			});
			await page.goto(`${HOST_ORIGIN}/tools/${route}?${SHARED_QUERY}&ownerUserId=42&workspaceId=other`);
			const expectedUrl = `${NOTES_ORIGIN}/?${SHARED_QUERY}`;
			await expect(page.locator("[data-tool-frame]")).toHaveAttribute("src", expectedUrl);
			expect(documentRequests).toEqual([expectedUrl]);
		});
	}
});

test("the real host ignores a ready title from another board", async ({ page, context }) => {
	await mockNotesEnvironment(context, { authenticated: false, sharedRole: "viewer" });
	const url = `${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`;
	await page.goto(url);
	const app = await appFrame(page);
	await expect(app.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
	await expect(page).toHaveTitle(/Company/);
	const title = await page.title();
	const received = page.evaluate(({ namespace, origin }) => new Promise<void>(resolve => {
		const onMessage = (event: MessageEvent) => {
			if (event.origin !== origin || event.data?.namespace !== namespace ||
				event.data?.kind !== "ready" || event.data?.boardId !== "stale-board") return;
			window.removeEventListener("message", onMessage);
			resolve();
		};
		window.addEventListener("message", onMessage);
	}), { namespace: SYNC_NAMESPACE, origin: NOTES_ORIGIN });
	await app.evaluate(namespace => {
		parent.postMessage({
			namespace, kind: "ready", boardId: "stale-board", pageTitle: "Notes",
		}, "*");
	}, SYNC_NAMESPACE);
	await received;
	await expect(page).toHaveURL(url);
	await expect(page).toHaveTitle(title);
});

test("the real host preserves deep links, local navigation, saving and refresh", async ({ page, context }) => {
	const document = createOwnDocument();
	const environment = await mockNotesEnvironment(context, { ownDocument: document });
	await context.addInitScript(() => {
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				writeText: async (url: string) => { window.notesHostCopiedUrl = url; },
			},
		});
	});
	let documentRequests = 0;
	page.on("request", request => {
		if (request.url().startsWith(NOTES_ORIGIN) && request.resourceType() === "document") documentRequests++;
	});
	await page.goto(`${HOST_ORIGIN}/tools/note?board=own-child&title=Child&ownerUserId=42&workspaceId=other`);
	const app = await appFrame(page);
	expect(documentRequests).toBe(1);
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	expect(await app.evaluate(() => {
		const policy: unknown = Reflect.get(window.document, "permissionsPolicy") ??
			Reflect.get(window.document, "featurePolicy");
		if (!policy || typeof policy !== "object" || !("allowsFeature" in policy) ||
			typeof policy.allowsFeature !== "function") {
			throw new Error("Native iframe permissions policy is required.");
		}
		return {
			write: policy.allowsFeature("clipboard-write") === true,
			read: policy.allowsFeature("clipboard-read") === true,
		};
	})).toEqual({ write: true, read: false });
	await app.locator("#share-invite-button").click();
	await app.getByRole("button", { name: "Copy board link", exact: true }).click();
	await expect(app.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
	expect(await app.evaluate(() => window.notesHostCopiedUrl)).toBe(app.url());
	const initialDocumentRequests = documentRequests;
	const timeOrigin = await app.evaluate(() => performance.timeOrigin);
	await expect.poll(() => new URL(page.url()).searchParams.has("ownerUserId")).toBe(false);
	expect(new URL(page.url()).searchParams.has("workspaceId")).toBe(false);
	await app.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect.poll(() => new URL(page.url()).searchParams.get("board")).toBe(OWN_HOME_ID);
	expect(environment.getCloudWrites()).toHaveLength(0);
	await app.locator('[data-item-id="private-note"] .note-editor').dblclick();
	await app.locator('[data-item-id="private-note"] .note-editor').fill("Saved through the real host");
	await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getCloudWrites()).toHaveLength(1);
	await page.evaluate(() => {
		history.pushState({}, "", "?board=own-child&title=Child");
		window.dispatchEvent(new PopStateEvent("popstate"));
	});
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	expect(documentRequests).toBe(initialDocumentRequests);
	expect(await app.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
	await expect(page).toHaveTitle(await app.evaluate(() => window.document.title));
	expect(environment.getCloudWrites()).toHaveLength(1);
	await app.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect.poll(() => new URL(page.url()).searchParams.get("board")).toBe(OWN_HOME_ID);
	await page.reload();
	const refreshed = await appFrame(page);
	await expect(refreshed.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(refreshed.locator('[data-item-id="private-note"] .note-editor')).toHaveText("Saved through the real host");
	expect(documentRequests).toBe(2);
	expect(environment.getCloudWrites()).toHaveLength(1);
});

test("the real host does not replay a denied shared link after in-place Home", async ({ page, context }) => {
	const document = createOwnDocument();
	const environment = await mockNotesEnvironment(context, { ownDocument: document });
	let documentRequests = 0;
	page.on("request", request => {
		if (request.url().startsWith(NOTES_ORIGIN) && request.resourceType() === "document") documentRequests++;
	});
	await page.goto(`${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`);
	const app = await appFrame(page);
	await expect(app.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
	const initialDocumentRequests = documentRequests;
	const timeOrigin = await app.evaluate(() => performance.timeOrigin);
	await app.getByRole("button", { name: "Go to your Home", exact: true }).click();
	await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect.poll(() => new URL(page.url()).searchParams.get("board")).toBe(OWN_HOME_ID);
	await expect(app.locator("#canvas-no-access-state")).toBeHidden();
	expect(documentRequests).toBe(initialDocumentRequests);
	expect(await app.evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test.describe("responsive actual host", () => {
	test.use({ isMobile: true, hasTouch: true });
	for (const route of ["note", "notes"]) {
		for (const sharedRole of ["editor", "viewer"] as const) {
			test(`real ${route} ToolEmbed gates shared ${sharedRole} touch actions and cancels contact on logout`, async ({ page, context }) => {
				await page.setViewportSize({ width: 390, height: 844 });
				const document = createOwnDocument();
				document.rootBoard.id = SHARED_BOARD_ID;
				document.rootBoard.title = "Company";
				document.boardPathIds = [SHARED_BOARD_ID];
				document.rootBoard.items = [{
					id: "shared-touch-note", type: "note", x: 30, y: 170, width: 220, height: 90,
					htmlContent: "Shared touch note.", typingBold: false,
				}];
				const environment = await mockNotesEnvironment(context, { sharedRole, sharedDocument: document });
				await page.clock.install();
				await page.goto(`${HOST_ORIGIN}/tools/${route}?${SHARED_QUERY}`);
				const app = await appFrame(page);
				await expect(app.locator("#board-breadcrumbs")).toHaveText("Company");
				await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
				await app.locator('[data-canvas-action="select"]').tap();
				await app.locator(".note").tap();
				await expect(app.locator("[data-selection-count]")).toHaveText("1 selected");
				await expect(app.locator("#share-invite-button")).toHaveAttribute("aria-label", "Share board");
				await expect(app.locator("#share-invite-input")).toBeDisabled();
				if (sharedRole === "viewer") {
					await expect(app.locator('[data-canvas-action="actions"]')).toBeDisabled();
					await expect(app.locator('[data-canvas-action="add"]')).toBeDisabled();
				} else {
					await app.getByRole("button", { name: "Exit Select", exact: true }).tap();
					await app.locator('[data-canvas-action="actions"]').tap();
					await app.getByRole("button", { name: "Edit note", exact: true }).tap();
					await app.locator(".note-editor").fill("Shared editor touch save.");
					await app.locator("#editing-done-action").tap();
					await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
					expect(environment.getCloudWrites()).toHaveLength(1);
					expect(environment.getCloudWrites()[0].ownerUserId).toBe(42);
				}
				const session = await touchSession(context, page, app);
				try {
					const canvas = await app.locator("#canvas").boundingBox();
					if (!canvas) throw new Error("Missing shared canvas.");
					await contact(session, "touchStart", [{ x: canvas.x + 300, y: canvas.y + 400, id: 1 }]);
					environment.setSession(false);
					await app.evaluate(() => window.dispatchEvent(new Event("focus")));
					await expect(app.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
					await page.clock.runFor(600);
					await contact(session, "touchEnd");
					await expect(app.locator("#context-menu")).toBeHidden();
					await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(0);
					await expect(app.locator("#canvas-save-status")).toBeHidden();
					expect(environment.getCloudWrites()).toHaveLength(sharedRole === "editor" ? 1 : 0);
					expect(new URL(page.url()).searchParams.get("board")).toBe(SHARED_BOARD_ID);
				} finally { await session.detach(); }
			});
		}

		test(`real ${route} ToolEmbed retains edits through held acknowledgements, offline and simulated focus loss`, async ({ page, context }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			const document = createBaselineDocument();
			document.rootBoard.items[0].x = 30;
			document.rootBoard.items[0].y = 170;
			const environment = await mockBaselineEnvironment(context, document);
			await page.clock.install();
			await page.goto(`${HOST_ORIGIN}/tools/${route}`);
			const app = await appFrame(page);
			const before = await app.evaluate(() => performance.timeOrigin);
			await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
			await app.locator(".note").tap();
			await page.clock.runFor(100);
			await app.locator(".note").tap();
			const editor = app.locator(".note-editor");
			const original = await editor.elementHandle();
			await expect(editor).toBeFocused();
			const first = environment.blockNextSave();
			let releaseSecond = () => {};
			try {
				await editor.fill("First held host edit.");
				await page.clock.runFor(450);
				await first.requested;
				await expect(app.locator(".canvas-save-status-label")).toHaveText("Saving... | Do not close");
				await editor.fill("Latest host edit survives reconnect.");
				await page.clock.runFor(450);
				await context.setOffline(true);
				await expect(app.locator(".canvas-save-status-label")).toHaveText("Offline - unsaved");
				await expect(app.getByRole("button", { name: "Retry saving notes" })).toBeDisabled();
				await expect(app.getByRole("button", { name: "Download unsaved notes" })).toBeVisible();
				const second = environment.blockNextSave();
				releaseSecond = second.release;
				await context.setOffline(false);
				first.release();
				await second.requested;
				await expect(app.locator(".canvas-save-status-label")).toHaveText("Saving... | Do not close");
				const session = await touchSession(context, page, app);
				try {
					const canvas = await app.locator("#canvas").boundingBox();
					if (!canvas) throw new Error("Missing canvas before focus loss.");
					await contact(session, "touchStart", [{ x: canvas.x + 300, y: canvas.y + 400, id: 1 }]);
					await app.evaluate(() => window.dispatchEvent(new Event("blur")));
					await page.clock.runFor(600);
					await contact(session, "touchEnd");
					await app.evaluate(() => window.dispatchEvent(new Event("focus")));
					await expect(app.locator("#context-menu")).toBeHidden();
				} finally { await session.detach(); }
				expect(await editor.evaluate((element, original) => element === original, original)).toBe(true);
				await expect(editor).toHaveText("Latest host edit survives reconnect.");
				second.release();
				await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
				await editor.blur();
				await page.clock.runFor(2_500);
				expect(environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed", "committed"]);
				expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Latest host edit survives reconnect." });
				expect(environment.getDocument().camera).toEqual(document.camera);
				expect(await app.evaluate(() => performance.timeOrigin)).toBe(before);
				await page.clock.resume();
				await page.reload();
				const refreshed = await appFrame(page);
				await expect(refreshed.locator(".note-editor")).toHaveText("Latest host edit survives reconnect.");
				expect(environment.attempts).toHaveLength(2);
			} finally {
				first.release();
				releaseSecond();
			}
		});

		test(`real ${route} ToolEmbed touch upload keeps finalization, Retry and rotation boundaries`, async ({ page, context }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			const data = await page.evaluate(() => {
				const image = window.document.createElement("canvas");
				image.width = 20;
				image.height = 10;
				const drawing = image.getContext("2d");
				if (!drawing) throw new Error("Missing image drawing context.");
				drawing.fillRect(0, 0, 20, 10);
				return image.toDataURL("image/png").split(",")[1];
			});
			const file = { name: "host-image.png", mimeType: "image/png", buffer: Buffer.from(data, "base64") };
			const document = createOwnDocument();
			document.boardPathIds = [OWN_HOME_ID];
			document.rootBoard.items = [];
			const environment = await mockAssetEnvironment(context, { document, file });
			await page.goto(`${HOST_ORIGIN}/tools/${route}`);
			const app = await appFrame(page);
			const before = await app.evaluate(() => performance.timeOrigin);
			const held = environment.holdNext("finalize");
			environment.invalidNextFinalize();
			try {
				await app.getByRole("button", { name: "Add", exact: true }).tap();
				const chooser = page.waitForEvent("filechooser");
				await app.locator("#create-image-action").tap();
				await (await chooser).setFiles(file);
				await held.requested;
				await expect(app.locator(".image-item")).toHaveCount(0);
				expect(environment.getCloudWrites()).toHaveLength(0);
				await page.setViewportSize({ width: 844, height: 390 });
				await assertInside(app, app.locator("[data-asset-upload-cancel]"), true);
				held.release();
				await expect(app.locator("#canvas-asset-upload")).toHaveAttribute("data-state", "failed");
				await app.locator("[data-asset-upload-retry]").tap();
				await expect(app.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
				await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
				expect(environment.getCloudWrites()).toHaveLength(1);
				expect(environment.requests.filter(request => request.method === "PUT")).toHaveLength(1);
				expect(await app.evaluate(() => performance.timeOrigin)).toBe(before);
				await page.reload();
				const refreshed = await appFrame(page);
				await expect(refreshed.locator(".image-item")).toHaveAttribute("data-asset-state", "ready");
				expect(environment.getCloudWrites()).toHaveLength(1);
			} finally { held.release(); }
		});

		test(`real ${route} ToolEmbed keeps inline editing above the simulated host keyboard without reload`, async ({ page, context }) => {
			await page.setViewportSize({ width: 390, height: 844 });
			const document = createBaselineDocument();
			document.rootBoard.items[0] = {
				id: "host-keyboard-note", type: "note", x: 50, y: 300, width: 220, height: 90,
				htmlContent: "Host native editing.", typingBold: false,
			};
			const environment = await mockBaselineEnvironment(context, document);
			await installBaselineProbe(context);
			await page.goto(`${HOST_ORIGIN}/tools/${route}`);
			const app = await appFrame(page);
			await expect(app.locator(".note")).toBeVisible();
			const before = await app.evaluate(() => ({ origin: performance.timeOrigin, url: location.href }));
			let reloads = 0;
			page.on("request", request => {
				if (request.url().startsWith(NOTES_ORIGIN) && request.resourceType() === "document") reloads++;
			});
			await app.locator(".note").tap();
			await expect(app.locator(".note")).toHaveClass(/is-selected/);
			await app.locator('[data-canvas-action="actions"]').tap();
			await app.getByRole("button", { name: "Edit note", exact: true }).tap();
			await expect(app.locator(".note-editor")).toBeFocused();
			await simulateKeyboard(page, 260);
			await expect.poll(async () => {
				const box = await page.locator("[data-tool-frame]").boundingBox();
				if (!box) throw new Error("Missing Notes iframe.");
				return box.y + box.height;
			}).toBeLessThanOrEqual(261);
			const frame = await page.locator("[data-tool-frame]").boundingBox();
			if (!frame) throw new Error("Missing Notes iframe.");
			expect(frame.y + frame.height).toBeLessThanOrEqual(261);
			for (const action of ["#editing-done-action", "#bold-action"]) {
				await expect.poll(async () => {
					const box = await app.locator(action).boundingBox();
					if (!box) throw new Error("Missing keyboard editing action.");
					return box.y + box.height;
				}).toBeLessThanOrEqual(261);
				const box = await app.locator(action).boundingBox();
				if (!box) throw new Error("Missing keyboard editing action.");
				expect(box.y).toBeGreaterThanOrEqual(0);
				expect(box.y + box.height).toBeLessThanOrEqual(261);
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
			}
			const note = await app.locator(".note-editor").boundingBox();
			if (!note) throw new Error("Missing inline editor.");
			expect(note.y).toBeGreaterThanOrEqual(frame.y);
			expect(note.y + note.height).toBeLessThanOrEqual(260);
			expect(environment.attempts).toHaveLength(0);
			expect((await readBaselineProbe(app)).broadcasts).toBe(0);
			await app.locator(".note-editor").fill("Saved through host Done.");
			await app.locator("#editing-done-action").tap();
			await expect.poll(() => environment.attempts.map(attempt => attempt.outcome)).toEqual(["committed"]);
			await simulateKeyboard(page, 844);
			await expect(page.locator(".site-header")).toBeVisible();
			expect(environment.attempts).toHaveLength(1);
			expect(environment.getDocument().camera).toEqual({ x: 0, y: 0, zoom: 1 });
			expect(await app.evaluate(() => ({ origin: performance.timeOrigin, url: location.href }))).toEqual(before);
			expect(reloads).toBe(0);
		});
	}
	for (const viewport of [
		{ width: 320, height: 480 }, { width: 360, height: 640 }, { width: 390, height: 844 },
		{ width: 768, height: 1024 }, { width: 1024, height: 768 },
	]) {
		test(`real ToolEmbed retains chrome and identity at ${viewport.width} x ${viewport.height} and rotation`, async ({ page, context }) => {
			await page.setViewportSize(viewport);
			const environment = await mockBaselineEnvironment(context, createResponsiveDocument());
			await installBaselineProbe(context);
			await page.goto(`${HOST_ORIGIN}/tools/note`);
			const app = await appFrame(page);
			await expect(app.locator(".breadcrumbs-current")).toHaveText(/Long ancestor 6/);
			await expect(app.locator(".share-collaborators-avatar")).toHaveCount(5);
			await assertChromeLayout(app);
			for (const control of await page.locator(".site-header a:visible, .site-header button:visible, .site-header summary:visible").all()) {
				const box = await control.boundingBox();
				if (!box) throw new Error("Missing host control.");
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
				expect(box.x).toBeGreaterThanOrEqual(0);
				expect(box.x + box.width).toBeLessThanOrEqual(viewport.width + 1);
			}
			const before = await readCanvasView(app);
			let reloads = 0;
			page.on("request", request => {
				if (request.url().startsWith(NOTES_ORIGIN) && request.resourceType() === "document") reloads++;
			});
			await page.setViewportSize({ width: viewport.height, height: viewport.width });
			await assertChromeLayout(app);
			expect(await readCanvasView(app)).toEqual(before);
			await app.locator("#share-invite-button").tap();
			await assertInside(app, app.locator("#share-invite-popover"));
			await app.locator("#share-invite-cancel-action").tap();
			expect(await page.evaluate(() => ({
				width: document.documentElement.scrollWidth <= innerWidth,
				height: document.documentElement.scrollHeight <= innerHeight,
			}))).toEqual({ width: true, height: true });
			expect(reloads).toBe(0);
			expect(environment.attempts).toHaveLength(0);
			expect((await readBaselineProbe(app)).broadcasts).toBe(0);
		});
	}
});
