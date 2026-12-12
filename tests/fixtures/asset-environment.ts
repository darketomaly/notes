import { createHash } from "node:crypto";
import { expect, type BrowserContext } from "@playwright/test";
import { type Board } from "../../src/scripts/canvas/model";
import { type NotesAsset } from "../../src/scripts/canvas/assets/contracts";
import { type CanvasDocumentV1 } from "../../src/scripts/canvas/document";
import { mockNotesEnvironment, SHARED_BOARD_ID } from "./notes-environment";

export interface ImageFilePayload {
	name: string;
	mimeType: string;
	buffer: Buffer;
}

export function boardReferencesAsset(board: Board, boardId: string, id: string): boolean {
	if (board.id === boardId && board.items.some(item =>
		item.type === "image" && item.assetId === id || item.type === "group" && item.backgroundAssetId === id)) return true;
	return board.items.some(item => item.type === "group" && boardReferencesAsset(item.board, boardId, id));
}

export async function mockAssetEnvironment(context: BrowserContext, {
	document, file, sharedRole,
}: { document: CanvasDocumentV1; file: ImageFilePayload; sharedRole?: "viewer" | "editor" }) {
	const environment = await mockNotesEnvironment(context, {
		ownDocument: sharedRole ? null : document,
		sharedRole,
		sharedDocument: sharedRole ? document : undefined,
	});
	const rows = new Map<string, { asset: NotesAsset; bytes: Buffer | null }>();
	const requests: Array<{ method: string; path: string; assetId: string | null; boardId: string | null }> = [];
	let rejectReads = false;
	let invalidFinalize = false;
	let held: { phase: string; started: () => void; wait: Promise<void> } | null = null;
	let readGate: Promise<void> | null = null;
	const owner = sharedRole ? 42 : 7;
	const seed = (board: Board) => {
		for (const item of board.items) {
			const id = item.type === "image" ? item.assetId : item.type === "group" ? item.backgroundAssetId : null;
			if (id) rows.set(id, {
				asset: {
					assetId: id, ownerUserId: owner, workspaceId: "default", state: "finalized",
					contentType: file.mimeType, byteLength: file.buffer.length,
					sha256: createHash("sha256").update(file.buffer).digest("hex"), width: 20, height: 10, expiresAt: null,
				}, bytes: file.buffer,
			});
			if (item.type === "group") seed(item.board);
		}
	};
	seed(document.rootBoard);
	await context.route("**/v1/notes/assets**", async route => {
		const request = route.request();
		const url = new URL(request.url());
		const parts = url.pathname.split("/");
		const id = parts[4] ?? null;
		const phase = id ? parts[5] ?? "metadata" : "reserve";
		requests.push({ method: request.method(), path: url.pathname, assetId: id, boardId: url.searchParams.get("boardId") });
		if (phase === "content" && request.method() === "GET" && readGate) await readGate;
		if (held?.phase === phase) {
			const gate = held;
			held = null;
			gate.started();
			await gate.wait;
		}
		if (phase === "reserve") {
			expect(request.method()).toBe("POST");
			expect(sharedRole).not.toBe("viewer");
			const manifest = request.postDataJSON();
			expect(manifest.ownerUserId).toBe(owner);
			expect(manifest.workspaceId).toBe("default");
			const previous = rows.get(manifest.assetId);
			if (!previous) rows.set(manifest.assetId, {
				asset: { ...manifest, state: "pending", width: null, height: null, expiresAt: "2026-12-13T00:00:00.000Z" }, bytes: null,
			});
			await route.fulfill({ json: { contractVersion: "notes-assets.v1", asset: rows.get(manifest.assetId)!.asset } });
			return;
		}
		const row = id ? rows.get(id) : null;
		if (!row) { await route.fulfill({ status: 404, json: { error: "asset_not_found" } }); return; }
		if (request.method() === "PUT") {
			expect(request.postDataBuffer()).toEqual(file.buffer);
			expect(request.headers()["content-type"]).toBe(file.mimeType);
			row.bytes = file.buffer;
			if (row.asset.state !== "finalized") row.asset = { ...row.asset, state: "uploaded", width: 20, height: 10 };
		} else if (phase === "finalize") {
			expect(request.method()).toBe("POST");
			expect(row.bytes).toEqual(file.buffer);
			row.asset = { ...row.asset, state: "finalized", expiresAt: null };
			if (invalidFinalize) {
				invalidFinalize = false;
				await route.fulfill({ json: { contractVersion: "invalid" } });
				return;
			}
		} else if (phase === "content" && request.method() === "GET") {
			const writes = environment.getCloudWrites();
			const committed = writes.length ? writes[writes.length - 1].document : document;
			if (rejectReads || !boardReferencesAsset(committed.rootBoard, url.searchParams.get("boardId") ?? "", row.asset.assetId)) {
				await route.fulfill({ status: 403, json: { error: "forbidden", message: "No current readable reference." } });
				return;
			}
			await route.fulfill({ contentType: file.mimeType, body: row.bytes! });
			return;
		}
		await route.fulfill({ json: { contractVersion: "notes-assets.v1", asset: row.asset } });
	});
	return {
		...environment, requests, rows,
		getDocument: () => {
			const writes = environment.getCloudWrites();
			return writes.length ? writes[writes.length - 1].document : document;
		},
		rejectReads: (value: boolean) => { rejectReads = value; },
		invalidNextFinalize: () => { invalidFinalize = true; },
		blockAllReads: () => {
			let release = () => {};
			readGate = new Promise<void>(resolve => { release = resolve; });
			return { release };
		},
		holdNext: (phase: "content" | "finalize") => {
			let started = () => {};
			let release = () => {};
			const requested = new Promise<void>(resolve => { started = resolve; });
			const wait = new Promise<void>(resolve => { release = resolve; });
			held = { phase, started, wait };
			return { requested, release };
		},
		sharedBoardId: SHARED_BOARD_ID,
	};
}
