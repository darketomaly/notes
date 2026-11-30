import { describe, expect, it } from "vitest";
import { parseInviteRecipients } from "./share-invite-controls";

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
