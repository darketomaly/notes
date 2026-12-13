import { expect, test, type BrowserContext } from "@playwright/test";
import { createOwnDocument, OWN_HOME_ID } from "./fixtures/notes-environment";

const lanHost = process.env.PUBLIC_NOTES_DEVELOPMENT_HOSTS?.split(",")[0].trim() ?? "192.168.50.10";

async function installEnvironment(context: BrowserContext, origin: string) {
	const document = createOwnDocument();
	document.boardPathIds = [OWN_HOME_ID];
	await context.addInitScript((document) => {
		const key = "notes.canvas.document.development";
		if (localStorage.getItem(key) === null) localStorage.setItem(key, JSON.stringify(document));
	}, document);
	const cloudRequests: string[] = [];
	await context.route("**/*", async (route) => {
		const url = new URL(route.request().url());
		if (url.origin === origin) {
			const response = await route.fetch({ url: `http://127.0.0.1:4387${url.pathname}${url.search}` });
			await route.fulfill({ response });
		} else if (url.hostname === "api.darketomaly.com") {
			cloudRequests.push(url.pathname);
			await route.fulfill({
				json: url.pathname === "/v1/auth/session"
					? { authenticated: false, user: null } : { error: "unauthorized" },
				status: url.pathname === "/v1/auth/session" ? 200 : 401,
			});
		} else if (url.hostname === "github.com" || url.hostname === "avatars.githubusercontent.com") {
			await route.fulfill({
				contentType: "image/svg+xml",
				body: '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" fill="teal"/></svg>',
			});
		} else {
			await route.abort();
		}
	});
	return cloudRequests;
}

for (const origin of [`http://${lanHost}:4387`, "http://127.0.0.1:4387"]) {
	test(`local editing, sharing and images stay isolated on ${origin}`, async ({ page, context }) => {
		const cloudRequests = await installEnvironment(context, origin);
		await page.goto(origin);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(page.locator("#canvas-no-access-state")).toBeHidden();
		const note = page.locator('[data-item-id="private-note"] .note-editor');
		await note.dblclick();
		await note.fill("Local phone test");
		await note.press("Tab");
		await expect(page.locator("#canvas-save-status")).toContainText("Saved locally");
		await page.getByRole("button", { name: "Invite collaborators", exact: true }).click();
		await page.locator("#share-invite-input").fill("octocat");
		await expect(page.locator("#share-invite-suggestions")).toContainText("octocat-dev");
		await page.locator("#share-invite-submit-action").click();
		await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
		const image = await page.evaluate(() => {
			const canvas = document.createElement("canvas");
			canvas.width = 20;
			canvas.height = 10;
			return canvas.toDataURL("image/png").split(",")[1];
		});
		await page.locator("#canvas").click({ button: "right", position: { x: 380, y: 380 } });
		const chooser = page.waitForEvent("filechooser");
		await page.locator("#create-image-action").click();
		await (await chooser).setFiles({ name: "image.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") });
		await expect(page.locator(".image-item img")).toHaveAttribute("src", /^data:image\/png/);
		await expect(page.locator("#canvas-save-status")).toContainText("Saved locally");
		await page.reload();
		await expect(page.locator('[data-item-id="private-note"] .note-editor')).toHaveText("Local phone test");
		await expect(page.locator(".image-item img")).toHaveAttribute("src", /^data:image\/png/);
		await expect(page.getByRole("button", { name: "octocat", exact: true })).toBeVisible();
		await page.locator('[data-item-id="private-group"]').dblclick();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		expect(cloudRequests).toEqual([]);
	});
}

for (const origin of ["http://192.168.50.11:4387", "https://notes.darketomaly.com"]) {
	test(`unconfigured hosts still require real authentication on ${origin}`, async ({ page, context }) => {
		const cloudRequests = await installEnvironment(context, origin);
		await page.goto(origin);
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(0);
		await expect(page.locator("#share-toolbar")).toBeHidden();
		await expect(page.locator("#canvas-save-status")).toBeHidden();
		expect(cloudRequests).toContain("/v1/auth/session");
		expect(cloudRequests).not.toContain("/v1/notes/document");
	});
}
