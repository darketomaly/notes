import { serializeCanvasDocument, type CanvasDocument } from "./document";

export interface CanvasCloudConflictApplyController {
	queueRemoteDocument: (document: CanvasDocument) => void;
	flushDeferredRemoteDocumentIfIdle: () => boolean;
	hasDeferredRemoteDocument: () => boolean;
	reset: () => void;
}

export interface CreateCanvasCloudConflictApplyControllerOptions {
	shouldDeferApply: () => boolean;
	applyDocument: (document: CanvasDocument) => void;
}

export function createCanvasCloudConflictApplyController({
	shouldDeferApply,
	applyDocument,
}: CreateCanvasCloudConflictApplyControllerOptions): CanvasCloudConflictApplyController {
	let deferredRemoteDocument: CanvasDocument | null = null;

	const applyOrDeferDocument = (document: CanvasDocument): void => {
		if (shouldDeferApply()) {
			if (
				deferredRemoteDocument &&
				compareDocumentsFreshness(document, deferredRemoteDocument) <= 0
			) {
				return;
			}
			deferredRemoteDocument = document;
			return;
		}

		deferredRemoteDocument = null;
		applyDocument(document);
	};

	return {
		queueRemoteDocument: (document) => {
			applyOrDeferDocument(document);
		},
		flushDeferredRemoteDocumentIfIdle: () => {
			if (!deferredRemoteDocument || shouldDeferApply()) {
				return false;
			}

			const documentToApply = deferredRemoteDocument;
			deferredRemoteDocument = null;
			applyDocument(documentToApply);
			return true;
		},
		hasDeferredRemoteDocument: () => deferredRemoteDocument !== null,
		reset: () => {
			deferredRemoteDocument = null;
		},
	};
}

function compareDocumentsFreshness(left: CanvasDocument, right: CanvasDocument): number {
	const leftTimestamp = Date.parse(left.metadata.updatedAt);
	const rightTimestamp = Date.parse(right.metadata.updatedAt);
	const leftTimestampFinite = Number.isFinite(leftTimestamp);
	const rightTimestampFinite = Number.isFinite(rightTimestamp);
	if (leftTimestampFinite && rightTimestampFinite && leftTimestamp !== rightTimestamp) {
		return leftTimestamp - rightTimestamp;
	}
	if (leftTimestampFinite !== rightTimestampFinite) {
		return leftTimestampFinite ? 1 : -1;
	}

	const leftSerialized = serializeCanvasDocument(left);
	const rightSerialized = serializeCanvasDocument(right);
	if (leftSerialized === rightSerialized) {
		return 0;
	}
	return leftSerialized > rightSerialized ? 1 : -1;
}
