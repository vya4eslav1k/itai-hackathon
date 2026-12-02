import { useMemo, useState } from "react";

export const truckColors = ["#dc2626", "#2563eb", "#16a34a", "#d97706", "#7c3aed"];

const fixturePositions = {
    A: [0.0, 0.42],
    X: [1.0, 0.42],
    D: [2.0, 0.42],
    C: [1.5, -0.67],
    B: [0.6, 0.96],
};

function edgeKey(a, b) {
    return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function computePoints(nodes, width, height, padX, padY) {
    const coords = nodes.map((node, index) => {
        if (node.x_km != null && node.y_km != null) {
            return [node.x_km, node.y_km];
        }
        if (fixturePositions[node.id]) {
            return fixturePositions[node.id];
        }
        const angle = (2 * Math.PI * index) / nodes.length;
        return [Math.cos(angle), Math.sin(angle)];
    });
    const xs = coords.map(([x]) => x);
    const ys = coords.map(([, y]) => y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const spanX = Math.max(Math.max(...xs) - minX, 0.01);
    const spanY = Math.max(Math.max(...ys) - minY, 0.01);
    const scale = Math.min((width - padX * 2) / spanX, (height - padY * 2) / spanY);
    const ox = (width - spanX * scale) / 2 - minX * scale;
    const oy = (height - spanY * scale) / 2 - minY * scale;
    return new Map(
        nodes.map((node, index) => [
            node.id,
            { x: coords[index][0] * scale + ox, y: coords[index][1] * scale + oy },
        ]),
    );
}

function edgeLabelOffset(uKey) {
    if (uKey === "C|X") return { dx: -12, dy: -2, anchor: "end" };
    if (uKey === "C|D") return { dx: 12, dy: -2, anchor: "start" };
    if (uKey === "B|D") return { dx: 10, dy: 16, anchor: "start" };
    if (uKey === "D|X") return { dx: 0, dy: -16, anchor: "middle" };
    return { dx: 0, dy: -12, anchor: "middle" };
}

function stationLabelPosition(nodeId, point, width) {
    if (nodeId === "A") return { x: point.x, y: point.y - 16, anchor: "middle" };
    if (nodeId === "B") return { x: point.x - 14, y: point.y + 4, anchor: "end" };
    if (nodeId === "D") return { x: point.x + 14, y: point.y - 6, anchor: "start" };
    const fitsRight = point.x < width - 110;
    return { x: point.x + (fitsRight ? 13 : -13), y: point.y - 10, anchor: fitsRight ? "start" : "end" };
}

export function ScenarioMap({ scenario, result, minute, stock, closed, selection, onSelectRoad }) {
    const [hoveredKey, setHoveredKey] = useState("");
    const width = 640;
    const height = 400;
    const compact = scenario.stations.length > 10;
    const showEdgeWeights = scenario.nodes.length <= 6 && scenario.edges.length <= 16;

    const points = useMemo(
        () => computePoints(scenario.nodes, width, height, compact ? 42 : 84, compact ? 36 : 52),
        [scenario.nodes, compact],
    );

    const edgeMap = useMemo(
        () => new Map(scenario.edges.map((edge) => [edge.id, edge])),
        [scenario.edges],
    );

    const undirectedEdges = useMemo(() => {
        const grouped = new Map();
        for (const edge of scenario.edges) {
            const key = edgeKey(edge.from, edge.to);
            if (!grouped.has(key)) {
                grouped.set(key, { key, primary: edge, ids: [] });
            }
            grouped.get(key).ids.push(edge.id);
        }
        return [...grouped.values()];
    }, [scenario.edges]);

    const selectedKey = useMemo(() => {
        const edge = edgeMap.get(selection);
        return edge ? edgeKey(edge.from, edge.to) : "";
    }, [edgeMap, selection]);

    const routeSegments = useMemo(() => {
        const perEdge = new Map();
        result.trucks.forEach((trace, vanIndex) => {
            const color = truckColors[vanIndex % truckColors.length];
            const byUndirected = new Map();
            for (const movement of trace.movements) {
                if (movement.depart_minute > minute) {
                    break;
                }
                const edge = edgeMap.get(movement.edge_id);
                if (!edge) {
                    continue;
                }
                const span = Math.max(movement.arrive_minute - movement.depart_minute, 0.001);
                const ratio = Math.min(1, (minute - movement.depart_minute) / span);
                const uKey = edgeKey(edge.from, edge.to);
                const existing = byUndirected.get(uKey);
                if (!existing || ratio >= existing.ratio) {
                    byUndirected.set(uKey, {
                        key: `${trace.truck_id}-${uKey}`,
                        vanIndex,
                        color,
                        from: edge.from,
                        to: edge.to,
                        ratio,
                    });
                }
            }
            for (const [uKey, segment] of byUndirected) {
                const list = perEdge.get(uKey) ?? [];
                list.push(segment);
                perEdge.set(uKey, list);
            }
        });

        const rendered = [];
        for (const segments of perEdge.values()) {
            segments.sort((a, b) => a.vanIndex - b.vanIndex);
            const count = segments.length;
            for (let slot = 0; slot < count; slot++) {
                const seg = segments[slot];
                const a = points.get(seg.from);
                const b = points.get(seg.to);
                if (!a || !b) {
                    continue;
                }
                const cFrom = seg.from < seg.to ? a : b;
                const cTo = seg.from < seg.to ? b : a;
                const dx = cTo.x - cFrom.x;
                const dy = cTo.y - cFrom.y;
                const len = Math.hypot(dx, dy) || 1;
                const nx = -dy / len;
                const ny = dx / len;
                const spacing = compact ? 3.2 : 4.4;
                const offset = (slot - (count - 1) / 2) * spacing;
                rendered.push({
                    key: seg.key,
                    x1: a.x + nx * offset,
                    y1: a.y + ny * offset,
                    x2: a.x + (b.x - a.x) * seg.ratio + nx * offset,
                    y2: a.y + (b.y - a.y) * seg.ratio + ny * offset,
                    color: seg.color,
                    strokeWidth: count > 1 ? (compact ? 2.4 : 3) : compact ? 3 : 3.6,
                });
            }
        }
        return rendered;
    }, [result.trucks, minute, edgeMap, points, compact]);

    const closedSegments = useMemo(() => {
        const seen = new Set();
        const segments = [];
        for (const id of closed) {
            const edge = edgeMap.get(id);
            if (!edge) {
                continue;
            }
            const key = edgeKey(edge.from, edge.to);
            if (seen.has(key)) {
                continue;
            }
            seen.add(key);
            const a = points.get(edge.from);
            const b = points.get(edge.to);
            if (a && b) {
                segments.push({ key, a, b });
            }
        }
        return segments;
    }, [closed, edgeMap, points]);

    const stationNodeSet = useMemo(
        () => new Set(scenario.stations.map((station) => station.node_id)),
        [scenario.stations],
    );

    const vanPositions = useMemo(() => {
        const base = result.trucks.map((trace, index) => {
            const truck = scenario.trucks.find((item) => item.id === trace.truck_id);
            let nodeId = truck.start_node_id;
            let pos = points.get(truck.start_node_id);
            let parked = true;
            for (const movement of trace.movements) {
                if (movement.depart_minute > minute) {
                    break;
                }
                const edge = edgeMap.get(movement.edge_id);
                if (!edge) {
                    continue;
                }
                const from = points.get(edge.from);
                const to = points.get(edge.to);
                const span = Math.max(movement.arrive_minute - movement.depart_minute, 0.001);
                const ratio = Math.min(1, (minute - movement.depart_minute) / span);
                pos = { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
                parked = ratio >= 0.999;
                nodeId = parked ? edge.to : null;
            }
            const anchor = pos;
            const offsetParked = !compact && parked && nodeId !== null && stationNodeSet.has(nodeId);
            const drawPos = offsetParked
                ? { x: pos.x + 24 + (index % 2) * 4, y: pos.y + 22 }
                : pos;
            return {
                id: trace.truck_id,
                pos: drawPos,
                anchor,
                offsetParked,
                color: truckColors[index % truckColors.length],
            };
        });

        const buckets = new Map();
        for (const van of base) {
            const key = `${Math.round(van.pos.x / 4)}:${Math.round(van.pos.y / 4)}`;
            const list = buckets.get(key) ?? [];
            list.push(van);
            buckets.set(key, list);
        }
        for (const group of buckets.values()) {
            if (group.length < 2) {
                continue;
            }
            const spread = compact ? 10 : 14;
            group.forEach((van, slot) => {
                const angle = (2 * Math.PI * slot) / group.length - Math.PI / 4;
                van.pos = {
                    x: van.pos.x + Math.cos(angle) * spread,
                    y: van.pos.y + Math.sin(angle) * spread,
                };
            });
        }
        return base;
    }, [result.trucks, scenario.trucks, minute, points, edgeMap, compact, stationNodeSet]);

    const patternId = `rt-grid-${scenario.id}`;

    return (
        <svg
            viewBox={`0 0 ${width} ${height}`}
            className="rt-map-svg"
            role="img"
            aria-label={`Route graph for ${scenario.id}`}
        >
            <defs>
                <pattern id={patternId} width="24" height="24" patternUnits="userSpaceOnUse">
                    <path d="M 24 0 L 0 0 0 24" fill="none" stroke="#f0f0f2" strokeWidth="1" />
                </pattern>
            </defs>
            <rect width={width} height={height} fill={`url(#${patternId})`} />

            {undirectedEdges.map(({ key, primary, ids }) => {
                const a = points.get(primary.from);
                const b = points.get(primary.to);
                if (!a || !b) {
                    return null;
                }
                const isClosed = ids.some((id) => closed.has(id));
                const isSelected = key === selectedKey;
                const isHovered = key === hoveredKey && !isClosed;
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                const minutes = primary.travel_minutes?.[scenario.period];
                const labelText =
                    showEdgeWeights && minutes != null
                        ? `${primary.distance_km.toFixed(1)} km, ${Number(minutes.toFixed(1))}m`
                        : null;
                const offset = labelText ? edgeLabelOffset(key) : null;
                const roadLabel = [primary.from, primary.to].sort().join(" - ");

                return (
                    <g key={key}>
                        {(isSelected || isHovered) && !isClosed && (
                            <line
                                x1={a.x}
                                y1={a.y}
                                x2={b.x}
                                y2={b.y}
                                stroke={isSelected ? "rgba(220, 38, 38, 0.24)" : "rgba(23, 23, 23, 0.12)"}
                                strokeWidth={compact ? 10 : 12}
                                strokeLinecap="round"
                            />
                        )}
                        <line
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke={isSelected && !isClosed ? "#dc2626" : "#d4d4d8"}
                            strokeWidth={isSelected && !isClosed ? (compact ? 2.8 : 3.2) : compact ? 2 : 2.5}
                            strokeLinecap="round"
                        />
                        {labelText && (
                            <text
                                x={mx + offset.dx}
                                y={my + offset.dy}
                                textAnchor={offset.anchor}
                                fontSize="11"
                                fontWeight="450"
                                fill="#71717a"
                                fontFamily="var(--font-mono), monospace"
                            >
                                {labelText}
                            </text>
                        )}
                        {!isClosed && onSelectRoad && (
                            <line
                                x1={a.x}
                                y1={a.y}
                                x2={b.x}
                                y2={b.y}
                                stroke="transparent"
                                strokeWidth="14"
                                className="rt-map-hit"
                                onMouseEnter={() => setHoveredKey(key)}
                                onMouseLeave={() => setHoveredKey((current) => (current === key ? "" : current))}
                                onClick={() => onSelectRoad(primary.id)}
                            >
                                <title>
                                    {`${roadLabel} (${primary.distance_km.toFixed(2)} km${minutes != null ? `, ${minutes.toFixed(1)} min` : ""}) — click to select for closure`}
                                </title>
                            </line>
                        )}
                    </g>
                );
            })}

            {routeSegments.map((seg) => (
                <line
                    key={seg.key}
                    x1={seg.x1}
                    y1={seg.y1}
                    x2={seg.x2}
                    y2={seg.y2}
                    stroke={seg.color}
                    strokeWidth={seg.strokeWidth}
                    strokeLinecap="round"
                    opacity={0.94}
                    pointerEvents="none"
                />
            ))}

            {closedSegments.map(({ key, a, b }) => {
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                return (
                    <g key={key} pointerEvents="none">
                        <line
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke="#dc2626"
                            strokeWidth={compact ? 3.5 : 4}
                            strokeDasharray="7 5"
                            strokeLinecap="round"
                        />
                        <circle
                            cx={mx}
                            cy={my}
                            r={compact ? 8 : 10}
                            fill="#fef2f2"
                            stroke="#dc2626"
                            strokeWidth="1.5"
                        />
                        <line
                            x1={mx - 3.5}
                            y1={my - 3.5}
                            x2={mx + 3.5}
                            y2={my + 3.5}
                            stroke="#dc2626"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                        />
                        <line
                            x1={mx + 3.5}
                            y1={my - 3.5}
                            x2={mx - 3.5}
                            y2={my + 3.5}
                            stroke="#dc2626"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                        />
                    </g>
                );
            })}

            {scenario.nodes.map((node) => {
                if (stationNodeSet.has(node.id)) {
                    return null;
                }
                const point = points.get(node.id);
                if (!point) {
                    return null;
                }
                return (
                    <g key={node.id} pointerEvents="none">
                        <circle
                            cx={point.x}
                            cy={point.y}
                            r={compact ? 3.5 : 4.5}
                            fill="#ffffff"
                            stroke="#a1a1aa"
                            strokeWidth="1.5"
                        />
                        {!compact && (
                            <text
                                x={point.x}
                                y={node.id === "C" ? point.y - 12 : point.y + 25}
                                textAnchor="middle"
                                fontSize="12"
                                fontWeight="500"
                                fill="#71717a"
                                fontFamily="var(--font-mono), monospace"
                            >
                                {node.id}
                            </text>
                        )}
                    </g>
                );
            })}

            {scenario.stations.map((station) => {
                const point = points.get(station.node_id);
                if (!point) {
                    return null;
                }
                const currentStock = stock[station.id];
                const diff = currentStock - station.target;
                const stroke = diff === 0 ? "#71717a" : diff > 0 ? "#16a34a" : "#dc2626";
                const fill = diff === 0 ? "#ffffff" : diff > 0 ? "#f0fdf4" : "#fef2f2";
                const labelPos = !compact ? stationLabelPosition(station.node_id, point, width) : null;
                return (
                    <g key={station.id}>
                        <circle
                            cx={point.x}
                            cy={point.y}
                            r={compact ? 5.5 : 8}
                            fill={fill}
                            stroke={stroke}
                            strokeWidth="2.2"
                        >
                            <title>{`${station.id} (${station.node_id}): ${currentStock}/${station.target}`}</title>
                        </circle>
                        {labelPos && (
                            <text
                                x={labelPos.x}
                                y={labelPos.y}
                                textAnchor={labelPos.anchor}
                                fontSize="12.5"
                                fontWeight="550"
                                fill="#18181b"
                                fontFamily="var(--font-sans), sans-serif"
                                pointerEvents="none"
                            >
                                {`${station.id} ${currentStock}/${station.target}`}
                            </text>
                        )}
                    </g>
                );
            })}

            {vanPositions.map(({ id, pos, anchor, offsetParked, color }) => (
                <g key={id} pointerEvents="none">
                    {offsetParked && (
                        <line
                            x1={anchor.x}
                            y1={anchor.y}
                            x2={pos.x}
                            y2={pos.y}
                            stroke={color}
                            strokeWidth="1.5"
                            strokeDasharray="3 3"
                            opacity={0.75}
                        />
                    )}
                    <g transform={`translate(${pos.x}, ${pos.y})`}>
                        <circle
                            r={compact ? 9.5 : 12.5}
                            fill={color}
                            stroke="#ffffff"
                            strokeWidth="2.5"
                        />
                        <text
                            y={compact ? 3 : 3.8}
                            textAnchor="middle"
                            fontSize={compact ? "8.5" : "10.5"}
                            fontWeight="600"
                            fill="#ffffff"
                            fontFamily="var(--font-mono), monospace"
                        >
                            {id}
                        </text>
                    </g>
                </g>
            ))}
        </svg>
    );
}
