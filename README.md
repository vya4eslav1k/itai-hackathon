# Scooter Rebalancing

Smart rebalancing and routing of shared electric scooters across urban zones. Built by **Red Team** in Java 21 with an interactive React web demo and full support for the shared `benchmarks_v2` suite.

## Requirements

- **JDK 21** and **Maven** (solver, event simulator, HTTP server)
- **Node.js 22.12+** (React web demo)
- **Python 3** (benchmark verification and regression tests)

## Web Demo

Run from the repository root:

```sh
mvn package
npm --prefix frontend ci
npm --prefix frontend run build
java -jar target/rebalancing.jar serve
```

Open **http://127.0.0.1:8080**. The default scenario (`edge_closure_detour`) demonstrates a road closure at minute 1: van `v0` completes its active segment to `X` and detours via `C`. Click any road on the map (or select it in **Road closure**) to block it at the current timestamp, and switch vans in **Allocation** to inspect their route sheets, paths, and arrival times.

## CLI & Benchmarks

```sh
# Solve a single scenario (outputs routes with explicit edge_ids)
java -jar target/rebalancing.jar solve benchmarks/benchmarks_v2/cases/edge_closure_detour.json /tmp/solution.json

# Validate with the shared evaluator
python3 benchmarks/benchmarks_v2/benchmark.py evaluate benchmarks/benchmarks_v2/cases/edge_closure_detour.json /tmp/solution.json

# Produce full simulation trace (movements, visits, reroutes, takeovers)
java -jar target/rebalancing.jar simulate benchmarks/benchmarks_v2/cases/edge_closure_detour.json /tmp/trace.json

# Run all 1,000 shared benchmark scenarios and solver regression tests
python3 scripts/check_benchmarks.py
python3 scripts/test_solver_regressions.py
```

### Benchmark Summary (`benchmarks_v2`, 1,000 scenarios, explicit `edge_ids`)

| Group | Cases | Solver km | Greedy km | Delta | Solver min | Greedy min |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| Edge | 9 | 2.96 | 2.96 | 0.0% | 5.33 | 5.33 |
| Easy | 331 | 16.24 | 18.39 | -11.7% | 23.58 | 24.99 |
| Medium | 330 | 64.69 | 71.80 | -9.9% | 60.79 | 61.83 |
| Hard | 330 | 208.34 | 216.46 | -3.8% | 113.16 | 112.10 |
| **All (mean)** | **1,000** | **95.50** | **101.24** | **-5.7%** | **65.25** | **65.71** |

- **Completion:** `1,000 / 1,000` (`0` unmet scooters, all deadlines met)
- **Batch runtime:** `~2 s` for all 1,000 scenarios on Java 21

## Algorithms

- **Greedy initialization** decomposes zone surpluses and deficits into capacity-safe pickup/drop transfers, assigning each task to the van with the earliest completion time (tie-breaking by distance per scooter).
- **Simulated annealing (2-opt)** encodes all transfers across vans in a single 1D array with `-1` van separators, reverses random spans for 600 iterations (`seed = 7`, geometric cooling `0.992`), and minimizes total distance while penalizing makespan above `min(0.8 * deadline, 1.1 * greedy_makespan)`.
- **A\* routing and live replanning** finds minimum-time paths using period-specific traffic weights (tie-breaking by distance) with an admissible Euclidean time-bound heuristic (`h = 0` when coordinates are absent). Initial planning uses only the open graph; when a road closes mid-simulation, in-progress segments finish, affected vans reroute dynamically via A\*, and idle vans can take over unreachable unstarted pickups in `simulate` and the web demo.

## Project Layout

- `src/main/java/ru/innopolis/rebalancing/` — Java 21 core (`RoadGraph`, `TransferPlanner`, `Simulation`, `DemoServer`, CLI)
- `frontend/` — React + Vite interactive map, timeline playback, manual road closures, and route sheets
- `benchmarks/benchmarks_v2/` — shared 1,000-scenario corpus and Python evaluator
- `scripts/` — full benchmark runner (`check_benchmarks.py`) and regression suite (`test_solver_regressions.py`)
