import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { createCanvasDocumentSnapshot } from "../src/scripts/canvas/document";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { HOST_ORIGIN, NOTES_ORIGIN, OWN_HOME_ID, SHARED_QUERY, mockNotesEnvironment } from "./fixtures/notes-environment";

function exportDocument() {
	return createCanvasDocumentSnapshot({
		rootBoard: {
			id: OWN_HOME_ID, title: "Home", connections: [],
			items: [
				{ id: "root-note", type: "note", x: 100, y: 150, typingBold: false,
					htmlContent: "<p>Root &amp; <b>bold</b> &#x1F680;</p><p>Second&nbsp;line</p>" },
				{ id: "root-organizer", type: "organizer", x: 850, y: 100, width: 360, height: 220, title: "Writing" },
				{ id: "child-group", type: "group", x: 500, y: 150, title: "Research",
					board: {
						id: "own-child", title: "Research", connections: [],
						items: [
							{ id: "child-note", type: "note", x: 200, y: 200, typingBold: false,
								htmlContent: "First<div>Second</div><div><br></div><div>Fourth</div>" },
							{ id: "empty-group", type: "group", x: 500, y: 200, title: "\u65e5\u672c\u8a9e",
								board: { id: "empty-board", title: "\u65e5\u672c\u8a9e", items: [], connections: [] } },
						],
					} },
				{ id: "late-root-note", type: "note", x: 100, y: 350, typingBold: false, htmlContent: "Late root text" },
				{ id: "image", type: "image", x: 850, y: 450, width: 100, height: 80,
					src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='2' height='2'%3E%3C/svg%3E" },
			],
		},
		boardPathIds: [OWN_HOME_ID],
		metadata: { ownerId: "7", workspaceId: "default", updatedAt: "2026-01-01T00:00:00.000Z" },
	});
}

for (const embedded of [false, true]) {
	test(`TXT exports the whole own hierarchy without changing content (${embedded ? "iframe" : "standalone"})`, async ({ context, page }) => {
		const original = exportDocument();
		const environment = await mockNotesEnvironment(context, { ownDocument: original });
		await page.goto(embedded ? HOST_ORIGIN : NOTES_ORIGIN);
		const canvas = embedded ? page.frameLocator("iframe") : page;
		await expect(canvas.getByRole("button", { name: "Download all notes as TXT" })).toBeVisible();
		await canvas.locator(".group-item").dblclick();
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home/Research");
		const beforeUrl = page.url();
		const downloadPromise = page.waitForEvent("download");
		await canvas.getByRole("button", { name: "Download all notes as TXT" }).click();
		const download = await downloadPromise;
		expect(download.suggestedFilename()).toBe("notes-export.txt");
		const path = await download.path();
		if (!path) throw new Error("TXT download did not complete.");
		const text = await readFile(path, "utf8");
		expect(text).toBe(
			"Notes text export\nImages, backgrounds, formatting and layout are not included.\n\n" +
			"# Home\n\nNote 1\nRoot & bold \ud83d\ude80\nSecond line\n\nOrganizer: Writing\n\nNote 2\nLate root text\n\n" +
			"# Home / Research\n\nNote 1\nFirst\nSecond\n\nFourth\n\n" +
			"# Home / Research / \u65e5\u672c\u8a9e\n",
		);
		expect(text).not.toContain("data:image");
		expect(environment.getCloudWrites()).toEqual([]);
		expect(page.url()).toBe(beforeUrl);
		await expect(canvas.locator(".note-editor")).toHaveText("FirstSecondFourth");
		await expect(canvas.locator("#board-breadcrumbs")).toHaveText("Home/Research");
	});
}

test("TXT includes focused unsaved input without blur, saving, or provisional composition", async ({ context, page }) => {
	const environment = await mockBaselineEnvironment(context, createBaselineDocument());
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.getByRole("button", { name: "Download all notes as TXT" })).toBeVisible();
	await page.locator(".note").dblclick();
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	const editor = page.locator(".note-editor");
	await editor.fill("Committed but unsaved text.");
	await editor.dispatchEvent("compositionstart", { data: "" });
	await editor.evaluate((element) => {
		element.innerHTML = "Newest <b>composed</b> text.";
		element.dispatchEvent(new InputEvent("input", { bubbles: true, isComposing: true }));
	});
	const downloads: string[] = [];
	page.on("download", (download) => { downloads.push(download.suggestedFilename()); });
	await page.getByRole("button", { name: "Download all notes as TXT" }).click();
	await expect(page.locator("#canvas-source-status")).toContainText("Finish composing");
	expect(downloads).toEqual([]);
	await editor.dispatchEvent("compositionend", { data: "Newest composed text." });
	const downloadPromise = page.waitForEvent("download");
	await page.getByRole("button", { name: "Download all notes as TXT" }).click();
	const path = await (await downloadPromise).path();
	if (!path) throw new Error("Pending TXT download did not complete.");
	expect(await readFile(path, "utf8")).toContain("Newest composed text.");
	await expect(editor).toBeFocused();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Unsaved changes");
	expect(environment.attempts).toEqual([]);
	expect(environment.getVersion()).toBe(1);
});

