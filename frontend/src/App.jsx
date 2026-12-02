import { useEffect, useMemo, useRef, useState } from "react";
import { ScenarioMap, truckColors } from "./ScenarioMap.jsx";

const periodNames = {
    morning: "Morning",
    daytime: "Daytime",
    evening: "Evening",
    night: "Night",
};

const scenarioGroups = [
    ["Edge", "edge_"],
    ["Easy", "easy_"],
    ["Medium", "medium_"],
    ["Hard", "hard_"],
];

const speedOptions = [1, 4, 10];
const formatNum = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1, minimumFractionDigits: 1 });

function plural(count, singular, pluralForm = `${singular}s`) {
    return `${count} ${count === 1 ? singular : pluralForm}`;
}

function PlayIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <polygon points="6 4 20 12 6 20 6 4" />
        </svg>
    );
}

function PauseIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
            <rect x="6" y="4" width="4" height="16" rx="1" />
            <rect x="14" y="4" width="4" height="16" rx="1" />
        </svg>
    );
}

function ReplayIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
        </svg>
    );
}

function BanIcon() {
    return (
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <path d="m4.9 4.9 14.2 14.2" />
        </svg>
    );
}

function AlertIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
        </svg>
    );
}

function CheckIcon() {
    return (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="20 6 9 17 4 12" />
        </svg>
    );
}

async function readJson(path, options) {
    const response = await fetch(path, options);
    if (!response.ok) {
        let detail = "The server could not run this scenario.";
        try {
            const body = await response.json();
            if (body?.error) {
                detail = body.error;
            }
        } catch {
            detail = "The server could not run this scenario.";
        }
        throw new Error(detail);
    }
    return response.json();
}

function playbackState(scenario, result, minute) {
    const stock = Object.fromEntries(scenario.stations.map((station) => [station.id, station.available]));
    const edges = new Map(scenario.edges.map((edge) => [edge.id, edge]));
    let distance = 0;
    for (const truck of result.trucks) {
        for (const visit of truck.visits) {
            if (visit.at_minute <= minute) {
                stock[visit.station_id] += visit.drop - visit.pickup;
            }
        }
        for (const movement of truck.movements) {
            if (movement.depart_minute > minute) {
                break;
            }
            const span = Math.max(movement.arrive_minute - movement.depart_minute, 0.001);
            const elapsed = Math.min(minute, movement.arrive_minute) - movement.depart_minute;
            distance += (edges.get(movement.edge_id).distance_km * elapsed) / span;
        }
    }

    const remaining = scenario.stations.reduce(
        (total, station) => total + Math.max(0, station.target - stock[station.id]),
        0,
    );
    const closed = new Set(
        result.closures
            .filter((closure) => closure.at_minute <= minute)
            .flatMap((closure) => closure.edge_ids),
    );
    return { stock, distance, remaining, closed };
}

function eventLog(result) {
    const closures = result.closures.map((closure) => ({
        minute: closure.at_minute,
        label: "Road closed",
        detail: closure.edge_ids.join(", "),
        kind: "closure",
    }));
    const reroutes = result.reroutes.map((reroute) => ({
        minute: reroute.at_minute,
        label: reroute.new_edge_ids.length
            ? `${reroute.truck_id} rerouted`
            : `${reroute.truck_id} blocked`,
        detail: reroute.new_edge_ids.join(" -> ") || `Stuck at ${reroute.node_id}`,
        kind: reroute.new_edge_ids.length ? "reroute" : "closure",
    }));
    const reassignments = (result.reassignments ?? []).map((assignment) => ({
        minute: assignment.at_minute,
        label: `${assignment.to_truck_id} took over`,
        detail: `${assignment.from_truck_id} -> ${assignment.to_truck_id}, ${assignment.station_id}`,
        kind: "takeover",
    }));
    return [...closures, ...reroutes, ...reassignments].sort((a, b) => a.minute - b.minute);
}

function formatEdgeChain(edges) {
    if (!edges.length) {
        return "At station";
    }
    if (edges.length <= 2) {
        return edges.join(", ");
    }
    return `${edges[0]} ... ${edges[edges.length - 1]}`;
}

