package com.chomiii.team;

import com.chomiii.chat.ChatApiException;
import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.context.request.async.DeferredResult;

/**
 * Wakes the two sides that wait on each other: the owner's open web pages and
 * the owner's computer. It holds signals only. Anything that matters is in the
 * database, so losing this object (a restart, a free host going to sleep)
 * costs one refresh and never work.
 *
 * <p>The computer always has one question waiting here. When something happens,
 * the answer to that question carries the work itself, so a message costs one
 * trip and not two. While nothing happens no database is touched, which lets a
 * free hosted Postgres sleep all day. This also means the backend runs as a
 * single instance.
 */
@Component
public class Switchboard {
    static final Duration POLL = Duration.ofSeconds(25);
    static final Duration CALL = Duration.ofSeconds(35);
    private static final int MAX_CALLS = 32;

    /** What the paired computer last said about itself. Never secrets. */
    public record ComputerStatus(String version, JsonNode details) {}
    public record Changes(long revision, boolean online, ComputerStatus computer) {}
    /** A question for the computer that is answered live and never stored. */
    public record Call(String id, String method, JsonNode params) {}
    /** What a bot is saying right now, before it is finished. Never stored. */
    public record Words(String runId, int part, String text) {}

    /** An open web page. */
    public interface Watcher {
        void changed();

        void words(Words words);
    }

    /** The computer's waiting question, and how to find the answer to it. */
    private record Parked(DeferredResult<RunDtos.PollReply> reply, Supplier<RunDtos.PollReply> look) {}

    private static final class Line {
        long revision = System.currentTimeMillis();
        boolean work = true;
        boolean looking;
        String bootId = "";
        int capacity;
        Instant due;
        Instant seen = Instant.EPOCH;
        ComputerStatus status;
        Parked parked;
        final Set<Watcher> watchers = new HashSet<>();
        final Deque<Call> calls = new ArrayDeque<>();
        final Set<String> opened = new HashSet<>();
        final Map<String, DeferredResult<JsonNode>> answers = new ConcurrentHashMap<>();
    }

    private final Map<String, Line> lines = new ConcurrentHashMap<>();
    private volatile boolean closed;

    private Line line(String owner) {
        return lines.computeIfAbsent(owner, key -> new Line());
    }

    /** Something the web page shows has changed. */
    public void pageChanged(String owner) {
        afterCommit(() -> signal(owner, false));
    }

    /** Something the computer must act on has changed (the page shows it too). */
    public void workChanged(String owner) {
        afterCommit(() -> signal(owner, true));
    }

    private void signal(String owner, boolean work) {
        Line line = line(owner);
        List<Watcher> watchers;
        synchronized (line) {
            line.revision++;
            if (work) line.work = true;
            watchers = List.copyOf(line.watchers);
        }
        if (work) answerParked(line);
        watchers.forEach(Watcher::changed);
    }

    /** Answers the waiting question, if there is one and there is something to say. */
    private void answerParked(Line line) {
        synchronized (line) {
            if (line.looking || line.parked == null || !(line.work || !line.calls.isEmpty())) return;
            line.looking = true;
        }
        Thread.startVirtualThread(() -> look(line));
    }

    /** One of these runs per owner at a time, so nothing is handed out twice. */
    private static void look(Line line) {
        for (;;) {
            Parked parked;
            boolean work;
            synchronized (line) {
                parked = line.parked;
                work = line.work;
                if (parked == null || !(work || !line.calls.isEmpty())) {
                    line.looking = false;
                    return;
                }
                line.work = false;
            }
            RunDtos.PollReply found = RunDtos.PollReply.empty();
            RuntimeException problem = null;
            try {
                if (work) found = parked.look().get();
            } catch (RuntimeException failed) {
                problem = failed;
            }
            synchronized (line) {
                found = found.with(List.copyOf(line.calls));
                if (problem == null && found.isEmpty()) continue;
                line.calls.clear();
                found.decisions().forEach(decision -> line.opened.remove(decision.askId()));
                found.finished().forEach(finished -> line.opened.remove(finished.runId()));
                // An answer can be lost on the way. The next question says what the
                // computer already holds, so looking once more gives it the rest.
                if (work) line.work = true;
                if (line.parked == parked) line.parked = null;
            }
            if (problem == null) parked.reply().setResult(found);
            else parked.reply().setErrorResult(problem);
        }
    }

