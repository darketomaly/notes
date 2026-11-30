import { describe, expect, it, vi } from "vitest";
import {
	NotesUserSuggestionsRequestError,
	createNotesUserSuggestionsClient,
} from "./user-suggestions-client";

describe("createNotesUserSuggestionsClient", () => {
	it("returns parsed suggestions for a successful response", async () => {
		const fetchMock = vi.fn(async () => {
			return new Response(
				JSON.stringify({
					query: "dark",
					suggestions: [
						{
							userId: 123,
							login: "darketomaly",
							avatarUrl: "https://avatars.githubusercontent.com/u/123?v=4",
							profileUrl: "https://github.com/darketomaly",
						},
					],
				}),
				{ status: 200 },
			);
		});
		const client = createNotesUserSuggestionsClient({
			apiBaseUrl: "https://api.example.com",
			fetchImpl: fetchMock,
		});

		const suggestions = await client.searchUsers("@dark");
		expect(suggestions).toEqual([
			{
				userId: 123,
				login: "darketomaly",
				avatarUrl: "https://avatars.githubusercontent.com/u/123?v=4",
				profileUrl: "https://github.com/darketomaly",
			},
		]);
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it("returns no suggestions for short queries without a fetch call", async () => {
		const fetchMock = vi.fn();
		const client = createNotesUserSuggestionsClient({
			apiBaseUrl: "https://api.example.com",
			fetchImpl: fetchMock,
		});

		const suggestions = await client.searchUsers("d");
		expect(suggestions).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("throws a request error when backend response is not ok", async () => {
		const fetchMock = vi.fn(async () => {
			return new Response(
				JSON.stringify({
					error: "lookup_unavailable",
					message: "User lookup is unavailable right now.",
				}),
				{ status: 503 },
			);
		});
		const client = createNotesUserSuggestionsClient({
			apiBaseUrl: "https://api.example.com",
			fetchImpl: fetchMock,
		});

		await expect(client.searchUsers("dark")).rejects.toEqual(
			expect.objectContaining<Partial<NotesUserSuggestionsRequestError>>({
				name: "NotesUserSuggestionsRequestError",
				status: 503,
				message: "User lookup is unavailable right now.",
			}),
		);
	});
});
