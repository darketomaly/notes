import { expect, test } from "@playwright/test";
import {
	HOST_ORIGIN,
	NOTES_ORIGIN,
	OWN_HOME_ID,
	SHARED_BOARD_ID,
	SHARED_QUERY,
	SYNC_NAMESPACE,
	createOwnDocument,
	mockNotesEnvironment,
} from "./fixtures/notes-environment";

for (const embedded of [false, true]) {
	for (const hasOwnDocument of [false, true]) {
		const mode = embedded ? "embedded" : "standalone";
		test(`${mode} stays on ${hasOwnDocument ? "existing" : "empty"} Home after leaving a denied board`, async ({ page, context }) => {
			const environment = await mockNotesEnvironment(context, {
				ownDocument: hasOwnDocument ? createOwnDocument() : null,
			});
			const errors: string[] = [];
			const documents: string[] = [];
			page.on("pageerror", (error) => errors.push(error.message));
			page.on("request", (request) => {
				if (request.resourceType() === "document" && request.url().startsWith(NOTES_ORIGIN)) {
					documents.push(request.url());
				}
			});
			const sharedUrl = embedded
				? `${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`
				: `${NOTES_ORIGIN}/?${SHARED_QUERY}`;
			await page.goto(sharedUrl);

			const canvas = embedded ? page.frameLocator("iframe") : page;
			await expect(canvas.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
			await expect(page).toHaveURL(sharedUrl);
			await expect(canvas.locator("#canvas-no-access-state")).toBeVisible();
			const initialDocuments = documents.length;
			const timeOrigin = await canvas.locator("#canvas").evaluate(() => performance.timeOrigin);
			await canvas.getByRole("button", { name: "Go to Home" }).click();

			await expect(page).not.toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
			await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
			await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
			await expect(page).toHaveTitle("Notes | Home");
			expect(new URL(page.url()).searchParams.get("title")).toBe("Notes | Home");
			if (hasOwnDocument) {
				await expect(canvas.locator("#canvas-items-layer")).toContainText("My private note");
				await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
			}
			// Cross the real periodic auth refresh that used to restore the denied board.
			await page.waitForTimeout(6_000);
			await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
			await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
			expect(environment.getSharedResolveCount()).toBe(1);
			expect(initialDocuments).toBeGreaterThanOrEqual(1);
			expect(documents).toHaveLength(initialDocuments);
			expect(await canvas.locator("#canvas").evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
			expect(errors).toEqual([]);
		});
	}
}

test("Go to Home does not wait for an in-flight auth refresh", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context, {
		ownDocument: createOwnDocument(),
	});
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');

	const gate = environment.blockNextSession();
	await page.evaluate(() => window.dispatchEvent(new Event("focus")));
	await gate.requested;
	try {
		await page.getByRole("button", { name: "Go to Home" }).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home", { timeout: 1_500 });
		await expect(page.locator("#canvas-no-access-state")).toBeHidden();
	} finally {
		gate.release();
	}

	await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
	await expect(page.locator("#canvas-items-layer")).toContainText("My private note");
});

test("leaving a denied board does not blacklist later explicit navigation to it", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context);
	await page.goto(`${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`);
	const canvas = page.frameLocator("iframe");
	await expect(canvas.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
	await canvas.getByRole("button", { name: "Go to Home" }).click();
	await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");

	await page.evaluate(({ namespace, boardId, origin }) => {
		const url = new URL(location.href);
		url.searchParams.set("board", boardId);
		url.searchParams.set("title", "Company");
		history.replaceState(null, "", url);
		document.querySelector("iframe")?.contentWindow?.postMessage({
			namespace, kind: "set-board", boardId,
		}, origin);
	}, { namespace: SYNC_NAMESPACE, boardId: SHARED_BOARD_ID, origin: NOTES_ORIGIN });
	await expect(canvas.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
	await expect(canvas.locator("#canvas-no-access-state")).toBeVisible();
	await expect(page).toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
	expect(environment.getSharedResolveCount()).toBe(2);
});
