package com.chomiii.team;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

/** The two real clients, a browser and a computer, over real HTTP. */
@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:(postgresql|mysql):.*")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {"chomiii.accounts.required=true", "chomiii.accounts.signups=code",
                "chomiii.accounts.setup-code=letmein"})
@ActiveProfiles("local")
class TeamHttpTest {
    private static final HttpClient HTTP = HttpClient.newHttpClient();
    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    @Test
    void signUpPairWorkAndDeleteEverything() throws Exception {
        var browser = new Browser();
        assertThat(browser.call("GET", "/api/team/state", null).statusCode()).isEqualTo(401);
        JsonNode me = body(browser.call("GET", "/api/account", null));
        assertThat(me.path("required").asBoolean()).isTrue();
        assertThat(me.path("signups").asText()).isEqualTo("code");
        String anonymous = browser.cookies;

        String email = UUID.randomUUID() + "@example.com";
        assertThat(browser.call("POST", "/api/account", Map.of("email", email, "password", "long enough one",
                "code", "wrong")).statusCode()).isEqualTo(403);
        assertThat(browser.call("POST", "/api/account", Map.of("email", email, "password", "short",
                "code", "letmein")).statusCode()).isEqualTo(400);
        assertThat(browser.call("POST", "/api/account", Map.of("email", email.toUpperCase(), "password",
                "long enough one", "code", "letmein")).statusCode()).isEqualTo(204);
        assertThat(body(browser.call("GET", "/api/account", null)).path("email").asText()).isEqualTo(email);

        // The anonymous cookie from before the account no longer opens anything.
        var leftover = new Browser();
        leftover.cookies = anonymous;
        for (String closed : List.of("/api/team/state", "/api/%74eam/state", "/api/memories", "/api/account/../team/state",
                "/api/account/../memories", "/api/memories;account")) {
            assertThat(leftover.call("GET", closed, null).statusCode()).as(closed).isIn(400, 401, 404);
        }

        JsonNode state = body(browser.call("POST", "/api/team/begin", Map.of()));
        assertThat(state.path("bots")).hasSize(1);
        assertThat(state.path("threads")).as("a chat starts with its first message").isEmpty();
        assertThat(state.path("more").asBoolean(true)).isFalse();
        String thread = UUID.randomUUID().toString();
        assertThat(state.path("computer").path("paired").asBoolean()).isFalse();
        assertThat(browser.call("POST", "/api/team/computer/ask", Map.of("method", "status", "params", Map.of()))
                .statusCode()).isEqualTo(409);

        var computer = new Computer();
        JsonNode offer = body(computer.call("/api/computer/pair", Map.of("name", "My laptop")));
        assertThat(body(computer.claim(offer)).path("status").asText()).isEqualTo("waiting");
        assertThat(browser.call("POST", "/api/team/computer/pair", Map.of("code", "AAAA-AAAA")).statusCode()).isEqualTo(404);
        assertThat(body(browser.call("POST", "/api/team/computer/pair", Map.of("code",
                offer.path("code").asText().toLowerCase().replace("-", " ")))).path("name").asText()).isEqualTo("My laptop");
        computer.token = body(computer.claim(offer)).path("token").asText();
        assertThat(computer.claim(offer).statusCode()).as("a code works once").isEqualTo(410);

        // The waiting question brings the job itself, and the page hears the answer while it is written.
        assertThat(body(computer.poll(List.of())).path("runs")).isEmpty();
        CompletableFuture<HttpResponse<String>> parked = computer.pollLater(List.of());
        Thread.sleep(200);
        assertThat(parked).isNotDone();
        for (int lostReply = 0; lostReply < 2; lostReply++) {
            var started = browser.call("POST", "/api/team/threads", Map.of("id", thread, "text", "Hello"));
            assertThat(started.statusCode()).isEqualTo(201);
            assertThat(json.readTree(started.body())).isEqualTo(json.valueToTree(Map.of("id", thread)));
        }
        JsonNode job = body(parked.get(5, TimeUnit.SECONDS)).path("runs").get(0);
        String run = job.path("id").asText();
        assertThat(job.path("goal").asText()).isEqualTo("Hello");
        assertThat(job.has("threadKind")).isFalse();

        try (var page = browser.watch(thread)) {
            assertThat(page.next("view").path("thread").path("runs").get(0).path("status").asText()).isEqualTo("running");
            computer.call("/api/computer/runs/" + run + "/words", Map.of("part", 1, "text", "Hi"));
            assertThat(page.next("words").path("text").asText()).isEqualTo("Hi");
            assertThat(computer.call("/api/computer/runs/" + run + "/finish", Map.of("status", "done", "text", "Hi!",
                    "seenSeq", job.path("seenSeq").asLong(), "steps", List.of(Map.of("seq", 100, "tool", "calendar_list",
                            "label", "Checked your calendar", "state", "done")))).statusCode()).isEqualTo(200);
            JsonNode view = page.next("view").path("thread");
            assertThat(view.path("messages").findValuesAsText("text")).endsWith("Hello", "Hi!");
            assertThat(view.path("runs").get(0).path("steps").get(0).path("state").asText()).isEqualTo("done");
        }
        assertThat(body(browser.call("GET", "/api/team/threads/" + thread, null)).path("messages").findValuesAsText("text"))
                .endsWith("Hello", "Hi!");
        var stranger = new Browser();
        assertThat(stranger.call("GET", "/api/team/live?thread=" + thread, null).statusCode()).isEqualTo(401);

        // A live question goes to the computer and back without touching the database.
        var asked = browser.callLater("POST", "/api/team/computer/ask", Map.of("method", "status", "params", Map.of("a", 1)));
        JsonNode call = null;
        for (int i = 0; i < 5 && call == null; i++) call = body(computer.poll(List.of())).path("calls").get(0);
        assertThat(call.path("method").asText()).isEqualTo("status");
        computer.call("/api/computer/calls/" + call.path("id").asText(), Map.of("result", Map.of("ok", true)));
        assertThat(body(asked.get(5, TimeUnit.SECONDS)).path("ok").asBoolean()).isTrue();
        for (String unknown : List.of("shell", "teach.start", "teach.stop")) {
            assertThat(browser.call("POST", "/api/team/computer/ask", Map.of("method", unknown, "params", Map.of()))
                    .statusCode()).as(unknown).isEqualTo(400);
        }
        for (String gone : List.of("people", "routines", "skills")) {
            assertThat(browser.call("GET", "/api/team/" + gone, null).statusCode()).as(gone).isEqualTo(404);
        }

        // The rest of what the page may do with a chat.
        String path = "/api/team/threads/" + thread;
        assertThat(browser.call("PUT", path, Map.of("title", "Saying hello")).statusCode()).isEqualTo(204);
        JsonNode chat = body(browser.call("GET", "/api/team/state", null)).path("threads").get(0);
        assertThat(chat.path("title").asText()).isEqualTo("Saying hello");
        assertThat(chat.path("last").path("text").asText()).isEqualTo("Hi!");
        assertThat(body(browser.call("GET", "/api/team/threads?before=2100-01-01T00:00:00Z", null)).path("threads")).hasSize(1);
        JsonNode earlier = body(browser.call("GET", "/api/team/threads?before=" + chat.path("last").path("at").asText(), null));
        assertThat(earlier.path("threads")).isEmpty();
        assertThat(earlier.path("more").asBoolean(true)).isFalse();
        assertThat(browser.call("GET", "/api/team/threads?before=yesterday", null).statusCode()).isEqualTo(400);
        assertThat(browser.call("POST", "/api/team/threads", Map.of("text", "No id")).statusCode()).isEqualTo(400);
        assertThat(body(browser.call("GET", "/api/team/rules", null))).isEmpty();
        assertThat(browser.call("DELETE", path, null).statusCode()).isEqualTo(204);
        assertThat(browser.call("GET", path, null).statusCode()).isEqualTo(404);

        // Another site's page cannot act through this browser's cookie.
        browser.origin = "https://evil.example";
        assertThat(browser.call("POST", "/api/team/begin", Map.of()).statusCode()).isEqualTo(403);
        browser.origin = "http://localhost:5173";

        String owner = jdbc.queryForObject("select owner_hash from accounts where email = ?", String.class, email);
        assertThat(browser.call("DELETE", "/api/account", null).statusCode()).isEqualTo(204);
        for (String table : List.of("browser_sessions", "bots", "bot_threads", "bot_runs", "computers", "accounts")) {
            assertThat(jdbc.queryForObject("select count(*) from " + table + " where owner_hash = ?", Integer.class, owner))
                    .as(table).isZero();
        }
        assertThat(computer.poll(List.of()).statusCode()).isEqualTo(401);
    }

