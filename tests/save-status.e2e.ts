import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { parseCanvasDocument } from "../src/scripts/canvas/document";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { mockNotesEnvironment, NOTES_ORIGIN, SHARED_QUERY } from "./fixtures/notes-environment";

async function openStatus(context: BrowserContext, page: Page, jitter = 0) {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await page.addInitScript((jitter) => { Math.random = () => jitter; }, jitter);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".note")).toHaveCount(1);
	await expect(page.locator("#canvas-save-status")).toBeHidden();
	await page.locator(".note").dblclick();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	return environment;
}

function statusLabel(page: Page) { return page.locator(".canvas-save-status-label"); }

async function recordMessages(page: Page) {
	return page.evaluateHandle(() => {
		const label = document.querySelector(".canvas-save-status-label");
		if (!label) throw new Error("Missing save label.");
		const messages: string[] = [];
		new MutationObserver(() => messages.push(label.textContent ?? ""))
			.observe(label, { childList: true, subtree: true });
		return messages;
	});
}

test("held saves show a spinner beside usable zoom and only the newest acknowledgement shows Saved", async ({ context, page }) => {
	const environment = await openStatus(context, page);
	const first = environment.blockNextSave();
	const messages = await recordMessages(page);
	let releaseSecond = () => {};
	try {
		await page.locator(".note-editor").fill("First pending revision.");
		await expect(statusLabel(page)).toHaveText("Unsaved changes");
		await page.clock.runFor(450);
		await first.requested;
		await expect(statusLabel(page)).toHaveText("Saving... | Do not close");
		const status = await page.locator("#canvas-save-status").boundingBox();
		const zoom = await page.locator("#zoom-indicator").boundingBox();
		if (!status || !zoom) throw new Error("Missing bottom-right controls.");
		expect(status.x + status.width).toBeLessThan(zoom.x);
		expect(Math.abs(status.y + status.height / 2 - zoom.y - zoom.height / 2)).toBeLessThan(1);
		expect(await page.locator(".canvas-save-status-icon").evaluate((element) => getComputedStyle(element).animationName))
			.toBe("canvas-save-spin");
		await page.locator("#zoom-indicator").click({ force: true });
		await expect(page.locator("#zoom-menu")).toBeVisible();
		await page.locator("#zoom-reset-action").click({ force: true });
		await page.locator(".note").dblclick({ force: true });
		await page.locator(".note-editor").fill("Newest pending revision.");
		const second = environment.blockNextSave();
		releaseSecond = second.release;
		first.release();
		await second.requested;
		await expect(statusLabel(page)).toHaveText("Saving... | Do not close");
		expect((await messages.evaluate((value) => value)).includes("Saved")).toBe(false);
		second.release();
		await expect(statusLabel(page)).toHaveText("Saved");
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Newest pending revision." });
		await page.locator("#canvas-save-status").dblclick({ force: true });
		await expect(page.locator(".note")).toHaveCount(1);
	} finally {
		first.release();
		releaseSecond();
		await messages.dispose();
	}
});

test("reduced motion disables the saving animation", async ({ context, page }) => {
	await page.emulateMedia({ reducedMotion: "reduce" });
	const environment = await openStatus(context, page);
	const gate = environment.blockNextSave();
	try {
		await page.locator(".note-editor").fill("Reduced-motion save.");
		await page.clock.runFor(450);
		await gate.requested;
		await expect(statusLabel(page)).toHaveText("Saving... | Do not close");
		expect(await page.locator(".canvas-save-status-icon").evaluate((element) => getComputedStyle(element).animationName))
			.toBe("none");
	} finally { gate.release(); }
});

test("automatic transient backoff is visible as Retrying, not Saved", async ({ context, page }) => {
	const environment = await openStatus(context, page, 0.5);
	environment.failNextSave();
	await page.locator(".note-editor").fill("Automatically retried.");
	await page.clock.runFor(450);
	await expect.poll(() => environment.attempts[0]?.outcome).toBe("503");
	await expect(statusLabel(page)).toHaveText("Retrying...");
	await page.clock.runFor(500);
	await expect(statusLabel(page)).toHaveText("Saved");
	expect(environment.attempts.map((attempt) => attempt.outcome)).toEqual(["503", "committed"]);
});

