package com.chomiii.team;

import com.chomiii.chat.ChatApiException;
import java.io.IOException;
import java.time.Duration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import org.springframework.context.event.ContextClosedEvent;
import org.springframework.context.event.EventListener;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * One open line to every web page, so news arrives in a single trip instead of
 * "something changed" followed by the page asking what. A page that is slow to
 * read gets the newest picture next, never a backlog.
 */
@Component
public class LivePages {
    /** Often enough that no proxy on the way thinks the line is dead. */
    private static final long BEAT_SECONDS = 15;
    /** After this the page connects again, which checks the session again. */
    private static final Duration LIFE = Duration.ofMinutes(30);
    private static final int MAX_PER_OWNER = 20;

    private final TeamService team;
    private final Switchboard switchboard;
    private final Set<Page> pages = ConcurrentHashMap.newKeySet();
    private final ScheduledExecutorService clock = Executors.newSingleThreadScheduledExecutor(
            Thread.ofPlatform().daemon().name("page-beat").factory());

    public LivePages(TeamService team, Switchboard switchboard) {
        this.team = team;
        this.switchboard = switchboard;
        clock.scheduleWithFixedDelay(() -> pages.forEach(Page::beat), BEAT_SECONDS, BEAT_SECONDS, TimeUnit.SECONDS);
    }

    public record View(TeamService.State state, TeamService.ThreadDetail thread) {}

    SseEmitter open(String owner, String thread) {
        if (pages.stream().filter(page -> page.owner.equals(owner)).count() >= MAX_PER_OWNER) {
            throw new ChatApiException(HttpStatus.TOO_MANY_REQUESTS, "Too many open pages. Close one and try again.");
        }
        var page = new Page(owner, thread);
        pages.add(page);
        switchboard.watch(owner, page);
        page.changed();
        return page.line;
    }

    /** Before the server stops, because it waits for open lines and these never end by themselves. */
    @EventListener(ContextClosedEvent.class)
    void close() {
        clock.shutdownNow();
        pages.forEach(Page::close);
    }

    private final class Page implements Switchboard.Watcher {
        final String owner;
        final String thread;
        final SseEmitter line = new SseEmitter(LIFE.toMillis());
        private final Map<String, Switchboard.Words> words = new LinkedHashMap<>();
        private boolean changed;
        private boolean beat;
        private boolean online;
        private boolean busy;
        private boolean closed;

        Page(String owner, String thread) {
            this.owner = owner;
            this.thread = thread;
            line.onTimeout(this::close);
            line.onError(gone -> close());
            line.onCompletion(this::close);
        }

        @Override
        public synchronized void changed() {
            changed = true;
            send();
        }

        @Override
        public synchronized void words(Switchboard.Words said) {
            words.put(said.runId(), said);
            send();
        }

        /** Keeps the line open, and notices a computer that went quiet. */
        synchronized void beat() {
            beat = true;
            if (online != switchboard.now(owner).online()) changed = true;
            send();
        }

        private void send() {
            if (busy || closed) return;
            busy = true;
            Thread.startVirtualThread(this::sendAll);
        }

        private void sendAll() {
            for (;;) {
                boolean look;
                boolean only;
                List<Switchboard.Words> said;
                synchronized (this) {
                    look = changed;
                    only = beat && !changed && words.isEmpty();
                    said = List.copyOf(words.values());
                    if (closed || !(look || beat || !said.isEmpty())) {
                        busy = false;
                        return;
                    }
                    changed = false;
                    beat = false;
                    words.clear();
                }
                try {
                    if (only) line.send(SseEmitter.event().comment("beat"));
                    for (var each : said) line.send(SseEmitter.event().name("words").data(each));
                    if (look) line.send(SseEmitter.event().name("view").data(view()));
                } catch (IOException | RuntimeException gone) {
                    line.completeWithError(gone);
                    close();
                }
            }
        }

        private View view() {
            var state = team.state(owner, thread);
            synchronized (this) {
                online = state.computer().online();
            }
            try {
                return new View(state, thread == null ? null : team.thread(owner, thread, null));
            } catch (ChatApiException missing) {
                return new View(state, null);
            }
        }

        void close() {
            synchronized (this) {
                if (closed) return;
                closed = true;
            }
            pages.remove(this);
            switchboard.unwatch(owner, this);
            line.complete();
        }
    }
}