    @Test
    void anIdlePollNeverTouchesTheDatabase() throws Exception {
        String owner = (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "");
        var switchboard = new Switchboard();
        var status = new Switchboard.ComputerStatus("1", null);
        var looks = new java.util.concurrent.atomic.AtomicInteger();
        var found = new java.util.concurrent.atomic.AtomicReference<>(RunDtos.PollReply.empty());
        java.util.function.BiFunction<String, Integer, org.springframework.web.context.request.async.DeferredResult<RunDtos.PollReply>> poll =
                (boot, capacity) -> switchboard.park(owner, boot, capacity, status, () -> {
                    looks.incrementAndGet();
                    return found.get();
                });
        java.util.function.BiConsumer<String, Integer> looked = (why, times) -> {
            try {
                for (int i = 0; i < 100 && looks.get() < times; i++) Thread.sleep(10);
                Thread.sleep(50);
            } catch (InterruptedException stopped) {
                throw new IllegalStateException(stopped);
            }
            assertThat(looks.getAndSet(0)).as(why).isEqualTo(times);
        };

        poll.apply("boot", 3);
        looked.accept("a computer that just started", 1);
        poll.apply("boot", 3);
        looked.accept("nothing happened since", 0);
        poll.apply("boot", 0);
        looked.accept("every slot is taken", 0);
        var parked = poll.apply("boot", 1);
        looked.accept("a slot came free", 1);
        assertThat(parked.hasResult()).as("nothing found, so it keeps waiting").isFalse();

        found.set(new RunDtos.PollReply(List.of(), List.of(), List.of("run"), List.of(), List.of(), List.of()));
        switchboard.workChanged(owner);
        looked.accept("something happened", 1);
        assertThat(parked.getResult()).as("the waiting question brings it").isEqualTo(found.get());
        found.set(RunDtos.PollReply.empty());
        poll.apply("boot", 1);
        looked.accept("the last answer may have been lost", 1);
        poll.apply("restarted", 1);
        looked.accept("another start of the computer", 1);
        switchboard.nextDue(owner, java.time.Instant.now().minusSeconds(1));
        poll.apply("restarted", 1);
        looked.accept("a routine is due", 1);
    }

