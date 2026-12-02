"""Regressions for deadline, closure, and safe export behavior."""

import json
from pathlib import Path
import subprocess
import tempfile
import unittest
from urllib.error import HTTPError
from urllib.request import Request, urlopen

ROOT = Path(__file__).resolve().parents[1]
JAR = ROOT / "target" / "rebalancing.jar"
SAMPLE = ROOT / "benchmarks" / "benchmarks_v2" / "cases" / "edge_single_transfer.json"


def cli(*args):
    return subprocess.run(
        ["java", "-jar", str(JAR), *map(str, args)], cwd=ROOT, timeout=15, capture_output=True, text=True
    )


def road(source, target, distance, minutes):
    return {
        "id": f"{source}_{target}",
        "from": source,
        "to": target,
        "distance_km": distance,
        "travel_minutes": dict.fromkeys(("morning", "daytime", "evening", "night"), minutes),
    }


class SolverRegressions(unittest.TestCase):
    def test_distance_savings_cannot_displace_a_plan_that_meets_the_deadline(self):
        scenario = {
            "id": "tight_deadline",
            "version": 2,
            "distance_model": "weighted_graph",
            "day_type": "weekday",
            "period": "morning",
            "deadline_minutes": 2.99,
            "nodes": [{"id": name} for name in ("S", "D", "T")],
            "edges": [road("S", "D", 1, 1), road("D", "S", 1, 1), road("T", "S", 5, 1.99)],
            "stations": [
                {"id": "s", "node_id": "S", "available": 20, "target": 0},
                {"id": "d", "node_id": "D", "available": 130, "target": 150},
            ],
            "trucks": [
                {"id": "v0", "start_node_id": "S", "capacity": 10, "initial_load": 0},
                {"id": "v1", "start_node_id": "T", "capacity": 10, "initial_load": 0},
            ],
            "events": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scenario.json"
            path.write_text(json.dumps(scenario), encoding="utf-8")
            output = cli("simulate", path)
        self.assertEqual(output.returncode, 0, output.stderr)
        result = json.loads(output.stdout)
        self.assertTrue(result["complete"])
        self.assertEqual(result["unmet_target"], 0)
        self.assertAlmostEqual(result["makespan_minutes"], scenario["deadline_minutes"])
        self.assertEqual(result["final_stock"], {"s": 0, "d": 150})

    def test_idle_van_can_take_over_an_unstarted_pickup_after_a_closure(self):
        scenario = {
            "id": "blocked_pickup",
            "period": "morning",
            "deadline_minutes": 15,
            "nodes": [{"id": name} for name in ("A", "B", "X", "S", "D")],
            "edges": [
                road("A", "X", 1, 1),
                road("X", "S", 1, 1),
                road("B", "S", 3, 3),
                road("S", "D", 1, 1),
            ],
            "stations": [
                {"id": "s", "node_id": "S", "available": 10, "target": 0},
                {"id": "d", "node_id": "D", "available": 140, "target": 150},
            ],
            "trucks": [
                {"id": "v0", "start_node_id": "A", "capacity": 10, "initial_load": 0},
                {"id": "v1", "start_node_id": "B", "capacity": 10, "initial_load": 0},
            ],
            "events": [{"at_minute": 0.5, "edge_ids": ["X_S"]}],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scenario.json"
            destination = Path(directory) / "answer.json"
            path.write_text(json.dumps(scenario), encoding="utf-8")
            output = cli("simulate", path)
            export = cli("solve", path, destination)
            self.assertNotEqual(export.returncode, 0)
            self.assertIn("delayed dispatch", export.stderr)
            self.assertFalse(destination.exists())
        self.assertEqual(output.returncode, 0, output.stderr)
        result = json.loads(output.stdout)
        self.assertTrue(result["complete"])
        self.assertEqual(result["reassignments"], [
            {"from_truck_id": "v0", "to_truck_id": "v1", "station_id": "s", "at_minute": 1.0}
        ])
        self.assertAlmostEqual(result["makespan_minutes"], 5)
        self.assertEqual(result["final_stock"], {"s": 0, "d": 150})

    def test_cli_preserves_input_aliases_and_refuses_stale_batch_outputs(self):
        original = SAMPLE.read_bytes()
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            cases = base / "cases"
            cases.mkdir()
            scenario = cases / "scenario.json"
            scenario.write_bytes(original)
            alias = base / "alias.json"
            alias.symlink_to(scenario)
            for arguments in (("solve", scenario, scenario), ("simulate", scenario, alias), ("batch", cases, cases)):
                with self.subTest(arguments=arguments):
                    self.assertNotEqual(cli(*arguments).returncode, 0)
                    self.assertEqual(scenario.read_bytes(), original)
            output = base / "output"
            output.mkdir()
            stale = output / scenario.name
            stale.write_text('{"previous":"run"}', encoding="utf-8")
            self.assertNotEqual(cli("batch", cases, output).returncode, 0)
            self.assertEqual(stale.read_text(encoding="utf-8"), '{"previous":"run"}')

    def test_closure_requires_an_explicit_numeric_minute(self):
        with subprocess.Popen(
            ["java", "-jar", str(JAR), "serve", "0"], cwd=ROOT, stdout=subprocess.PIPE, text=True
        ) as server:
            try:
                line = server.stdout.readline().strip()
                self.assertTrue(line.startswith("Rebalancing demo at http://127.0.0.1:"))
                endpoint = line.removeprefix("Rebalancing demo at ") + "/api/simulate"

                def simulate(closure):
                    payload = {"scenario_id": "edge_single_transfer", "closures": [closure]}
                    request = Request(endpoint, json.dumps(payload).encode(), {"Content-Type": "application/json"})
                    with urlopen(request, timeout=5) as response:
                        return json.load(response)["result"]

                for invalid in ({}, {"at_minute": None}, {"at_minute": "1"}, {"at_minute": False}):
                    with self.subTest(invalid=invalid):
                        with self.assertRaises(HTTPError) as error:
                            simulate({"edge_id": "X_D", **invalid})
                        self.assertEqual(error.exception.code, 400)
                        error.exception.close()

                result = simulate({"edge_id": "X_D", "at_minute": 0})
                self.assertTrue(result["complete"])
                self.assertEqual(result["closures"][0]["at_minute"], 0)
                self.assertAlmostEqual(result["makespan_minutes"], 8)
            finally:
                server.terminate()

    def test_single_transfer_selects_shorter_distance_van(self):
        scenario = {
            "id": "single_transfer_km",
            "period": "morning",
            "deadline_minutes": 60,
            "nodes": [{"id": name} for name in ("A", "B", "S", "D")],
            "edges": [
                road("A", "S", 10, 4),
                road("B", "S", 1, 4.4),
                road("S", "D", 1, 2),
            ],
            "stations": [
                {"id": "s", "node_id": "S", "available": 10, "target": 0},
                {"id": "d", "node_id": "D", "available": 140, "target": 150},
            ],
            "trucks": [
                {"id": "v0", "start_node_id": "A", "capacity": 10, "initial_load": 0},
                {"id": "v1", "start_node_id": "B", "capacity": 10, "initial_load": 0},
            ],
            "events": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scenario.json"
            path.write_text(json.dumps(scenario), encoding="utf-8")
            output = cli("simulate", path)
        self.assertEqual(output.returncode, 0, output.stderr)
        result = json.loads(output.stdout)
        self.assertTrue(result["complete"])
        self.assertAlmostEqual(result["distance_km"], 2.0)

    def test_heterogeneous_van_capacities_use_full_capacity_safely(self):
        scenario = {
            "id": "heterogeneous_capacity",
            "period": "morning",
            "deadline_minutes": 60,
            "nodes": [{"id": name} for name in ("A", "B")],
            "edges": [road("A", "B", 2, 3), road("B", "A", 2, 3)],
            "stations": [
                {"id": "s", "node_id": "A", "available": 14, "target": 0},
                {"id": "d", "node_id": "B", "available": 136, "target": 150},
            ],
            "trucks": [
                {"id": "v0", "start_node_id": "A", "capacity": 4, "initial_load": 0},
                {"id": "v1", "start_node_id": "A", "capacity": 10, "initial_load": 0},
            ],
            "events": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scenario.json"
            path.write_text(json.dumps(scenario), encoding="utf-8")
            output = cli("simulate", path)
        self.assertEqual(output.returncode, 0, output.stderr)
        result = json.loads(output.stdout)
        self.assertTrue(result["complete"])
        self.assertAlmostEqual(result["distance_km"], 4.0)
        self.assertAlmostEqual(result["makespan_minutes"], 3.0)

    def test_astar_tie_breaks_equal_time_paths_despite_float_rounding(self):
        scenario = {
            "id": "float_tie_break",
            "period": "evening",
            "deadline_minutes": 60,
            "nodes": [{"id": name} for name in ("N0", "N1", "N2", "N3", "N4")],
            "edges": [
                road("N0", "N1", 0.73, 2.52),
                road("N1", "N2", 0.91, 2.75),
                road("N2", "N4", 0.79, 2.21),
                road("N1", "N3", 0.83, 2.97),
                road("N3", "N4", 0.67, 1.99),
            ],
            "stations": [
                {"id": "s", "node_id": "N0", "available": 5, "target": 0},
                {"id": "d", "node_id": "N4", "available": 145, "target": 150},
            ],
            "trucks": [
                {"id": "v0", "start_node_id": "N0", "capacity": 10, "initial_load": 0},
            ],
            "events": [],
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "scenario.json"
            path.write_text(json.dumps(scenario), encoding="utf-8")
            output = cli("simulate", path)
        self.assertEqual(output.returncode, 0, output.stderr)
        result = json.loads(output.stdout)
        self.assertTrue(result["complete"])
        self.assertAlmostEqual(result["distance_km"], 2.23)


if __name__ == "__main__":
    unittest.main()