function RouteTable({ truck, route, minute }) {
    if (!truck.visits.length) {
        return (
            <div className="rt-route-empty">
                {truck.failure ? (
                    <div className="rt-inline-alert" role="alert">
                        <AlertIcon />
                        <span>{truck.failure}</span>
                    </div>
                ) : (
                    <p className="rt-empty">No stops assigned.</p>
                )}
            </div>
        );
    }

    let firstMovement = 0;
    const rows = truck.visits.map((visit, index) => {
        const edges = route.stops[index]?.edge_ids ?? [];
        const movements = truck.movements.slice(firstMovement, firstMovement + edges.length);
        const drivingTime = movements.reduce(
            (time, movement) => time + (movement.arrive_minute - movement.depart_minute),
            0,
        );
        firstMovement += edges.length;
        return { visit, edges, drivingTime };
    });

    return (
        <div className="rt-route-wrap">
            {truck.failure && (
                <div className="rt-inline-alert" role="alert">
                    <AlertIcon />
                    <span>{truck.failure}</span>
                </div>
            )}
            <div className="rt-table-scroll">
                <table className="rt-table">
                    <thead>
                        <tr>
                            <th>Stop</th>
                            <th>Load</th>
                            <th>{`${truck.truck_id} route`}</th>
                            <th className="rt-num">Min</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map(({ visit, edges, drivingTime }, index) => {
                            const visited = visit.at_minute <= minute + 1e-6;
                            const isPickup = visit.pickup > 0;
                            return (
                                <tr key={`${visit.station_id}-${index}`} className={visited ? "rt-row-visited" : undefined}>
                                    <th>
                                        <code className="rt-code">{visit.station_id}</code>
                                    </th>
                                    <td className={isPickup ? "rt-delta-pos" : "rt-delta-neg"}>
                                        {isPickup ? `+${visit.pickup}` : `-${visit.drop}`}
                                    </td>
                                    <td title={edges.length ? `${edges.join(" -> ")} (${formatNum.format(drivingTime)} min)` : "At station"}>
                                        <span className="rt-mono-cell">{formatEdgeChain(edges)}</span>
                                    </td>
                                    <td className="rt-num">{formatNum.format(visit.at_minute)}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

export function App() {
    const [scenarios, setScenarios] = useState([]);
    const [scenarioId, setScenarioId] = useState("");
    const [playback, setPlayback] = useState(null);
    const [minute, setMinute] = useState(0);
    const [playing, setPlaying] = useState(false);
    const [speed, setSpeed] = useState(1);
    const [selectedRoad, setSelectedRoad] = useState("");
    const [selectedTruck, setSelectedTruck] = useState("");
    const [interventions, setInterventions] = useState([]);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState("");
    const activeRequest = useRef(null);
    const retryAction = useRef(null);

    const duration = playback
        ? Math.max(
              playback.result.makespan_minutes,
              ...playback.result.closures.map((closure) => closure.at_minute),
              1,
          )
        : 1;

    async function simulate(id, closures = [], preserveTime = false) {
        activeRequest.current?.abort();
        const controller = new AbortController();
        activeRequest.current = controller;
        retryAction.current = () => simulate(id, closures, preserveTime);
        setPlaying(false);
        setBusy(true);
        setError("");
        try {
            const data = await readJson("/api/simulate", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ scenario_id: id, closures }),
                signal: controller.signal,
            });
            setPlayback(data);
            setScenarioId(id);
            setInterventions(closures);
            if (!preserveTime) {
                setMinute(0);
                setSelectedRoad("");
                setSelectedTruck(data.result.trucks[0]?.truck_id ?? "");
            } else {
                setSelectedRoad("");
            }
        } catch (problem) {
            if (!controller.signal.aborted) {
                setError(problem.message);
            }
        } finally {
            if (!controller.signal.aborted) {
                setBusy(false);
            }
        }
    }

    async function loadScenarios() {
        activeRequest.current?.abort();
        const controller = new AbortController();
        activeRequest.current = controller;
        retryAction.current = loadScenarios;
        setBusy(true);
        setError("");
        try {
            const data = await readJson("/api/scenarios", { signal: controller.signal });
            setScenarios(data.scenarios);
            simulate(data.default_scenario);
        } catch (problem) {
            if (!controller.signal.aborted) {
                setError(problem.message);
                setBusy(false);
            }
        }
    }

    useEffect(() => {
        loadScenarios();
        return () => activeRequest.current?.abort();
    }, []);

    useEffect(() => {
        if (!playing) {
            return;
        }
        let last = performance.now();
        let animation;
        function tick(now) {
            const delta = ((now - last) * speed) / 1000;
            last = now;
            setMinute((time) => Math.min(duration, time + delta));
            animation = requestAnimationFrame(tick);
        }
        animation = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(animation);
    }, [playing, speed, duration]);

    useEffect(() => {
        if (minute >= duration) {
            setPlaying(false);
        }
    }, [minute, duration]);

    const current = useMemo(
        () => (playback ? playbackState(playback.scenario, playback.result, minute) : null),
        [playback, minute],
    );
    const events = useMemo(() => (playback ? eventLog(playback.result) : []), [playback]);
    const visibleEvents = useMemo(
        () => events.filter((event) => event.minute <= minute + 1e-6),
        [events, minute],
    );

    const roads = useMemo(() => {
        const byEndpoints = new Map();
        for (const edge of playback?.scenario.edges ?? []) {
            const key = [edge.from, edge.to].sort().join(" - ");
            if (!byEndpoints.has(key)) {
                byEndpoints.set(key, { label: key, id: edge.id, edges: [] });
            }
            byEndpoints.get(key).edges.push(edge.id);
        }
        return [...byEndpoints.values()].sort((first, second) =>
            first.label.localeCompare(second.label, undefined, { numeric: true }),
        );
    }, [playback]);

    const reachedEnd = minute >= duration - 1e-6;
    const road = roads.find((candidate) => candidate.id === selectedRoad || candidate.edges.includes(selectedRoad));
    const canClose = Boolean(
        road &&
            current &&
            !road.edges.some((id) => current.closed.has(id)) &&
            minute < playback.scenario.deadline_minutes,
    );

    const activeTruckIndex = playback
        ? Math.max(
              0,
              playback.result.trucks.findIndex((truck) => truck.truck_id === selectedTruck),
          )
        : 0;
    const activeTruck = playback?.result.trucks[activeTruckIndex] ?? null;
    const activeRoute = playback?.result.solution.routes[activeTruckIndex] ?? null;
    const pct = Math.min(100, (minute / duration) * 100);
    const closureMarkers = useMemo(() => {
        if (!playback) {
            return [];
        }
        const unique = [...new Set(playback.result.closures.map((c) => c.at_minute))];
        return unique.map((at) => ({ at, pct: Math.min(100, (at / duration) * 100) }));
    }, [playback, duration]);

    function handleSelectRoad(edgeId) {
        const match = roads.find((candidate) => candidate.id === edgeId || candidate.edges.includes(edgeId));
        setSelectedRoad(match ? match.id : "");
    }

    function closeRoad() {
        if (!road) {
            return;
        }
        simulate(scenarioId, [...interventions, { at_minute: minute, edge_id: road.id }], true);
    }

    function togglePlayback() {
        if (reachedEnd) {
            setMinute(0);
        }
        setPlaying((active) => !active);
    }

    const failingTrucks = playback ? playback.result.trucks.filter((truck) => truck.failure) : [];

    return (
        <main className="rt-app">
            <header className="rt-topbar">
                <div className="rt-brand">
                    <h1 className="rt-title">Scooter rebalancing</h1>
                    {playback && (
                        <span className="rt-pill">
                            {`${periodNames[playback.scenario.period] ?? playback.scenario.period}, ${plural(playback.scenario.trucks.length, "van")}`}
                        </span>
                    )}
                </div>
                <label className="rt-picker">
                    <span className="rt-sr-only">Scenario</span>
                    <select
                        className="rt-select"
                        aria-label="Scenario"
                        value={scenarioId}
                        disabled={!scenarios.length || busy}
                        onChange={(event) => simulate(event.target.value)}
                    >
                        {!scenarioId && <option value="">Select scenario</option>}
                        {scenarioGroups.map(([group, prefix]) => (
                            <optgroup key={prefix} label={group}>
                                {scenarios
                                    .filter((id) => id.startsWith(prefix))
                                    .map((id) => (
                                        <option value={id} key={id}>
                                            {id}
                                        </option>
                                    ))}
                            </optgroup>
                        ))}
                    </select>
                </label>
            </header>

            {error && (
                <div className="rt-notice" role="alert">
                    <div className="rt-notice-body">
                        <AlertIcon />
                        <span>{error}</span>
                    </div>
                    <button type="button" className="rt-btn rt-btn-ghost" onClick={() => retryAction.current?.()}>
                        Retry
                    </button>
                </div>
            )}

            {busy && !playback && (
                <div className="rt-card rt-loading" role="status">
                    Loading scenario...
                </div>
            )}

            {playback && current && (
                <>
                    <section className="rt-kpi-grid" aria-label="Simulation metrics">
                        <div className={`rt-card rt-kpi-card ${playback.result.complete ? "rt-kpi-accent" : "rt-kpi-error"}`}>
                            <span className="rt-kpi-title">Total distance</span>
                            <div className="rt-kpi-row">
                                <span className="rt-kpi-value">{`${formatNum.format(current.distance)} km`}</span>
                                {!reachedEnd && (
                                    <span className="rt-kpi-sub">{`final ${formatNum.format(playback.result.distance_km)} km`}</span>
                                )}
                            </div>
                        </div>
                        <div className="rt-card rt-kpi-card">
                            <span className="rt-kpi-title">Makespan</span>
                            <div className="rt-kpi-row">
                                <span className="rt-kpi-value">{`${formatNum.format(playback.result.makespan_minutes)} min`}</span>
                                <span className="rt-kpi-sub">{`deadline ${playback.scenario.deadline_minutes} min`}</span>
                            </div>
                        </div>
                        <div className="rt-card rt-kpi-card">
                            <span className="rt-kpi-title">Remaining</span>
                            <div className="rt-kpi-row">
                                <span className={`rt-kpi-value ${current.remaining === 0 ? "rt-value-done" : ""}`}>
                                    {`${current.remaining} left`}
                                </span>
                                <span className={`rt-kpi-sub ${!playback.result.complete ? "rt-sub-error" : current.remaining === 0 ? "rt-value-done" : ""}`}>
                                    {!playback.result.complete
                                        ? `${playback.result.unmet_target} undelivered`
                                        : current.remaining === 0
                                          ? "All balanced"
                                          : "In progress"}
                                </span>
                            </div>
                        </div>
                    </section>

                    <div className="rt-workspace" aria-busy={busy}>
                        <section className="rt-card rt-card-bleed rt-map-card" aria-label="Route map and playback">
                            <div className="rt-card-head">
                                <code className="rt-code">{playback.scenario.id}</code>
                                <div className="rt-legend" aria-label="Map legend">
                                    <span>
                                        <i className="rt-legend-ring rt-ring-surplus" />
                                        Surplus
                                    </span>
                                    <span>
                                        <i className="rt-legend-ring rt-ring-deficit" />
                                        Deficit
                                    </span>
                                    <span>
                                        <b className="rt-legend-dash" />
                                        Closed
                                    </span>
                                </div>
                            </div>

                            <div className="rt-map-stage">
                                <ScenarioMap
                                    scenario={playback.scenario}
                                    result={playback.result}
                                    minute={minute}
                                    stock={current.stock}
                                    closed={current.closed}
                                    selection={road?.id ?? ""}
                                    onSelectRoad={handleSelectRoad}
                                />
                            </div>

                            <div className="rt-playback-foot">
                                <button
                                    type="button"
                                    className={`rt-play-btn ${playing ? "is-playing" : ""}`}
                                    aria-label={playing ? "Pause simulation" : reachedEnd ? "Replay simulation" : "Play simulation"}
                                    disabled={busy}
                                    onClick={togglePlayback}
                                >
                                    {playing ? <PauseIcon /> : reachedEnd ? <ReplayIcon /> : <PlayIcon />}
                                </button>

                                <div className="rt-timeline-col">
                                    <div className="rt-rail">
                                        <div className="rt-rail-fill" style={{ width: `${pct}%` }} />
                                        {closureMarkers.map((marker) => (
                                            <span
                                                key={marker.at}
                                                className="rt-rail-marker"
                                                style={{ left: `${marker.pct}%` }}
                                                title={`Road closed at ${formatNum.format(marker.at)} min`}
                                            />
                                        ))}
                                        <input
                                            type="range"
                                            className="rt-rail-input"
                                            aria-label="Simulation minute"
                                            min="0"
                                            max={duration}
                                            step="any"
                                            value={minute}
                                            disabled={busy}
                                            onChange={(event) => {
                                                setPlaying(false);
                                                setMinute(Number(event.target.value));
                                            }}
                                        />
                                    </div>
                                    <div className="rt-timeline-meta">
                                        <span>{`${formatNum.format(minute)} / ${formatNum.format(duration)} min`}</span>
                                        <span>{`${formatNum.format(current.distance)} km`}</span>
                                        <span className={current.remaining === 0 ? "rt-meta-done" : ""}>
                                            {`${current.remaining} left`}
                                        </span>
                                        {playback.result.closures.length > 0 && (
                                            <span className="rt-meta-closed">
                                                <BanIcon />
                                                {playback.result.closures.length === 1
                                                    ? `closed at ${formatNum.format(playback.result.closures[0].at_minute)} min`
                                                    : plural(playback.result.closures.length, "closure")}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                <div className="rt-speed-group" role="group" aria-label="Playback speed">
                                    {speedOptions.map((option) => (
                                        <button
                                            key={option}
                                            type="button"
                                            className={`rt-speed-btn ${speed === option ? "is-active" : ""}`}
                                            onClick={() => setSpeed(option)}
                                        >
                                            {`${option}x`}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </section>

                        <aside className="rt-side">
                            <section className="rt-card rt-card-bleed" aria-labelledby="closure-heading">
                                <div className="rt-card-head">
                                    <h2 id="closure-heading" className="rt-card-title">Road closure</h2>
                                    <span className="rt-mono-tag">{`at ${formatNum.format(minute)} min`}</span>
                                </div>
                                <div className="rt-closure-body">
                                    <div className="rt-closure-row">
                                        <select
                                            className="rt-select rt-select-grow"
                                            aria-label="Road segment"
                                            value={road?.id ?? ""}
                                            disabled={busy}
                                            onChange={(event) => setSelectedRoad(event.target.value)}
                                        >
                                            <option value="">Select road or click map</option>
                                            {roads.map((candidate) => (
                                                <option
                                                    key={candidate.id}
                                                    value={candidate.id}
                                                    disabled={candidate.edges.some((id) => current.closed.has(id))}
                                                >
                                                    {candidate.label}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            type="button"
                                            className="rt-btn rt-btn-primary"
                                            disabled={!canClose || busy}
                                            onClick={closeRoad}
                                        >
                                            Block
                                        </button>
                                    </div>
                                    <div className="rt-closure-foot">
                                        <span className="rt-hint">
                                            {minute >= playback.scenario.deadline_minutes
                                                ? "Move timeline before deadline to block a road."
                                                : "Blocks both directions at the active timestamp."}
                                        </span>
                                        {interventions.length > 0 && (
                                            <button
                                                type="button"
                                                className="rt-btn rt-btn-ghost rt-btn-sm"
                                                disabled={busy}
                                                onClick={() => simulate(scenarioId)}
                                            >
                                                Reset
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </section>

                            <section className="rt-card rt-card-bleed" aria-labelledby="allocation-heading">
                                <div className="rt-card-head">
                                    <h2 id="allocation-heading" className="rt-card-title">Allocation</h2>
                                    <span className="rt-mono-tag">
                                        {`${formatNum.format(playback.result.distance_km)} km, ${formatNum.format(playback.result.makespan_minutes)} min`}
                                    </span>
                                </div>
                                <div
                                    className={`rt-van-tabs ${playback.result.trucks.length > 3 ? "is-dense" : ""}`}
                                    role="tablist"
                                    aria-label="Vans"
                                    style={{
                                        gridTemplateColumns:
                                            playback.result.trucks.length <= 3
                                                ? `repeat(${playback.result.trucks.length}, minmax(0, 1fr))`
                                                : undefined,
                                    }}
                                >
                                    {playback.result.trucks.map((truck, index) => {
                                        const isSelected = index === activeTruckIndex;
                                        const visit = truck.visits.findLast((stop) => stop.at_minute <= minute);
                                        const capacity =
                                            playback.scenario.trucks.find((item) => item.id === truck.truck_id)?.capacity ?? 10;
                                        const lastMinute = truck.movements.length
                                            ? truck.movements[truck.movements.length - 1].arrive_minute
                                            : 0;
                                        return (
                                            <button
                                                key={truck.truck_id}
                                                type="button"
                                                role="tab"
                                                aria-selected={isSelected}
                                                className={`rt-van-tab ${isSelected ? "is-selected" : ""} ${truck.failure ? "has-failure" : ""}`}
                                                onClick={() => setSelectedTruck(truck.truck_id)}
                                            >
                                                <span className="rt-van-head">
                                                    <i
                                                        className="rt-van-dot"
                                                        style={{ backgroundColor: truckColors[index % truckColors.length] }}
                                                    />
                                                    <span>{truck.truck_id}</span>
                                                    <span className="rt-van-load">{`${visit?.load_after ?? 0}/${capacity}`}</span>
                                                </span>
                                                <span className="rt-van-sub">
                                                    {truck.failure
                                                        ? "Blocked"
                                                        : `${plural(truck.visits.length, "stop")}, ${formatNum.format(lastMinute)}m`}
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                                {activeTruck && activeRoute && (
                                    <RouteTable truck={activeTruck} route={activeRoute} minute={minute} />
                                )}
                            </section>

                            <section className="rt-card rt-card-bleed" aria-labelledby="events-heading">
                                <div className="rt-card-head">
                                    <h2 id="events-heading" className="rt-card-title">Events</h2>
                                    <span className="rt-mono-tag">{visibleEvents.length}</span>
                                </div>
                                <div className="rt-events-body">
                                    {visibleEvents.length === 0 ? (
                                        <p className="rt-empty">No events at this timestamp.</p>
                                    ) : (
                                        <ol className="rt-events">
                                            {visibleEvents.map((event, index) => (
                                                <li key={index} className={`rt-event rt-event-${event.kind}`}>
                                                    <div className="rt-event-top">
                                                        <strong>{event.label}</strong>
                                                        <time>{`${formatNum.format(event.minute)} min`}</time>
                                                    </div>
                                                    <span className="rt-mono-cell">{event.detail}</span>
                                                </li>
                                            ))}
                                        </ol>
                                    )}
                                </div>
                                {reachedEnd && (
                                    <div
                                        className={`rt-outcome ${playback.result.complete ? "is-done" : "is-incomplete"}`}
                                        role="status"
                                    >
                                        {playback.result.complete ? <CheckIcon /> : <AlertIcon />}
                                        <span>
                                            {playback.result.complete
                                                ? "All stations balanced within deadline."
                                                : failingTrucks.length > 0
                                                  ? `${plural(playback.result.unmet_target, "scooter")} undelivered (${failingTrucks[0].truck_id}: ${failingTrucks[0].failure}).`
                                                  : `${plural(playback.result.unmet_target, "scooter")} undelivered.`}
                                        </span>
                                    </div>
                                )}
                            </section>
                        </aside>
                    </div>
                </>
            )}
        </main>
    );
}
