package com.chomiii.team;

import com.chomiii.chat.ChatApiException;
import com.chomiii.team.RunDtos.AskReply;
import com.chomiii.team.RunDtos.Asks;
import com.chomiii.team.RunDtos.CallAnswer;
import com.chomiii.team.RunDtos.ChildRequest;
import com.chomiii.team.RunDtos.Finish;
import com.chomiii.team.RunDtos.Poll;
import com.chomiii.team.RunDtos.PollReply;
import com.chomiii.team.RunDtos.Say;
import com.chomiii.team.RunDtos.Said;
import com.chomiii.team.RunDtos.Steps;
import com.chomiii.team.RunDtos.ToolRequest;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.DeferredResult;

/** The only door for the paired computer. It always calls out to here; nothing calls in to it. */
@RestController
@RequestMapping("/api/computer")
public class ComputerController {
    private static final int MAX_DETAILS = 4_000;
    private final RunService runs;
    private final Pairing pairing;
    private final Switchboard switchboard;

    public ComputerController(RunService runs, Pairing pairing, Switchboard switchboard) {
        this.runs = runs;
        this.pairing = pairing;
        this.switchboard = switchboard;
    }

    public record PairRequest(@NotBlank String name) {}
    public record ClaimRequest(@NotBlank String secret) {}

    @PostMapping("/pair")
    public Pairing.Offer pair(@Valid @RequestBody PairRequest request) {
        return pairing.offer(request.name());
    }

    @PostMapping("/pair/claim")
    public Pairing.Claim claim(@Valid @RequestBody ClaimRequest request) {
        return pairing.claim(request.secret());
    }

    @PostMapping("/poll")
    public DeferredResult<PollReply> poll(@RequestHeader(value = "Authorization", required = false) String key,
            @Valid @RequestBody Poll poll) {
        String owner = owner(key);
        JsonNode details = poll.details();
        if (details != null && details.toString().length() > MAX_DETAILS) throw TeamService.bad("Status is too long.");
        return switchboard.park(owner, poll.bootId(), poll.capacity(),
                new Switchboard.ComputerStatus(poll.version(), details), () -> runs.collect(owner, poll.alsoWaitingFor(
                        switchboard.opened(owner, Stream.concat(poll.waitingAsks().stream(), poll.waitingRuns().stream()).toList()))));
    }

    @PostMapping("/calls/{id}")
    public void answer(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody CallAnswer answer) {
        switchboard.answer(owner(key), id, answer.result(), answer.error());
    }

    @PostMapping("/runs/{id}/steps")
    public void step(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody Steps report) {
        runs.steps(owner(key), id, report.steps());
    }

    /** The answer as it is being written. It goes straight to the open pages and nowhere else. */
    @PostMapping("/runs/{id}/words")
    public void words(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody Said said) {
        switchboard.words(owner(key), new Switchboard.Words(id, said.part(), said.text()));
    }

    @PostMapping("/runs/{id}/messages")
    public void say(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody Say message) {
        runs.say(owner(key), id, message);
    }

    @PostMapping("/runs/{id}/asks")
    public List<AskReply> ask(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody Asks request) {
        return runs.ask(owner(key), id, request.asks());
    }

    @PostMapping("/runs/{id}/children")
    public Map<String, String> child(@RequestHeader(value = "Authorization", required = false) String key,
            @PathVariable String id, @Valid @RequestBody ChildRequest request) {
        return Map.of("runId", runs.child(owner(key), id, request));
    }

    @PostMapping("/runs/{id}/tools")
    public Object tool(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody ToolRequest request) {
        return runs.tool(owner(key), id, request);
    }

    @PostMapping("/runs/{id}/finish")
    public void finish(@RequestHeader(value = "Authorization", required = false) String key, @PathVariable String id,
            @Valid @RequestBody Finish finish) {
        runs.finish(owner(key), id, finish);
    }

    private String owner(String header) {
        String owner = pairing.ownerOf(header != null && header.startsWith("Bearer ") ? header.substring(7) : null);
        if (owner == null) throw new ChatApiException(HttpStatus.UNAUTHORIZED, "This computer is not paired.");
        return owner;
    }
}
