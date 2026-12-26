import { describe, expect, it } from "vitest";
import { type Board, type OrganizerItem, getItemFallbackSize, ORGANIZER_HEADER_HEIGHT } from "./model";
import {
	getOrganizerBodyBounds,
	getOrganizerVerticalInsertIndex,
	layoutOrganizerItems,
	moveContainedItemToOrganizerIndex,
	resolveOrganizerForPoint,
} from "./organizer-layout";

function fixture() {
	const organizer: OrganizerItem = {
		id: "organizer", type: "organizer", title: "Tasks",
		x: 80, y: 80, width: 220, height: 266,
	};
	const board: Board = {
		id: "home", title: "Home", connections: [],
		items: [organizer, ...["first", "middle", "last"].map((id, index) => ({
			id, type: "note" as const, x: 90, y: 128 + index * 74,
			width: 200, height: 60, htmlContent: id, typingBold: false,
			parentOrganizerId: organizer.id,
		}))],
	};
	return { board, organizer };
}

describe("organizer drop targeting", () => {
	it("reports only real layout changes so empty-header growth and cleanup save without repeated writes", () => {
		const { board, organizer } = fixture();
		let headerHeight = 0;
		const layout = () => layoutOrganizerItems({
			board, organizerId: organizer.id, headerHeight: ORGANIZER_HEADER_HEIGHT,
			getElement: () => undefined,
			getItemFallbackSize: item => {
				const size = getItemFallbackSize(item);
				return { ...size, height: size.height + (item.id === "first" ? headerHeight : 0) };
			},
		});
		expect(layout()).toBe(false);
		headerHeight = 38;
		expect(layout()).toBe(true);
		expect(board.items.map(item => item.y)).toEqual([80, 128, 240, 314]);
		expect(organizer.height).toBe(304);
		expect(layout()).toBe(false);
		headerHeight = 0;
		expect(layout()).toBe(true);
		expect(board.items.map(item => item.y)).toEqual([80, 128, 202, 276]);
		expect(organizer.height).toBe(266);
		expect(layout()).toBe(false);
	});

	it.each([
		{ name: "first", pointerY: 123, expectedOrder: ["middle", "first", "last"] },
		{ name: "last", pointerY: 341, expectedOrder: ["first", "last", "middle"] },
	])("accepts the $name row's outer body padding without changing layout bounds", ({
		pointerY, expectedOrder,
	}) => {
		const { board, organizer } = fixture();
		expect(resolveOrganizerForPoint({ x: 190, y: pointerY }, board, ORGANIZER_HEADER_HEIGHT, "middle"))
			.toBe(organizer);
		const insertIndex = getOrganizerVerticalInsertIndex({
			pointerY,
			itemBounds: board.items.filter(item => item.type === "note").map(item => ({
				itemId: item.id, top: item.y, height: item.height ?? 60,
			})),
			excludeItemId: "middle",
		});
		moveContainedItemToOrganizerIndex({ board, organizerId: organizer.id, itemId: "middle", insertIndex });
		expect(board.items.filter(item => item.type === "note").map(item => item.id)).toEqual(expectedOrder);
		expect(getOrganizerBodyBounds(organizer, ORGANIZER_HEADER_HEIGHT)).toEqual({
			left: 90, top: 128, right: 290, bottom: 336,
		});
	});

	it.each([
		{ x: 190, y: 117 },
		{ x: 190, y: 347 },
		{ x: 79, y: 200 },
		{ x: 301, y: 200 },
		{ x: 85, y: 200 },
		{ x: 295, y: 200 },
	])("rejects header/outside drops at $x, $y", point => {
		const { board } = fixture();
		expect(resolveOrganizerForPoint(point, board, ORGANIZER_HEADER_HEIGHT, "middle")).toBeNull();
	});

	it("keeps overlapping organizer precedence and ignored-target behavior", () => {
		const { board, organizer } = fixture();
		const front: OrganizerItem = { ...organizer, id: "front" };
		board.items.push(front);
		const point = { x: 190, y: 123 };
		expect(resolveOrganizerForPoint(point, board, ORGANIZER_HEADER_HEIGHT)).toBe(front);
		expect(resolveOrganizerForPoint(point, board, ORGANIZER_HEADER_HEIGHT, front.id)).toBe(organizer);
	});
});
