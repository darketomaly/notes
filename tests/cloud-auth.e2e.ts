import { expect, test } from "@playwright/test";
import {
	HOST_ORIGIN,
	NOTES_ORIGIN,
	SHARED_BOARD_ID,
	SHARED_QUERY,
	SYNC_NAMESPACE,
	createOwnDocument,
	mockNotesEnvironment,
} from "./fixtures/notes-environment";

const LOGIN_MESSAGE = "Please log in to view your cloud notes";

for (const embedded of [false, true]) {
	test(`cloud notes require login and lock immediately on logout (${embedded ? "embedded" : "standalone"})`, async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, {
			authenticated: false,
			ownDocument: createOwnDocument(),
		});
		await context.addInitScript(({ origin, document }) => {
			if (location.origin === origin) {
				for (const key of ["notes.canvas.document", "notes.canvas.document.guest", "notes.canvas.document.account.7"]) {
					localStorage.setItem(key, JSON.stringify(document));
				}
			}
		}, { origin: NOTES_ORIGIN, document: createOwnDocument() });
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const canvas = embedded ? page.frameLocator("iframe") : page;
		await expect(canvas.locator("#canvas-no-access-title")).toHaveText(LOGIN_MESSAGE);
		await expect(canvas.locator("#canvas-no-access-home-action")).toBeHidden();
		await expect(canvas.locator("#canvas-home-action")).toBeDisabled();
		await expect(canvas.locator(".item")).toHaveCount(0);
		await canvas.locator("#canvas").dblclick({ position: { x: 700, y: 450 } });
		await expect(canvas.locator(".item")).toHaveCount(0);
		await expect(canvas.locator("#share-toolbar")).toBeHidden();

		environment.setSession(true);
		await canvas.locator("#canvas").evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
		await canvas.locator("#canvas-home-action").click();
		await expect(canvas.locator("#canvas-items-layer")).toContainText("My private note");
		await canvas.locator(".note").dblclick();
		await canvas.locator(".note-editor").fill("Unsaved previous account text");

		environment.setSession(false);
		await canvas.locator("#canvas").evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(canvas.locator("#canvas-no-access-title")).toHaveText(LOGIN_MESSAGE);
		await expect(canvas.locator(".item")).toHaveCount(0);
		await expect(canvas.locator("#canvas-home-action")).toBeDisabled();

		environment.setOwnDocument(null);
		environment.setSession(true, 8);
		await canvas.locator("#canvas").evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(canvas.locator(".item")).toHaveCount(0);
		await canvas.locator("#canvas-home-action").press("Control+z");
		await expect(canvas.locator(".item")).toHaveCount(0);
		expect(JSON.stringify(environment.getCloudWrites())).not.toContain("Unsaved previous account text");
	});
}

test("account changes hide the previous document before a shared-link resolver completes", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context, {
		ownDocument: createOwnDocument(),
		sharedRole: "viewer",
	});
	await page.goto(`${HOST_ORIGIN}/tools/note`);
	const canvas = page.frameLocator("iframe");
	await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await canvas.locator("#canvas-home-action").click();
	await expect(canvas.locator("#canvas-items-layer")).toContainText("My private note");
	let release = () => {};
	let started = () => {};
	const waiting = new Promise<void>((resolve) => { release = resolve; });
	const requested = new Promise<void>((resolve) => { started = resolve; });
	await context.route("https://api.darketomaly.com/v1/notes/share/resolve-board-link?**", async (route) => {
		started();
		await waiting;
		await route.fallback();
	});
	environment.setSession(true, 8);
	await page.evaluate(({ namespace, boardId, origin }) => {
		document.querySelector("iframe")?.contentWindow?.postMessage({
			namespace, kind: "set-board", boardId,
		}, origin);
	}, { namespace: SYNC_NAMESPACE, boardId: SHARED_BOARD_ID, origin: NOTES_ORIGIN });
	await requested;
	try {
		await expect(canvas.locator("#canvas-no-access-title")).toHaveText("Loading cloud notes");
		await expect(canvas.locator(".item")).toHaveCount(0);
		await expect(canvas.locator("#canvas-home-action")).toBeDisabled();
	} finally {
		release();
	}
	await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(canvas.locator("#canvas-items-layer")).toContainText("Shared company note");
});