    private JsonNode body(HttpResponse<String> response) throws Exception {
        assertThat(response.statusCode()).as(response.body()).isBetween(200, 299);
        return json.readTree(response.body());
    }

    private HttpRequest.Builder request(String method, String path, Object body) throws Exception {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
                .header("Content-Type", "application/json").method(method, body == null
                        ? HttpRequest.BodyPublishers.noBody()
                        : HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
    }

    private final class Browser {
        String cookies = "";
        String origin = "http://localhost:5173";

        CompletableFuture<HttpResponse<String>> callLater(String method, String path, Object body) throws Exception {
            var request = request(method, path, body).header("Origin", origin);
            if (!cookies.isEmpty()) request.header("Cookie", cookies);
            return HTTP.sendAsync(request.build(), HttpResponse.BodyHandlers.ofString()).thenApply(response -> {
                for (String cookie : response.headers().allValues("Set-Cookie")) {
                    String pair = cookie.split(";")[0];
                    String name = pair.split("=")[0];
                    cookies = String.join("; ", java.util.stream.Stream.concat(java.util.Arrays.stream(cookies.split("; "))
                            .filter(item -> !item.isEmpty() && !item.startsWith(name + "=")),
                            java.util.stream.Stream.of(pair)).toList());
                }
                return response;
            });
        }

        HttpResponse<String> call(String method, String path, Object body) throws Exception {
            return callLater(method, path, body).get(40, TimeUnit.SECONDS);
        }

        /** The page's open line. */
        Live watch(String thread) throws Exception {
            return new Live(HTTP.send(request("GET", "/api/team/live?thread=" + thread, null).header("Cookie", cookies).build(),
                    HttpResponse.BodyHandlers.ofInputStream()));
        }
    }

    private final class Live implements AutoCloseable {
        private final BufferedReader lines;

        Live(HttpResponse<InputStream> response) {
            assertThat(response.statusCode()).isEqualTo(200);
            lines = new BufferedReader(new InputStreamReader(response.body(), StandardCharsets.UTF_8));
        }

        JsonNode next(String name) throws Exception {
            String event = "";
            for (String line; (line = lines.readLine()) != null;) {
                if (line.startsWith("event:")) event = line.substring(6);
                else if (line.startsWith("data:") && event.equals(name)) return json.readTree(line.substring(5));
            }
            throw new AssertionError("The line ended before " + name);
        }

        @Override
        public void close() throws Exception {
            lines.close();
        }
    }

    private final class Computer {
        String token = "none";

        HttpResponse<String> call(String path, Object body) throws Exception {
            return HTTP.send(request("POST", path, body).header("Authorization", "Bearer " + token).build(),
                    HttpResponse.BodyHandlers.ofString());
        }

        HttpResponse<String> claim(JsonNode offer) throws Exception {
            return call("/api/computer/pair/claim", Map.of("secret", offer.path("secret").asText()));
        }

        CompletableFuture<HttpResponse<String>> pollLater(List<Object> active) throws Exception {
            return HTTP.sendAsync(request("POST", "/api/computer/poll", Map.of("bootId", "b", "version", "1",
                    "active", active, "waitingAsks", List.of(), "waitingRuns", List.of(), "capacity", 2))
                    .header("Authorization", "Bearer " + token).build(), HttpResponse.BodyHandlers.ofString());
        }

        HttpResponse<String> poll(List<Object> active) throws Exception {
            var poll = pollLater(active);
            try {
                return poll.get(2, TimeUnit.SECONDS);
            } catch (java.util.concurrent.TimeoutException quiet) {
                // Nothing to do: the poll is parked. A second one releases it.
                pollLater(active);
                return poll.get(5, TimeUnit.SECONDS);
            }
        }
    }
}
