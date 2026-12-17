package com.chomiii.team;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.stream.Stream;

/** What the backend and the paired computer say to each other. */
public final class RunDtos {
    private RunDtos() {}

    public record ActiveRun(@NotBlank String id, long seenSeq) {}

    public record Poll(@NotBlank @Size(max = 64) String bootId, @Size(max = 20) String version,
            @NotNull @Size(max = 50) List<ActiveRun> active, @NotNull @Size(max = 500) List<String> waitingAsks,
            @NotNull @Size(max = 100) List<String> waitingRuns, int capacity, JsonNode details) {
        /** The same question, asked again after the computer opened more requests. */
        Poll alsoWaitingFor(Collection<String> opened) {
            if (opened.isEmpty()) return this;
            return new Poll(bootId, version, active, join(waitingAsks, opened), join(waitingRuns, opened), capacity, details);
        }

        private static List<String> join(List<String> known, Collection<String> more) {
            return Stream.concat(known.stream(), more.stream()).distinct().toList();
        }
    }

    public record Decision(String askId, String status, String answer) {}
    public record Finished(String runId, String status, String result) {}
    public record Note(String runId, long seq, String text) {}

    public record PollReply(List<Job> runs, List<Decision> decisions, List<String> cancelled,
            List<Finished> finished, List<Note> notes, List<Switchboard.Call> calls) {
        static PollReply empty() {
            return new PollReply(List.of(), List.of(), List.of(), List.of(), List.of(), List.of());
        }

        PollReply with(List<Switchboard.Call> live) {
            return live.isEmpty() ? this : new PollReply(runs, decisions, cancelled, finished, notes, live);
        }

        boolean isEmpty() {
            return runs.isEmpty() && decisions.isEmpty() && cancelled.isEmpty() && finished.isEmpty()
                    && notes.isEmpty() && calls.isEmpty();
        }
    }

    public record Line(String author, String text, Instant at) {}
    public record Teammate(String id, String name, String job) {}
    public record SkillHint(String name, String useWhen) {}

    /** Everything a bot needs to start, or to pick a run up again after a crash. */
    public record Job(String id, String origin, String goal, int depth, int attempts, long seenSeq,
            BotView bot, String threadId, List<Line> history, List<Teammate> teammates,
            List<String> memories, List<PersonView> people, List<SkillHint> skills) {}

    public record BotView(String id, String name, String job, String colour, String model, boolean front) {}

    public record PersonView(String id, String name, String relation, String email, String phone, String notes,
            boolean flexible, boolean trusted) {}

    public record StepReport(int seq, @NotBlank @Size(max = 80) String tool, @NotBlank @Size(max = 300) String label,
            @NotBlank String state) {}
    public record Steps(@NotNull @Size(max = 200) List<@Valid StepReport> steps) {}
    public record Said(int part, @NotNull @Size(max = 40_000) String text) {}

    public record Say(@NotBlank @Size(max = 120) String key, @NotBlank @Size(max = 20_000) String text) {}

    public record AskRequest(@NotBlank @Size(max = 120) String callId, @NotBlank @Size(max = 120) String batchId,
            @NotBlank String kind, @NotBlank @Size(max = 300) String title, @NotNull @Size(max = 8_000) String detail,
            @Size(max = 6) List<@NotBlank @Size(max = 120) String> choices, @Size(max = 250) String ruleKey,
            boolean canAlways) {}
    public record Asks(@NotEmpty @Size(max = 50) List<@Valid AskRequest> asks) {}
    public record AskReply(String askId, String status, String answer) {}

    public record ChildRequest(@NotBlank @Size(max = 120) String callId, @NotBlank String botId,
            @NotBlank @Size(max = 8_000) String task) {}

    public record ToolRequest(@NotBlank @Size(max = 120) String callId, @NotBlank String name, @NotNull JsonNode args) {}

    public record Finish(@NotBlank String status, @NotNull @Size(max = 40_000) String text, long seenSeq,
            @Size(max = 200) List<@Valid StepReport> steps) {}

    public record CallAnswer(JsonNode result, @Size(max = 300) String error) {}
}
