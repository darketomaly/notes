import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import {
	installBaselineProbe, readBaselineProbe, type BaselineBroadcastFault, type BaselineStorageFault,
} from "./fixtures/baseline-probe";
import { NOTES_ORIGIN } from "./fixtures/notes-environment";

const noteSelector = '[data-item-id="baseline-note-0-0"]';

async function openPair(context: BrowserContext, page: Page, broadcast: BaselineBroadcastFault = "none", storage: BaselineStorageFault = "none") {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	await installBaselineProbe(context, storage, broadcast);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator(noteSelector)).toBeVisible();
	const other = await context.newPage();
	await other.goto(NOTES_ORIGIN);
	await expect(other.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(other.locator(noteSelector)).toBeVisible();
	return { environment, other };
}

async function edit(page: Page, text: string) {
	await page.locator(noteSelector).dblclick();
	await page.locator(`${noteSelector} .note-editor`).fill(text);
	await page.locator(`${noteSelector} .note-editor`).blur();
}

test("BroadcastChannel syncs two tabs before cloud acknowledgement without any storage writes", async ({ page, context }) => {
	const { environment, other } = await openPair(context, page, "none", "inaccessible");
	const gate = environment.blockNextSave();
	try {
		await edit(page, "Synthetic live same-origin update.");
		await gate.requested;
		await expect(other.locator(`${noteSelector} .note-editor`)).toHaveText("Synthetic live same-origin update.");
		expect(environment.attempts).toHaveLength(1);
		expect(environment.attempts[0].outcome).toBe("pending");
		const sender = await readBaselineProbe(page);
		const receiver = await readBaselineProbe(other);
		expect(sender.broadcasts).toBe(1);
		expect(receiver.broadcasts).toBe(0);
		expect(sender.storage).toHaveLength(0);
		expect(receiver.storage).toHaveLength(0);
		await expect(page.locator("#canvas-tab-sync-status")).toBeHidden();
		await expect(other.locator("#canvas-tab-sync-status")).toBeHidden();
	} finally {
		gate.release();
	}
	await expect.poll(() => environment.attempts[0].outcome).toBe("committed");
});

test("without BroadcastChannel, bounded notices reload committed large documents after editing idles", async ({ page, context }) => {
	const { environment, other } = await openPair(context, page, "unavailable");
	await expect(page.locator("#canvas-tab-sync-status")).toHaveText("Tab sync after saving");
	await other.locator(noteSelector).dblclick();
	const gate = environment.blockNextSave();
	try {
		await edit(page, "Synthetic saved-only update.");
		await gate.requested;
		expect((await readBaselineProbe(page)).storage).toHaveLength(0);
		await expect(other.locator(`${noteSelector} .note-editor`)).not.toHaveText("Synthetic saved-only update.");
	} finally {
		gate.release();
	}
	await expect.poll(async () => (await readBaselineProbe(page)).storage.length).toBe(1);
	const sender = await readBaselineProbe(page);
	expect(sender.storage[0].bytes).toBeLessThanOrEqual(2_048);
	expect(environment.attempts[0].bytes).toBeGreaterThan(1_000_000);
	expect((await readBaselineProbe(other)).requests.filter((request) =>
		request.path === "/v1/notes/document" && request.method === "GET",
	)).toHaveLength(2);
	await other.locator(`${noteSelector} .note-editor`).blur();
	await expect(other.locator(`${noteSelector} .note-editor`)).toHaveText("Synthetic saved-only update.");
	expect(environment.attempts).toHaveLength(1);
	expect((await readBaselineProbe(other)).storage).toHaveLength(0);

	await edit(other, "Synthetic saved-only reply.");
	await expect(page.locator(`${noteSelector} .note-editor`)).toHaveText("Synthetic saved-only reply.");
	expect(environment.attempts.map((attempt) => attempt.outcome)).toEqual(["committed", "committed"]);
	expect((await readBaselineProbe(other)).storage).toHaveLength(1);
	expect((await readBaselineProbe(page)).storage).toHaveLength(1);
});

for (const [broadcast, storage] of [
	["unavailable", "blocked"],
	["constructor", "quota"],
	["send", "blocked"],
] as const) {
	test(`cloud saves succeed with a persistent non-spamming warning (${broadcast}, ${storage})`, async ({ page, context }) => {
		const environment = await mockBaselineEnvironment(context, createBaselineDocument());
		await installBaselineProbe(context, storage, broadcast);
		await page.clock.install();
		let errors = 0;
		page.on("console", (message) => {
			if (message.type() === "error" && message.text().startsWith("Failed to sync canvas document across tabs.")) errors += 1;
		});
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator(noteSelector)).toBeVisible();
		for (let index = 0; index < 2; index += 1) {
			await edit(page, `Synthetic cloud-only edit ${index}.`);
			await expect.poll(() => environment.attempts[index]?.outcome).toBe("committed");
		}
		await page.clock.fastForward(10_000);
		const status = page.locator("#canvas-tab-sync-status");
		await expect(status).toBeVisible();
		await expect(status).toHaveText("Tab sync unavailable");
		await expect(status).toHaveAttribute("data-tooltip", /Cloud saving is unaffected/);
		await status.hover();
		await expect(page.getByRole("tooltip")).toHaveText(/Cloud saving is unaffected/);
		await expect(status).not.toHaveAttribute("title");
		expect(errors).toBe(1);
		expect(environment.getVersion()).toBe(3);
		const count = await page.locator(".note").count();
		await status.dblclick();
		expect(await page.locator(".note").count()).toBe(count);
	});
}

test("fallback reloads fail closed when cloud access is revoked", async ({ page, context }) => {
	const { other } = await openPair(context, page, "unavailable");
	await other.route("https://api.darketomaly.com/v1/notes/document**", async (route) => {
		if (route.request().method() !== "GET") return route.fallback();
		await route.fulfill({ status: 403, json: { error: "forbidden", message: "Synthetic revoked access." } });
	});
	await edit(page, "Synthetic content that must not bypass access checks.");
	await expect(other.locator("#canvas-no-access-state")).toBeVisible();
	await expect(other.locator(".note")).toHaveCount(0);
	await expect(other.locator("#canvas-tab-sync-status")).toBeHidden();
});

test("an outgoing fallback reload cannot revive private content after logout", async ({ page, context }) => {
	const { environment, other } = await openPair(context, page, "unavailable");
	const gate = environment.blockNextLoad();
	try {
		await edit(page, "Synthetic outgoing account content.");
		await gate.requested;
		environment.setSession(false);
		await other.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(other.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
	} finally {
		gate.release();
	}
	await expect.poll(async () => (await readBaselineProbe(other)).requests.filter((request) =>
		request.path === "/v1/notes/document" && request.method === "GET" && request.error !== undefined,
	).length).toBe(1);
	await other.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));
	await expect(other.locator(".note")).toHaveCount(0);
	await expect(other.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
	await expect(other.locator("#canvas-tab-sync-status")).toBeHidden();
	expect(environment.attempts).toHaveLength(1);
});
