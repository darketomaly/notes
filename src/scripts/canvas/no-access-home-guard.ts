export function normalizeBoardRequestId(
	value: string | null | undefined,
): string | null {
	if (typeof value !== "string") {
		return null;
	}

	const normalized = value.trim();
	return normalized.length > 0 ? normalized : null;
}

export function isDismissedBoardRequest(
	requestedBoardId: string | null | undefined,
	dismissedBoardId: string | null | undefined,
): boolean {
	const normalizedRequestedBoardId = normalizeBoardRequestId(requestedBoardId);
	const normalizedDismissedBoardId = normalizeBoardRequestId(dismissedBoardId);
	if (!normalizedRequestedBoardId || !normalizedDismissedBoardId) {
		return false;
	}

	return normalizedRequestedBoardId === normalizedDismissedBoardId;
}
