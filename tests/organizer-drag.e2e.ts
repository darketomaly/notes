import { expect, test } from "@playwright/test";
import { ORGANIZER_HEADER_HEIGHT } from "../src/scripts/canvas/model";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createOwnDocument, NOTES_ORIGIN, OWN_HOME_ID } from "./fixtures/notes-environment";
import { contact, touchSession } from "./fixtures/touch-input";

for (const input of ["mouse", "touch"] as const) {
	test.describe(`organizer ${input} dragging`, () => {
		test.use({ viewport: { width: 1024, height: 900 }, hasTouch: input === "touch", isMobile: input === "touch" });

		for (const zoom of [0.5, 1, 2]) {
			test(`organizer row edges with ${input} at ${zoom * 100}% zoom`, async ({ page, context }) => {
				const document = createOwnDocument();
				document.boardPathIds = [OWN_HOME_ID];
				const camera = { x: 40, y: 50, zoom };
				document.camera = camera;
				document.rootBoard.items = [{
					id: "organizer", type: "organizer", title: "Tasks",
					x: 80, y: 80, width: 220, height: 266,
				}, ...["first", "middle", "last"].map((id, index) => ({
					id, type: "note" as const, x: 90, y: 128 + index * 74,
					width: 200, height: 60, htmlContent: id, typingBold: false,
					parentOrganizerId: "organizer",
				}))];
				await page.clock.install();
				const environment = await mockBaselineEnvironment(context, document);
				await page.goto(NOTES_ORIGIN);
				await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
				await expect(page.locator("#share-invite-button")).toBeVisible();
				await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
				const session = input === "touch" ? await touchSession(context, page) : null;
				const source = page.locator('[data-item-id="middle"]');
				const organizer = page.locator('[data-item-id="organizer"]');
				const guide = page.locator(".organizer-insert-guide");
				let saveCount = 0;

				const expectSavedOrder = async (order: string[]) => {
					await page.clock.runFor(450);
					await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
					expect(environment.attempts).toHaveLength(++saveCount);
					const items = environment.getDocument().rootBoard.items.filter(item =>
						item.type === "note" && item.parentOrganizerId === "organizer");
					expect(items.map(item => item.id)).toEqual(order);
					for (let index = 1; index < items.length; index += 1) {
						expect(items[index].y).toBeGreaterThan(items[index - 1].y);
					}
					for (const item of items) {
						const box = await page.locator(`[data-item-id="${item.id}"]`).boundingBox();
						if (!box) throw new Error("Missing contained note.");
						expect(box.x).toBeCloseTo(item.x * zoom + camera.x, 2);
						expect(box.y).toBeCloseTo(item.y * zoom + camera.y, 2);
					}
					expect(await page.locator("#canvas-items-layer").evaluate(element => {
						const matrix = new DOMMatrixReadOnly(getComputedStyle(element).transform);
						return { x: matrix.e, y: matrix.f, zoom: matrix.a };
					})).toEqual(camera);
				};

				const dragTo = async (target: { x: number; y: number }, preview: boolean) => {
					const box = await source.boundingBox();
					if (!box) throw new Error("Missing dragged note.");
					const start = { x: box.x + 20 * zoom, y: box.y + 15 * zoom, id: 1 };
					if (session) {
						await contact(session, "touchStart", [start]);
						await contact(session, "touchMove", [{ ...start, x: start.x + 15 }]);
						await contact(session, "touchMove", [{ ...start, ...target }]);
					} else {
						await page.mouse.move(start.x, start.y);
						await page.mouse.down();
						await page.mouse.move(start.x + 15, start.y);
						await page.mouse.move(target.x, target.y, { steps: 5 });
					}
					await page.clock.runFor(16);
					if (preview) {
						await expect(guide).toBeVisible();
						await expect(organizer).toHaveClass(/is-drop-target/);
					} else {
						await expect(guide).toBeHidden();
						await expect(organizer).not.toHaveClass(/is-drop-target/);
					}
					expect(environment.attempts).toHaveLength(saveCount);
					if (session) await contact(session, "touchEnd");
					else await page.mouse.up();
					await expect(guide).toBeHidden();
				};

				try {
					for (const row of ["first", "last", "between"] as const) {
						const box = await organizer.boundingBox();
						const first = await page.locator('[data-item-id="first"]').boundingBox();
						const last = await page.locator('[data-item-id="last"]').boundingBox();
						if (!box || !first || !last) throw new Error("Missing organizer layout.");
						const y = row === "first" ? box.y + (ORGANIZER_HEADER_HEIGHT + 5) * zoom
							: row === "last" ? box.y + box.height - 5 * zoom
								: (first.y + first.height + last.y) / 2;
						await dragTo({ x: box.x + box.width / 2, y }, true);
						const order = row === "first" ? ["middle", "first", "last"]
							: row === "last" ? ["first", "last", "middle"] : ["first", "middle", "last"];
						await expectSavedOrder(order);
						if (row !== "between") {
							await page.locator("#canvas-home-action").press("Control+z");
							await expectSavedOrder(row === "first" ? ["first", "middle", "last"] : ["middle", "first", "last"]);
							await page.locator("#canvas-home-action").press("Control+Shift+z");
							await expectSavedOrder(order);
						}
					}
					const box = await organizer.boundingBox();
					if (!box) throw new Error("Missing organizer.");
					await dragTo({ x: box.x + box.width + 60 * zoom, y: box.y + box.height / 2 }, false);
					await expectSavedOrder(["first", "last"]);
					const released = environment.getDocument().rootBoard.items.find(item => item.id === "middle");
					if (!released || released.type !== "note") throw new Error("Missing released note.");
					expect(released.parentOrganizerId).toBeUndefined();
					await page.reload();
					await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
					const restored = await source.boundingBox();
					if (!restored) throw new Error("Missing released note.");
					expect(restored.x).toBeCloseTo(released.x * zoom + camera.x, 2);
					expect(restored.y).toBeCloseTo(released.y * zoom + camera.y, 2);
					expect(environment.attempts).toHaveLength(saveCount);
				} finally {
					await session?.detach();
				}
			});
		}
	});
}