for (const route of ["note", "notes"]) {
	for (const hashFallback of [false, true]) {
		test(`a logged-out shared link stays intact and resolves after login (${route}, ${hashFallback ? "hash" : "query"})`, async ({ page, context }) => {
			const environment = await mockNotesEnvironment(context, {
				authenticated: false,
				sharedRole: "viewer",
			});
			const suffix = hashFallback ? `?title=Company#board=${SHARED_BOARD_ID}` : `?${SHARED_QUERY}`;
			const url = `${HOST_ORIGIN}/tools/${route}${suffix}`;
			await page.goto(url);
			const canvas = page.frameLocator("iframe");
			await expect(canvas.locator("#canvas-no-access-title")).toHaveText(LOGIN_MESSAGE);
			await expect(page).toHaveURL(url);

			environment.setSession(true);
			await canvas.locator("#canvas").evaluate(() => window.dispatchEvent(new Event("focus")));
			await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Company");
			await expect(canvas.locator("#canvas-items-layer")).toContainText("Shared company note");
			await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
		});
	}
}

for (const status of [401, 503]) {
	test(`cloud load ${status} never exposes stored local notes`, async ({ page, context }) => {
		await page.clock.install();
		await page.addInitScript(() => { Math.random = () => 0.5; });
		await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
		await context.route("https://api.darketomaly.com/v1/notes/document?**", (route) =>
			route.fulfill({ status, json: { error: "unavailable" } }));
		await context.addInitScript((document) => {
			localStorage.setItem("notes.canvas.document.guest", JSON.stringify(document));
			localStorage.setItem("notes.canvas.document.account.7", JSON.stringify(document));
		}, createOwnDocument());
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator(".item")).toHaveCount(0);
		if (status === 503) {
			await expect.poll(async () => {
				await page.clock.runFor(1_000);
				return page.locator("#canvas-no-access-title").textContent();
			}, { timeout: 15_000, intervals: [50] }).toBe("Could not load your cloud notes");
		}
		await expect(page.locator("#canvas-no-access-title")).toHaveText(
			status === 401 ? LOGIN_MESSAGE : "Could not load your cloud notes",
		);
		await expect(page.locator(".item")).toHaveCount(0);
		await expect(page.locator("#share-invite-button")).toBeHidden();
		await expect(page.locator("#share-invite-popover")).toBeHidden();
		await expect(page.locator("#share-collaborators")).toBeEmpty();
		if (status === 401) {
			await expect(page.locator("#share-toolbar")).toBeHidden();
			await expect(page.locator("#board-picker-button")).toBeHidden();
		} else {
			await expect(page.locator("#board-picker-button")).toBeVisible();
			await expect(page.locator("#board-picker-button")).toBeEnabled();
		}
	});
}

test("localhost simulates an authenticated account and persists only development notes", async ({ page, context }) => {
	const apiRequests: string[] = [];
	await context.route("https://api.darketomaly.com/**", async (route) => {
		apiRequests.push(route.request().url());
		await route.abort();
	});
	await page.goto("http://localhost:4387");
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#share-invite-button")).toBeVisible();
	await page.locator("#canvas").dblclick({ position: { x: 300, y: 250 } });
	await page.locator(".note-editor").fill("Localhost development note");
	await page.locator(".note-editor").blur();
	await expect.poll(() => page.evaluate(() =>
		localStorage.getItem("notes.canvas.document.development"))).toContain("Localhost development note");
	await page.reload();
	await expect(page.locator(".note-editor")).toHaveText("Localhost development note");
	expect(apiRequests).toEqual([]);
});
