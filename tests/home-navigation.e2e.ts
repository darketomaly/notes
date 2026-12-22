import { expect, test } from "@playwright/test";
import { CLOUD_REQUEST_DEADLINE_MS } from "../src/scripts/canvas/cloud-requests";
import {
	HOST_ORIGIN,
	NOTES_ORIGIN,
	OWN_HOME_ID,
	SHARED_BOARD_ID,
	SHARED_QUERY,
	createOwnDocument,
	mockNotesEnvironment,
} from "./fixtures/notes-environment";

for (const embedded of [false, true]) {
	test(`toolbar Home is usable over the no-access overlay (${embedded ? "embedded" : "standalone"})`, async ({ page, context }) => {
		await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
		await page.goto(embedded
			? `${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`
			: `${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		const canvas = embedded ? page.frameLocator("iframe") : page;
		await expect(canvas.locator("#canvas-no-access-title")).toHaveText('No access to "Company"');
		const home = canvas.getByRole("button", { name: "Go to your Home", exact: true });
		await expect(home).toBeVisible();
		await home.click();
		await expect(canvas.locator("#canvas-no-access-state")).toBeHidden();
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
		await expect(canvas.locator("#canvas-items-layer")).toContainText("My private note");
		await expect(home).toBeVisible();
	});

	for (const sharedRole of ["viewer", "editor"] as const) {
		test(`toolbar Home leaves a readable shared ${sharedRole} scope (${embedded ? "embedded" : "standalone"})`, async ({ page, context }) => {
			const environment = await mockNotesEnvironment(context, {
				authenticated: true,
				ownDocument: createOwnDocument(),
				sharedRole,
			});
			let navigations = 0;
			page.on("request", (request) => {
				if (request.resourceType() === "document" && request.url().startsWith(NOTES_ORIGIN)) {
					navigations += 1;
				}
			});
			await page.goto(embedded
				? `${HOST_ORIGIN}/tools/note?${SHARED_QUERY}`
				: `${NOTES_ORIGIN}/?${SHARED_QUERY}`);
			const canvas = embedded ? page.frameLocator("iframe") : page;
			await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Company");
			await expect(canvas.locator("#share-invite-button")).toHaveAttribute("aria-label", "Share board");
			await expect(canvas.locator("#share-invite-input")).toBeDisabled();
			const initialNavigations = navigations;
			const timeOrigin = await canvas.locator("#canvas").evaluate(() => performance.timeOrigin);
			const home = canvas.getByRole("button", { name: "Go to your Home", exact: true });
			await expect(home).toBeVisible();
			const buttonBounds = await home.boundingBox();
			const breadcrumbBounds = await canvas.locator("#board-breadcrumbs").boundingBox();
			if (!buttonBounds || !breadcrumbBounds) {
				throw new Error("Home and breadcrumbs must both be visible.");
			}
			expect(buttonBounds.x + buttonBounds.width).toBeLessThan(breadcrumbBounds.x);
			const sessionGate = environment.blockNextSession();
			await home.focus();
			try {
				await home.press("Enter");
				await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home", { timeout: 1_500 });
				await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
				await expect(canvas.locator("#canvas-items-layer")).toContainText("My private note");
			} finally {
				sessionGate.release();
			}

			await expect(canvas.locator("#canvas-items-layer")).not.toContainText("Shared company note");
			expect(initialNavigations).toBeGreaterThanOrEqual(1);
			expect(navigations).toBe(initialNavigations);
			expect(await canvas.locator("#canvas").evaluate(() => performance.timeOrigin)).toBe(timeOrigin);
			await expect(canvas.locator("#share-invite-button")).toBeVisible();
			const note = canvas.locator(".note");
			const noteBounds = await note.boundingBox();
			if (!noteBounds) {
				throw new Error("The user's own note must be visible after Home navigation.");
			}
			await note.click({ trial: true, position: { x: 20, y: 20 } });
			await page.mouse.move(noteBounds.x + 20, noteBounds.y + 20);
			await page.mouse.down();
			await page.mouse.move(noteBounds.x + 120, noteBounds.y + 100, { steps: 5 });
			await page.mouse.up();
			await expect.poll(async () => (await note.boundingBox())?.x).toBeGreaterThan(noteBounds.x + 60);
		});
	}
}

for (const saveState of ["pending", "in-flight"] as const) {
	test(`Home saves ${saveState} shared edits to their original owner before switching`, async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, {
			authenticated: true,
			ownDocument: createOwnDocument(),
			sharedRole: "editor",
		});
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
		const gate = environment.blockNextSave();
		await page.locator(".note").dblclick();
		await page.locator(".note-editor").fill("Unsaved shared text");
		if (saveState === "in-flight") {
			await page.locator(".note-editor").blur();
			await gate.requested;
		}
		try {
			await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
			await gate.requested;
			await expect(page).toHaveURL(new RegExp(`board=${SHARED_BOARD_ID}`));
			await expect(page.locator("#canvas-home-action")).toBeDisabled();
		} finally {
			gate.release();
		}

		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(page).toHaveURL(new RegExp(`board=${OWN_HOME_ID}`));
		expect(environment.getCloudWrites()).toHaveLength(1);
		expect(environment.getCloudWrites()[0].ownerUserId).toBe(42);
		expect(JSON.stringify(environment.getCloudWrites()[0].document)).toContain("Unsaved shared text");
		await page.locator("#canvas-home-action").press("Control+z");
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(page.locator("#canvas-items-layer")).toContainText("My private note");
	});
}

test("shared content cannot be edited or saved under the own scope while Home is loading", async ({ page, context }) => {
	await page.clock.install();
	await page.addInitScript(() => { Math.random = () => 0.5; });
	const environment = await mockNotesEnvironment(context, {
		authenticated: true,
		ownDocument: createOwnDocument(),
		sharedRole: "editor",
	});
	let ownLoads = 0;
	page.on("request", request => {
		const url = new URL(request.url());
		if (request.method() === "GET" && url.pathname === "/v1/notes/document" &&
			!url.searchParams.has("ownerUserId")) ownLoads += 1;
	});
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.locator(".note-editor")).toHaveText("Shared company note");
	const note = await page.locator(".note").boundingBox();
	const canvas = await page.locator("#canvas").boundingBox();
	if (!note || !canvas) throw new Error("Missing shared note or canvas bounds.");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	const gate = environment.blockOwnLoads();
	const assertLoadingLocked = async (): Promise<void> => {
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Loading cloud notes");
		await expect(page.locator("#canvas-no-access-state")).toBeVisible();
		await expect(page.locator("#canvas-no-access-state")).toHaveAttribute("aria-busy", "true");
		await expect(page.locator("#canvas-home-action")).toBeDisabled();
		await expect(page.locator(".item")).toHaveCount(0);
		await page.mouse.dblclick(note.x + 20, note.y + 20);
		await page.mouse.dblclick(canvas.x + canvas.width * 0.75, canvas.y + canvas.height * 0.75);
		await page.mouse.wheel(0, 100);
		await page.clock.runFor(600);
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Loading cloud notes");
		await expect(page.locator(".item")).toHaveCount(0);
		expect(environment.getCloudWrites()).toHaveLength(0);
	};
	try {
		await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await gate.requested;
		await assertLoadingLocked();
		await page.clock.runFor(CLOUD_REQUEST_DEADLINE_MS);
		await expect.poll(async () => {
			if (ownLoads < 2) await page.clock.runFor(1_000);
			return ownLoads;
		}).toBeGreaterThanOrEqual(2);
		await assertLoadingLocked();
	} finally {
		gate.release();
	}

	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#canvas-home-action")).toBeEnabled();
	await expect(page.locator(".note-editor")).toHaveText("My private note");
	await page.locator(".note").dblclick();
	await expect(page.locator(".note-editor")).toHaveAttribute("contenteditable", "true");
});

test("own Home keeps live nested edits and undo history", async ({ page, context }) => {
	await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
	await page.goto(`${NOTES_ORIGIN}/`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await page.locator("#canvas").dblclick({ position: { x: 300, y: 250 } });
	await page.locator(".note-editor").fill("New child note");

	const home = page.getByRole("button", { name: "Go to your Home", exact: true });
	await home.click();
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator("#share-invite-button")).toBeVisible();
	await page.locator(".group-item").dblclick();
	await expect(page.locator(".note-editor")).toHaveText("New child note");
	await home.click();
	await home.press("Control+z");
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	await expect(page.locator(".note-editor")).toHaveText("");
	await home.press("Control+z");
	await expect(page.locator(".note")).toHaveCount(0);
	await home.press("Control+Shift+z");
	await expect(page.locator(".note-editor")).toHaveText("");
	await home.press("Control+Shift+z");
	await expect(page.locator(".note-editor")).toHaveText("New child note");
	await home.click();
	await home.dblclick();
	await expect(page.locator(".note")).toHaveCount(1);
	await expect(page.locator(".note-editor")).toHaveText("My private note");
});
