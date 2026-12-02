# Scooter Rebalancing

A Java 21 prototype that assigns vans to zones and plans scooter transfers. A React demo renders the road graph, van routes, load, parking leftovers, and events. The solver reads scenarios from the shared benchmark suite (version 2).

## Demo

Run the commands below from the repository root. Building requires JDK 21, Maven, and Node.js 22.12+.

```sh
mvn package
npm --prefix frontend ci
npm --prefix frontend run build
java -jar target/rebalancing.jar serve
```

Open **http://127.0.0.1:8080**. For a quick demonstration, start with `edge_closure_detour`. At minute one, road X-D closes. Van v0 finishes its current leg to X and continues through C. In the "Allocation" panel, select a van to inspect its stops, road sequence, and arrival times. You can also click any road on the map or pick it in "Road closure" to block it at the active timestamp.

## Shared evaluator format

```sh
java -jar target/rebalancing.jar solve benchmarks/benchmarks_v2/cases/edge_closure_detour.json /tmp/solution.json
python3 benchmarks/benchmarks_v2/benchmark.py evaluate benchmarks/benchmarks_v2/cases/edge_closure_detour.json /tmp/solution.json
python3 scripts/check_benchmarks.py
```

`solve` emits `routes` with a list of all vans and explicit `edge_ids` for every stop. The `simulate` command takes the same input and produces an event trace, distance, time, and leftovers. If a route is incomplete, use `simulate` to diagnose it. The shared evaluator's solution format ties each leg to the stops it reaches.

`scripts/check_benchmarks.py` runs the whole manifest through the Java solver and the shared Python evaluator. The summary reports average distance and the completion time of the last van per difficulty group, alongside a greedy baseline.

## Course algorithms

- **Greedy selection** (lecture 5) builds the initial plan. For the next zone with a deficit, it picks the transfer a van can finish earliest. On equal time, lower distance per scooter wins. Every transfer fits within the van's capacity.
- **A\*** (lecture 6) finds paths by traversal time for the selected period. On equal time, lower distance wins. The heuristic is Euclidean distance multiplied by the minimum time per unit distance among edges; on maps without coordinates it is zero. After a closure, closed edges are excluded, and a leg already in progress is completed.
- **Simulated annealing** (lecture 6 and `Tutorial_06_Simulated_Annealing.ipynb`) improves the greedy plan. A neighbor is produced by reversing a segment (2-opt); a worsening is accepted with probability `exp(-delta/T)`, and the temperature decreases geometrically. The plan is represented as transfers with van separators. The cost combines distance and a penalty for exceeding the estimated time, with a reserve for closures. This is a heuristic search.

The initial plan is built on the open network. On a manual closure, the server replays the deterministic simulation up to the chosen timestamp. The new event is then passed to the router, which starts a fresh A* search if needed. If a van loses its path to a pickup location, an unstarted transfer can be taken over by an idle van with an open route. This replanning is available through `simulate` and the web demo. The benchmark format ties every route to a start at minute zero, so handing over a task after the start remains in the simulation trace.
