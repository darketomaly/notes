import {
	CanvasCloudRequestError, CanvasCloudRetryExhaustedError, parseCloudRetryAfter, requestCanvasCloudOperation, type CanvasFetch,
} from "../cloud-requests";
import { ASSET_CONTENT_TYPES, MAX_ASSET_BYTES, assetScopeKey, parseNotesAsset, type NotesAsset, type NotesAssetScope } from "./contracts";

const ASSET_DEADLINE_MS = 30_000;
const ENDPOINT = "https://api.darketomaly.com/v1/notes/assets";
export type AssetUploadPhase = "preparing" | "reserving" | "uploading" | "finalizing" | "retrying";
export interface AssetUploadAttempt {
	asset: NotesAsset;
	file: File;
	stage: "reserve" | "upload" | "finalize";
	scopeKey: string;
	retryNotBefore: number;
}

export class NotesAssetRequestError extends CanvasCloudRequestError {
	constructor(status: number, message: string, public readonly code: string | null = null, retryAfterMs = 0) {
		super(status, message, retryAfterMs);
		this.name = "NotesAssetRequestError";
	}
}

export function createNotesAssetsClient(fetchImpl: CanvasFetch = (input, init) => fetch(input, init)) {
	const ensureResponse = async (response: Response): Promise<unknown> => {
		if (response.status === 401) throw new NotesAssetRequestError(401, "Sign in to access this image.");
		const payload: unknown = await response.json().catch((error: unknown) => {
			if (error instanceof SyntaxError) return null;
			throw error;
		});
		if (!response.ok) {
			const message: unknown = payload && typeof payload === "object" ? Reflect.get(payload, "message") : null;
			const code: unknown = payload && typeof payload === "object" ? Reflect.get(payload, "error") : null;
			throw new NotesAssetRequestError(response.status,
				typeof message === "string" ? message : `Image request failed (${response.status}).`,
				typeof code === "string" ? code : null, parseCloudRetryAfter(response.headers.get("Retry-After")));
		}
		return payload;
	};
	const request = (url: string, init: RequestInit, signal: AbortSignal, progress: (phase: AssetUploadPhase) => void, retryNotBefore: number) =>
		requestCanvasCloudOperation(async requestSignal => {
			const response = await fetchImpl(url, { ...init, credentials: "include", cache: "no-store", signal: requestSignal });
			return ensureResponse(response);
		}, signal, phase => { if (phase === "retrying") progress("retrying"); }, ASSET_DEADLINE_MS, retryNotBefore);

	return {
		prepare: async (file: File, scope: NotesAssetScope, signal: AbortSignal): Promise<AssetUploadAttempt> => {
			if (!ASSET_CONTENT_TYPES.some(type => type === file.type)) {
				throw new NotesAssetRequestError(415, "Choose a PNG, JPEG, WebP or GIF image.");
			}
			if (file.size < 1 || file.size > MAX_ASSET_BYTES) {
				throw new NotesAssetRequestError(413, "Images must be between 1 byte and 10 MiB.");
			}
			const ownerUserId = Number(scope.ownerUserId ?? scope.userId);
			if (!Number.isSafeInteger(ownerUserId) || ownerUserId <= 0) {
				throw new NotesAssetRequestError(401, "Sign in before uploading an image.");
			}
			signal.throwIfAborted();
			const bytes = await file.arrayBuffer();
			const digest = await crypto.subtle.digest("SHA-256", bytes);
			signal.throwIfAborted();
			return {
				file, stage: "reserve", scopeKey: assetScopeKey(scope), retryNotBefore: 0,
				asset: {
					assetId: crypto.randomUUID(), ownerUserId, workspaceId: scope.workspaceId,
					contentType: file.type, byteLength: file.size,
					sha256: Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join(""),
					state: "pending", width: null, height: null, expiresAt: null,
				},
			};
		},
		upload: async (attempt: AssetUploadAttempt, scope: NotesAssetScope, signal: AbortSignal,
			progress: (phase: AssetUploadPhase) => void): Promise<NotesAsset> => {
			if (attempt.scopeKey !== assetScopeKey(scope)) {
				throw new NotesAssetRequestError(403, "The image upload belongs to a different board or account.");
			}
			while (true) {
				const expected = attempt.asset;
				const phase = attempt.stage;
				progress(phase === "reserve" ? "reserving" : phase === "upload" ? "uploading" : "finalizing");
				const payload = await request(
					phase === "reserve" ? ENDPOINT : `${ENDPOINT}/${expected.assetId}/${phase === "upload" ? "content" : "finalize"}`,
					phase === "upload" ? {
						method: "PUT", headers: { "Content-Type": expected.contentType }, body: attempt.file,
					} : {
						method: "POST", headers: { "Content-Type": "application/json" },
						body: phase === "reserve" ? JSON.stringify({
							assetId: expected.assetId, workspaceId: scope.workspaceId,
							ownerUserId: expected.ownerUserId, boardId: scope.boardId,
							contentType: expected.contentType, byteLength: expected.byteLength, sha256: expected.sha256,
						}) : "{}",
					}, signal, progress, attempt.retryNotBefore,
				).catch((error: unknown) => {
					if (error instanceof CanvasCloudRetryExhaustedError) attempt.retryNotBefore = error.retryNotBefore;
					throw error;
				});
				const asset = parseNotesAsset(payload);
				if (!asset || asset.assetId !== expected.assetId || asset.ownerUserId !== expected.ownerUserId ||
					asset.workspaceId !== expected.workspaceId || asset.contentType !== expected.contentType ||
					asset.byteLength !== expected.byteLength || asset.sha256 !== expected.sha256 ||
					(phase === "upload" && asset.state === "pending") || (phase === "finalize" && asset.state !== "finalized")) {
					throw new NotesAssetRequestError(200, "The image acknowledgement has an invalid identity or state.");
				}
				attempt.asset = asset;
				attempt.retryNotBefore = 0;
				if (asset.state === "finalized") return asset;
				attempt.stage = asset.state === "uploaded" ? "finalize" : "upload";
			}
		},
		read: (assetId: string, scope: NotesAssetScope, signal: AbortSignal): Promise<Blob> =>
			requestCanvasCloudOperation(async requestSignal => {
				const response = await fetchImpl(`${ENDPOINT}/${assetId}/content?${new URLSearchParams({ boardId: scope.boardId })}`, {
					credentials: "include", cache: "no-store", signal: requestSignal,
				});
				if (!response.ok) await ensureResponse(response);
				const type = response.headers.get("Content-Type")?.split(";")[0].trim();
				const length = Number(response.headers.get("Content-Length"));
				if (!type || !ASSET_CONTENT_TYPES.some(candidate => candidate === type) ||
					length > MAX_ASSET_BYTES || !response.body) {
					throw new NotesAssetRequestError(200, "The stored image response is invalid or too large.");
				}
				const reader = response.body.getReader();
				const abort = () => {
					void reader.cancel(requestSignal.reason).catch(error => console.error("Failed to cancel an image response.", error));
				};
				requestSignal.addEventListener("abort", abort, { once: true });
				const chunks: Uint8Array<ArrayBuffer>[] = [];
				let size = 0;
				try {
					while (true) {
						const chunk = await reader.read();
						requestSignal.throwIfAborted();
						if (chunk.done) break;
						size += chunk.value.byteLength;
						if (size > MAX_ASSET_BYTES) throw new NotesAssetRequestError(200, "The stored image exceeds 10 MiB.");
						chunks.push(new Uint8Array(chunk.value));
					}
				} finally {
					requestSignal.removeEventListener("abort", abort);
					await reader.cancel();
				}
				if (!size || (length > 0 && size !== length)) throw new NotesAssetRequestError(200, "The stored image is incomplete.");
				return new Blob(chunks, { type });
			}, signal, undefined, ASSET_DEADLINE_MS),
	};
}

export type NotesAssetsClient = ReturnType<typeof createNotesAssetsClient>;
