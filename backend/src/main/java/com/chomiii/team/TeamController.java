package com.chomiii.team;

import com.chomiii.session.AnonymousSessionFilter;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.DeferredResult;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/** What the web page calls. The owner always comes from the session, never from the request. */
@RestController
@RequestMapping("/api/team")
public class TeamController {
    /** Live questions the page may put to the owner's own computer. */
    private static final Set<String> CALLS = Set.of("status", "warm", "screen", "input", "files.list", "files.read",
            "files.write", "model.get", "model.set", "model.list", "google.start", "google.finish", "google.unlink",
            "open", "shots", "shot");
    private static final String OWNER = AnonymousSessionFilter.OWNER_ATTRIBUTE;

    private final TeamService team;
    private final Pairing pairing;
    private final Switchboard switchboard;
    private final LivePages pages;

    public TeamController(TeamService team, Pairing pairing, Switchboard switchboard, LivePages pages) {
        this.team = team;
        this.pairing = pairing;
        this.switchboard = switchboard;
        this.pages = pages;
    }

    public record MessageForm(String text, UUID key) {}
    public record StartForm(UUID id, String botId, String text) {}
    public record RenameForm(String title) {}
    public record DecisionForm(List<String> askIds, String decision, String answer) {}
    public record PairForm(String code) {}
    public record CallForm(String method, JsonNode params) {}

    @PostMapping("/begin")
    public TeamService.State begin(@RequestAttribute(OWNER) String owner) {
        team.begin(owner);
        return team.state(owner);
    }

    @GetMapping("/state")
    public TeamService.State state(@RequestAttribute(OWNER) String owner) {
        return team.state(owner);
    }

    /** Everything the page shows, sent again whenever it changes, and answers while they are being written. */
    @GetMapping(value = "/live", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter live(@RequestAttribute(OWNER) String owner, @RequestParam(required = false) String thread,
            HttpServletResponse response) {
        // Asks proxies on the way to pass every word on at once.
        response.setHeader("Cache-Control", "no-cache, no-transform");
        response.setHeader("X-Accel-Buffering", "no");
        return pages.open(owner, thread);
    }

    @GetMapping("/threads/{id}")
    public TeamService.ThreadDetail thread(@RequestAttribute(OWNER) String owner, @PathVariable String id,
            @RequestParam(required = false) Long before) {
        return team.thread(owner, id, before);
    }

    @GetMapping("/threads")
    public TeamService.ThreadPage threads(@RequestAttribute(OWNER) String owner, @RequestParam Instant before) {
        return team.threads(owner, before);
    }

    @PostMapping("/threads")
    public ResponseEntity<Map<String, String>> start(@RequestAttribute(OWNER) String owner, @RequestBody StartForm form) {
        if (form.id() == null) throw TeamService.bad("A chat id is required.");
        team.start(owner, form.id().toString(), form.botId(), form.text());
        return created(form.id().toString());
    }

    @PutMapping("/threads/{id}")
    public ResponseEntity<Void> rename(@RequestAttribute(OWNER) String owner, @PathVariable String id,
            @RequestBody RenameForm form) {
        team.rename(owner, id, form.title());
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/threads/{id}")
    public ResponseEntity<Void> delete(@RequestAttribute(OWNER) String owner, @PathVariable String id) {
        team.delete(owner, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/threads/{id}/messages")
    public ResponseEntity<TeamService.MessageView> post(@RequestAttribute(OWNER) String owner, @PathVariable String id,
            @RequestBody MessageForm form) {
        if (form.key() == null) throw TeamService.bad("A message key is required.");
        return ResponseEntity.status(HttpStatus.CREATED).body(team.post(owner, id, form.text(), form.key().toString()));
    }

    @PostMapping("/asks")
    public ResponseEntity<Void> decide(@RequestAttribute(OWNER) String owner, @RequestBody DecisionForm form) {
        team.decide(owner, form.askIds(), form.decision(), form.answer());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/runs/{id}/cancel")
    public ResponseEntity<Void> cancel(@RequestAttribute(OWNER) String owner, @PathVariable String id) {
        team.cancelRun(owner, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/bots")
    public ResponseEntity<Map<String, String>> createBot(@RequestAttribute(OWNER) String owner,
            @RequestBody TeamService.BotForm form) {
        return created(team.createBot(owner, form));
    }

    @PutMapping("/bots/{id}")
    public ResponseEntity<Void> updateBot(@RequestAttribute(OWNER) String owner, @PathVariable String id,
            @RequestBody TeamService.BotForm form) {
        team.updateBot(owner, id, form);
        return ResponseEntity.noContent().build();
    }

    @DeleteMapping("/bots/{id}")
    public ResponseEntity<Void> archiveBot(@RequestAttribute(OWNER) String owner, @PathVariable String id) {
        team.archiveBot(owner, id);
        return ResponseEntity.noContent().build();
    }

    @GetMapping("/rules")
    public List<TeamService.RuleView> rules(@RequestAttribute(OWNER) String owner) {
        return team.rules(owner);
    }

    @DeleteMapping("/rules/{id}")
    public ResponseEntity<Void> forgetRule(@RequestAttribute(OWNER) String owner, @PathVariable String id) {
        team.forgetRule(owner, id);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/computer/pair")
    public Map<String, String> pair(@RequestAttribute(OWNER) String owner, @RequestBody PairForm form) {
        return Map.of("name", pairing.accept(owner, form.code()));
    }

    @DeleteMapping("/computer")
    public ResponseEntity<Void> unpair(@RequestAttribute(OWNER) String owner) {
        pairing.unpair(owner);
        return ResponseEntity.noContent().build();
    }

    /** Passed straight to the owner's computer and back. Nothing here is stored or logged. */
    @PostMapping("/computer/ask")
    public DeferredResult<JsonNode> ask(@RequestAttribute(OWNER) String owner, @RequestBody CallForm form) {
        if (form.method() == null || !CALLS.contains(form.method())) throw TeamService.bad("Unknown request.");
        return switchboard.ask(owner, form.method(), form.params());
    }

    private static ResponseEntity<Map<String, String>> created(String id) {
        return ResponseEntity.status(HttpStatus.CREATED).body(Map.of("id", id));
    }
}
