package ru.innopolis.rebalancing.planning;

import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.model.Scenario.Station;
import ru.innopolis.rebalancing.model.Scenario.Truck;
import ru.innopolis.rebalancing.routing.RoadGraph;
import ru.innopolis.rebalancing.routing.RoadGraph.Path;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;

public final class TransferPlanner {
    private static final int TRUCK_SEPARATOR = -1;
    private static final int SEARCH_ITERATIONS = 600;
    private static final double COOLING_RATE = 0.992;
    private static final double CLOSURE_RESERVE = 0.20;
    private static final double GREEDY_TIME_MULTIPLIER = 1.10;
    private static final double MIN_INITIAL_TEMPERATURE = 0.5;
    private static final double LATENESS_COST = 100;
    private static final int SEED = 7;

    private final Scenario scenario;
    private final RoadGraph graph;
    private final List<Truck> trucks;
    private final List<Transfer> transfers = new ArrayList<>();

    public TransferPlanner(Scenario scenario, RoadGraph graph) {
        this.scenario = scenario;
        this.graph = graph;
        trucks = scenario.trucks().stream().sorted(Comparator.comparing(Truck::id)).toList();
    }

    public List<List<Transfer>> plan() {
        List<List<Integer>> greedyPlan = buildGreedyPlan();
        if (transfers.isEmpty() || transfers.size() + trucks.size() <= 2) {
            return greedyPlan.stream()
                    .map(route -> route.stream().map(transfers::get).toList())
                    .toList();
        }
        return decode(anneal(encode(greedyPlan)));
    }

    private List<List<Integer>> buildGreedyPlan() {
        Map<String, Integer> balance = new HashMap<>();
        for (Station station : scenario.stations()) {
            balance.put(station.id(), station.available() - station.target());
        }

        List<List<Integer>> routes = new ArrayList<>(trucks.size());
        String[] positions = new String[trucks.size()];
        double[] times = new double[trucks.size()];
        for (int index = 0; index < trucks.size(); index++) {
            routes.add(new ArrayList<>());
            positions[index] = trucks.get(index).startNodeId();
        }

        List<Station> destinations = scenario.stations().stream()
                .filter(station -> balance.get(station.id()) < 0)
                .sorted(Comparator.comparingInt((Station station) -> balance.get(station.id())).thenComparing(Station::id))
                .toList();
        for (Station destination : destinations) {
            while (balance.get(destination.id()) < 0) {
                Choice choice = chooseTransfer(destination, balance, positions, times);
                if (choice == null) {
                    break;
                }
                routes.get(choice.truck()).add(transfers.size());
                transfers.add(new Transfer(choice.source(), destination, choice.count()));
                balance.merge(choice.source().id(), -choice.count(), Integer::sum);
                balance.merge(destination.id(), choice.count(), Integer::sum);
                positions[choice.truck()] = destination.nodeId();
                times[choice.truck()] = choice.finishMinute();
            }
        }
        return routes;
    }

    private Choice chooseTransfer(Station destination,
                                  Map<String, Integer> balance,
                                  String[] positions,
                                  double[] times) {
        Choice best = null;
        for (Station source : scenario.stations()) {
            int available = Math.min(balance.get(source.id()), -balance.get(destination.id()));
            if (available <= 0) {
                continue;
            }
            Path delivery = graph.fastestPath(source.nodeId(), destination.nodeId());
            if (delivery == null) {
                continue;
            }
            for (int truck = 0; truck < trucks.size(); truck++) {
                int amount = Math.min(trucks.get(truck).capacity(), available);
                if (amount <= 0) {
                    continue;
                }
                Path approach = graph.fastestPath(positions[truck], source.nodeId());
                if (approach == null) {
                    continue;
                }
                double finish = times[truck] + approach.minutes() + delivery.minutes();
                double distancePerScooter = (approach.distance() + delivery.distance()) / amount;
                if (best == null || finish < best.finishMinute()
                        || finish == best.finishMinute() && distancePerScooter < best.distancePerScooter()) {
                    best = new Choice(source, truck, amount, finish, distancePerScooter);
                }
            }
        }
        return best;
    }

