import type { Connection, Point } from "./model";

interface ItemBounds extends Point {
	width: number;
	height: number;
}

interface EdgeAnchor extends Point {
	side: "top" | "right" | "bottom" | "left";
}

interface ConnectionLayout {
	connection: Connection;
	from: EdgeAnchor;
	to: EdgeAnchor;
}

const TARGET_SPACING = 16;
const TARGET_EDGE_INSET = 12;

function getCenter(bounds: ItemBounds): Point {
	return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

export function getClosestAnchor(bounds: ItemBounds, targetPoint: Point): EdgeAnchor {
	const center = getCenter(bounds);
	const dx = targetPoint.x - center.x;
	const dy = targetPoint.y - center.y;

	if (Math.abs(dx) * bounds.height >= Math.abs(dy) * bounds.width) {
		return {
			x: dx >= 0 ? bounds.x + bounds.width : bounds.x,
			y: center.y,
			side: dx >= 0 ? "right" : "left",
		};
	}

	return {
		x: center.x,
		y: dy >= 0 ? bounds.y + bounds.height : bounds.y,
		side: dy >= 0 ? "bottom" : "top",
	};
}

export function layoutConnections(
	connections: Connection[],
	itemBounds: ReadonlyMap<string, ItemBounds>,
): ConnectionLayout[] {
	const layouts: ConnectionLayout[] = [];
	const incoming = new Map<string, { bounds: ItemBounds; layouts: ConnectionLayout[] }>();

	for (const connection of connections) {
		const fromBounds = itemBounds.get(connection.fromItemId);
		const toBounds = itemBounds.get(connection.toItemId);
		if (!fromBounds || !toBounds) continue;

		const layout = {
			connection,
			from: getClosestAnchor(fromBounds, getCenter(toBounds)),
			to: getClosestAnchor(toBounds, getCenter(fromBounds)),
		};
		layouts.push(layout);
		const key = JSON.stringify([connection.toItemId, layout.to.side]);
		let group = incoming.get(key);
		if (!group) {
			group = { bounds: toBounds, layouts: [] };
			incoming.set(key, group);
		}
		group.layouts.push(layout);
	}

	for (const { bounds, layouts: group } of incoming.values()) {
		if (group.length < 2) continue;

		const horizontal = group[0].to.side === "top" || group[0].to.side === "bottom";
		const axis = horizontal ? "x" : "y";
		group.sort((a, b) => a.from[axis] - b.from[axis] || a.connection.id.localeCompare(b.connection.id));
		const length = horizontal ? bounds.width : bounds.height;
		const available = Math.max(0, length - 2 * TARGET_EDGE_INSET);
		const spacing = Math.min(TARGET_SPACING, available / (group.length - 1));
		for (const [index, layout] of group.entries()) {
			layout.to[axis] += (index - (group.length - 1) / 2) * spacing;
		}
	}

	return layouts;
}
