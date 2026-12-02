package ru.innopolis.rebalancing.web;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import ru.innopolis.rebalancing.Json;
import ru.innopolis.rebalancing.RebalancingService;
import ru.innopolis.rebalancing.model.Scenario;
import ru.innopolis.rebalancing.model.Scenario.Closure;
import ru.innopolis.rebalancing.model.Scenario.Edge;
import ru.innopolis.rebalancing.simulation.SimulationResult;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;

import static java.net.HttpURLConnection.HTTP_BAD_METHOD;
import static java.net.HttpURLConnection.HTTP_BAD_REQUEST;
import static java.net.HttpURLConnection.HTTP_ENTITY_TOO_LARGE;
import static java.net.HttpURLConnection.HTTP_NOT_FOUND;
import static java.net.HttpURLConnection.HTTP_OK;

public final class DemoServer {
    private static final Path BENCHMARKS = Path.of("benchmarks", "benchmarks_v2");
    private static final Path FRONTEND = Path.of("frontend", "dist").toAbsolutePath().normalize();
    private static final int REQUEST_LIMIT = 16_384;
    private static final String DEFAULT_SCENARIO = "edge_closure_detour";

    private final HttpServer server;
    private final Map<String, String> files;

    public DemoServer(int port) throws IOException {
        var manifest = Json.MAPPER.readTree(BENCHMARKS.resolve("manifest.json").toFile());
        files = new HashMap<>();
        for (JsonNode scenario : manifest.required("cases")) {
            files.put(scenario.required("id").asText(), scenario.required("file").asText());
        }
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 0);
        server.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
        server.createContext("/api/scenarios", this::scenarios);
        server.createContext("/api/simulate", this::simulate);
        server.createContext("/", this::staticFile);
    }

    public void start() {
        server.start();
        System.out.println("Rebalancing demo at http://127.0.0.1:" + server.getAddress().getPort());
    }

    private void scenarios(HttpExchange exchange) throws IOException {
        try (exchange) {
            if (!method(exchange, "GET")) {
                return;
            }
            json(exchange, HTTP_OK, new ScenarioList(DEFAULT_SCENARIO, files.keySet().stream().sorted().toList()));
        }
    }

    private void simulate(HttpExchange exchange) throws IOException {
        try (exchange) {
            if (!method(exchange, "POST")) {
                return;
            }
            byte[] body = exchange.getRequestBody().readNBytes(REQUEST_LIMIT + 1);
            if (body.length > REQUEST_LIMIT) {
                json(exchange, HTTP_ENTITY_TOO_LARGE, Map.of("error", "Simulation request is too large"));
                return;
            }
            try {
                SimulationRequest request = Json.MAPPER.readValue(body, SimulationRequest.class);
                if (request == null || request.scenarioId() == null) {
                    throw new IllegalArgumentException("Expected a scenario ID");
                }
                String file = files.get(request.scenarioId());
                if (file == null) {
                    json(exchange, HTTP_NOT_FOUND, Map.of("error", "Unknown scenario"));
                    return;
                }
                Scenario scenario = Json.MAPPER.readValue(BENCHMARKS.resolve(file).toFile(), Scenario.class);
                List<Closure> interventions = request.closures() == null ? List.of() : request.closures().stream()
                        .map(closure -> toRoadClosure(scenario, closure))
                        .toList();
                SimulationResult result = new RebalancingService().simulate(scenario, interventions);
                json(exchange, HTTP_OK, new Playback(scenario, result));
            } catch (IllegalArgumentException | JsonProcessingException exception) {
                json(exchange, HTTP_BAD_REQUEST, Map.of("error", "Invalid scenario or road closure"));
            }
        }
    }

    private static Closure toRoadClosure(Scenario scenario, ManualClosure closure) {
        if (closure == null || closure.edgeId() == null) {
            throw new IllegalArgumentException("Expected a road ID");
        }
        if (closure.atMinute() == null || !closure.atMinute().isNumber()) {
            throw new IllegalArgumentException("Expected a numeric closure time");
        }
        Edge selected = scenario.edges().stream()
                .filter(edge -> edge.id().equals(closure.edgeId()))
                .findFirst()
                .orElseThrow(() -> new IllegalArgumentException("Unknown road"));
        List<String> directions = scenario.edges().stream()
                .filter(edge -> edge.id().equals(selected.id())
                        || edge.from().equals(selected.to()) && edge.to().equals(selected.from()))
                .map(Edge::id)
                .toList();
        return new Closure(closure.atMinute().doubleValue(), directions);
    }

    private void staticFile(HttpExchange exchange) throws IOException {
        try (exchange) {
            if (!method(exchange, "GET")) {
                return;
            }
            String requestPath = exchange.getRequestURI().getPath();
            Path file = FRONTEND.resolve(requestPath.equals("/") ? "index.html" : requestPath.substring(1)).normalize();
            if (!file.startsWith(FRONTEND) || !Files.isRegularFile(file)) {
                json(exchange, HTTP_NOT_FOUND, Map.of("error", "Page not found. Build the React frontend or run its dev server."));
                return;
            }
            String contentType = switch (file.getFileName().toString().replaceFirst("^.*\\.", "")) {
                case "html" -> "text/html; charset=utf-8";
                case "css" -> "text/css; charset=utf-8";
                case "js" -> "text/javascript; charset=utf-8";
                case "svg" -> "image/svg+xml";
                case "woff2" -> "font/woff2";
                default -> "application/octet-stream";
            };
            exchange.getResponseHeaders().set("Content-Type", contentType);
            exchange.sendResponseHeaders(HTTP_OK, Files.size(file));
            Files.copy(file, exchange.getResponseBody());
        }
    }

    private static boolean method(HttpExchange exchange, String method) throws IOException {
        if (exchange.getRequestMethod().equals(method)) {
            return true;
        }
        exchange.getResponseHeaders().set("Allow", method);
        json(exchange, HTTP_BAD_METHOD, Map.of("error", "Use " + method));
        return false;
    }

    private static void json(HttpExchange exchange, int status, Object value) throws IOException {
        byte[] response = Json.MAPPER.writeValueAsBytes(value);
        exchange.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        exchange.sendResponseHeaders(status, response.length);
        exchange.getResponseBody().write(response);
    }

    private record ScenarioList(String defaultScenario, List<String> scenarios) {
    }

    private record SimulationRequest(String scenarioId, List<ManualClosure> closures) {
    }

    private record ManualClosure(JsonNode atMinute, String edgeId) {
    }

    private record Playback(Scenario scenario, SimulationResult result) {
    }
}
