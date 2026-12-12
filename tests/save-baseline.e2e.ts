import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BASELINE_NOTE_TEXT, createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { attachBaseline, installBaselineProbe, readBaselineProbe, type BaselineStorageFault } from "./fixtures/baseline-probe";
import { NOTES_ORIGIN } from "./fixtures/notes-environment";

async function openBaseline(
	context: BrowserContext, page: Page, fault: BaselineStorageFault = "none",
	initialDocument = createBaselineDocument(),
) {
	const environment = await mockBaselineEnvironment(context, initialDocument);
	await installBaselineProbe(context, fault);
	await page.addInitScript(() => { Math.random = () => 0.5; });
	await page.clock.install();
	const errors = { save: 0, tabSync: 0 };
	page.on("console", (message) => {
		if (message.type() !== "error") return;
		if (message.text().startsWith("Failed to save canvas document snapshot.")) errors.save += 1;
		if (message.text().startsWith("Failed to sync canvas document across tabs.")) errors.tabSync += 1;
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator(".note")).toHaveCount(1);
	return { environment, errors };
}

async function editAndBlur(page: Page, text: string) {
	await page.locator(".note").dblclick();
	const editor = page.locator(".note-editor");
	await editor.fill(text);
	await editor.blur();
	await page.clock.fastForward(500);
}

async function advanceRecoveryClock(page: Page) {
	const probe = await readBaselineProbe(page);
	const pending = probe.requests.some((request) =>
		["/v1/notes/document", "/v1/auth/session"].includes(request.path) &&
		request.end === undefined && request.error === undefined);
	if (!pending) await page.clock.runFor(1_000);
}

for (const fault of ["quota", "blocked", "inaccessible"] as const) {
	test(`single-tab ${fault} storage is unused while BroadcastChannel works`, async ({ page, context }, testInfo) => {
		const { environment, errors } = await openBaseline(context, page, fault);
		await editAndBlur(page, "Synthetic saved edit despite storage failure.");
		await expect.poll(() => environment.attempts[0]?.outcome).toBe("committed");
		const probe = await readBaselineProbe(page);
		expect(context.pages()).toHaveLength(1);
		expect(probe.broadcasts).toBe(1);
		expect(probe.storage).toHaveLength(0);
		if (fault === "quota") expect(probe.quotaSeedCodeUnits).toBeGreaterThan(1_000_000);
		expect(errors.save).toBe(0);
		expect(errors.tabSync).toBe(0);
		await expect(page.locator("#canvas-tab-sync-status")).toBeHidden();
		expect(environment.getVersion()).toBe(2);
		await attachBaseline(testInfo, { scenario: fault, virtualClock: true, errors, attempts: environment.attempts, probe });
	});
}

test("continuous focused typing saves within two seconds without blur", async ({ page, context }, testInfo) => {
	const { environment } = await openBaseline(context, page);
	await page.locator(".note").dblclick();
	const editor = page.locator(".note-editor");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	for (let input = 0; input < 6; input += 1) {
		await editor.fill(`${BASELINE_NOTE_TEXT}${input}`);
		if (input < 5) await page.clock.runFor(400);
	}
	await expect(editor).toBeFocused();
	await expect.poll(() => environment.attempts[0]?.outcome).toBe("committed");
	const focused = await readBaselineProbe(page);
	expect(focused.inputs).toHaveLength(6);
	expect(focused.requests.find((request) => request.method === "PUT")?.start).toBe(focused.inputs[0] + 2_000);
	expect(focused.blurs).toHaveLength(0);
	await editor.blur();
	await page.clock.runFor(500);
	await expect.poll(() => environment.attempts[1]?.outcome).toBe("committed");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: `${BASELINE_NOTE_TEXT}5` });
	await attachBaseline(testInfo, {
		scenario: "focused-typing", virtualClock: true, focusedRequests: 1,
		focusedInputSpanMs: focused.inputs[5] - focused.inputs[0],
		attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("a stalled PUT times out and safely drains the newest queued edit", async ({ page, context }, testInfo) => {
	const { environment, errors } = await openBaseline(context, page);
	const gate = environment.blockNextSave();
	try {
		await editAndBlur(page, "Synthetic first pending edit.");
		await gate.requested;
		await editAndBlur(page, "Synthetic newer queued edit.");
		await expect.poll(async () => {
			await page.clock.runFor(1_000);
			return environment.attempts.map((attempt) => attempt.outcome);
		}, { timeout: 15_000, intervals: [50] }).toEqual(["pending", "committed", "committed"]);
		expect(environment.attempts[0].outcome).toBe("pending");
		expect(environment.attempts[0].saveId).toBe(environment.attempts[1].saveId);
		expect(environment.getVersion()).toBe(3);
		expect(errors.save).toBe(0);
	} finally {
		gate.release();
	}
	await expect.poll(() => environment.attempts[0].outcome).toBe("conflict");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic newer queued edit." });
	await attachBaseline(testInfo, {
		scenario: "recovered-delayed-put", virtualClock: true,
		errors, attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("a large snapshot stays saving beyond fifteen seconds and acknowledges without retry", async ({ page, context }, testInfo) => {
	const initialDocument = createBaselineDocument();
	initialDocument.rootBoard.items.push({
		id: "large-child-group", type: "group", title: "Large child", x: 1_000, y: 1_000,
		board: {
			id: "large-child-board", title: "Large child", connections: [],
			items: [{
				id: "large-child-note", type: "note", x: 0, y: 0, typingBold: false,
				htmlContent: "x".repeat(3 * 1024 * 1024),
			}],
		},
	});
	const { environment, errors } = await openBaseline(context, page, "none", initialDocument);
	const gate = environment.blockNextSave();
	try {
		await editAndBlur(page, "Large snapshot edit");
		await gate.requested;
		expect(environment.attempts[0].bytes).toBeGreaterThan(3 * 1024 * 1024);
		await page.clock.runFor(20_000);
		expect(environment.attempts).toHaveLength(1);
		expect(environment.attempts[0].outcome).toBe("pending");
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saving... | Do not close");
		gate.release();
		await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
		expect(environment.attempts.map((attempt) => attempt.outcome)).toEqual(["committed"]);
		expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Large snapshot edit" });
		expect(errors.save).toBe(0);
	} finally {
		gate.release();
	}
	await attachBaseline(testInfo, {
		scenario: "large-save-upload-budget", virtualClock: true,
		errors, attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("a transient failure retries without another edit", async ({ page, context }, testInfo) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.failNextSave();
	await editAndBlur(page, "Synthetic transient failure.");
	await expect.poll(async () => {
		await page.clock.runFor(1_000);
		return environment.attempts.map((attempt) => attempt.outcome);
	}).toEqual(["503", "committed"]);
	expect(errors.save).toBe(0);
	expect(environment.getVersion()).toBe(2);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic transient failure." });
	await attachBaseline(testInfo, {
		scenario: "recovered-transient-503", virtualClock: true,
		errors, attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("a lost response reconciles the committed attempt without a duplicate write", async ({ page, context }, testInfo) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.loseNextSaveResponse();
	await editAndBlur(page, "Synthetic committed edit with lost response.");
	await expect.poll(async () => {
		await page.clock.runFor(1_000);
		return environment.attempts.map((attempt) => attempt.outcome);
	}).toEqual(["response-lost", "replayed"]);
	expect(environment.attempts[0].saveId).toBe(environment.attempts[1].saveId);
	expect(errors.save).toBe(0);
	expect(environment.getVersion()).toBe(2);
	const probe = await readBaselineProbe(page);
	expect(probe.requests.some((request) => request.method === "PUT" && request.error === "TypeError")).toBe(true);
	await page.reload();
	await expect(page.locator(".note-editor")).toHaveText("Synthetic committed edit with lost response.");
	expect(environment.attempts).toHaveLength(2);
	await attachBaseline(testInfo, {
		scenario: "reconciled-lost-response", virtualClock: true,
		committedVersion: environment.getVersion(),
		errors, attempts: environment.attempts, probe,
	});
});

test("a lost acknowledgement followed by another writer remains an explicit unsaved conflict", async ({ page, context }) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.loseNextSaveResponse();
	await editAndBlur(page, "Synthetic unresolved local edit.");
	await expect.poll(() => environment.attempts[0]?.outcome).toBe("response-lost");
	const remote = createBaselineDocument();
	const note = remote.rootBoard.items[0];
	if (note.type !== "note") throw new Error("Missing synthetic note.");
	note.htmlContent = "Synthetic subsequent remote edit.";
	environment.remoteWrite(remote);
	await expect.poll(async () => {
		await page.clock.runFor(1_000);
		return errors.save;
	}).toBe(1);
	expect(environment.attempts.map((attempt) => attempt.outcome)).toEqual(["response-lost", "conflict"]);
	await expect(page.locator(".note-editor")).toHaveText("Synthetic unresolved local edit.");
	await page.clock.runFor(65_000);
	expect(environment.attempts).toHaveLength(2);
	expect(environment.getVersion()).toBe(3);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic subsequent remote edit." });
});

test("retry exhaustion preserves pending edits and online resumes without another edit", async ({ page, context }) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.setSavesUnavailable(true);
	await editAndBlur(page, "Synthetic pending reconnect edit.");
	await expect.poll(async () => {
		await advanceRecoveryClock(page);
		return errors.save;
	}, { timeout: 15_000, intervals: [50] }).toBe(1);
	expect(environment.attempts).toHaveLength(8);
	await page.clock.runFor(5_000);
	expect(environment.attempts).toHaveLength(8);
	environment.setSavesUnavailable(false);
	await page.evaluate(() => window.dispatchEvent(new Event("online")));
	await expect.poll(() => environment.attempts[8]?.outcome).toBe("committed");
	expect(new Set(environment.attempts.map((attempt) => attempt.saveId)).size).toBe(1);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic pending reconnect edit." });
});

test("same-account auth recovery does not discard queued edits", async ({ page, context }) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.setSavesUnavailable(true);
	await editAndBlur(page, "Synthetic retained edit during auth outage.");
	await expect.poll(async () => {
		await advanceRecoveryClock(page);
		return errors.save;
	}, { timeout: 15_000, intervals: [50] }).toBe(1);
	environment.setSessionUnavailable(true);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect.poll(async () => {
		await advanceRecoveryClock(page);
		return page.locator(".note").count();
	}, { timeout: 15_000, intervals: [50] }).toBe(0);
	environment.setSavesUnavailable(false);
	environment.setSessionUnavailable(false);
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect.poll(async () => {
		await advanceRecoveryClock(page);
		return environment.getVersion();
	}, { timeout: 15_000, intervals: [50] }).toBe(2);
	await expect(page.locator(".note-editor")).toHaveText("Synthetic retained edit during auth outage.");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic retained edit during auth outage." });
});

test("initial cloud-load recovery hydrates committed notes when there are no pending edits", async ({ page, context }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await installBaselineProbe(context);
	await page.addInitScript(() => { Math.random = () => 0.5; });
	await page.clock.install();
	let unavailable = true;
	await context.route("https://api.darketomaly.com/v1/notes/document?**", (route) =>
		unavailable ? route.fulfill({ status: 503, json: { error: "unavailable" } }) : route.fallback());
	await page.goto(NOTES_ORIGIN);
	await expect.poll(async () => {
		await advanceRecoveryClock(page);
		return page.locator("#canvas-no-access-title").textContent();
	}, { timeout: 15_000, intervals: [50] }).toBe("Could not load your cloud notes");
	await expect(page.locator(".note")).toHaveCount(0);
	unavailable = false;
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	await expect(page.locator(".note")).toHaveCount(1);
	await expect(page.locator(".note-editor")).toHaveText(BASELINE_NOTE_TEXT);
	expect(environment.attempts).toHaveLength(0);
});
