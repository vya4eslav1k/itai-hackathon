import { useEffect, useMemo, useRef, useState } from "react";
import { ScenarioMap, truckColors } from "./ScenarioMap.jsx";

const periodNames = { morning: "Утро", daytime: "День", evening: "Вечер", night: "Ночь" };
const scenarioGroups = [
    ["Контрольные", "edge_"],
    ["Лёгкие", "easy_"],
    ["Средние", "medium_"],
    ["Сложные", "hard_"],
];

const number = new Intl.NumberFormat("ru", { maximumFractionDigits: 2 });

async function readJson(path, options) {
    const response = await fetch(path, options);
    if (!response.ok) {
        throw new Error("Сервер не смог запустить сценарий. Попробуйте ещё раз.");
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
            const elapsed = Math.min(minute, movement.arrive_minute) - movement.depart_minute;
            distance += edges.get(movement.edge_id).distance_km * elapsed / (movement.arrive_minute - movement.depart_minute);
        }
    }

    const remaining = scenario.stations.reduce((total, station) => total + Math.max(0, station.target - stock[station.id]), 0);
    const closed = new Set(result.closures.filter((closure) => closure.at_minute <= minute).flatMap((closure) => closure.edge_ids));
    return { stock, distance, remaining, closed };
}

function eventLog(result) {
    const closures = result.closures.map((closure) => ({
        minute: closure.at_minute,
        label: "Перекрыта дорога",
        detail: closure.edge_ids.join(", "),
        kind: "closure",
    }));
    const reroutes = result.reroutes.map((reroute) => ({
        minute: reroute.at_minute,
        label: reroute.new_edge_ids.length ? `${reroute.truck_id} перестроил маршрут` : `${reroute.truck_id}: объезд недоступен`,
        detail: reroute.new_edge_ids.join(" → ") || reroute.node_id,
        kind: "reroute",
    }));
    const reassignments = (result.reassignments ?? []).map((assignment) => ({
        minute: assignment.at_minute,
        label: assignment.to_truck_id + " принял перевозку",
        detail: assignment.from_truck_id + " → " + assignment.to_truck_id + " · " + assignment.station_id,
        kind: "reroute",
    }));
    return [...closures, ...reroutes, ...reassignments].sort((a, b) => a.minute - b.minute);
}

function statDescriptor(value, unit, label) {
    return (
        <div>
            <dt>{label}</dt>
            <dd>{value}{unit && <span> {unit}</span>}</dd>
        </div>
    );
}

