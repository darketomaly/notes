import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { BASELINE_NOTE_TEXT, createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { attachBaseline, installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { NOTES_ORIGIN } from "./fixtures/notes-environment";

// Characterize the current saver; later 2A prompts must update these expectations, not preserve the defects.
async function openBaseline(context: BrowserContext, page: Page, fault: "none" | "quota" | "blocked" = "none") {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await installBaselineProbe(context, fault);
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

for (const fault of ["quota", "blocked"] as const) {
	test(`baseline: single-tab ${fault} storage fails independently of cloud saving`, async ({ page, context }, testInfo) => {
		const { environment, errors } = await openBaseline(context, page, fault);
		await editAndBlur(page, "Synthetic saved edit despite storage failure.");
		await expect.poll(() => environment.attempts[0]?.outcome).toBe("committed");
		await expect.poll(() => errors.tabSync).toBe(1);
		const probe = await readBaselineProbe(page);
		expect(context.pages()).toHaveLength(1);
		expect(probe.broadcasts).toBe(1);
		expect(probe.storage).toHaveLength(1);
		expect(probe.storage[0].error).toBe(fault === "quota" ? "QuotaExceededError" : "SecurityError");
		if (fault === "quota") expect(probe.quotaSeedCodeUnits).toBeGreaterThan(1_000_000);
		expect(errors.save).toBe(0);
		expect(environment.getVersion()).toBe(2);
		await attachBaseline(testInfo, { scenario: fault, virtualClock: true, errors, attempts: environment.attempts, probe });
	});
}

test("baseline: continuous focused typing is not enqueued until blur", async ({ page, context }, testInfo) => {
	const { environment } = await openBaseline(context, page);
	await page.locator(".note").dblclick();
	const editor = page.locator(".note-editor");
	for (let input = 0; input < 6; input += 1) {
		await editor.fill(`${BASELINE_NOTE_TEXT}${input}`);
		await page.clock.fastForward(400);
	}
	await page.clock.fastForward(5_000);
	await expect(editor).toBeFocused();
	expect(environment.attempts).toHaveLength(0);
	const focused = await readBaselineProbe(page);
	expect(focused.inputs).toHaveLength(6);
	expect(focused.inputs[5] - focused.inputs[0]).toBeGreaterThanOrEqual(2_000);
	await editor.blur();
	await page.clock.fastForward(500);
	await expect.poll(() => environment.attempts[0]?.outcome).toBe("committed");
	await attachBaseline(testInfo, {
		scenario: "focused-typing", virtualClock: true, focusedRequests: 0,
		focusedInputSpanMs: focused.inputs[5] - focused.inputs[0],
		attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("baseline: stalled PUT blocks newer saves beyond one minute, then drains", async ({ page, context }, testInfo) => {
	const { environment, errors } = await openBaseline(context, page);
	const gate = environment.blockNextSave();
	try {
		await editAndBlur(page, "Synthetic first pending edit.");
		await gate.requested;
		await editAndBlur(page, "Synthetic newer queued edit.");
		await page.clock.fastForward(65_000);
		expect(environment.attempts).toHaveLength(1);
		expect(environment.attempts[0].outcome).toBe("pending");
		expect(environment.getVersion()).toBe(1);
		expect(errors.save).toBe(0);
	} finally {
		gate.release();
	}
	await expect.poll(() => environment.attempts.map((attempt) => attempt.outcome)).toEqual(["committed", "committed"]);
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic newer queued edit." });
	await attachBaseline(testInfo, {
		scenario: "delayed-put", virtualClock: true, blockedObservationMs: 65_000,
		errors, attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("baseline: transient failure stays queued without autonomous retry", async ({ page, context }, testInfo) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.failNextSave();
	await editAndBlur(page, "Synthetic transient failure.");
	await expect.poll(() => errors.save).toBe(1);
	await page.clock.fastForward(65_000);
	expect(environment.attempts.map((attempt) => attempt.outcome)).toEqual(["503"]);
	expect(environment.getVersion()).toBe(1);
	await editAndBlur(page, "Synthetic later edit wakes the save queue.");
	await expect.poll(() => environment.attempts[1]?.outcome).toBe("committed");
	expect(environment.getDocument().rootBoard.items[0]).toMatchObject({ htmlContent: "Synthetic later edit wakes the save queue." });
	await attachBaseline(testInfo, {
		scenario: "transient-503", virtualClock: true, noRetryObservationMs: 65_000,
		errors, attempts: environment.attempts, probe: await readBaselineProbe(page),
	});
});

test("baseline: lost response leaves an ambiguous save despite a server commit", async ({ page, context }, testInfo) => {
	const { environment, errors } = await openBaseline(context, page);
	environment.loseNextSaveResponse();
	await editAndBlur(page, "Synthetic committed edit with lost response.");
	await expect.poll(() => errors.save).toBe(1);
	await page.clock.fastForward(65_000);
	expect(environment.attempts.map((attempt) => attempt.outcome)).toEqual(["response-lost"]);
	expect(environment.getVersion()).toBe(2);
	const probe = await readBaselineProbe(page);
	expect(probe.requests.some((request) => request.method === "PUT" && request.error === "TypeError")).toBe(true);
	await page.reload();
	await expect(page.locator(".note-editor")).toHaveText("Synthetic committed edit with lost response.");
	expect(environment.attempts).toHaveLength(1);
	await attachBaseline(testInfo, {
		scenario: "commit-then-lost-response", virtualClock: true, noRetryObservationMs: 65_000,
		committedVersion: environment.getVersion(), recoveredByReload: true,
		errors, attempts: environment.attempts, probe,
	});
});
