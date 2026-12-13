import { expect, test, type Page } from "@playwright/test";
import { createBaselineDocument } from "./fixtures/baseline-document";
import { mockBaselineEnvironment } from "./fixtures/baseline-environment";
import { attachBaseline, installBaselineProbe, readBaselineProbe } from "./fixtures/baseline-probe";
import { mockNotesEnvironment, NOTES_ORIGIN, SHARED_BOARD_ID, SHARED_QUERY } from "./fixtures/notes-environment";
import type { CanvasDocument } from "../src/scripts/canvas/document";

async function publishSnapshot(page: Page, document: CanvasDocument, sequence: number) {
	await page.evaluate(({ document, sequence }) => {
		const channel = new BroadcastChannel("notes.canvas.tab-sync");
		channel.postMessage({
			version: 1, tabId: "render-peer", eventId: `render-peer:${sequence}`, sequence,
			scopeKey: "default:7:self", updatedAt: document.metadata.updatedAt, document,
		});
		channel.close();
	}, { document, sequence });
}

async function observeItems(page: Page) {
	await page.evaluate(() => {
		const layer = document.getElementById("canvas-items-layer");
		if (!layer) throw new Error("Missing item layer.");
		const original = Array.from(layer.children);
		const changes = { added: 0, removed: 0 };
		new MutationObserver((records) => {
			for (const record of records) {
				changes.added += record.addedNodes.length;
				changes.removed += record.removedNodes.length;
			}
		}).observe(layer, { childList: true });
		Reflect.set(window, "renderItems", { original, changes });
	});
}

async function readItemChanges(page: Page) {
	return page.evaluate(() => {
		const state: unknown = Reflect.get(window, "renderItems");
		if (!state || typeof state !== "object" || !("original" in state) || !Array.isArray(state.original) ||
			!("changes" in state)) throw new Error("Missing render observation.");
		return { retained: state.original.filter((element) => element.isConnected).length, changes: state.changes };
	});
}

test.use({ viewport: { width: 1440, height: 1000 } });

for (const fixture of ["workspace", "large-board"] as const) {
	test(`unrelated snapshots retain all unchanged ${fixture} item DOM`, async ({ page, context }, testInfo) => {
		const document = createBaselineDocument(fixture);
		const environment = await mockBaselineEnvironment(context, document);
		await installBaselineProbe(context);
		await page.goto(NOTES_ORIGIN);
		await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
		const count = fixture === "workspace" ? 10 : 200;
		await expect(page.locator("#canvas-items-layer > .item")).toHaveCount(count);
		await observeItems(page);
		const updated = structuredClone(document);
		updated.metadata.updatedAt = new Date().toISOString();
		const note = updated.rootBoard.items.find((item) => item.type === "note");
		if (!note || note.type !== "note") throw new Error("Missing fixture note.");
		note.htmlContent = "Only this note changed.";
		const started = await page.evaluate(() => performance.now());
		await publishSnapshot(page, updated, 1);
		await expect(page.locator(`[data-item-id="${note.id}"] .note-editor`)).toHaveText(note.htmlContent);
		const elapsedMs = await page.evaluate(() => performance.now()) - started;
		const items = await readItemChanges(page);
		await attachBaseline(testInfo, {
			scenario: `targeted-render-${fixture}`, documentBytes: Buffer.byteLength(JSON.stringify(document)),
			items, elapsedMs, probe: await readBaselineProbe(page),
		});
		expect(items).toEqual({ retained: count, changes: { added: 0, removed: 0 } });
		expect(environment.attempts).toHaveLength(0);
	});
}

test("an unrelated remote edit preserves native editor DOM, selection and scrollbar position", async ({ page, context }) => {
	const document = createBaselineDocument("large-board");
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(NOTES_ORIGIN);
	const item = document.rootBoard.items.find(item => item.type === "note");
	const other = document.rootBoard.items.find(candidate => candidate.type === "note" && candidate.id !== item?.id);
	if (!item || !other || other.type !== "note") throw new Error("Missing notes.");
	const editor = page.locator(`[data-item-id="${item.id}"] .note-editor`);
	await editor.dblclick();
	await editor.evaluate(element => {
		const text = element.firstChild;
		if (!text) throw new Error("Missing editor text.");
		const range = new Range();
		range.setStart(text, 2);
		range.setEnd(text, 6);
		const selection = getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		element.scrollTop = 40;
		Reflect.set(window, "originalEditor", element);
	});
	await observeItems(page);
	const updated = structuredClone(document);
	const changed = updated.rootBoard.items.find(candidate => candidate.id === other.id);
	if (!changed || changed.type !== "note") throw new Error("Missing changed note.");
	changed.htmlContent = "Unrelated remote edit";
	updated.metadata.updatedAt = new Date().toISOString();
	await publishSnapshot(page, updated, 1);
	await expect(page.locator(`[data-item-id="${other.id}"] .note-editor`)).toHaveText(changed.htmlContent);
	await expect(editor).toBeFocused();
	expect(await editor.evaluate(element => ({
		same: element === Reflect.get(window, "originalEditor"), scrollTop: element.scrollTop,
		selection: getSelection()?.toString(),
	}))).toEqual({ same: true, scrollTop: 40, selection: "nthe" });
	expect(await readItemChanges(page)).toEqual({ retained: 200, changes: { added: 0, removed: 0 } });
	await editor.fill("Local edit through the retained model");
	await editor.blur();
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Saved");
	expect(environment.getDocument().rootBoard.items.find(candidate => candidate.id === item.id))
		.toMatchObject({ htmlContent: "Local edit through the retained model" });
	expect(environment.getDocument().rootBoard.items.find(candidate => candidate.id === other.id))
		.toMatchObject({ htmlContent: "Unrelated remote edit" });
});

