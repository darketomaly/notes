import { describe, expect, it } from "vitest";
import { getClosestAnchor, layoutConnections } from "./connection-layout";

describe("connection layout", () => {
	it("routes the staggered wide notes from the source bottom to the target top", () => {
		const connection = { id: "edge", fromItemId: "source", toItemId: "target" };
		const layouts = layoutConnections([connection], new Map([
			["source", { x: 944, y: 390, width: 383, height: 60 }],
			["target", { x: 671, y: 491, width: 378, height: 270 }],
		]));
		expect(layouts).toEqual([{
			connection,
			from: { x: 1135.5, y: 450, side: "bottom" },
			to: { x: 860, y: 491, side: "top" },
		}]);
	});

	it.each([
		{ width: 400, height: 60, point: { x: -100, y: 150 }, side: "bottom" },
		{ width: 400, height: 60, point: { x: 500, y: -90 }, side: "top" },
		{ width: 60, height: 400, point: { x: 150, y: -100 }, side: "right" },
		{ width: 60, height: 400, point: { x: -90, y: 500 }, side: "left" },
	])("uses rectangular dimensions for $side anchors, including drafts", ({ width, height, point, side }) => {
		expect(getClosestAnchor({ x: 0, y: 0, width, height }, point).side).toBe(side);
	});

	it.each(["top", "bottom", "left", "right"] as const)(
		"centers incoming %s endpoints in source order without moving other sides or targets",
		side => {
			const horizontal = side === "top" || side === "bottom";
			const near = side === "top" || side === "left";
			const bounds = new Map([
				["target", { x: 200, y: 200, width: 100, height: 100 }],
				["other", { x: 200, y: 200, width: 100, height: 100 }],
				...["a", "b", "c"].map((id, index) => [id, {
					x: horizontal ? 200 + index * 40 : near ? 0 : 480,
					y: horizontal ? near ? 0 : 480 : 200 + index * 40,
					width: 20, height: 20,
				}] as const),
				["opposite", {
					x: horizontal ? 240 : near ? 480 : 0,
					y: horizontal ? near ? 480 : 0 : 240,
					width: 20, height: 20,
				}],
			]);
			const connections = ["c", "a", "b"].map(id => ({
				id, fromItemId: id, toItemId: "target",
			})).concat([
				{ id: "opposite-edge", fromItemId: "opposite", toItemId: "target" },
				{ id: "other-edge", fromItemId: "a", toItemId: "other" },
			]);
			const before = structuredClone(connections);
			const layouts = layoutConnections(connections, bounds);
			for (const [index, id] of ["a", "b", "c"].entries()) {
				const layout = layouts.find(layout => layout.connection.id === id);
				const position = 234 + index * 16;
				expect(layout?.to).toEqual({
					x: horizontal ? position : near ? 200 : 300,
					y: horizontal ? near ? 200 : 300 : position,
					side,
				});
			}
			const axis = horizontal ? "x" : "y";
			expect(layouts.find(layout => layout.connection.id === "opposite-edge")?.to[axis]).toBe(250);
			expect(layouts.find(layout => layout.connection.id === "other-edge")?.to[axis]).toBe(250);
			expect(layoutConnections([...connections].reverse(), bounds).reverse()).toEqual(layouts);
			expect(connections).toEqual(before);
		},
	);

	it("compresses dense endpoints inside the side inset and recenters after removal", () => {
		const bounds = new Map([
			["target", { x: 200, y: 200, width: 46, height: 80 }],
			...Array.from({ length: 6 }, (_, index) => [`source-${index}`, {
				x: 190 + index * 8, y: 0, width: 20, height: 20,
			}] as const),
		]);
		const connections = Array.from({ length: 6 }, (_, index) => ({
			id: String(index), fromItemId: `source-${index}`, toItemId: "target",
		}));
		const layouts = layoutConnections(connections, bounds);
		for (const [index, layout] of layouts.entries()) {
			expect(layout.to.side).toBe("top");
			expect(layout.to.y).toBe(200);
			expect(layout.to.x).toBeCloseTo(212 + index * 4.4);
		}
		expect(layouts.reduce((sum, layout) => sum + layout.to.x, 0) / layouts.length).toBeCloseTo(223);

		bounds.delete("source-0");
		const retained = layoutConnections([connections[0], connections[1], connections[5]], bounds);
		expect(retained.map(layout => layout.to.x)).toEqual([215, 231]);
		expect(layoutConnections([connections[5]], bounds)[0].to.x).toBe(223);
	});

	it("uses connection identity to break equal-source ties consistently", () => {
		const connections = ["c", "b", "a"].map(id => ({ id, fromItemId: "source", toItemId: "target" }));
		const bounds = new Map([
			["source", { x: 200, y: 0, width: 100, height: 50 }],
			["target", { x: 200, y: 200, width: 100, height: 50 }],
		]);
		expect(layoutConnections(connections, bounds).map(layout => layout.to.x)).toEqual([266, 250, 234]);
	});
});