    private int[] anneal(int[] initial) {
        var random = new Random(SEED);
        int[] current = initial.clone();
        int[] best = current.clone();
        Score initialScore = score(current);
        double timeLimit = Math.min(scenario.deadlineMinutes() * (1 - CLOSURE_RESERVE), initialScore.makespan() * GREEDY_TIME_MULTIPLIER);
        double currentCost = initialScore.cost(timeLimit);
        boolean bestMeetsDeadline = scenario.withinDeadline(initialScore.makespan());
        double bestCost = currentCost;
        double temperature = Math.max(MIN_INITIAL_TEMPERATURE, initialScore.distance() / transfers.size());

        for (int iteration = 0; iteration < SEARCH_ITERATIONS; iteration++) {
            int first = random.nextInt(current.length);
            int second = random.nextInt(current.length - 1);
            if (second >= first) {
                second++;
            }
            int left = Math.min(first, second);
            int right = Math.max(first, second);
            reverse(current, left, right);
            Score candidate = score(current);
            double candidateCost = candidate.cost(timeLimit);
            double delta = candidateCost - currentCost;
            if (Double.isFinite(candidateCost) && (delta <= 0 || random.nextDouble() < Math.exp(-delta / temperature))) {
                currentCost = candidateCost;
                boolean candidateMeetsDeadline = scenario.withinDeadline(candidate.makespan());
                if (candidateMeetsDeadline && !bestMeetsDeadline
                        || candidateMeetsDeadline == bestMeetsDeadline && currentCost < bestCost) {
                    best = current.clone();
                    bestCost = currentCost;
                    bestMeetsDeadline = candidateMeetsDeadline;
                }
            } else {
                reverse(current, left, right);
            }
            temperature *= COOLING_RATE;
        }
        return best;
    }

    private Score score(int[] order) {
        int truck = 0;
        String position = trucks.getFirst().startNodeId();
        double totalKm = 0;
        double minutes = 0;
        double makespan = 0;

        for (int transfer : order) {
            if (transfer == TRUCK_SEPARATOR) {
                makespan = Math.max(makespan, minutes);
                truck++;
                position = trucks.get(truck).startNodeId();
                minutes = 0;
                continue;
            }
            Transfer job = transfers.get(transfer);
            if (job.count() > trucks.get(truck).capacity()) {
                return new Score(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY);
            }
            Path pickup = graph.fastestPath(position, job.source().nodeId());
            Path delivery = graph.fastestPath(job.source().nodeId(), job.destination().nodeId());
            if (pickup == null || delivery == null) {
                return new Score(Double.POSITIVE_INFINITY, Double.POSITIVE_INFINITY);
            }
            totalKm += pickup.distance() + delivery.distance();
            minutes += pickup.minutes() + delivery.minutes();
            position = job.destination().nodeId();
        }
        return new Score(totalKm, Math.max(makespan, minutes));
    }

    private int[] encode(List<List<Integer>> routes) {
        int[] result = new int[transfers.size() + trucks.size() - 1];
        int index = 0;
        for (int truck = 0; truck < routes.size(); truck++) {
            if (truck != 0) {
                result[index++] = TRUCK_SEPARATOR;
            }
            for (int transfer : routes.get(truck)) {
                result[index++] = transfer;
            }
        }
        return result;
    }

    private List<List<Transfer>> decode(int[] order) {
        List<List<Transfer>> plan = new ArrayList<>(trucks.size());
        List<Transfer> route = new ArrayList<>();
        for (int index : order) {
            if (index == TRUCK_SEPARATOR) {
                plan.add(List.copyOf(route));
                route = new ArrayList<>();
            } else {
                route.add(transfers.get(index));
            }
        }
        plan.add(List.copyOf(route));
        return List.copyOf(plan);
    }

    private static void reverse(int[] route, int left, int right) {
        while (left < right) {
            int transfer = route[left];
            route[left++] = route[right];
            route[right--] = transfer;
        }
    }

    private record Score(double distance, double makespan) {
        private double cost(double timeLimit) {
            return distance + Math.max(0, makespan - timeLimit) * LATENESS_COST;
        }
    }

    private record Choice(Station source, int truck, int count, double finishMinute, double distancePerScooter) {
    }
}
