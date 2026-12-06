import { describe, expect, it } from "vitest";
import {
	buildGitHubAvatarUrl,
	dedupeCollaboratorLogins,
} from "./share-collaborators";

describe("buildGitHubAvatarUrl", () => {
	it("builds a github avatar URL from a login", () => {
		expect(buildGitHubAvatarUrl("darketomaly")).toBe(
			"https://github.com/darketomaly.png?size=64",
		);
	});

	it("URL-encodes reserved characters", () => {
		expect(buildGitHubAvatarUrl("team/name")).toBe(
			"https://github.com/team%2Fname.png?size=64",
		);
	});
});

describe("dedupeCollaboratorLogins", () => {
	it("normalizes and deduplicates collaborator logins", () => {
		expect(
			dedupeCollaboratorLogins(["@alice", " ALICE ", "bob", "bad.user", ""]),
		).toEqual(["alice", "bob"]);
	});
});
