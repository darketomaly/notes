import { expect, test, type Locator, type Page } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createOwnDocument, NOTES_ORIGIN, OWN_HOME_ID } from "./fixtures/notes-environment";

async function readBounds(item: Locator) {
	const bounds = await item.boundingBox();
	if (!bounds) throw new Error("Missing resizable item bounds.");
	return bounds;
}

async function expectBounds(item: Locator, bounds: { x: number; y: number; width: number; height: number }) {
	await expect.poll(() => readBounds(item)).toEqual({
		x: expect.closeTo(bounds.x, 2),
		y: expect.closeTo(bounds.y, 2),
		width: expect.closeTo(bounds.width, 2),
		height: expect.closeTo(bounds.height, 2),
	});
}

async function beginResize(page: Page, item: Locator) {
	await item.hover();
	const handle = await readBounds(item.locator(".item-resize-handle"));
	const pointer = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
	await page.mouse.move(pointer.x, pointer.y);
	await page.mouse.down();
	return pointer;
}

for (const type of ["note", "image"] as const) {
	for (const { zoom, titled } of [0.5, 1, 2].flatMap(zoom =>
		(zoom === 1 ? [false] : [false, true]).map(titled => ({ zoom, titled })))) {
		test(`${titled ? "titled " : ""}${type} resizing tracks the pointer, constraints and saved history at ${zoom * 100}% zoom`, async ({ page, context }) => {
			const initialDocument = createOwnDocument();
			initialDocument.boardPathIds = [OWN_HOME_ID];
			initialDocument.camera = { x: 70, y: 90, zoom };
			const geometry = { id: "resize-item", x: 100, y: 80, width: 240, height: 140, ...(titled ? { title: "Resize title" } : {}) };
			initialDocument.rootBoard.items = [type === "note" ? {
				...geometry, type, htmlContent: "Resize me.", typingBold: false,
			} : {
				...geometry, type,
				src: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="240" height="140"><rect width="240" height="140" fill="teal"/></svg>')}`,
			}];
			const environment = await mockBaselineEnvironment(context, initialDocument);
			const errors: Error[] = [];
			page.on("pageerror", (error) => errors.push(error));
			await page.goto(NOTES_ORIGIN);
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			await expect(page.locator("#zoom-indicator")).toHaveText(`${zoom * 100}%`);
			const item = page.locator('[data-item-id="resize-item"]');
			const originalBounds = await readBounds(item);
			const pointer = await beginResize(page, item);

			await page.mouse.move(pointer.x + 8, pointer.y + 6);
			await expectBounds(item, {
				...originalBounds, width: originalBounds.width + 8, height: originalBounds.height + 6,
			});
			await page.mouse.move(pointer.x + 40, pointer.y + 30, { steps: 4 });
			await page.mouse.up();
			const resizedBounds = {
				...originalBounds, width: originalBounds.width + 40, height: originalBounds.height + 30,
			};
			await expectBounds(item, resizedBounds);

			const expectSavedSize = async (count: number, width: number, height: number) => {
				await expect.poll(() => environment.attempts.filter((attempt) => attempt.outcome === "committed").length).toBe(count);
				const savedItem = environment.getDocument().rootBoard.items[0];
				if (savedItem.type !== "note" && savedItem.type !== "image") {
					throw new Error("Expected the resized note or image in the saved document.");
				}
				expect(savedItem.width).toBeCloseTo(width, 2);
				expect(savedItem.type === "note" ? savedItem.height ?? savedItem.minHeight : savedItem.height).toBeCloseTo(height, 2);
				expect({ x: savedItem.x, y: savedItem.y }).toEqual({ x: geometry.x, y: geometry.y });
				if (titled) expect(savedItem.title).toBe("Resize title");
				expect(environment.attempts).toHaveLength(count);
			};
			await expectSavedSize(1, geometry.width + 40 / zoom, geometry.height + 30 / zoom);

			await page.locator("#canvas-home-action").press("Control+z");
			await expectBounds(item, originalBounds);
			await expectSavedSize(2, geometry.width, geometry.height);
			await page.locator("#canvas-home-action").press("Control+Shift+z");
			await expectBounds(item, resizedBounds);
			await expectSavedSize(3, geometry.width + 40 / zoom, geometry.height + 30 / zoom);

			const shrinkPointer = await beginResize(page, item);
			await page.mouse.move(
				shrinkPointer.x + 60 * zoom - resizedBounds.width,
				shrinkPointer.y + 20 * zoom - resizedBounds.height,
				{ steps: 5 },
			);
			await page.mouse.up();
			const minWidth = type === "note" ? 170 : 100;
			const minHeight = type === "note" ? 46 : 80;
			const minimumBounds = { ...originalBounds, width: minWidth * zoom, height: (minHeight + (titled ? 38 : 0)) * zoom };
			await expectBounds(item, minimumBounds);
			await expectSavedSize(4, minWidth, minHeight);

			await page.reload();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
			await expectBounds(item, minimumBounds);
			expect(environment.attempts).toHaveLength(4);
			expect(errors).toEqual([]);
		});
	}
}
