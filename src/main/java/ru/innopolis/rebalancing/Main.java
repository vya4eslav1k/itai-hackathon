package ru.innopolis.rebalancing;

import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.simulation.SimulationResult;
import ru.innopolis.rebalancing.web.DemoServer;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

public final class Main {
    private static final int DEFAULT_PORT = 8080;
    private static final int ARGUMENTS_WITH_OUTPUT = 3;

    private Main() {
    }

    public static void main(String[] args) throws IOException {
        if (args.length == 0) {
            usage();
            return;
        }

        switch (args[0]) {
            case "serve" -> new DemoServer(args.length > 1 ? Integer.parseInt(args[1]) : DEFAULT_PORT).start();
            case "solve", "simulate" -> {
                if (args.length < 2 || args.length > ARGUMENTS_WITH_OUTPUT) {
                    throw new IllegalArgumentException("Expected a scenario file and optional output file");
                }
                SimulationResult result = run(Path.of(args[1]));
                if (args[0].equals("solve") && !result.complete()) {
                    System.err.println("Incomplete route: " + result.unmetTarget() + " scooters undelivered");
                    System.exit(1);
                }
                Object output = args[0].equals("solve") ? result.solution() : result;
                if (args.length == ARGUMENTS_WITH_OUTPUT) {
                    Json.MAPPER.writerWithDefaultPrettyPrinter().writeValue(Path.of(args[2]).toFile(), output);
                } else {
                    System.out.println(Json.MAPPER.writerWithDefaultPrettyPrinter().writeValueAsString(output));
                }
            }
            case "batch" -> {
                if (args.length != ARGUMENTS_WITH_OUTPUT) {
                    throw new IllegalArgumentException("Expected a scenario directory and an output directory");
                }
                if (!batch(Path.of(args[1]), Path.of(args[2]))) {
                    System.exit(1);
                }
            }
            default -> usage();
        }
    }

    private static SimulationResult run(Path path) throws IOException {
        Scenario scenario = Json.MAPPER.readValue(path.toFile(), Scenario.class);
        return new RebalancingService().simulate(scenario, List.of());
    }

    private static boolean batch(Path input, Path output) throws IOException {
        Files.createDirectories(output);
        int complete = 0;
        int incomplete = 0;
        try (var files = Files.list(input)) {
            for (Path path : files.filter(file -> file.getFileName().toString().endsWith(".json")).sorted().toList()) {
                SimulationResult result = run(path);
                if (result.complete()) {
                    Json.MAPPER.writeValue(output.resolve(path.getFileName()).toFile(), result.solution());
                    complete++;
                } else {
                    incomplete++;
                    System.err.println("Incomplete scenario " + path.getFileName() + ": unmet " + result.unmetTarget());
                }
            }
        }
        System.err.println("Complete: " + complete + ", incomplete: " + incomplete);
        return incomplete == 0;
    }

    private static void usage() {
        System.out.println("""
                Usage:
                  java -jar target/rebalancing.jar solve <case.json> [solution.json]
                  java -jar target/rebalancing.jar simulate <case.json> [trace.json]
                  java -jar target/rebalancing.jar batch <case-directory> <output-directory>
                  java -jar target/rebalancing.jar serve [port]
                """);
    }
}
