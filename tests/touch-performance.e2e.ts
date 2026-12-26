import { expect, test } from "./fixtures/native-scale";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { attachBaseline, distribution, installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { HOST_ORIGIN, NOTES_ORIGIN } from "./fixtures/notes-environment";

interface TouchPerformance {
	taps: { up: number; frameMs?: number; selectionMs?: number }[];
	cameraFrames: number[];
	cameraAppliedFrames: number[];
	cameraAt: number;
}

declare global {
	interface Window {
		notesTouchPerformance: TouchPerformance;
	}
}

for (const profile of [
	{ name: "phone", viewport: { width: 390, height: 844 }, deviceScaleFactor: 3 },
	{ name: "tablet", viewport: { width: 768, height: 1024 }, deviceScaleFactor: 2 },
]) {
	test.describe(profile.name, () => {
		test.use({ viewport: profile.viewport, deviceScaleFactor: profile.deviceScaleFactor, isMobile: true, hasTouch: true });
		for (const fixture of ["workspace", "large-board"] as const) {
			for (const embedded of [false, true]) {
				test(`touch budget: ${fixture} ${embedded ? "actual-host" : "standalone"}`, async ({ page, context }, testInfo) => {
					const hostOrigin = process.env.NOTES_TEST_HOST_ORIGIN;
					test.skip(embedded && !hostOrigin, "Set NOTES_TEST_HOST_ORIGIN to an owned built framework-site server.");
					const initialDocument = createBaselineDocument(fixture);
					const latency = { documentMs: 40, grantsMs: 120, imageMs: 80 };
					const environment = await mockBaselineEnvironment(context, initialDocument, latency);
					await installBaselineProbe(context);
					await context.addInitScript(origin => {
						if (location.origin !== origin) return;
						const probe: TouchPerformance = window.notesTouchPerformance = { taps: [], cameraFrames: [], cameraAppliedFrames: [], cameraAt: 0 };
						document.addEventListener("pointerup", event => {
							if (event.pointerType !== "touch") return;
							const tap: TouchPerformance["taps"][number] = { up: performance.now() };
							probe.taps.push(tap);
							requestAnimationFrame(() => { tap.frameMs = performance.now() - tap.up; });
						}, true);
						document.addEventListener("pointermove", event => {
							if (event.pointerType !== "touch") return;
							probe.cameraAt = performance.now();
						}, true);
						document.addEventListener("DOMContentLoaded", () => {
							const layer = document.getElementById("canvas-items-layer");
							if (!layer) throw new Error("Missing item layer.");
							new MutationObserver(records => {
								if (!records.some(record => record.target instanceof Element &&
									(record.target.classList.contains("is-selected") ||
										(record.target.classList.contains("item") && layer.closest(".canvas.is-selecting"))))) return;
								const tap = probe.taps.at(-1);
								if (tap && tap.selectionMs === undefined) tap.selectionMs = performance.now() - tap.up;
							}).observe(layer, { subtree: true, attributes: true, attributeFilter: ["class"] });
						}, { once: true });
					}, NOTES_ORIGIN);
					const errors: string[] = [];
					page.on("pageerror", error => errors.push(error.message));
					await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
					if (embedded) await expect(page.locator("[data-tool-embed]")).toHaveClass(/is-loaded/);
					const app = embedded ? page.frames().find(frame => frame.url().startsWith(NOTES_ORIGIN)) : page;
					if (!app) throw new Error("Missing Notes frame.");
					const count = fixture === "workspace" ? 10 : 200;
					await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(count);
					await expect(app.locator(".share-collaborators-avatar")).toHaveCount(5);
					if (fixture === "large-board") await expect.poll(() => app.locator(".image-item img").evaluateAll(images =>
						images.every(image => image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0),
					)).toBe(true);
					await page.waitForTimeout(250);
					const startup = await readBaselineProbe(app);
					const startupResources = await app.evaluate(() => performance.getEntriesByType("resource")
						.map(entry => ({ name: entry.name, start: entry.startTime, duration: entry.duration })));
					await app.evaluate(() => {
						const layer = document.getElementById("canvas-items-layer");
						if (!layer) throw new Error("Missing camera performance layer.");
						let transform = layer.style.transform;
						let pendingAt: number | null = null;
						new MutationObserver(() => {
							if (layer.style.transform === transform) return;
							transform = layer.style.transform;
							if (pendingAt === null) return;
							window.notesTouchPerformance.cameraAppliedFrames.push(performance.now() - pendingAt);
							pendingAt = null;
						}).observe(layer, { attributes: true, attributeFilter: ["style"] });
						document.addEventListener("pointermove", event => {
							if (event.pointerType !== "touch") return;
							const probe = window.notesTouchPerformance;
							const at = probe.cameraAt;
							if (pendingAt === null) pendingAt = at;
							requestAnimationFrame(() => { probe.cameraFrames.push(performance.now() - at); });
						}, true);
					});
					const note = app.locator(fixture === "workspace" ? '[data-item-id="baseline-note-0-0"]' : '[data-item-id="baseline-note-0-1"]');
					const canvas = await app.locator("#canvas").boundingBox();
					if (!canvas) throw new Error("Missing canvas bounds.");
					for (let sample = 0; sample < 10; sample++) {
						const box = await note.boundingBox();
						if (!box) throw new Error("Missing note bounds.");
						await page.touchscreen.tap(box.x + 8, box.y + box.height - 8);
						await expect(note).toHaveClass(/is-selected/);
						await page.touchscreen.tap(canvas.x + 3, canvas.y + canvas.height - 100);
						await expect(note).not.toHaveClass(/is-selected/);
					}
					await expect.poll(() => app.evaluate(() => window.notesTouchPerformance.taps.filter(tap => tap.frameMs !== undefined).length)).toBe(20);
					const taps = await app.evaluate(() => window.notesTouchPerformance.taps);
					await app.locator('[data-canvas-action="select"]').tap();
					const startSelection = await app.evaluate(() => window.notesTouchPerformance.taps.length);
					for (let sample = 0; sample < 10; sample++) {
						const box = await note.boundingBox();
						if (!box) throw new Error("Missing selection-mode note bounds.");
						await page.touchscreen.tap(box.x + 8, box.y + box.height - 8);
						if (sample % 2 === 0) await expect(note).toHaveClass(/is-selected/);
						else await expect(note).not.toHaveClass(/is-selected/);
					}
					await expect.poll(() => app.evaluate(start => window.notesTouchPerformance.taps.slice(start).filter(tap => tap.frameMs !== undefined).length, startSelection)).toBe(10);
					const modeTaps = await app.evaluate(start => window.notesTouchPerformance.taps.slice(start), startSelection);
					const selectMode = distribution(modeTaps.flatMap(tap => tap.selectionMs === undefined ? [] : [tap.selectionMs]));
					const selectModeFrames = distribution(modeTaps.flatMap(tap => tap.frameMs === undefined ? [] : [tap.frameMs]));
					expect(selectMode.count).toBe(10);
					await app.locator('[data-canvas-action="select"]').tap();
					const layer = app.locator("#canvas-items-layer");
					const initial = await layer.evaluate(element => {
						const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
						return { x: matrix.e, y: matrix.f, zoom: matrix.a };
					});
					const cdp = await context.newCDPSession(page);
					const point = { x: canvas.x + 3, y: canvas.y + canvas.height - 200 };
					await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...point, id: 1 }, { ...point, y: point.y + 80, id: 2 }] });
					for (let step = 1; step <= 10; step++) {
						await cdp.send("Input.dispatchTouchEvent", {
							type: "touchMove", touchPoints: [
								{ x: point.x + step, y: point.y - step, id: 1 },
								{ x: point.x + step, y: point.y + 80 + 3 * step, id: 2 },
							],
						});
					}
					await expect.poll(() => layer.evaluate(element => new DOMMatrixReadOnly(getComputedStyle(element).transform).a)).toBeCloseTo(initial.zoom * 1.5);
					await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
					await cdp.detach();
					await page.waitForTimeout(100);
					const cameraFrames = await app.evaluate(() => window.notesTouchPerformance.cameraFrames);
					const appliedFrames = await app.evaluate(() => window.notesTouchPerformance.cameraAppliedFrames);
					const selection = distribution(taps.flatMap(tap => tap.selectionMs === undefined ? [] : [tap.selectionMs]));
					const tapFrames = distribution(taps.flatMap(tap => tap.frameMs === undefined ? [] : [tap.frameMs]));
					const frames = distribution(cameraFrames);
					const applied = distribution(appliedFrames);
					expect(selection.count).toBe(10);
					expect(frames.count).toBeGreaterThanOrEqual(10);
					const final = await readBaselineProbe(app);
					expect(environment.attempts).toHaveLength(0);
					expect(final.broadcasts).toBe(0);
					expect(final.storage).toHaveLength(0);
					expect(final.itemRenders).toEqual(startup.itemRenders);
					expect(environment.getDocument()).toEqual(initialDocument);
					expect(errors).toEqual([]);
					await attachBaseline(testInfo, {
						scenario: `touch-${profile.name}-${fixture}-${embedded ? "actual-host" : "standalone"}`,
						profile, fixture, embedded, browser: context.browser()?.version(),
						repeat: testInfo.repeatEachIndex,
						frameViewport: await app.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio })),
						documentBytes: Buffer.byteLength(JSON.stringify(initialDocument)), latency, httpCacheDisabledByRouting: true,
						itemDomReadyMs: startup.itemRenders.find(render => render.count === count)?.at,
						startupRequests: startup.requests, startupResources,
						longTasksMs: startup.longTasks, selectionMs: selection, tapFrameMs: tapFrames, cameraFrameMs: frames,
						cameraAppliedFrameMs: applied,
						selectModeMs: selectMode, selectModeFrameMs: selectModeFrames,
						contentPuts: environment.attempts.length, broadcasts: final.broadcasts, tabSyncStorageWrites: final.storage.length,
					});
					expect(selection.p95).toBeLessThanOrEqual(50);
					expect(frames.p95).toBeLessThanOrEqual(50);
					expect(applied.p95).toBeLessThanOrEqual(50);
					expect(selectMode.p95).toBeLessThanOrEqual(50);
					expect(selectModeFrames.p95).toBeLessThanOrEqual(50);
				});
			}
		}
	});
}
