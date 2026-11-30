import { describe, expect, it } from "vitest";
import {
	applyInviteSuggestion,
	getActiveInviteSuggestionQuery,
	parseInviteRecipients,
} from "./share-invite-controls";

describe("parseInviteRecipients", () => {
	it("splits comma-separated recipients and trims whitespace", () => {
		expect(parseInviteRecipients("alice@example.com, @bob , carol")).toEqual([
			"alice@example.com",
			"@bob",
			"carol",
		]);
	});

	it("drops empty entries and de-duplicates case-insensitively", () => {
		expect(parseInviteRecipients("alice@example.com, ,ALICE@example.com, @Bob, @bob")).toEqual([
			"alice@example.com",
			"@Bob",
		]);
	});
});

describe("getActiveInviteSuggestionQuery", () => {
	it("extracts the active token from a comma-separated invite input", () => {
		expect(getActiveInviteSuggestionQuery("alice@example.com, dark")).toBe("dark");
	});

	it("supports @-prefixed active tokens", () => {
		expect(getActiveInviteSuggestionQuery("alice@example.com, @dark")).toBe("dark");
	});

	it("returns null when the active token is empty", () => {
		expect(getActiveInviteSuggestionQuery("alice@example.com, ")).toBeNull();
	});
});

describe("applyInviteSuggestion", () => {
	it("replaces the active token with the suggested login", () => {
		expect(applyInviteSuggestion("alice@example.com, da", "darketomaly")).toBe(
			"alice@example.com, darketomaly",
		);
	});

	it("preserves leading spacing on the active token", () => {
		expect(applyInviteSuggestion("alice@example.com,   da", "darketomaly")).toBe(
			"alice@example.com,   darketomaly",
		);
	});
});
