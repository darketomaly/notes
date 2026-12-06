const FALLBACK_TITLE = "Notes";
const PAGE_DESCRIPTION = "A visual notes canvas for organizing ideas into connected groups.";
const PREVIEW_IMAGE_URL = "https://darketomaly.com/darketomaly_profile_picture.png";
const TITLE_QUERY_PARAM = "title";
const MAX_TITLE_LENGTH = 100;

export interface NotesSeoMetadata {
	title: string;
	socialTitle: string;
	description: string;
	socialDescription: string;
	canonicalUrl: string;
	ogUrl: string;
	previewImageUrl: string;
}

export function createNotesSeoMetadata(url: URL): NotesSeoMetadata {
	const resolvedTitle = parseTitleFromUrl(url) ?? FALLBACK_TITLE;
	const canonicalUrl = `${url.origin}${url.pathname}`;

	return {
		title: resolvedTitle,
		socialTitle: resolvedTitle,
		description: PAGE_DESCRIPTION,
		socialDescription: PAGE_DESCRIPTION,
		canonicalUrl,
		ogUrl: url.toString(),
		previewImageUrl: PREVIEW_IMAGE_URL,
	};
}

function parseTitleFromUrl(url: URL): string | null {
	const rawTitle = url.searchParams.get(TITLE_QUERY_PARAM);
	if (!rawTitle) {
		return null;
	}

	const withoutNotesPrefix = rawTitle.replace(/^notes\s*\|\s*/i, "");
	const normalized = withoutNotesPrefix
		.replace(/[\u0000-\u001f\u007f]/g, " ")
		.trim();
	if (!normalized) {
		return null;
	}

	if (normalized.length <= MAX_TITLE_LENGTH) {
		return normalized;
	}

	return `${normalized.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…`;
}