test("a changed active note is deferred until blur without recreating the editor", async ({ page, context }) => {
	const document = createBaselineDocument();
	await mockBaselineEnvironment(context, document);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	const editor = page.locator(".note-editor");
	await editor.dblclick();
	await editor.evaluate(element => Reflect.set(window, "originalEditor", element));
	const updated = structuredClone(document);
	const note = updated.rootBoard.items[0];
	if (note.type !== "note") throw new Error("Missing note.");
	note.htmlContent = "Remote replacement";
	updated.metadata.updatedAt = new Date().toISOString();
	await publishSnapshot(page, updated, 1);
	await expect(editor).toBeFocused();
	await expect(editor).not.toHaveText(note.htmlContent);
	await editor.blur();
	await expect(editor).toHaveText(note.htmlContent);
	expect(await editor.evaluate(element => element === Reflect.get(window, "originalEditor"))).toBe(true);
});

test("an observed deletion closes a dirty editor immediately without saving its blur or discarding other pending work", async ({ page, context }) => {
	const document = createBaselineDocument("workspace");
	const environment = await mockBaselineEnvironment(context, document);
	await installBaselineProbe(context);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	const item = document.rootBoard.items.find(item => item.type === "note");
	if (!item) throw new Error("Missing note.");
	const editor = page.locator(`[data-item-id="${item.id}"] .note-editor`);
	await editor.dblclick();
	await editor.fill("Pending deleted note");
	const updated = structuredClone(document);
	updated.rootBoard.items = updated.rootBoard.items.filter(candidate => candidate.id !== item.id);
	updated.metadata.updatedAt = await page.evaluate(() => new Date(Date.now() + 1_000).toISOString());
	environment.remoteWrite(updated);
	await publishSnapshot(page, updated, 1);
	await expect(editor).toHaveCount(0);
	expect(environment.attempts).toHaveLength(0);
	await page.clock.runFor(500);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Save conflict");
	expect(environment.attempts).toHaveLength(1);
	expect((await readBaselineProbe(page)).inputs).toHaveLength(1);
	await expect(page.locator(".canvas-save-recover")).toBeVisible();
});

test("mixed presentations and connections update in place, disposing only deleted identities", async ({ page, context }) => {
	const document = createBaselineDocument("workspace");
	document.rootBoard.items.push({
		id: "render-organizer", type: "organizer", title: "Organizer", x: 900, y: 300, width: 320, height: 180,
	}, {
		id: "render-image", type: "image", x: 900, y: 600, width: 120, height: 80,
		src: "https://assets.e2e.test/render-before.svg",
	});
	const note = document.rootBoard.items.find(item => item.type === "note");
	if (!note) throw new Error("Missing connected note.");
	document.rootBoard.connections = [{
		id: "render-edge", fromItemId: note.id, toItemId: "render-image",
	}, {
		id: "retained-edge", fromItemId: "render-image", toItemId: note.id,
	}];
	const environment = await mockBaselineEnvironment(context, document);
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator(".connection-line")).toHaveCount(2);
	await observeItems(page);
	await page.evaluate(() => Reflect.set(window, "originalLines", Array.from(window.document.querySelectorAll("line[data-connection-id]"))));
	const line = page.locator('.connection-line[data-connection-id="render-edge"]');
	const originalX = await line.getAttribute("x1");
	const updated = structuredClone(document);
	updated.metadata.updatedAt = new Date().toISOString();
	for (const item of updated.rootBoard.items) {
		if (item.id === note.id) item.x += 70;
		if (item.type === "group") {
			item.title = item.board.title = "Remote group";
			item.width = 200;
			item.backgroundImageUrl = "https://assets.e2e.test/remote-background.svg";
		} else if (item.type === "organizer") {
			item.title = "Remote organizer";
			item.width = 340;
		} else if (item.type === "image") {
			item.src = "https://assets.e2e.test/render-after.svg";
			item.width = 160;
		}
	}
	await publishSnapshot(page, updated, 1);
	await expect(page.locator('[data-item-id="render-organizer"] input')).toHaveValue("Remote organizer");
	await expect(page.locator('[data-item-id="render-image"] img')).toHaveAttribute("src", "https://assets.e2e.test/render-after.svg");
	await expect(page.locator('[data-item-id="render-image"]')).toHaveCSS("width", "160px");
	await expect(page.locator('[data-item-id="render-organizer"]')).toHaveCSS("width", "340px");
	await expect(page.locator(".group-item input").first()).toHaveValue("Remote group");
	await expect(page.locator(".group-item").first()).toHaveCSS("width", "200px");
	await expect(page.locator(".group-item").first()).toHaveCSS("--group-item-bg-image", 'url("https://assets.e2e.test/remote-background.svg")');
	await expect.poll(() => line.getAttribute("x1")).not.toBe(originalX);
	expect(await readItemChanges(page)).toEqual({ retained: 12, changes: { added: 0, removed: 0 } });
	expect(await page.evaluate(() => {
		const lines: unknown = Reflect.get(window, "originalLines");
		return Array.isArray(lines) && lines.every(line => line.isConnected);
	})).toBe(true);
	const deleted = structuredClone(updated);
	deleted.metadata.updatedAt = new Date(Date.parse(updated.metadata.updatedAt) + 1_000).toISOString();
	deleted.rootBoard.items = deleted.rootBoard.items.filter(item => item.type !== "organizer");
	deleted.rootBoard.connections = deleted.rootBoard.connections.filter(connection => connection.id === "retained-edge");
	await publishSnapshot(page, deleted, 2);
	await expect(page.locator('[data-item-id="render-organizer"]')).toHaveCount(0);
	await expect(page.locator(".connection-line")).toHaveCount(1);
	expect(await readItemChanges(page)).toEqual({ retained: 11, changes: { added: 0, removed: 1 } });
	expect(environment.attempts).toHaveLength(0);
});

