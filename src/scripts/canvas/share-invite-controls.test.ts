import { describe, expect, it } from "vitest";
import {
	appendSuggestedInvitee,
	mergeInviteRecipients,
	normalizeGitHubLogin,
	parseInviteRecipients,
} from "./share-invite-chips";
import {
	getActiveInviteSuggestionQuery,
	getNextInviteSuggestionIndex,
} from "./share-invite-suggestions";

describe("normalizeGitHubLogin", () => {
	it("normalizes @-prefixed usernames", () => {
		expect(normalizeGitHubLogin(" @darketomaly ")).toBe("darketomaly");
	});

	it("rejects invalid usernames", () => {
		expect(normalizeGitHubLogin("bad.user")).toBeNull();
		expect(normalizeGitHubLogin("-bad")).toBeNull();
		expect(normalizeGitHubLogin("bad-")).toBeNull();
		expect(normalizeGitHubLogin("bad--name")).toBeNull();
	});
});

describe("parseInviteRecipients", () => {
	it("parses comma-separated GitHub usernames", () => {
		expect(parseInviteRecipients("@alice, bob , carol")).toEqual(["alice", "bob", "carol"]);
	});

	it("drops invalid and duplicate usernames", () => {
		expect(parseInviteRecipients("@alice, bad.user,ALICE,@ALICE,bob")).toEqual([
			"alice",
			"bob",
		]);
	});
});

describe("getActiveInviteSuggestionQuery", () => {
	it("extracts the active token from comma-separated input", () => {
		expect(getActiveInviteSuggestionQuery("alice, @dar")).toBe("dar");
	});

	it("returns null for invalid or empty active tokens", () => {
		expect(getActiveInviteSuggestionQuery("alice, ")).toBeNull();
		expect(getActiveInviteSuggestionQuery("alice, bad.user")).toBeNull();
	});
});

describe("getNextInviteSuggestionIndex", () => {
	it("cycles forward through suggestions with wrap-around", () => {
		expect(getNextInviteSuggestionIndex(0, 3, 1)).toBe(1);
		expect(getNextInviteSuggestionIndex(2, 3, 1)).toBe(0);
	});

	it("cycles backward through suggestions with wrap-around", () => {
		expect(getNextInviteSuggestionIndex(2, 3, -1)).toBe(1);
		expect(getNextInviteSuggestionIndex(0, 3, -1)).toBe(2);
	});

	it("starts at boundary when there is no active suggestion", () => {
		expect(getNextInviteSuggestionIndex(-1, 3, 1)).toBe(0);
		expect(getNextInviteSuggestionIndex(-1, 3, -1)).toBe(2);
	});

	it("returns null when there are no suggestions", () => {
		expect(getNextInviteSuggestionIndex(0, 0, 1)).toBeNull();
	});
});

describe("mergeInviteRecipients", () => {
	it("merges typed usernames into selected invitees without duplicates", () => {
		expect(mergeInviteRecipients(["alice"], " @alice, bob ").invitees).toEqual(["alice", "bob"]);
	});

	it("reports invalid typed usernames", () => {
		const merged = mergeInviteRecipients(["alice"], "bob,bad.user");
		expect(merged.invitees).toEqual(["alice", "bob"]);
		expect(merged.hasInvalid).toBe(true);
	});
});

describe("appendSuggestedInvitee", () => {
	it("adds suggestion without mutating existing invitees", () => {
		const existing = ["alice"];
		expect(appendSuggestedInvitee(existing, "bob")).toEqual(["alice", "bob"]);
		expect(existing).toEqual(["alice"]);
	});

	it("does not duplicate existing invitees", () => {
		expect(appendSuggestedInvitee(["alice"], "@ALICE")).toEqual(["alice"]);
	});

	it("ignores invalid suggestions", () => {
		expect(appendSuggestedInvitee(["alice"], "bad.user")).toEqual(["alice"]);
	});
});
