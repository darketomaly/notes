import { serializeCanvasDocument, type CanvasDocumentV1 } from "./document";

export interface CanvasCloudConflictApplyController {
	queueRemoteDocument: (document: CanvasDocumentV1) => void;
	flushDeferredRemoteDocumentIfIdle: () => boolean;
	hasDeferredRemoteDocument: () => boolean;
	reset: () => void;
}

export interface CreateCanvasCloudConflictApplyControllerOptions {
	shouldDeferApply: () => boolean;
	applyDocument: (document: CanvasDocumentV1) => void;
}

export function createCanvasCloudConflictApplyController({
	shouldDeferApply,
	applyDocument,
}: CreateCanvasCloudConflictApplyControllerOptions): CanvasCloudConflictApplyController {
	let deferredRemoteDocument: CanvasDocumentV1 | null = null;

	const applyOrDeferDocument = (document: CanvasDocumentV1): void => {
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

function compareDocumentsFreshness(left: CanvasDocumentV1, right: CanvasDocumentV1): number {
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