test("exhausted saving stays visible, downloads pending notes and retries after authorization", async ({ context, page }) => {
	const environment = await openStatus(context, page);
	environment.setSavesUnavailable(true);
	await page.locator(".note-editor").fill("Recoverable pending text.");
	await page.clock.runFor(450);
	await expect(statusLabel(page)).toHaveText("Save failed");
	expect(environment.attempts).toHaveLength(8);
	await page.clock.runFor(10_000);
	await expect(statusLabel(page)).toHaveText("Save failed");
	const downloadPromise = page.waitForEvent("download");
	await page.getByRole("button", { name: "Download unsaved notes" }).click({ force: true });
	const download = await downloadPromise;
	expect(download.suggestedFilename()).toBe("notes-unsaved-recovery.json");
	const path = await download.path();
	if (!path) throw new Error("Recovery download did not complete.");
	const recovery = parseCanvasDocument(await readFile(path, "utf8"));
	expect(recovery?.rootBoard.items[0]).toMatchObject({ htmlContent: "Recoverable pending text." });
	await expect(page.locator(".note-editor")).toBeFocused();
	expect(environment.attempts).toHaveLength(8);
	environment.setSavesUnavailable(false);
	await page.getByRole("button", { name: "Retry saving notes" }).click({ force: true });
	await expect(statusLabel(page)).toHaveText("Saved");
	expect(environment.attempts).toHaveLength(9);
	expect(environment.attempts[8].saveId).toBe(environment.attempts[0].saveId);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Recoverable pending text." });
});

test("retry cannot write after fresh authentication denies access", async ({ context, page }) => {
	const environment = await openStatus(context, page);
	environment.setSavesUnavailable(true);
	await page.locator(".note-editor").fill("Unacknowledged original-account edit.");
	await page.clock.runFor(450);
	await expect(statusLabel(page)).toHaveText("Save failed");
	environment.setSession(false);
	environment.setSavesUnavailable(false);
	await page.getByRole("button", { name: "Retry saving notes" }).click({ force: true });
	await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
	await expect(page.locator("#canvas-save-status")).toBeHidden();
	expect(environment.attempts).toHaveLength(8);
});

test("a genuine conflict remains unsaved and offers recovery rather than blind retry", async ({ context, page }) => {
	const environment = await openStatus(context, page);
	const gate = environment.blockNextSave();
	try {
		await page.locator(".note-editor").fill("Unresolved local change.");
		await page.clock.runFor(450);
		await gate.requested;
		environment.remoteWrite(createBaselineDocument());
		gate.release();
		await expect(statusLabel(page)).toHaveText("Save conflict");
		await expect(page.getByRole("button", { name: "Retry saving notes" })).toBeHidden();
		await expect(page.getByRole("button", { name: "Download unsaved notes" })).toBeVisible();
		expect(environment.attempts[0].outcome).toBe("conflict");
		await page.clock.runFor(5_000);
		await expect(statusLabel(page)).toHaveText("Save conflict");
		expect(environment.attempts).toHaveLength(1);
	} finally { gate.release(); }
});

test("offline pending work is distinct from tab-sync degradation", async ({ context, page }) => {
	const environment = await openStatus(context, page);
	const gate = environment.blockNextSave();
	try {
		await page.locator(".note-editor").fill("Offline pending edit.");
		await page.clock.runFor(450);
		await gate.requested;
		await expect(statusLabel(page)).toHaveText("Saving... | Do not close");
		await context.setOffline(true);
		await expect(statusLabel(page)).toHaveText("Offline - unsaved");
		await expect(page.getByRole("button", { name: "Retry saving notes" })).toBeDisabled();
		await expect(page.getByRole("button", { name: "Download unsaved notes" })).toBeVisible();
		await expect(page.locator("#canvas-tab-sync-status")).toBeHidden();
		await context.setOffline(false);
		await expect(statusLabel(page)).toHaveText("Saving... | Do not close");
		gate.release();
		await expect(statusLabel(page)).toHaveText("Saved");
	} finally { gate.release(); }
});

test("dismissing the native dirty-page warning keeps editing and zoom working; acknowledged reload has no warning", async ({ context, page }) => {
	let authChecks = 0;
	context.on("request", (request) => {
		if (new URL(request.url()).pathname === "/v1/auth/session") authChecks += 1;
	});
	const environment = await openStatus(context, page);
	const gate = environment.blockNextSave();
	try {
		await page.locator(".note-editor").fill("Pending before cancelled reload.");
		await page.clock.runFor(450);
		await gate.requested;
		await page.clock.resume();
		const dialogPromise = page.waitForEvent("dialog");
		const reloaded = page.reload({ timeout: 1_000 }).then(() => true, () => false);
		const dialog = await dialogPromise;
		expect(dialog.type()).toBe("beforeunload");
		await dialog.dismiss();
		expect(await reloaded).toBe(false);
		const beforeRefresh = authChecks;
		await page.clock.runFor(5_000);
		await expect.poll(() => authChecks).toBeGreaterThan(beforeRefresh);
		await page.locator(".note-editor").fill("Newest edit after cancelled reload.");
		gate.release();
		await expect(statusLabel(page)).toHaveText("Saved");
		await page.locator("#zoom-indicator").click({ force: true });
		await expect(page.locator("#zoom-menu")).toBeVisible();
		let unexpectedWarning = false;
		page.on("dialog", async (dialog) => { unexpectedWarning = true; await dialog.accept(); });
		await page.reload();
		await expect(page.locator(".note-editor")).toHaveText("Newest edit after cancelled reload.");
		expect(unexpectedWarning).toBe(false);
	} finally { gate.release(); }
});

