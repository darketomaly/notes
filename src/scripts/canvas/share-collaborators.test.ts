import { describe, expect, it } from "vitest";
import {
	buildGitHubAvatarUrl,
	mapEffectiveCollaborator,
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

describe("collaborator profile", () => {
	it("keeps a legacy principal without inventing a GitHub login or avatar", () => {
		const profile = mapEffectiveCollaborator({
			principalUserId: 8, principalLogin: null, principalAvatarUrl: null,
			effectiveRole: "viewer", grants: [],
		});
		expect(profile.displayName).toBe("GitHub user 8");
		expect(profile.avatarUrl).toBeNull();
		expect(profile.principalLogin).toBeNull();
	});
});