    private static void afterCommit(Runnable signal) {
        if (TransactionSynchronizationManager.isSynchronizationActive()
                && TransactionSynchronizationManager.isActualTransactionActive()) {
            TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
                @Override
                public void afterCommit() {
                    signal.run();
                }
            });
        } else {
            signal.run();
        }
    }

    // ---- web page side ----------------------------------------------------

    public Changes now(String owner) {
        Line line = line(owner);
        synchronized (line) {
            return snapshot(line);
        }
    }

    public void watch(String owner, Watcher watcher) {
        Line line = line(owner);
        synchronized (line) {
            line.watchers.add(watcher);
        }
    }

    public void unwatch(String owner, Watcher watcher) {
        Line line = line(owner);
        synchronized (line) {
            line.watchers.remove(watcher);
        }
    }

    private static Changes snapshot(Line line) {
        boolean online = line.parked != null || line.seen.isAfter(Instant.now().minusSeconds(40));
        return new Changes(line.revision, online, line.status);
    }

    /** Asks the connected computer something and waits for its live answer. */
    public DeferredResult<JsonNode> ask(String owner, String method, JsonNode params) {
        Line line = line(owner);
        var call = new Call(UUID.randomUUID().toString(), method, params);
        var answer = new DeferredResult<JsonNode>(CALL.toMillis());
        answer.onTimeout(() -> answer.setErrorResult(new ChatApiException(HttpStatus.GATEWAY_TIMEOUT,
                "Your computer took too long to answer.")));
        answer.onCompletion(() -> {
            synchronized (line) {
                line.answers.remove(call.id());
                line.calls.remove(call);
            }
        });
        synchronized (line) {
            if (!snapshot(line).online()) {
                throw new ChatApiException(HttpStatus.CONFLICT, "Your computer is not connected.");
            }
            if (line.answers.size() >= MAX_CALLS) {
                throw new ChatApiException(HttpStatus.TOO_MANY_REQUESTS, "Your computer is busy. Try again.");
            }
            line.calls.add(call);
            line.answers.put(call.id(), answer);
        }
        answerParked(line);
        return answer;
    }

    // ---- computer side ----------------------------------------------------

    /**
     * The computer asks what there is to do. The answer comes at once when there
     * is something, or later when something happens, or empty after 25 seconds.
     */
    DeferredResult<RunDtos.PollReply> park(String owner, String bootId, int capacity, ComputerStatus status,
            Supplier<RunDtos.PollReply> look) {
        if (closed) throw closing();
        Line line = line(owner);
        Parked older;
        Parked parked;
        boolean cameOnline;
        synchronized (line) {
            cameOnline = !snapshot(line).online() || !status.equals(line.status);
            Instant now = Instant.now();
            line.seen = now;
            line.status = status;
            // Jobs may have queued up while every slot was taken, and a routine may be due.
            if (!line.bootId.equals(bootId) || (line.capacity <= 0 && capacity > 0)
                    || (line.due != null && !now.isBefore(line.due))) {
                line.work = true;
            }
            line.bootId = bootId;
            line.capacity = capacity;
            long wait = POLL.toMillis();
            if (line.due != null && now.isBefore(line.due)) {
                wait = Math.min(wait, Math.max(1, Duration.between(now, line.due).toMillis()));
            }
            parked = new Parked(new DeferredResult<>(wait, RunDtos.PollReply::empty), look);
            var mine = parked;
            parked.reply().onCompletion(() -> {
                synchronized (line) {
                    if (line.parked == mine) line.parked = null;
                    line.seen = Instant.now();
                }
            });
            older = line.parked;
            line.parked = parked;
        }
        if (older != null) older.reply().setResult(RunDtos.PollReply.empty());
        if (cameOnline) signal(owner, false);
        answerParked(line);
        return parked.reply();
    }

    void nextDue(String owner, Instant due) {
        Line line = line(owner);
        synchronized (line) {
            line.due = due;
        }
    }

    /** The computer now waits for this request or teammate, although its question went out before. */
    void expect(String owner, String id) {
        Line line = line(owner);
        synchronized (line) {
            line.opened.add(id);
        }
    }

    /** Everything opened since the computer last said what it waits for. */
    Set<String> opened(String owner, List<String> known) {
        Line line = line(owner);
        synchronized (line) {
            known.forEach(line.opened::remove);
            return Set.copyOf(line.opened);
        }
    }

    void words(String owner, Words words) {
        Line line = line(owner);
        List<Watcher> watchers;
        synchronized (line) {
            watchers = List.copyOf(line.watchers);
        }
        watchers.forEach(watcher -> watcher.words(words));
    }

    void answer(String owner, String callId, JsonNode result, String error) {
        Line line = line(owner);
        var waiting = line.answers.get(callId);
        if (waiting == null) return;
        if (error != null) waiting.setErrorResult(new ChatApiException(HttpStatus.BAD_GATEWAY, error));
        else waiting.setResult(result);
    }

    /**
     * A server that stops first waits for every open question. These would wait
     * for news that is not coming, so they are let go. The computer asks again.
     */
    @EventListener(ContextClosedEvent.class)
    void close() {
        closed = true;
        for (Line line : lines.values()) {
            Parked parked;
            synchronized (line) {
                parked = line.parked;
                line.parked = null;
            }
            if (parked != null) parked.reply().setResult(RunDtos.PollReply.empty());
            List.copyOf(line.answers.values()).forEach(answer -> answer.setErrorResult(closing()));
        }
    }

    private static ChatApiException closing() {
        return new ChatApiException(HttpStatus.SERVICE_UNAVAILABLE, "chomiii is restarting. Try again in a moment.");
    }

    /** The owner unpaired the computer or deleted the account. */
    void hangUp(String owner) {
        Line line = line(owner);
        Parked parked;
        synchronized (line) {
            line.status = null;
            line.seen = Instant.EPOCH;
            line.bootId = "";
            line.opened.clear();
            parked = line.parked;
            line.parked = null;
        }
        if (parked != null) parked.reply().setResult(RunDtos.PollReply.empty());
        signal(owner, true);
    }
}