test("an unacknowledged peer snapshot clears the receiver's previous Saved label", async ({ context, page }) => {
	const environment = await openStatus(context, page);
	await page.locator(".note-editor").fill("Receiver acknowledged content.");
	await page.clock.runFor(450);
	await expect(statusLabel(page)).toHaveText("Saved");
	await page.locator(".note-editor").blur();
	const sender = await context.newPage();
	await sender.clock.install();
	await sender.goto(NOTES_ORIGIN);
	await expect(sender.locator(".note-editor")).toHaveText("Receiver acknowledged content.");
	await sender.locator(".note").dblclick();
	await sender.clock.pauseAt(new Date(await sender.evaluate(() => Date.now() + 5_000)));
	const gate = environment.blockNextSave();
	try {
		await sender.locator(".note-editor").fill("Unacknowledged peer content.");
		await sender.clock.runFor(450);
		await gate.requested;
		await expect(page.locator(".note-editor")).toHaveText("Unacknowledged peer content.");
		await expect(page.locator("#canvas-save-status")).toBeHidden();
		expect(environment.attempts[1].outcome).toBe("pending");
		gate.release();
		await expect(statusLabel(sender)).toHaveText("Saved");
	} finally { gate.release(); }
});

test("shared-to-own Home shows the original save until acknowledgement, then clears its feedback", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "editor" });
	await page.clock.install();
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await page.locator(".note").dblclick();
	await page.locator(".note-editor").fill("Original shared-scope save.");
	const gate = environment.blockNextSave();
	const ownLoad = environment.blockNextOwnLoad();
	try {
		await page.locator("#canvas-home-action").click();
		await gate.requested;
		await expect(statusLabel(page)).toHaveText("Saving... | Do not close");
		expect(environment.getCloudWrites()[0].ownerUserId).toBe(42);
		gate.release();
		await ownLoad.requested;
		await expect(page.locator("#canvas-save-status")).toBeHidden();
		ownLoad.release();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(page.locator("#canvas-save-status")).toBeHidden();
	} finally { gate.release(); ownLoad.release(); }
});

test("failed shared saving keeps Home in the original scope with persistent failure feedback", async ({ context, page }) => {
	await mockNotesEnvironment(context, { sharedRole: "editor" });
	let ownLoads = 0;
	await context.route("https://api.darketomaly.com/v1/notes/document**", async (route) => {
		if (route.request().method() === "PUT") {
			await route.fulfill({ status: 422, json: { error: "invalid_document" } });
		} else {
			if (!new URL(route.request().url()).searchParams.has("ownerUserId")) ownLoads += 1;
			await route.fallback();
		}
	});
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await page.locator(".note").dblclick();
	await page.locator(".note-editor").fill("Still pending in the shared scope.");
	await page.locator("#canvas-home-action").click();
	await expect(statusLabel(page)).toHaveText("Save failed");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.locator("#canvas-home-action")).toBeEnabled();
	expect(new URL(page.url()).searchParams.get("board")).toBe("shared-company");
	expect(ownLoads).toBe(0);
});

test("localhost acknowledgements are explicitly local, not cloud Saved", async ({ page }) => {
	await page.clock.install();
	await page.goto("http://127.0.0.1:4387");
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await page.locator("#canvas").dblclick({ position: { x: 200, y: 230 } });
	await expect(page.locator(".note-editor")).toBeFocused();
	await page.locator(".note-editor").fill("Development-only save.");
	await page.clock.fastForward(500);
	await expect(statusLabel(page)).toHaveText("Saved locally");
	const status = page.locator("#canvas-save-status");
	await expect(status).toHaveAttribute("data-tooltip", "Saved to the development store, not the cloud.");
	await status.hover();
	await expect(page.getByRole("tooltip")).toHaveText("Saved to the development store, not the cloud.");
	await expect(status).not.toHaveAttribute("title");
});

for (const mode of ["logged-out", "denied", "viewer"] as const) {
	test(`save feedback and recovery stay hidden in ${mode} access`, async ({ context, page }) => {
		await mockNotesEnvironment(context, { authenticated: mode !== "logged-out", sharedRole: mode === "viewer" ? "viewer" : null });
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		await expect(page.locator(mode === "viewer" ? ".note" : "#canvas-no-access-state")).toBeVisible();
		await expect(page.locator("#canvas-save-status")).toBeHidden();
		await expect(page.getByRole("button", { name: "Download unsaved notes" })).toBeHidden();
	});
}