for (const sharedRole of ["viewer", "editor", null] as const) {
	test(`TXT is unavailable in a ${sharedRole ?? "denied"} shared scope`, async ({ context, page }) => {
		const environment = await mockNotesEnvironment(context, { ownDocument: exportDocument(), sharedRole });
		await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
		if (sharedRole) await expect(page.locator(".note-editor")).toHaveText("Shared company note");
		else await expect(page.locator("#canvas-no-access-title")).toContainText("No access");
		await expect(page.locator("#canvas-text-download")).toBeHidden();
		let downloads = 0;
		page.on("download", () => { downloads += 1; });
		await page.locator("#canvas-text-download").evaluate((button) => {
			if (!(button instanceof HTMLButtonElement)) throw new Error("Missing TXT button.");
			button.click();
		});
		expect(downloads).toBe(0);
		expect(environment.getCloudWrites()).toEqual([]);
	});
}

test("TXT stays hidden while loading and after logout", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: exportDocument() });
	const load = environment.blockNextOwnLoad();
	try {
		await page.goto(NOTES_ORIGIN);
		await load.requested;
		await expect(page.locator("#canvas-text-download")).toBeHidden();
		load.release();
		await expect(page.locator("#canvas-text-download")).toBeVisible();
		environment.setSession(false);
		await page.evaluate(() => window.dispatchEvent(new Event("focus")));
		await expect(page.locator("#canvas-no-access-title")).toHaveText("Please log in to view your cloud notes");
		await expect(page.locator("#canvas-text-download")).toBeHidden();
		expect(environment.getCloudWrites()).toEqual([]);
	} finally { load.release(); }
});

test("a failed TXT download reports an error and leaves notes untouched", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context, { ownDocument: exportDocument() });
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#canvas-text-download")).toBeVisible();
	await page.evaluate(() => { URL.createObjectURL = () => { throw new Error("Synthetic TXT download failure."); }; });
	await page.getByRole("button", { name: "Download all notes as TXT" }).click();
	await expect(page.locator("#canvas-source-status")).toContainText("Synthetic TXT download failure.");
	await expect(page.locator(".note")).toHaveCount(2);
	expect(environment.getCloudWrites()).toEqual([]);
});

test("an empty own document still downloads its Home heading", async ({ context, page }) => {
	const environment = await mockNotesEnvironment(context);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#canvas-text-download")).toBeVisible();
	const downloadPromise = page.waitForEvent("download");
	await page.getByRole("button", { name: "Download all notes as TXT" }).click();
	const path = await (await downloadPromise).path();
	if (!path) throw new Error("Empty TXT download did not complete.");
	expect(await readFile(path, "utf8")).toContain("# Home\n");
	expect(environment.getCloudWrites()).toEqual([]);
});
