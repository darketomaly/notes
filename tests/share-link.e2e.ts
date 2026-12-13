import { expect, test, type BrowserContext } from "@playwright/test";
import {
	createOwnDocument, HOST_ORIGIN, mockNotesEnvironment, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY,
} from "./fixtures/notes-environment";

declare global {
	interface Window {
		notesCopiedUrls: string[];
		notesReleaseClipboard?: () => void;
	}
}

async function installClipboard(context: BrowserContext, mode: "success" | "fail-first" | "hold-first" = "success") {
	await context.addInitScript((mode) => {
		window.notesCopiedUrls = [];
		let attempts = 0;
		Object.defineProperty(navigator, "clipboard", {
			configurable: true,
			value: {
				writeText: async (url: string) => {
					const attempt = attempts++;
					if (mode === "fail-first" && attempt === 0) {
						throw new DOMException("Clipboard permission denied.", "NotAllowedError");
					}
					if (mode === "hold-first" && attempt === 0) {
						await new Promise<void>((resolve) => { window.notesReleaseClipboard = resolve; });
					}
					window.notesCopiedUrls.push(url);
				},
			},
		});
	}, mode);
}

for (const embedded of [false, true]) {
	test(`copies the current board URL without canvas mutations (${embedded ? "iframe" : "standalone"})`, async ({ page, context }) => {
		const document = createOwnDocument();
		document.boardPathIds = [OWN_HOME_ID];
		const environment = await mockNotesEnvironment(context, { ownDocument: document });
		await installClipboard(context);
		await page.goto(embedded ? `${HOST_ORIGIN}/tools/note` : NOTES_ORIGIN);
		const app = embedded ? page.frameLocator("iframe") : page;
		const link = app.getByRole("button", { name: "Copy board link", exact: true });
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home");
		await expect(link).toBeEnabled();
		const homeUrl = await app.locator("#canvas").evaluate(() => window.location.href);
		await link.dblclick();
		await expect(app.locator("#canvas-source-status")).toHaveText("Board Home URL copied to clipboard");
		expect(await app.locator("#canvas").evaluate(() => window.notesCopiedUrls)).toEqual([homeUrl, homeUrl]);
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(2);
		await app.locator('[data-item-id="private-group"]').dblclick();
		await expect(app.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		const childUrl = await app.locator("#canvas").evaluate(() => window.location.href);
		expect(new URL(childUrl).searchParams.get("board")).toBe("own-child");
		expect(childUrl).not.toBe(homeUrl);
		await link.focus();
		await link.press("Enter");
		await expect(app.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
		await expect(app.locator("#canvas-source-status")).toHaveAttribute("data-tone", "success");
		expect(await app.locator("#canvas").evaluate(() => window.notesCopiedUrls.at(-1))).toBe(childUrl);
		await expect(app.locator("#canvas-items-layer > .item")).toHaveCount(0);
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}

test("readable viewers can copy links without invitation permission", async ({ page, context }) => {
	const environment = await mockNotesEnvironment(context, { sharedRole: "viewer" });
	await installClipboard(context);
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	await expect(page.getByRole("button", { name: "Invite collaborators", exact: true })).toBeHidden();
	await page.getByRole("button", { name: "Copy board link", exact: true }).click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Board Company URL copied to clipboard");
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
	expect(environment.getCloudWrites()).toHaveLength(0);
});

test("clipboard denial reports an error and another click can retry", async ({ page, context }) => {
	await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
	await installClipboard(context, "fail-first");
	const errors: string[] = [];
	page.on("console", (message) => {
		if (message.type() === "error") errors.push(message.text());
	});
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
	const link = page.getByRole("button", { name: "Copy board link", exact: true });
	await link.click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Could not copy board URL to clipboard.");
	await expect(page.locator("#canvas-source-status")).toHaveAttribute("data-tone", "error");
	expect(errors.some(message => message.includes("Failed to copy board URL to clipboard."))).toBe(true);
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([]);
	await link.click();
	await expect(page.locator("#canvas-source-status")).toHaveText("Board Child URL copied to clipboard");
	expect(await page.evaluate(() => window.notesCopiedUrls)).toEqual([page.url()]);
});

for (const transition of ["board", "logout"] as const) {
	test(`late clipboard completion cannot show another scope's confirmation after ${transition}`, async ({ page, context }) => {
		const environment = await mockNotesEnvironment(context, { ownDocument: createOwnDocument() });
		await installClipboard(context, "hold-first");
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home/Child");
		await page.getByRole("button", { name: "Copy board link", exact: true }).click();
		await expect.poll(() => page.evaluate(() => typeof window.notesReleaseClipboard)).toBe("function");
		if (transition === "board") {
			await page.getByRole("button", { name: "Go to your Home", exact: true }).click();
			await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		} else {
			environment.setSession(false);
			await page.evaluate(() => window.dispatchEvent(new Event("focus")));
			await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
			await expect(page.getByRole("button", { name: "Copy board link", exact: true })).toBeHidden();
		}
		await page.evaluate(() => {
			if (!window.notesReleaseClipboard) throw new Error("Missing held clipboard operation.");
			window.notesReleaseClipboard();
		});
		await expect.poll(() => page.evaluate(() => window.notesCopiedUrls.length)).toBe(1);
		await expect(page.locator("#canvas-source-status")).not.toContainText("URL copied to clipboard");
		expect(environment.getCloudWrites()).toHaveLength(0);
	});
}
