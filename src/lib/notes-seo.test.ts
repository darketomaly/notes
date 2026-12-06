import { describe, expect, it } from "vitest";
import { createNotesSeoMetadata } from "./notes-seo";

describe("createNotesSeoMetadata", () => {
	it("falls back to Notes title when query title is missing", () => {
		const metadata = createNotesSeoMetadata(new URL("https://notes.darketomaly.com/?board=abc"));
		expect(metadata.title).toBe("Notes");
		expect(metadata.socialTitle).toBe("Notes");
		expect(metadata.description).toBe(
			"A visual notes canvas for organizing ideas into connected groups.",
		);
	});

	it("uses title query for metadata title", () => {
		const metadata = createNotesSeoMetadata(
			new URL("https://notes.darketomaly.com/?board=abc&title=Company"),
		);
		expect(metadata.title).toBe("Company");
		expect(metadata.socialTitle).toBe("Company");
	});

	it("normalizes Notes-prefixed query titles", () => {
		const metadata = createNotesSeoMetadata(
			new URL("https://notes.darketomaly.com/?title=Notes%20%7C%20Home"),
		);
		expect(metadata.title).toBe("Home");
	});
});
