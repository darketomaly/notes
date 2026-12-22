import { expect, test, type Locator } from "@playwright/test";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { createOwnDocument, NOTES_ORIGIN, OWN_HOME_ID } from "./fixtures/notes-environment";

async function readEndpoints(line: Locator) {
	return line.evaluate(element => {
		if (!(element instanceof SVGLineElement)) throw new Error("Missing connection line.");
		return [
			element.x1.baseVal.value, element.y1.baseVal.value,
			element.x2.baseVal.value, element.y2.baseVal.value,
		];
	});
}

test.use({ viewport: { width: 2000, height: 1400 } });

for (const zoom of [0.5, 1, 2]) {
	test(`rectangular anchors and centered incoming endpoints stay aligned through history at ${zoom * 100}%`, async ({ page, context }) => {
		const initial = createOwnDocument();
		initial.boardPathIds = [OWN_HOME_ID];
		initial.camera = { x: 40, y: 30, zoom };
		initial.rootBoard.items = [
			{ id: "origin", type: "note", x: 544, y: 190, width: 383, height: 60, htmlContent: "Origin", typingBold: false },
			{ id: "left-source", type: "note", x: 232, y: 197, width: 240, height: 46, htmlContent: "Other origin", typingBold: false },
			{ id: "target", type: "note", x: 271, y: 291, width: 378, height: 270, htmlContent: "Target", typingBold: false },
		];
		initial.rootBoard.connections = [{ id: "origin-edge", fromItemId: "origin", toItemId: "target" }];
		const environment = await mockBaselineEnvironment(context, initial);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#zoom-indicator")).toHaveText(`${zoom * 100}%`);
		const origin = page.locator('.connection-line[data-connection-id="origin-edge"]');
		await expect.poll(() => readEndpoints(origin)).toEqual([735.5, 250, 460, 291]);
		expect(environment.attempts).toHaveLength(0);

		await page.locator('[data-item-id="left-source"]').click({ button: "right" });
		await page.locator("#connect-note-action").click();
		const target = page.locator('[data-item-id="target"]');
		const targetBounds = await target.boundingBox();
		if (!targetBounds) throw new Error("Missing target bounds.");
		const targetPoint = { x: targetBounds.x + targetBounds.width / 2, y: targetBounds.y + targetBounds.height / 2 };
		await page.mouse.move(targetPoint.x, targetPoint.y);
		const preview = page.locator("#connection-preview");
		await expect(preview).toBeVisible();
		expect((await readEndpoints(preview)).slice(0, 2)).toEqual([352, 243]);
		await page.mouse.click(targetPoint.x, targetPoint.y);
		await expect(page.locator(".connection-line")).toHaveCount(2);
		const other = page.locator('.connection-line:not([data-connection-id="origin-edge"])');
		const otherId = await other.getAttribute("data-connection-id");
		if (!otherId) throw new Error("Missing new connection identity.");

		const expectSpaced = async () => {
			await expect.poll(() => readEndpoints(origin)).toEqual([735.5, 250, 468, 291]);
			await expect.poll(() => readEndpoints(other)).toEqual([352, 243, 452, 291]);
			for (const id of ["origin-edge", otherId]) {
				expect(await readEndpoints(page.locator(`.connection-hit-area[data-connection-id="${id}"]`)))
					.toEqual(await readEndpoints(page.locator(`.connection-line[data-connection-id="${id}"]`)));
			}
		};
		const expectSaves = async (count: number) => {
			await expect.poll(() => environment.attempts.filter(attempt => attempt.outcome === "committed").length).toBe(count);
			expect(environment.attempts).toHaveLength(count);
		};
		await expectSpaced();
		await expectSaves(1);
		expect(environment.getDocument().rootBoard.connections).toEqual([
			initial.rootBoard.connections[0],
			{ id: otherId, fromItemId: "left-source", toItemId: "target" },
		]);
		await other.evaluate(element => {
			const id = element.getAttribute("data-connection-id");
			Reflect.set(window, "retainedConnectionLines", Array.from(document.querySelectorAll("line"))
				.filter(line => line.dataset.connectionId === id));
		});

		const midpoint = await origin.evaluate(element => {
			if (!(element instanceof SVGLineElement)) throw new Error("Missing origin line.");
			const matrix = element.getScreenCTM();
			if (!matrix) throw new Error("Missing connection transform.");
			const point = new DOMPoint(
				(element.x1.baseVal.value + element.x2.baseVal.value) / 2,
				(element.y1.baseVal.value + element.y2.baseVal.value) / 2,
			).matrixTransform(matrix);
			return { x: point.x, y: point.y };
		});
		await page.mouse.click(midpoint.x, midpoint.y, { button: "right" });
		await page.locator("#delete-connection-action").click();
		await expect(origin).toHaveCount(0);
		await expect.poll(() => readEndpoints(other)).toEqual([352, 243, 460, 291]);
		await expectSaves(2);

		await page.locator("#canvas-home-action").press("Control+z");
		await expectSpaced();
		await expectSaves(3);
		expect(await page.evaluate(() => {
			const retained: unknown = Reflect.get(window, "retainedConnectionLines");
			return Array.isArray(retained) && retained.length === 2 &&
				retained.every(element => element instanceof SVGLineElement && element.isConnected);
		})).toBe(true);

		await page.reload();
		await expect(page.locator(".connection-line")).toHaveCount(2);
		await expectSpaced();
		expect(environment.attempts).toHaveLength(3);
	});
}
