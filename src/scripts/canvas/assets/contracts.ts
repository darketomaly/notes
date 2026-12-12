export const NOTES_ASSET_CONTRACT = "notes-assets.v1";
export const MAX_ASSET_BYTES = 10 * 1024 * 1024;
export const ASSET_CONTENT_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;

export interface NotesAssetScope {
	userId: string;
	ownerUserId: string | null;
	workspaceId: string;
	boardId: string;
}

export interface NotesAsset {
	assetId: string;
	ownerUserId: number;
	workspaceId: string;
	contentType: string;
	byteLength: number;
	sha256: string;
	state: "pending" | "uploaded" | "finalized";
	width: number | null;
	height: number | null;
	expiresAt: string | null;
}

export function isAssetId(value: unknown): value is string {
	return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) &&
		value !== "00000000-0000-0000-0000-000000000000";
}

export function assetScopeKey(scope: NotesAssetScope): string {
	return JSON.stringify([scope.userId, scope.ownerUserId ?? scope.userId, scope.workspaceId, scope.boardId]);
}

export function parseNotesAsset(value: unknown): NotesAsset | null {
	if (!value || typeof value !== "object" || Reflect.get(value, "contractVersion") !== NOTES_ASSET_CONTRACT) return null;
	const asset: unknown = Reflect.get(value, "asset");
	if (!asset || typeof asset !== "object") return null;
	const assetId: unknown = Reflect.get(asset, "assetId");
	const ownerUserId: unknown = Reflect.get(asset, "ownerUserId");
	const workspaceId: unknown = Reflect.get(asset, "workspaceId");
	const contentType: unknown = Reflect.get(asset, "contentType");
	const byteLength: unknown = Reflect.get(asset, "byteLength");
	const sha256: unknown = Reflect.get(asset, "sha256");
	const state: unknown = Reflect.get(asset, "state");
	const width: unknown = Reflect.get(asset, "width");
	const height: unknown = Reflect.get(asset, "height");
	const expiresAt: unknown = Reflect.get(asset, "expiresAt");
	if (!isAssetId(assetId) || typeof ownerUserId !== "number" || !Number.isSafeInteger(ownerUserId) || ownerUserId <= 0 ||
		typeof workspaceId !== "string" || !workspaceId.trim() || typeof contentType !== "string" ||
		!ASSET_CONTENT_TYPES.some(type => type === contentType) || typeof byteLength !== "number" ||
		!Number.isSafeInteger(byteLength) || byteLength < 1 || byteLength > MAX_ASSET_BYTES ||
		typeof sha256 !== "string" || !/^[0-9a-f]{64}$/.test(sha256) ||
		(state !== "pending" && state !== "uploaded" && state !== "finalized")) return null;
	if (state === "pending" ? width !== null || height !== null :
		typeof width !== "number" || !Number.isInteger(width) || width < 1 || width > 8192 ||
		typeof height !== "number" || !Number.isInteger(height) || height < 1 || height > 8192) return null;
	if (state === "finalized" ? expiresAt !== null :
		typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt))) return null;
	return {
		assetId, ownerUserId, workspaceId, contentType, byteLength, sha256, state,
		width: typeof width === "number" ? width : null, height: typeof height === "number" ? height : null,
		expiresAt: typeof expiresAt === "string" ? expiresAt : null,
	};
}