function TruckRoute({ truck, route }) {
    if (!truck.visits.length) {
        return <p className="empty route-empty">Остановок нет.</p>;
    }

    let firstMovement = 0;
    return (
        <div className="route-itinerary">
            <p className="itinerary-label">Итоговый маршрут симуляции</p>
            <ol className="route-stops" aria-label="Последовательность остановок">
                {truck.visits.map((visit, index) => {
                    const edges = route.stops[index].edge_ids;
                    const movements = truck.movements.slice(firstMovement, firstMovement + edges.length);
                    const drivingTime = movements.reduce((time, movement) => time + movement.arrive_minute - movement.depart_minute, 0);
                    firstMovement += edges.length;
                    return (
                        <li key={index}>
                            <div>
                                <strong>{visit.station_id}</strong>
                                <span>{visit.pickup > 0 ? "+" + visit.pickup : "−" + visit.drop} · {number.format(visit.at_minute)} мин</span>
                            </div>
                            {edges.length > 0 && <p>{edges.join(" → ")} · {number.format(drivingTime)} мин в пути</p>}
                        </li>
                    );
                })}
            </ol>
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
    const [interventions, setInterventions] = useState([]);
    const [busy, setBusy] = useState(true);
    const [error, setError] = useState("");
    const activeRequest = useRef(null);
    const retryAction = useRef(null);
    const duration = playback ? Math.max(playback.result.makespan_minutes, ...playback.result.closures.map((closure) => closure.at_minute), 1) : 1;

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
            const delta = (now - last) * speed / 1000;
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

    const current = useMemo(() => playback ? playbackState(playback.scenario, playback.result, minute) : null, [playback, minute]);
    const events = useMemo(() => playback ? eventLog(playback.result) : [], [playback]);
    const roads = useMemo(() => {
        const byEndpoints = new Map();
        for (const edge of playback?.scenario.edges ?? []) {
            const key = [edge.from, edge.to].sort().join(" ↔ ");
            if (!byEndpoints.has(key)) {
                byEndpoints.set(key, { label: key, id: edge.id, edges: [] });
            }
            byEndpoints.get(key).edges.push(edge.id);
        }
        return [...byEndpoints.values()].sort((first, second) => first.label.localeCompare(second.label, undefined, { numeric: true }));
    }, [playback]);

    const reachedEnd = minute >= duration;
    const road = roads.find((candidate) => candidate.id === selectedRoad);
    const canClose = road && !road.edges.some((id) => current.closed.has(id)) && minute < playback.scenario.deadline_minutes;

    function selectScenario(event) {
        simulate(event.target.value);
    }

    function closeRoad() {
        simulate(scenarioId, [...interventions, { at_minute: minute, edge_id: road.id }], true);
    }

    function togglePlayback() {
        if (reachedEnd) {
            setMinute(0);
        }
        setPlaying(!playing);
    }

    return (
        <main className="workspace">
            <header className="app-header">
                <h1>Перераспределение самокатов</h1>
                <label className="scenario-picker">
                    <span id="scenario-label">Сценарий</span>
                    <select aria-labelledby="scenario-label" value={scenarioId} disabled={!scenarios.length || busy} onChange={selectScenario}>
                        {!scenarioId && <option value="">Выберите сценарий</option>}
                        {scenarioGroups.map(([group, prefix]) => (
                            <optgroup key={prefix} label={group}>
                                {scenarios.filter((id) => id.startsWith(prefix)).map((id) => <option value={id} key={id}>{id}</option>)}
                            </optgroup>
                        ))}
                    </select>
                </label>
            </header>
            {error && (
                <div className="notice">
                    <p role="alert">{error}</p>
                    <button className="text-button" type="button" onClick={() => retryAction.current?.()}>Повторить запрос</button>
                </div>
            )}
            {busy && !playback && <p className="loading" role="status">Загружаем сценарий…</p>}
            {playback && (
                <div className="dashboard" aria-busy={busy}>
                    <section className="map-panel" aria-label="Карта и управление симуляцией">
                        <dl className="metrics">
                            {statDescriptor(number.format(current.distance), "км", "Пробег к этому моменту")}
                            {statDescriptor(number.format(playback.result.makespan_minutes), "мин", "Время выполнения")}
                            {statDescriptor(number.format(current.remaining), null, "Осталось доставить")}
                        </dl>
                        <div className="map">
                            <div className="map-heading">
                                <h2>Карта маршрутов</h2>
                                <span>{periodNames[playback.scenario.period]} · {playback.scenario.trucks.length} фургона</span>
                            </div>
                            <ScenarioMap scenario={playback.scenario} result={playback.result} minute={minute}
                                stock={current.stock} closed={current.closed} selection={selectedRoad} />
                            <div className="legend" aria-label="Обозначения">
                                <span><i className="legend-dot surplus" />Избыток</span>
                                <span><i className="legend-dot deficit" />Дефицит</span>
                                <span><i className="legend-road" />Перекрытие</span>
                            </div>
                        </div>
                        <div className="controls">
                            <button className="primary" type="button" onClick={togglePlayback} disabled={busy}>
                                {playing ? "Пауза" : reachedEnd ? "Повторить" : "Запустить"}
                            </button>
                            <label className="timeline">
                                <span><span id="timeline-label">Время</span> <b>{number.format(minute)} / {number.format(duration)} мин</b></span>
                                <input aria-labelledby="timeline-label" type="range" min="0" max={duration} step="any" value={minute}
                                    disabled={busy}
                                    onChange={(event) => {
                                        setPlaying(false);
                                        setMinute(Number(event.target.value));
                                    }} />
                            </label>
                            <label className="speed">
                                <span id="speed-label">Скорость</span>
                                <select aria-labelledby="speed-label" value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                                    <option value="1">1×</option>
                                    <option value="4">4×</option>
                                    <option value="10">10×</option>
                                </select>
                            </label>
                        </div>
                    </section>
                    <aside className="side">
                        <section aria-labelledby="closure-heading">
                            <h2 id="closure-heading">Перекрытие дороги</h2>
                            <label className="road-picker">
                                <span id="road-label">Участок</span>
                                <select aria-labelledby="road-label" value={selectedRoad} disabled={busy} onChange={(event) => setSelectedRoad(event.target.value)}>
                                    <option value="">Выберите дорогу</option>
                                    {roads.map((candidate) => (
                                        <option key={candidate.id} value={candidate.id} disabled={candidate.edges.some((id) => current.closed.has(id))}>
                                            {candidate.label}
                                        </option>
                                    ))}
                                </select>
                            </label>
                            <div className="closure-actions">
                                <button type="button" className="secondary" disabled={!canClose || busy} onClick={closeRoad}>Перекрыть</button>
                                {interventions.length > 0 && (
                                    <button type="button" className="text-button" disabled={busy} onClick={() => simulate(scenarioId)}>
                                        Сбросить
                                    </button>
                                )}
                            </div>
                        </section>
                        <section aria-labelledby="trucks-heading">
                            <h2 id="trucks-heading">Фургоны</h2>
                            <ul className="truck-list">
                                {playback.result.trucks.map((truck, index) => {
                                    const visit = truck.visits.findLast((stop) => stop.at_minute <= minute);
                                    const moving = truck.movements.some((movement) => movement.depart_minute <= minute && movement.arrive_minute > minute);
                                    const route = playback.result.solution.routes[index];
                                    return (
                                        <li key={truck.truck_id}>
                                            <details className="truck-route">
                                                <summary className="truck-summary">
                                                    <span><i style={{ backgroundColor: truckColors[index] }} />{truck.truck_id}</span>
                                                    <span>{moving ? "В пути" : "Стоит"}</span>
                                                    <span className="load">{visit?.load_after ?? 0} / {playback.scenario.trucks.find((item) => item.id === truck.truck_id).capacity}</span>
                                                    <span className="chevron" aria-hidden="true" />
                                                </summary>
                                                <TruckRoute truck={truck} route={route} />
                                            </details>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                        <section aria-labelledby="events-heading">
                            <h2 id="events-heading">События</h2>
                            {events.filter((event) => event.minute <= minute).length === 0 ? (
                                <p className="empty">Событий пока нет.</p>
                            ) : (
                                <ol className="events">
                                    {events.filter((event) => event.minute <= minute).map((event, index) => (
                                        <li className={event.kind} key={index}>
                                            <time>{number.format(event.minute)} мин</time>
                                            <strong>{event.label}</strong>
                                            <span>{event.detail}</span>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </section>
                        {reachedEnd && (
                            <p className={`outcome ${playback.result.complete ? "done" : "incomplete"}`} role="status">
                                {playback.result.complete ? "Все парковки получили нужное количество самокатов." : "Часть самокатов осталась недоставленной."}
                            </p>
                        )}
                    </aside>
                </div>
            )}
        </main>
    );
}