test("observed deletion of an edited board returns to its surviving ancestor before pending work settles", async ({ page, context }) => {
	const document = createBaselineDocument("workspace");
	const group = document.rootBoard.items.find(item => item.type === "group");
	if (!group || group.type !== "group") throw new Error("Missing group.");
	const note = group.board.items.find(item => item.type === "note");
	if (!note) throw new Error("Missing child note.");
	const environment = await mockBaselineEnvironment(context, document);
	await page.clock.install();
	await page.goto(NOTES_ORIGIN);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now() + 1_000)));
	await page.locator(`[data-item-id="${group.id}"]`).dblclick();
	const editor = page.locator(`[data-item-id="${note.id}"] .note-editor`);
	await editor.dblclick();
	await editor.fill("Pending deleted-board edit");
	const updated = structuredClone(document);
	updated.metadata.updatedAt = await page.evaluate(() => new Date(Date.now() + 1_000).toISOString());
	updated.rootBoard.items = updated.rootBoard.items.filter(item => item.id !== group.id);
	environment.remoteWrite(updated);
	await publishSnapshot(page, updated, 1);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Home");
	await expect(page.locator(`[data-item-id="${group.id}"]`)).toHaveCount(0);
	await expect(editor).toHaveCount(0);
	expect(environment.attempts).toHaveLength(0);
	await page.clock.runFor(500);
	await expect(page.locator(".canvas-save-status-label")).toHaveText("Save conflict");
});

test("an authorized committed read observes edit demotion while the editor is still active", async ({ page, context }) => {
	const document = createBaselineDocument();
	document.rootBoard.id = SHARED_BOARD_ID;
	document.rootBoard.title = "Company";
	document.boardPathIds = [SHARED_BOARD_ID];
	const environment = await mockNotesEnvironment(context, { sharedRole: "editor", sharedDocument: document });
	await page.goto(`${NOTES_ORIGIN}/?${SHARED_QUERY}`);
	await expect(page.locator("#board-breadcrumbs")).toHaveText("Company");
	const editor = page.locator(".note-editor");
	await editor.dblclick();
	await expect(editor).toBeFocused();
	let reads = 0;
	await page.route("https://api.darketomaly.com/v1/notes/document**", async route => {
		if (route.request().method() !== "GET") return route.fallback();
		reads++;
		await route.fulfill({ json: {
			workspaceId: "default", version: 1, document, scope: { boardId: SHARED_BOARD_ID },
			access: {
				workspaceId: "default", isWorkspaceOwner: false, effectiveRole: "viewer", canRead: true, canEdit: false,
				effectiveScopes: [{ workspaceId: "default", scopeRootBoardId: SHARED_BOARD_ID, includesDescendants: true }],
			},
		} });
	});
	await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", {
		key: "notes.canvas.tab-sync-event",
		newValue: JSON.stringify({
			version: 2, kind: "document-saved", tabId: "demotion-peer", eventId: "demotion-peer:1", sequence: 1,
			scopeKey: "default:7:42",
		}),
	})));
	await expect(editor).toHaveAttribute("contenteditable", "false");
	await editor.dblclick();
	await expect(editor).toHaveAttribute("contenteditable", "false");
	expect(reads).toBe(1);
	expect(environment.getCloudWrites()).toHaveLength(0);
});
