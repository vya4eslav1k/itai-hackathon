"""Replay the Java output in the shared evaluator and compare it with greedy."""

from collections import defaultdict
from pathlib import Path
from statistics import mean
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
BENCHMARK = ROOT / "benchmarks" / "benchmarks_v2"
sys.path.insert(0, str(BENCHMARK))

from benchmark import RoadGraph, evaluate, greedy, read_json


def validate_solution(case, solution):
    expected_trucks = {truck["id"] for truck in case["trucks"]}
    if {route["truck_id"] for route in solution["routes"]} != expected_trucks:
        raise ValueError("the solution does not contain every van")
    for route in solution["routes"]:
        for stop in route["stops"]:
            if "edge_ids" not in stop:
                raise ValueError("each stop needs the explicit path from the previous location")

    result = evaluate(case, solution)
    if not result["complete"]:
        raise ValueError(f"{result['unmet_target']} scooters undelivered")
    return result


def compare(cases, solutions):
    groups = defaultdict(list)
    failures = []
    for entry in cases:
        source = BENCHMARK / entry["file"]
        case = read_json(source)
        try:
            result = validate_solution(case, read_json(solutions / source.name))
            baseline = evaluate(case, greedy(case))
            groups[entry["difficulty"]].append((result, baseline))
        except (ValueError, KeyError, OSError) as exc:
            failures.append((entry["id"], str(exc)))
        finally:
            RoadGraph.path.cache_clear()
    return groups, failures


def report(label, comparisons):
    distances = [test["distance_km"] for test, _ in comparisons]
    baseline_distances = [base["distance_km"] for _, base in comparisons]
    makespans = [test["makespan_minutes"] for test, _ in comparisons]
    baseline_makespans = [base["makespan_minutes"] for _, base in comparisons]
    if comparisons:
        print(
            f"{label:>6} {len(comparisons):>5} "
            f"{mean(distances):>10.2f} {mean(baseline_distances):>10.2f} "
            f"{mean(makespans):>10.2f} {mean(baseline_makespans):>10.2f}"
        )


def main():
    cases = read_json(BENCHMARK / "manifest.json")["cases"]
    with tempfile.TemporaryDirectory(prefix="rebalancing-benchmark-") as directory:
        start = time.perf_counter()
        subprocess.run(
            ["java", "-Xmx512m", "-jar", "target/rebalancing.jar", "batch", str(BENCHMARK / "cases"), directory],
            cwd=ROOT,
            check=True,
        )
        print(f"Java run: {time.perf_counter() - start:.2f} s")
        groups, failures = compare(cases, Path(directory))

    print(" group cases  solver km  greedy km solver min greedy min (means)")
    all_comparisons = []
    for group in ("edge", "easy", "medium", "hard"):
        report(group, groups[group])
        all_comparisons.extend(groups[group])
    report("all", all_comparisons)
    for case, error in failures:
        print(f"{case}: {error}", file=sys.stderr)
    print(f"Complete: {len(all_comparisons)}/{len(cases)}")
    return int(bool(failures))


if __name__ == "__main__":
    sys.exit(main())
