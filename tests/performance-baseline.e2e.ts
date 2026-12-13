import { expect, test, type Frame, type Page } from "@playwright/test";
import { isDeepStrictEqual } from "node:util";
import { BASELINE_NOTE_TEXT, createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import {
	attachBaseline, distribution, installBaselineProbe, markBaselinePhase, readBaselineProbe,
} from "./fixtures/baseline-probe";
import { HOST_ORIGIN, NOTES_ORIGIN, OWN_HOME_ID } from "./fixtures/notes-environment";

test.use({ viewport: { width: 1440, height: 1000 } });

async function waitForAvatarPaint(page: Page | Frame, phase: string) {
	await expect.poll(async () => {
		const probe = await readBaselineProbe(page);
		if (!probe.elementTimingSupported) throw new Error("Chromium Element Timing is required for the image-paint baseline.");
		return probe.avatars.filter((avatar) => avatar.phase === phase && avatar.paint !== undefined).length;
	}).toBe(5);
}

for (const embedded of [false, true]) {
	test(`baseline: workspace navigation, avatars and saves (${embedded ? "iframe" : "standalone"})`, async ({ page, context }, testInfo) => {
		test.setTimeout(90_000);
		const document = createBaselineDocument("workspace");
		const latency = { documentMs: 40, grantsMs: 120, imageMs: 80 };
		const environment = await mockBaselineEnvironment(context, document, latency);
		await installBaselineProbe(context);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frames().find((frame) => frame.url().startsWith(NOTES_ORIGIN)) : page;
		if (!app) throw new Error("Missing notes application frame.");
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await waitForAvatarPaint(app, "startup");
		const navigation: Array<{
			kind: string; grantResponseMs: number | null; avatarDomMs: number; firstPaintMs: number; allPaintMs: number;
		}> = [];
		const contentBeforeNavigation = structuredClone(environment.getDocument().rootBoard);
		for (let visit = 0; visit < 20; visit += 1) {
			const phase = `visit-${visit}`;
			const start = await markBaselinePhase(app, phase);
			if (visit % 2 === 0) {
				await app.locator('[data-item-id="baseline-group-baseline-board-1"]').dblclick();
				await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Board 1");
			} else {
				await app.getByRole("button", { name: "Go to your Home", exact: true }).click();
				await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
			}
			await waitForAvatarPaint(app, phase);
			const probe = await readBaselineProbe(app);
			const request = probe.requests.find((request) => request.path.endsWith("/share/grants") && request.start >= start);
			if (visit === 0 && !request?.end) throw new Error("Missing cold collaborator response timing.");
			if (visit > 0) expect(request).toBeUndefined();
			const avatars = probe.avatars.filter((avatar) => avatar.phase === phase);
			const paints = avatars.map((avatar) => {
				if (avatar.paint === undefined) throw new Error("Missing actual avatar render timestamp.");
				return avatar.paint;
			});
			navigation.push({
				kind: visit === 0 ? "cold-board" : "revisited-board",
				grantResponseMs: request?.end === undefined ? null : request.end - start,
				avatarDomMs: Math.min(...avatars.map((avatar) => avatar.dom)) - start,
				firstPaintMs: Math.min(...paints) - start,
				allPaintMs: Math.max(...paints) - start,
			});
			await expect(app.locator(".share-collaborators-overflow")).toHaveCount(visit % 2 === 0 ? 1 : 0);
			if (visit % 2 === 0) await expect(app.locator(".share-collaborators-overflow")).toHaveText("+5");
		}
		expect(environment.attempts).toHaveLength(0);
		expect((await readBaselineProbe(app)).broadcasts).toBe(0);
		expect(environment.getDocument().metadata.updatedAt).toBe(document.metadata.updatedAt);
		expect(isDeepStrictEqual(environment.getDocument().rootBoard, contentBeforeNavigation)).toBe(true);
		const navigationWrites = environment.attempts.length;
		const navigationBytes = environment.attempts.reduce((sum, attempt) => sum + attempt.bytes, 0);
		const navigationGrantRequests = environment.grantRequests.length;
		const navigationImageRequests = environment.imageRequests.length;
		const note = app.locator('[data-item-id="baseline-note-0-0"]');
		const saveSamples: Array<{
			inputToRequestMs: number; inputToSavedMs: number;
			blurToRequestMs: number; blurToResponseMs: number; blurToSavedMs: number; bytes: number;
		}> = [];
		for (let edit = 0; edit < 10; edit += 1) {
			await note.dblclick();
			const htmlContent = `${BASELINE_NOTE_TEXT.slice(0, 1_990)} edit ${edit}`;
			await note.locator(".note-editor").fill(htmlContent);
			await note.locator(".note-editor").blur();
			await expect.poll(() => environment.getDocument().rootBoard.items.some((item) =>
				item.id === "baseline-note-0-0" && item.type === "note" && item.htmlContent === htmlContent,
			)).toBe(true);
			const attemptIndex = environment.attempts.length - 1;
			await expect.poll(async () => {
				const requests = (await readBaselineProbe(app)).requests.filter((request) => request.method === "PUT");
				return requests[attemptIndex]?.status;
			}).toBe(200);
			await expect(app.locator(".canvas-save-status-label")).toHaveText("Saved");
			const probe = await readBaselineProbe(app);
			const request = probe.requests.filter((request) => request.method === "PUT")[attemptIndex];
			const blur = probe.blurs[probe.blurs.length - 1];
			const input = probe.inputs[probe.inputs.length - 1];
			const saved = probe.saveFeedback.find(sample => sample.label === "Saved" && sample.at >= blur);
			if (request.end === undefined) throw new Error("Missing save response timing.");
			if (!saved || request.parsed === undefined) throw new Error("Missing acknowledged Saved timing.");
			expect(request.start).toBeGreaterThanOrEqual(blur);
			expect(saved.at).toBeGreaterThanOrEqual(request.parsed);
			saveSamples.push({
				inputToRequestMs: request.start - input, inputToSavedMs: saved.at - input,
				blurToRequestMs: request.start - blur, blurToResponseMs: request.end - blur,
				blurToSavedMs: saved.at - blur, bytes: request.bytes,
			});
		}
		const warm = navigation.filter((sample) => sample.kind === "revisited-board");
		const probe = await readBaselineProbe(app);
		expect(navigationGrantRequests).toBe(2);
		expect(environment.attempts).toHaveLength(10);
		expect(probe.broadcasts).toBe(10);
		expect(probe.storage).toHaveLength(0);
		await attachBaseline(testInfo, {
			scenario: embedded ? "workspace-iframe" : "workspace-standalone",
			browser: context.browser()?.version(), viewport: page.viewportSize(),
			fixture: { boards: 100, items: 1_000, noteCharacters: 2_000,
				effectiveCollaborators: { home: 5, child: 10 }, directGrantsPerVisitedBoard: 5,
				visibleAvatarLimit: 5, collaboratorView: "effective-v1" },
			documentBytes: Buffer.byteLength(JSON.stringify(document)),
			latency, httpCacheDisabledByRouting: true,
			warmDefinition: "Previously visited board in the same page; not an HTTP image-cache benchmark.",
			startup: {
				itemDomReadyMs: probe.itemRenders.find((render) => render.count === 10)?.at,
				avatarPaintMs: probe.avatars.filter((avatar) => avatar.phase === "startup").map((avatar) => avatar.paint),
			},
			navigation: {
				samples: navigation,
				cold: navigation[0],
				warmGrantResponseMs: null,
				warmCacheHits: warm.length,
				warmDomMs: distribution(warm.map((sample) => sample.avatarDomMs)),
				warmFirstPaintMs: distribution(warm.map((sample) => sample.firstPaintMs)),
				warmAllPaintMs: distribution(warm.map((sample) => sample.allPaintMs)),
				grantRequests: navigationGrantRequests, imageRequests: navigationImageRequests,
				contentPuts: navigationWrites, putBytes: navigationBytes, unchangedBoardContent: true,
			},
			saves: {
				samples: saveSamples,
				inputToRequestMs: distribution(saveSamples.map((sample) => sample.inputToRequestMs)),
				inputToSavedMs: distribution(saveSamples.map((sample) => sample.inputToSavedMs)),
				blurToRequestMs: distribution(saveSamples.map((sample) => sample.blurToRequestMs)),
				blurToResponseMs: distribution(saveSamples.map((sample) => sample.blurToResponseMs)),
				blurToSavedMs: distribution(saveSamples.map((sample) => sample.blurToSavedMs)),
				payloadBytes: distribution(saveSamples.map((sample) => sample.bytes)),
			},
			tabSync: { broadcasts: probe.broadcasts, storageWrites: probe.storage.length, storageFailures: probe.storage.filter((sample) => sample.error).length },
			longTasksMs: probe.longTasks,
		});
	});
}

for (const embedded of [false, true]) {
	test(`baseline: render 200 visible items with image references (${embedded ? "iframe" : "standalone"})`, async ({ page, context }, testInfo) => {
		const document = createBaselineDocument("large-board");
		const environment = await mockBaselineEnvironment(context, document, { documentMs: 40, grantsMs: 120, imageMs: 80 });
		await installBaselineProbe(context);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frames().find((frame) => frame.url().startsWith(NOTES_ORIGIN)) : page;
		if (!app) throw new Error("Missing notes application frame.");
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(200);
		const visible = await app.locator("#canvas-items-layer > .item").evaluateAll((items) => items.filter((item) => {
			const bounds = item.getBoundingClientRect();
			return bounds.width > 0 && bounds.height > 0 && bounds.left >= 0 && bounds.top >= 0 &&
				bounds.right <= innerWidth && bounds.bottom <= innerHeight;
		}).length);
		expect(visible).toBe(200);
		await expect.poll(async () => app.locator(".image-item img").evaluateAll((images) =>
			images.length === 20 && images.every((image) => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
		)).toBe(true);
		await waitForAvatarPaint(app, "startup");
		const probe = await readBaselineProbe(app);
		const itemDomReadyMs = probe.itemRenders.find((render) => render.count === 200)?.at;
		expect(itemDomReadyMs).toBeGreaterThan(0);
		expect(environment.attempts).toHaveLength(0);
		await attachBaseline(testInfo, {
			scenario: embedded ? "large-visible-board-iframe" : "large-visible-board-standalone", browser: context.browser()?.version(),
			fixture: { boards: 1, items: 200, notes: 180, noteCharacters: 2_000, imageReferences: 20, visible, zoom: 0.25 },
			documentBytes: Buffer.byteLength(JSON.stringify(document)),
			itemDomReadyMs,
			allImagesAndAvatarPaintObservedMs: await app.evaluate(() => performance.now()),
			longTasksMs: probe.longTasks, grantRequests: environment.grantRequests.length, contentPuts: environment.attempts.length,
		});
	});
}

test("baseline: one slow collaborator request cannot block a different board", async ({ page, context }, testInfo) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument("workspace"));
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(5);
	const gate = environment.blockNextGrants("baseline-board-1");
	try {
		await page.locator('[data-item-id="baseline-group-baseline-board-1"]').dblclick();
		await gate.requested;
		await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await page.locator('[data-item-id="baseline-group-baseline-board-2"]').dblclick();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Board 2");
		await expect.poll(() => environment.grantRequests).toEqual([OWN_HOME_ID, "baseline-board-1", "baseline-board-2"]);
		await expect(page.getByRole("button", { name: "baseline-root-0", exact: true })).toBeVisible();
		await expect(page.getByRole("button", { name: "baseline-child-0", exact: true })).toHaveCount(0);
		await page.clock.fastForward(5_000);
	} finally {
		gate.release();
	}
	await expect.poll(() => environment.grantRequests).toEqual([OWN_HOME_ID, "baseline-board-1", "baseline-board-2"]);
	await expect(page.locator(".share-collaborators-avatar")).toHaveCount(5);
	await attachBaseline(testInfo, {
		scenario: "cross-board-head-of-line", virtualClock: true, blockedObservationMs: 5_000,
		grantRequests: environment.grantRequests,
	});
});
