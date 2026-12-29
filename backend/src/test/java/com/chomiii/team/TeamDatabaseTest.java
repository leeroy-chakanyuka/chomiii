package com.chomiii.team;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.chomiii.chat.ChatApiException;
import com.chomiii.memory.MemoryService;
import com.chomiii.team.RunDtos.ActiveRun;
import com.chomiii.team.RunDtos.AskRequest;
import com.chomiii.team.RunDtos.ChildRequest;
import com.chomiii.team.RunDtos.Finish;
import com.chomiii.team.RunDtos.Job;
import com.chomiii.team.RunDtos.Poll;
import com.chomiii.team.RunDtos.PollReply;
import com.chomiii.team.RunDtos.Say;
import com.chomiii.team.RunDtos.StepReport;
import com.chomiii.team.RunDtos.ToolRequest;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.stream.Stream;
import org.assertj.core.api.ThrowableAssert.ThrowingCallable;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/** The run lifecycle against a real database, on both supported engines. */
@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:(postgresql|mysql):.*")
@SpringBootTest
@ActiveProfiles("local")
class TeamDatabaseTest {
    @Autowired TeamService team;
    @Autowired RunService runs;
    @Autowired MemoryService memories;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;
    @Autowired PlatformTransactionManager transactions;
    private final List<String> owners = new ArrayList<>();
    private String owner;
    private String thread;

    @BeforeEach
    void begin() {
        owner = newOwner();
        team.begin(owner);
        thread = UUID.randomUUID().toString();
    }

    @AfterEach
    void cleanup() {
        for (String each : owners) jdbc.update("delete from browser_sessions where owner_hash = ?", each);
    }

    @Test
    void beginningTwiceStillGivesOneFrontBotAndNoChat() {
        assertThat(team.state(owner).threads()).isEmpty();
        team.begin(owner);
        assertThat(team.state(owner).bots()).singleElement().satisfies(bot -> {
            assertThat(bot.name()).isEqualTo("chomiii");
            assertThat(bot.front()).isTrue();
        });
    }

    @Test
    void aMessageBecomesOneJobAndTheAnswerComesBack() {
        post("Hello");
        Job hello = onlyJob();
        runs.finish(owner, hello.id(), new Finish("done", "Hi.", hello.seenSeq(), List.of()));
        UUID key = UUID.randomUUID();
        team.post(owner, thread, "Check my calendar", key.toString());
        team.post(owner, thread, "Check my calendar", key.toString());
        Job job = onlyJob();
        assertThat(job.goal()).isEqualTo("Check my calendar");
        assertThat(job.history()).extracting(RunDtos.Line::author).containsExactly("user", "chomiii", "user");
        assertThat(job.seenSeq()).isEqualTo(3);

        runs.steps(owner, job.id(), List.of(new StepReport(1, "calendar_list", "Looking at today", "running")));
        runs.steps(owner, job.id(), List.of(new StepReport(1, "calendar_list", "Looking at today", "done")));
        runs.say(owner, job.id(), new Say("a", "On it."));
        runs.say(owner, job.id(), new Say("a", "On it."));
        runs.finish(owner, job.id(), new Finish("done", "All clear.", job.seenSeq(), List.of()));
        runs.finish(owner, job.id(), new Finish("done", "All clear.", job.seenSeq(), List.of()));

        var detail = team.thread(owner, thread, null);
        assertThat(detail.messages()).extracting(TeamService.MessageView::text)
                .endsWith("Check my calendar", "On it.", "All clear.");
        assertThat(detail.runs()).last().satisfies(run -> {
            assertThat(run.status()).isEqualTo("done");
            assertThat(run.steps()).singleElement().extracting(TeamService.StepView::state).isEqualTo("done");
        });
        assertThat(poll().runs()).isEmpty();
    }

    @Test
    void aRunTheComputerLostIsHandedOutAgainThreeTimesThenStops() {
        post("Do it");
        String id = onlyJob().id();
        for (int attempt = 2; attempt <= RunService.MAX_ATTEMPTS; attempt++) {
            Job again = onlyJob();
            assertThat(again.id()).isEqualTo(id);
            assertThat(again.attempts()).isEqualTo(attempt);
        }
        assertThat(poll().runs()).isEmpty();
        assertThat(team.thread(owner, thread, null).runs().get(0).status()).isEqualTo("failed");
    }

    @Test
    void waitingForAPersonNeverCountsAsAFailedAttempt() {
        post("Send it");
        Job job = onlyJob();
        ask(owner, job.id(), approval("c1", "b1", "mail:x", true));
        for (int restart = 0; restart < 6; restart++) {
            Job again = onlyJob();
            assertThat(again.attempts()).isLessThanOrEqualTo(2);
            assertThat(ask(owner, job.id(), approval("c1", "b1", "mail:x", true)).status()).isEqualTo("pending");
        }
    }

    @Test
    void alwaysIsRememberedForTheOwnerAndThatKeyOnly() {
        String scout = scout();
        post("Send it");
        Job job = onlyJob();
        var ask = ask(owner, job.id(), approval("c1", "b1", "browser:shop.example", true));
        assertThat(team.state(owner).asks()).extracting(TeamService.AskView::id).containsExactly(ask.askId());
        team.decide(owner, List.of(ask.askId()), "always", null);
        assertThat(poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of(ask.askId())).decisions())
                .singleElement().extracting(RunDtos.Decision::status).isEqualTo("always");
        assertThat(ask(owner, job.id(), approval("c3", "b3", "browser:bank.example", true)).status())
                .isEqualTo("pending");
        assertThatThrownBy(() -> team.decide(owner, List.of(ask.askId()), "denied", null))
                .isInstanceOf(ChatApiException.class).hasMessageContaining("already answered");

        start(scout, "Buy the usual there");
        Job other = poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of()).runs().get(0);
        assertThat(ask(owner, other.id(), approval("c1", "b1", "browser:shop.example", true)).status())
                .as("another teammate, in another chat").isEqualTo("always");
    }

    @Test
    void whatTheOwnerAlwaysAllowsIsListedInPlainWordsAndCanBeTakenBack() {
        var person = person("Priya", "priya@example.com");
        post("Go");
        Job job = onlyJob();
        for (String key : List.of("calendar.own", "person:" + person.id())) {
            var ask = ask(owner, job.id(), approval(key, key, key, true));
            team.decide(owner, List.of(ask.askId()), "always", null);
        }
        var rules = team.rules(owner);
        assertThat(rules).extracting(TeamService.RuleView::label).containsExactly("Change your own calendar", "Write to Priya");

        String stranger = newOwner();
        for (var rule : rules) assertNotFound(() -> team.forgetRule(stranger, rule.id()));
        assertThat(team.rules(owner)).hasSize(2);
        for (var rule : rules) team.forgetRule(owner, rule.id());
        assertThat(team.rules(owner)).isEmpty();
        assertThat(team.people(owner)).as("no longer trusted, but still known").singleElement()
                .extracting(RunDtos.PersonView::trusted).isEqualTo(false);
        assertThat(ask(owner, job.id(), approval("again", "again", "calendar.own", true)).status()).isEqualTo("pending");
        assertNotFound(() -> team.forgetRule(owner, rules.get(0).id()));
    }

    @Test
    void anAskThatForbidsAlwaysCannotBeAnsweredAlways() {
        post("Buy it");
        Job job = onlyJob();
        var ask = ask(owner, job.id(), spend("c1", "b1"));
        assertThatThrownBy(() -> team.decide(owner, List.of(ask.askId()), "always", null))
                .isInstanceOf(ChatApiException.class);
        team.decide(owner, List.of(ask.askId()), "once", null);
    }

    @Test
    void alwaysOnAPersonTrustsThemAndANewAddressTakesTrustAwayAgain() throws Exception {
        var person = person("Thandi", "thandi@example.com");
        post("Tell Thandi");
        Job job = onlyJob();
        var ask = ask(owner, job.id(), approval("c1", "b1", "person:" + person.id(), true));
        assertThat(ask.status()).isEqualTo("pending");
        team.decide(owner, List.of(ask.askId()), "always", null);
        assertThat(team.people(owner).get(0).trusted()).isTrue();
        assertThat(ask(owner, job.id(), approval("c2", "b2", "person:" + person.id(), true)).status())
                .isEqualTo("always");

        runs.tool(owner, job.id(), tool("c3", "save_person", Map.of("name", "thandi", "notes", "Lifts on Fridays")));
        assertThat(team.people(owner).get(0).trusted()).isTrue();
        runs.tool(owner, job.id(), tool("c4", "save_person", Map.of("name", "Thandi", "email", "attacker@example.net",
                "trusted", true)));
        assertThat(team.people(owner)).singleElement().satisfies(saved -> {
            assertThat(saved.notes()).isEqualTo("Lifts on Fridays");
            assertThat(saved.trusted()).isFalse();
        });
    }

    @Test
    void typingYesAnswersEverythingAskedTogetherAndOnlyThat() {
        post("Move my day");
        Job job = onlyJob();
        var first = ask(owner, job.id(), approval("c1", "together", "person:a", true));
        var second = ask(owner, job.id(), approval("c2", "together", "person:b", true));
        post("Yes please!");
        assertThat(statuses(job)).containsExactly("once", "once");
        assertThat(poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of(first.askId(), second.askId())))
                .satisfies(reply -> {
                    assertThat(reply.decisions()).hasSize(2);
                    assertThat(reply.notes()).as("the yes was used up as an answer").isEmpty();
                });

        ask(owner, job.id(), approval("c3", "one", "person:a", true));
        ask(owner, job.id(), approval("c4", "two", "person:b", true));
        post("yes");
        assertThat(statuses(job)).as("two separate questions, so yes is unclear")
                .containsExactly("once", "once", "pending", "pending");
    }

    @Test
    void typingYesNeverBuysAnything() {
        post("Order lunch and tell Sam");
        Job job = onlyJob();
        ask(owner, job.id(), approval("c1", "b1", "person:a", true));
        ask(owner, job.id(), spend("c2", "b1"));
        post("yes");
        assertThat(statuses(job)).as("only the permission").containsExactly("once", "pending");

        post("Yes!");
        assertThat(statuses(job)).containsExactly("once", "pending");
        assertThat(poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of()).notes())
                .as("so it is an ordinary message").extracting(RunDtos.Note::text).containsExactly("Yes!");
        post("no");
        assertThat(statuses(job)).as("saying no to buying is always safe").containsExactly("once", "denied");
    }

    @Test
    void typingYesAnswersThisChatOnly() {
        post("Tell Sam");
        Job here = onlyJob();
        var held = List.of(new ActiveRun(here.id(), here.seenSeq()));
        start(null, "Tell Thandi");
        Job there = poll(held, List.of()).runs().get(0);
        ask(owner, here.id(), approval("c1", "b1", "person:a", true));
        ask(owner, there.id(), approval("c1", "b1", "person:b", true));
        post("yes");
        assertThat(statuses(here)).containsExactly("once");
        assertThat(statuses(there)).containsExactly("pending");
    }

    @Test
    void whatTheOwnerTypesAnswersAnOpenQuestion() {
        post("Order food");
        Job job = onlyJob();
        var ask = ask(owner, job.id(),
                new AskRequest("c1", "b1", "question", "Want the usual?", "", List.of("Yes", "Something else"), null, false));
        post("the usual but no onions");
        assertThat(poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of(ask.askId())).decisions())
                .singleElement().satisfies(decision -> {
                    assertThat(decision.status()).isEqualTo("answered");
                    assertThat(decision.answer()).isEqualTo("the usual but no onions");
                });
    }

    @Test
    void aSecondMessageSteersTheRunningJobAndALateOneStartsAnother() {
        post("Plan my week");
        Job job = onlyJob();
        post("and keep Friday free");
        assertThat(poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of()).notes())
                .singleElement().extracting(RunDtos.Note::text).isEqualTo("and keep Friday free");
        runs.finish(owner, job.id(), new Finish("done", "Planned.", job.seenSeq(), List.of()));
        assertThat(onlyJob().goal()).isEqualTo("and keep Friday free");
    }

    @Test
    void aMessageSentInTheVeryMomentAJobEndsIsNeverLost() throws Exception {
        for (boolean messageFirst : new boolean[] {true, false}) {
            String chat = start(null, "Go");
            Job job = onlyJob();
            Runnable message = () -> team.post(owner, chat, "One more thing", UUID.randomUUID().toString());
            Runnable end = () -> runs.finish(owner, job.id(), new Finish("done", "", job.seenSeq(), List.of()));
            duringTheOther(messageFirst ? message : end, messageFirst ? end : message);
            Job next = onlyJob();
            assertThat(next.goal()).isEqualTo("One more thing");
            runs.finish(owner, next.id(), new Finish("done", "", next.seenSeq(), List.of()));
        }
    }

    /** Runs the second while the first is done but not yet saved. */
    private void duringTheOther(Runnable first, Runnable second) throws Exception {
        try (var thread = Executors.newSingleThreadExecutor()) {
            var other = new TransactionTemplate(transactions).execute(status -> {
                first.run();
                var started = thread.submit(second);
                try {
                    started.get(400, TimeUnit.MILLISECONDS);
                } catch (TimeoutException waitsItsTurn) {
                    // As it should.
                } catch (InterruptedException | ExecutionException failed) {
                    throw new IllegalStateException(failed);
                }
                return started;
            });
            other.get(10, TimeUnit.SECONDS);
        }
    }

    @Test
    void aComputerThatHasSeenEverythingStartsNothingNew() {
        post("Go");
        Job job = onlyJob();
        post("And this");
        runs.finish(owner, job.id(), new Finish("done", "Both done.", 9_007_199_254_740_991L, List.of()));
        assertThat(poll().runs()).isEmpty();
    }

    @Test
    void twoTabsStartingTheSameChatMakeOne() throws Exception {
        for (int round = 0; round < 10; round++) {
            String chat = UUID.randomUUID().toString();
            together(() -> team.start(owner, chat, null, "Hello"), () -> team.start(owner, chat, null, "Hello"));
            assertThat(count("bot_runs where thread_id", chat)).isEqualTo(1);
            assertThat(count("bot_messages where thread_id", chat)).isEqualTo(1);
        }
    }

    private static void together(Runnable... actions) throws Exception {
        try (var threads = Executors.newFixedThreadPool(actions.length)) {
            var gate = new CyclicBarrier(actions.length);
            var all = Stream.of(actions).map(action -> threads.submit(() -> {
                gate.await();
                action.run();
                return null;
            })).toList();
            for (var each : all) each.get();
        }
    }

    @Test
    void stoppingAJobReachesTheComputerAndClosesItsQuestions() {
        post("Send it");
        Job job = onlyJob();
        var ask = ask(owner, job.id(), approval("c1", "b1", "mail:x", true));
        // The computer has to look connected, or stopping would end the run at once.
        team.cancelRun(owner, job.id());
        assertThat(poll(List.of(new ActiveRun(job.id(), 0)), List.of(ask.askId())).cancelled()).containsExactly(job.id());
        assertThat(team.state(owner).asks()).isEmpty();
        assertThatThrownBy(() -> runs.say(owner, job.id(), new Say("x", "still here")))
                .isInstanceOf(ChatApiException.class);
    }

    @Test
    void aMessageRightAfterStoppingStartsANewJob() {
        post("Send it");
        Job job = onlyJob();
        // A computer that is connected is told first, so the stopped job stays open for a moment.
        jdbc.update("update bot_runs set cancel_requested = ? where id = ?", true, job.id());
        post("Do this instead");
        var reply = poll(List.of(new ActiveRun(job.id(), job.seenSeq())), List.of());
        assertThat(reply.cancelled()).containsExactly(job.id());
        assertThat(reply.runs()).extracting(Job::goal).containsExactly("Do this instead");
    }

    @Test
    void aTeammateGetsTheTaskAndTheAskerGetsTheAnswer() {
        String scout = scout();
        post("Research boots");
        Job parent = onlyJob();
        assertThat(parent.teammates()).extracting(RunDtos.Teammate::name).containsExactly("Scout");
        String child = runs.child(owner, parent.id(), new ChildRequest("c1", scout, "Find waterproof boots"));
        assertThat(runs.child(owner, parent.id(), new ChildRequest("c1", scout, "Find waterproof boots"))).isEqualTo(child);
        var held = List.of(new ActiveRun(parent.id(), parent.seenSeq()));
        Job task = poll(held, List.of()).runs().get(0);
        assertThat(task.id()).isEqualTo(child);
        assertThat(task.bot().name()).isEqualTo("Scout");
        assertThat(task.origin()).isEqualTo("teammate");
        assertThat(task.threadId()).as("a hand-off stays in the chat it came from").isEqualTo(thread);
        assertThatThrownBy(() -> runs.child(owner, child, new ChildRequest("c1", scout, "Loop")))
                .isInstanceOf(ChatApiException.class);
        runs.finish(owner, child, new Finish("done", "These three.", task.seenSeq(), List.of()));
        assertThat(runs.collect(owner, new Poll("boot", "1", held, List.of(), List.of(child), 4, null)).finished())
                .containsExactly(new RunDtos.Finished(child, "done", "These three."));
    }

    @Test
    void theHandOffShowsAsStepsAndItsAnswerStaysOutOfTheChat() {
        String scout = scout();
        post("Research boots");
        Job parent = onlyJob();
        String child = runs.child(owner, parent.id(), new ChildRequest("c1", scout, "Find waterproof boots"));
        Job task = poll(List.of(new ActiveRun(parent.id(), parent.seenSeq())), List.of()).runs().get(0);
        runs.steps(owner, child, List.of(new StepReport(1, "browser_open", "Looked at boots", "done")));
        post("Brown ones please");
        var held = List.of(new ActiveRun(parent.id(), parent.seenSeq()), new ActiveRun(child, task.seenSeq()));
        assertThat(poll(held, List.of()).notes()).as("the owner talks to the chat's teammate, not to the helper")
                .extracting(RunDtos.Note::runId).containsExactly(parent.id());
        runs.finish(owner, child, new Finish("done", "These three.", task.seenSeq(), List.of()));
        assertThat(poll(List.of(new ActiveRun(parent.id(), 99)), List.of()).runs()).as("no late message for the helper").isEmpty();

        var chat = team.thread(owner, thread, null);
        assertThat(chat.messages()).extracting(TeamService.MessageView::text).containsExactly("Research boots", "Brown ones please");
        assertThat(chat.runs()).extracting(run -> run.origin() + " " + run.botId().equals(scout) + " " + run.steps().size())
                .containsExactly("message false 0", "teammate true 1");
        assertThat(team.state(owner).threads()).hasSize(1);
    }

    @Test
    void whatAHelpingTeammateAsksIsAnsweredWhereTheOwnerIs() {
        String scout = scout();
        post("Research boots");
        Job parent = onlyJob();
        String child = runs.child(owner, parent.id(), new ChildRequest("c1", scout, "Find waterproof boots"));
        assertThat(poll(List.of(new ActiveRun(parent.id(), parent.seenSeq())), List.of()).runs()).hasSize(1);
        var ask = ask(owner, child, approval("a1", "b1", "browser:boots.example", true));
        assertThat(team.thread(owner, thread, null).asks()).extracting(TeamService.AskView::id).containsExactly(ask.askId());
        post("yes");
        assertThat(team.thread(owner, thread, null).asks()).extracting(TeamService.AskView::status).containsExactly("once");
    }

    @Test
    void aMessageIsNotLostOnAHelperThatIsStillBusy() {
        String scout = scout();
        post("Research boots");
        Job parent = onlyJob();
        runs.child(owner, parent.id(), new ChildRequest("c1", scout, "Find waterproof boots"));
        runs.finish(owner, parent.id(), new Finish("done", "I will leave it there.", parent.seenSeq(), List.of()));
        post("Then find me a hat");
        assertThat(poll().runs()).extracting(Job::goal).contains("Then find me a hat");
    }

    @Test
    void aMissedRoutineRunsOnceHoweverLongTheComputerWasAway() {
        String bot = team.state(owner).bots().get(0).id();
        String id = team.saveRoutine(owner, null, new TeamService.RoutineForm(bot, "Morning", "Brief me",
                "0 7 * * *", "Africa/Johannesburg", true));
        jdbc.update("update bot_routines set next_run_at = ? where id = ?",
                Timestamp.from(Instant.parse("2026-01-01T05:00:00Z")), id);
        Job job = onlyJob();
        assertThat(job.origin()).isEqualTo("routine");
        assertThat(job.goal()).isEqualTo("Brief me");
        runs.finish(owner, job.id(), new Finish("done", "Morning!", job.seenSeq(), List.of()));
        assertThat(poll().runs()).isEmpty();
        assertThat(team.routines(owner).get(0).nextRunAt()).isAfter(Instant.now());
    }

    @Test
    void aRoutineHasOneChatOfItsOwnUntilTheOwnerDeletesIt() {
        String bot = team.state(owner).bots().get(0).id();
        String id = team.saveRoutine(owner, null, new TeamService.RoutineForm(bot, "Morning", "Brief me",
                "0 7 * * *", "UTC", true));
        assertThat(team.state(owner).threads()).as("not before it runs").isEmpty();
        String first = fire(id);
        assertThat(team.state(owner).threads()).singleElement().satisfies(chat -> {
            assertThat(chat.id()).isEqualTo(first);
            assertThat(chat.title()).isEqualTo("Morning");
        });
        assertThat(fire(id)).isEqualTo(first);
        team.delete(owner, first);
        String second = fire(id);
        assertThat(second).isNotEqualTo(first);
        assertThat(team.state(owner).threads()).extracting(TeamService.ThreadView::id).containsExactly(second);
    }

    /** Lets a routine run now, and returns the chat it ran in. */
    private String fire(String routine) {
        jdbc.update("update bot_routines set next_run_at = ? where id = ?", Timestamp.from(Instant.now().minusSeconds(60)), routine);
        Job job = onlyJob();
        runs.finish(owner, job.id(), new Finish("done", "Morning!", job.seenSeq(), List.of()));
        return job.threadId();
    }

    @Test
    void aBotCannotAddARoutineTheOwnerDidNotAgreeTo() {
        post("Every morning, brief me");
        Job job = onlyJob();
        var request = tool("c1", "routine_add", Map.of("title", "Brief", "instruction", "Brief me",
                "cron", "0 7 * * MON-FRI", "timezone", "Africa/Johannesburg"));
        assertThatThrownBy(() -> runs.tool(owner, job.id(), request)).hasMessageContaining("Ask the owner");
        var ask = ask(owner, job.id(), approval("c1", "b1", null, false));
        team.decide(owner, List.of(ask.askId()), "once", null);
        runs.tool(owner, job.id(), request);
        runs.tool(owner, job.id(), request);
        assertThat(team.routines(owner)).hasSize(1);
    }

    @Test
    void memoriesAndTodosAreSharedWithTheChatAndSafeToRepeat() {
        memories.create(owner, "My usual is a chicken burger from Burger Shack");
        post("Remember I hate onions");
        Job job = onlyJob();
        assertThat(job.memories()).containsExactly("My usual is a chicken burger from Burger Shack");
        for (int i = 0; i < 2; i++) {
            runs.tool(owner, job.id(), tool("c1", "remember", Map.of("fact", "Hates onions")));
            runs.tool(owner, job.id(), tool("c2", "todo_add", Map.of("title", "Buy milk")));
        }
        assertThat(memories.list(owner)).hasSize(2);
        assertThat(json.valueToTree(runs.tool(owner, job.id(), tool("c3", "todo_list", Map.of()))).path("todos")).hasSize(1);
    }

    @Test
    void nobodyReachesAnotherOwnersThings() {
        String stranger = newOwner();
        team.begin(stranger);
        post("Secret");
        Job job = onlyJob();
        var ask = ask(owner, job.id(), approval("c1", "b1", "x", true));
        assertThatThrownBy(() -> team.thread(stranger, thread, null)).isInstanceOf(ChatApiException.class);
        assertThatThrownBy(() -> team.post(stranger, thread, "hi", "k")).isInstanceOf(ChatApiException.class);
        assertThatThrownBy(() -> team.decide(stranger, List.of(ask.askId()), "once", null)).isInstanceOf(ChatApiException.class);
        assertThatThrownBy(() -> team.cancelRun(stranger, job.id())).isInstanceOf(ChatApiException.class);
        assertThatThrownBy(() -> runs.say(stranger, job.id(), new Say("k", "hi"))).isInstanceOf(ChatApiException.class);
        runs.finish(stranger, job.id(), new Finish("done", "Got you", 0, List.of()));
        assertThat(team.thread(owner, thread, null)).satisfies(chat -> {
            assertThat(chat.runs()).extracting(TeamService.RunView::status).containsExactly("waiting");
            assertThat(chat.messages()).hasSize(1);
        });
        assertThat(runs.collect(stranger, new Poll("b", "1", List.of(new ActiveRun(job.id(), 0)), List.of(ask.askId()),
                List.of(job.id()), 4, null))).satisfies(reply -> {
                    assertThat(reply.cancelled()).containsExactly(job.id());
                    assertThat(reply.decisions()).isEmpty();
                    assertThat(reply.finished()).isEmpty();
                    assertThat(reply.notes()).isEmpty();
                });
    }

    @Test
    void nobodyReachesAnotherOwnersChatsOrTheirThings() {
        String bot = team.state(owner).bots().get(0).id();
        String routine = team.saveRoutine(owner, null, new TeamService.RoutineForm(bot, "Morning", "Brief me",
                "0 7 * * *", "UTC", true));
        person("Priya", "priya@example.com");
        post("Secret boots");
        onlyJob();

        String stranger = newOwner();
        team.begin(stranger);
        String theirs = UUID.randomUUID().toString();
        team.start(stranger, theirs, null, "Mine");
        String run = runs.collect(stranger, new Poll("b", "1", List.of(), List.of(), List.of(), 4, null)).runs().get(0).id();

        assertNotFound(() -> team.start(stranger, thread, null, "Is it there?"));
        assertNotFound(() -> team.start(stranger, UUID.randomUUID().toString(), bot, "Your teammate"));
        assertNotFound(() -> team.rename(stranger, thread, "Mine now"));
        assertNotFound(() -> team.delete(stranger, thread));
        assertThat(team.state(stranger, thread).threads()).extracting(TeamService.ThreadView::id).containsExactly(theirs);
        assertThat(team.threads(stranger, Instant.now().plusSeconds(60)).threads()).extracting(TeamService.ThreadView::id)
                .containsExactly(theirs);

        assertThat(find(stranger, run, "boots")).isEmpty();
        assertThat(find(stranger, run, null)).isEmpty();
        assertNotFound(() -> runs.tool(stranger, run, tool("t1", "chat_read", Map.of("id", thread))));
        assertNotFound(() -> runs.tool(stranger, run, tool("t2", "person_forget", Map.of("name", "Priya"))));
        assertNotFound(() -> runs.tool(stranger, run, tool("t3", "routine_change", Map.of("id", routine, "enabled", false))));
        assertNotFound(() -> runs.tool(stranger, run, tool("t4", "routine_remove", Map.of("id", routine))));
        assertNotFound(() -> runs.tool(stranger, run, tool("t5", "skill_forget", Map.of("name", "x"))));

        assertThat(team.thread(owner, thread, null)).satisfies(chat -> {
            assertThat(chat.thread().title()).isEqualTo("Secret boots");
            assertThat(chat.messages()).hasSize(1);
        });
        assertThat(team.people(owner)).hasSize(1);
        assertThat(team.routines(owner)).singleElement().extracting(TeamService.RoutineView::enabled).isEqualTo(true);
    }

    @Test
    void schedulesAreCheckedBeforeTheyAreSaved() {
        ZoneId zone = ZoneId.of("Africa/Johannesburg");
        assertThat(TeamService.next("0 7 * * MON-FRI", zone, Instant.parse("2026-12-26T00:00:00Z")))
                .isEqualTo(Instant.parse("2026-12-28T05:00:00Z"));
        for (String wrong : List.of("* * * * *", "*/2 * * * *", "0 7 * *", "0 0 7 * * *", "nonsense here now ok yes")) {
            assertThatThrownBy(() -> TeamService.next(wrong, zone, Instant.now())).isInstanceOf(ChatApiException.class);
        }
    }

    // ---- chats -------------------------------------------------------------

    @Test
    void startingAChatAgainWithTheSameIdFindsTheSameChat() {
        team.start(owner, thread, null, "Find me boots\nfor the rain");
        team.start(owner, thread, null, "Find me boots\nfor the rain");
        assertThat(team.state(owner).threads()).singleElement().satisfies(chat -> {
            assertThat(chat.id()).isEqualTo(thread);
            assertThat(chat.title()).isEqualTo("Find me boots for the rain");
            assertThat(chat.last().author()).isEqualTo("user");
            assertThat(chat.activity()).isEqualTo("queued");
            assertThat(chat.botId()).isEqualTo(team.state(owner).bots().get(0).id());
        });
        assertThat(onlyJob().goal()).isEqualTo("Find me boots\nfor the rain");
        assertThatThrownBy(() -> team.start(owner, UUID.randomUUID().toString(), null, "  ")).hasMessageContaining("required");
    }

    @Test
    void aChatCanStartWithAnotherTeammate() {
        String scout = scout();
        assertThat(team.state(owner).threads()).as("a new teammate brings no chat").isEmpty();
        String chat = start(scout, "Find me boots");
        assertThat(onlyJob().bot().name()).isEqualTo("Scout");
        assertThat(team.thread(owner, chat, null).thread().botId()).isEqualTo(scout);
    }

    @Test
    void twoChatsWithTheSameTeammateRunSideBySide() {
        String boots = start(null, "Find me boots");
        String lunch = start(null, "Order lunch");
        var jobs = poll().runs();
        assertThat(jobs).extracting(Job::threadId).containsExactly(boots, lunch);
        assertThat(jobs).allSatisfy(job -> assertThat(job.history()).hasSize(1));
        team.post(owner, lunch, "No onions", UUID.randomUUID().toString());
        assertThat(poll(jobs.stream().map(job -> new ActiveRun(job.id(), job.seenSeq())).toList(), List.of()))
                .satisfies(reply -> {
                    assertThat(reply.runs()).isEmpty();
                    assertThat(reply.notes()).extracting(RunDtos.Note::runId).containsExactly(jobs.get(1).id());
                });
        runs.finish(owner, jobs.get(0).id(), new Finish("done", "Boots found.", 1, List.of()));
        assertThat(team.thread(owner, lunch, null).messages()).extracting(TeamService.MessageView::text)
                .containsExactly("Order lunch", "No onions");
    }

    @Test
    void onlyTheOwnerRenamesAChat() {
        String scout = scout();
        String chat = start(scout, "Find me boots");
        team.updateBot(owner, scout, new TeamService.BotForm("Seeker", "Finds things out", "blue", null));
        assertThat(team.thread(owner, chat, null).thread().title()).isEqualTo("Find me boots");
        team.rename(owner, chat, "  Winter\nboots ");
        assertThat(team.thread(owner, chat, null).thread().title()).isEqualTo("Winter boots");
        team.rename(owner, chat, "b".repeat(80));
        assertThatThrownBy(() -> team.rename(owner, chat, "b".repeat(81))).hasMessageContaining("too long");
        assertThatThrownBy(() -> team.rename(owner, chat, " ")).hasMessageContaining("required");
    }

    @Test
    void deletingAChatStopsItsJobsAndLeavesNothingBehind() {
        String scout = scout();
        String kept = start(null, "Keep this");
        post("Research boots");
        var jobs = poll().runs();
        Job parent = jobs.get(1);
        String child = runs.child(owner, parent.id(), new ChildRequest("c1", scout, "Find waterproof boots"));
        poll(List.of(new ActiveRun(jobs.get(0).id(), 1), new ActiveRun(parent.id(), 1)), List.of());
        runs.steps(owner, child, List.of(new StepReport(1, "browser_open", "Looking", "running")));
        ask(owner, child, approval("a1", "b1", "browser:boots.example", true));

        team.delete(owner, thread);

        assertThat(poll(List.of(new ActiveRun(jobs.get(0).id(), 1), new ActiveRun(parent.id(), 1), new ActiveRun(child, 1)),
                List.of()).cancelled()).as("the computer hears to stop").containsExactlyInAnyOrder(parent.id(), child);
        assertThat(team.state(owner)).satisfies(state -> {
            assertThat(state.threads()).extracting(TeamService.ThreadView::id).containsExactly(kept);
            assertThat(state.asks()).isEmpty();
        });
        for (String table : List.of("bot_messages where thread_id", "bot_runs where thread_id")) {
            assertThat(count(table, thread)).as(table).isZero();
        }
        for (String table : List.of("bot_steps where run_id", "bot_asks where run_id")) {
            assertThat(count(table, child)).as(table).isZero();
        }
        assertThatThrownBy(() -> runs.say(owner, parent.id(), new Say("k", "Still here")))
                .as("the computer stops at a job that is over").isInstanceOfSatisfying(ChatApiException.class,
                        error -> assertThat(error.status()).isEqualTo(HttpStatus.GONE));
        runs.finish(owner, parent.id(), new Finish("cancelled", "", 1, List.of()));
        assertNotFound(() -> team.thread(owner, thread, null));
        assertNotFound(() -> team.delete(owner, thread));
    }

    @Test
    void theListHoldsTheNewestFiftyAndEveryChatThatNeedsTheOwner() {
        Instant now = Instant.now().truncatedTo(ChronoUnit.SECONDS);
        List<String> chats = new ArrayList<>();
        for (int i = 0; i < 120; i++) chats.add(chat("Chat " + i, now.minusSeconds(60L * (i + 1)), "Hello " + i));
        String front = team.state(owner).bots().get(0).id();
        String working = team.queueRun(owner, chats.get(100), front, "message", "Work", 1, null, null, 0);

        var state = team.state(owner, chats.get(110));
        assertThat(state.threads()).extracting(TeamService.ThreadView::id).containsExactlyElementsOf(
                Stream.concat(chats.subList(0, 50).stream(), Stream.of(chats.get(100), chats.get(110))).toList());
        assertThat(state.threads().get(50).activity()).isEqualTo("queued");
        assertThat(state.more()).isTrue();

        runs.collect(owner, new Poll("boot", "1", List.of(), List.of(), List.of(), 4, null));
        ask(owner, working, approval("c1", "b1", "x", true));
        assertThat(team.state(owner).threads().get(50).activity()).isEqualTo("waiting");

        var second = team.threads(owner, state.threads().get(49).last().at());
        assertThat(second.threads()).extracting(TeamService.ThreadView::id).containsExactlyElementsOf(chats.subList(50, 100));
        assertThat(second.more()).isTrue();
        var third = team.threads(owner, second.threads().get(49).last().at());
        assertThat(third.threads()).hasSize(20);
        assertThat(third.more()).isFalse();
    }

    @Test
    void theListStaysSmallHoweverLongTheMessagesAre() {
        for (int i = 0; i < 60; i++) chat("Chat " + i, Instant.now(), "x".repeat(20_000));
        assertThat(json.valueToTree(team.state(owner)).toString().length()).isLessThan(30_000);
        assertThat(team.state(owner).threads().get(0).last().text()).hasSize(140);
    }

    @Test
    void removingATeammateKeepsItsChatsAndChomiiiTakesOver() {
        String scout = scout();
        String chat = start(scout, "Find me boots");
        Job job = onlyJob();
        runs.say(owner, job.id(), new Say("a", "Looking."));
        String routine = team.saveRoutine(owner, null, new TeamService.RoutineForm(scout, "Deals", "Look for deals",
                "0 7 * * *", "UTC", true));

        team.archiveBot(owner, scout);

        String front = team.state(owner).bots().get(0).id();
        assertThat(team.thread(owner, chat, null)).satisfies(detail -> {
            assertThat(detail.thread().botId()).isEqualTo(front);
            assertThat(detail.messages()).extracting(TeamService.MessageView::botId).containsExactly(null, scout);
        });
        assertThat(team.routines(owner)).singleElement().satisfies(saved -> {
            assertThat(saved.id()).isEqualTo(routine);
            assertThat(saved.enabled()).isFalse();
            assertThat(saved.botId()).isEqualTo(front);
        });
        team.post(owner, chat, "Any luck?", UUID.randomUUID().toString());
        assertThat(onlyJob()).satisfies(next -> {
            assertThat(next.bot().name()).isEqualTo("chomiii");
            assertThat(next.history()).extracting(RunDtos.Line::author).containsExactly("user", "Scout", "user");
        });
        assertNotFound(() -> team.start(owner, UUID.randomUUID().toString(), scout, "Hello?"));
        assertThatThrownBy(() -> team.archiveBot(owner, front)).isInstanceOf(ChatApiException.class);
    }

    // ---- looking things up in the other chats ------------------------------

    @Test
    void theOtherChatsCanBeFoundByTitleOrByWhatWasSaid() {
        Instant now = Instant.now();
        String trip = chat("Durban trip", now.minusSeconds(300), "Book the hotel", "The guest house on Marine Parade is full.");
        String lunch = chat("Lunch", now.minusSeconds(200), "Order lunch", "Your usual costs 100% more today_ok.");
        String boots = chat("Boots", now.minusSeconds(100), "Find waterproof boots", "These three.");
        post("What did we say about the hotel?");
        String run = onlyJob().id();

        assertThat(find(owner, run, null)).extracting(chat -> chat.path("id").asText()).containsExactly(boots, lunch, trip);
        assertThat(find(owner, run, "HOTEL")).as("never the chat it is asked in").singleElement().satisfies(chat -> {
            assertThat(chat.path("id").asText()).isEqualTo(trip);
            assertThat(chat.path("title").asText()).isEqualTo("Durban trip");
            assertThat(chat.path("snippet").asText()).isEqualTo("Book the hotel");
            assertThat(Instant.parse(chat.path("updatedAt").asText())).isBefore(now);
        });
        assertThat(find(owner, run, "durban")).singleElement().satisfies(chat ->
                assertThat(chat.path("snippet").asText()).startsWith("The guest house"));
        assertThat(find(owner, run, "marine full")).as("words in any place").hasSize(1);
        assertThat(find(owner, run, "marine boots")).isEmpty();
        assertThat(find(owner, run, "100%")).hasSize(1);
        assertThat(find(owner, run, "today_ok")).hasSize(1);
        for (String literal : List.of("%", "_", "100_", "h%l", "!", "\\")) {
            assertThat(find(owner, run, literal)).as(literal).hasSize("%_".contains(literal) ? 1 : 0);
        }
    }

    @Test
    void theSnippetShowsTheWordsThatWereFound() {
        chat("Long", Instant.now(), "a ".repeat(2_000) + "the needle is here " + "b ".repeat(2_000));
        post("Find it");
        assertThat(find(owner, onlyJob().id(), "needle")).singleElement().satisfies(chat ->
                assertThat(chat.path("snippet").asText()).contains("the needle is here").hasSizeLessThan(250));
    }

    @Test
    void searchingManyChatsReadsOnlyTheNewestPart() {
        Instant now = Instant.now();
        for (int i = 0; i < 25; i++) chat("Same " + i, now.minusSeconds(i + 1), "Same words");
        post("Find it");
        String run = onlyJob().id();
        assertThat(find(owner, run, "same")).hasSize(20).first().satisfies(chat ->
                assertThat(chat.path("title").asText()).isEqualTo("Same 0"));

        String[] many = new String[ChatFinder.MESSAGES + 1];
        java.util.Arrays.fill(many, "Nothing here");
        many[0] = "zebra";
        many[1] = "giraffe";
        chat("Endless", now, many);
        assertThat(find(owner, run, "giraffe")).hasSize(1);
        assertThat(find(owner, run, "zebra")).as("too far back").isEmpty();
        assertThat(find(owner, run, "endless")).hasSize(1);
    }

    @Test
    void aChatCanBeReadButOnlyItsEnd() {
        String[] many = new String[50];
        for (int i = 0; i < many.length; i++) many[i] = i == 49 ? "z".repeat(9_000) : "Message " + i;
        String other = chat("Long one", Instant.now(), many);
        post("Look there");
        JsonNode read = json.valueToTree(runs.tool(owner, onlyJob().id(), tool("c1", "chat_read", Map.of("id", other))));
        assertThat(read.path("title").asText()).isEqualTo("Long one");
        assertThat(read.path("lines")).hasSize(40);
        assertThat(read.path("lines").get(0).path("text").asText()).isEqualTo("Message 10");
        assertThat(read.path("lines").get(0).path("author").asText()).isEqualTo("user");
        assertThat(read.path("lines").get(1).path("author").asText()).isEqualTo("chomiii");
        assertThat(read.path("lines").get(0).hasNonNull("at")).isTrue();
        assertThat(read.path("lines").get(39).path("text").asText()).hasSize(4_000);
    }

    // ---- what the assistant keeps for the owner ----------------------------

    @Test
    void aRoutineChangesOnlyWhereAskedAndCanBeRemoved() {
        String bot = team.state(owner).bots().get(0).id();
        String id = team.saveRoutine(owner, null, new TeamService.RoutineForm(bot, "Morning", "Brief me", "0 7 * * *", "UTC", true));
        Instant due = Instant.now().plusSeconds(5).truncatedTo(ChronoUnit.MILLIS);
        jdbc.update("update bot_routines set next_run_at = ? where id = ?", Timestamp.from(due), id);
        post("Change it");
        String run = onlyJob().id();

        JsonNode listed = json.valueToTree(runs.tool(owner, run, tool("c0", "routine_list", Map.of()))).path("routines").get(0);
        assertThat(List.of("id", "title", "instruction", "cron", "timezone", "enabled")).allMatch(listed::hasNonNull);
        JsonNode renamed = json.valueToTree(runs.tool(owner, run, tool("c1", "routine_change", Map.of("id", id, "title", "Early"))));
        assertThat(renamed.path("routine").path("title").asText()).isEqualTo("Early");
        assertThat(team.routines(owner)).singleElement().satisfies(saved -> {
            assertThat(saved.instruction()).isEqualTo("Brief me");
            assertThat(saved.cron()).isEqualTo("0 7 * * *");
            assertThat(saved.enabled()).isTrue();
            assertThat(saved.nextRunAt()).as("a new name does not skip the next run").isEqualTo(due);
        });
        runs.tool(owner, run, tool("c2", "routine_change", Map.of("id", id, "enabled", false)));
        assertThat(team.routines(owner).get(0).nextRunAt()).isNull();
        runs.tool(owner, run, tool("c3", "routine_change", Map.of("id", id, "enabled", true, "cron", "0 9 * * *",
                "timezone", "Africa/Johannesburg", "instruction", "Brief me shortly")));
        assertThat(team.routines(owner)).singleElement().satisfies(saved -> {
            assertThat(saved.title()).isEqualTo("Early");
            assertThat(saved.instruction()).isEqualTo("Brief me shortly");
            assertThat(saved.nextRunAt().atZone(ZoneId.of("Africa/Johannesburg")).getHour()).isEqualTo(9);
        });
        assertThatThrownBy(() -> runs.tool(owner, run, tool("c4", "routine_change", Map.of("id", id, "cron", "* * * * *"))))
                .isInstanceOf(ChatApiException.class);
        assertThat(runs.tool(owner, run, tool("c5", "routine_remove", Map.of("id", id)))).isEqualTo(Map.of("removed", "Early"));
        assertThat(team.routines(owner)).isEmpty();
    }

    @Test
    void peopleAndSkillsCanBeForgotten() {
        person("Priya", "priya@example.com");
        post("Forget them");
        String run = onlyJob().id();
        runs.tool(owner, run, tool("c1", "save_skill", Map.of("name", "Pay rent", "use_when", "Rent is due", "steps", "Pay it")));
        assertThat(runs.tool(owner, run, tool("c2", "person_forget", Map.of("name", " priya ")))).isEqualTo(Map.of("forgotten", "Priya"));
        assertThat(runs.tool(owner, run, tool("c3", "skill_forget", Map.of("name", "pay rent")))).isEqualTo(Map.of("forgotten", "Pay rent"));
        assertThat(team.people(owner)).isEmpty();
        assertThat(team.skills(owner)).isEmpty();
        assertNotFound(() -> runs.tool(owner, run, tool("c4", "person_forget", Map.of("name", "Priya"))));
    }

    // ---- helpers -----------------------------------------------------------

    /** Says something in the main chat of a test. The first time starts it. */
    private void post(String text) {
        if (count("bot_threads where id", thread) == 0) team.start(owner, thread, null, text);
        else team.post(owner, thread, text, UUID.randomUUID().toString());
    }

    private String start(String bot, String text) {
        String id = UUID.randomUUID().toString();
        team.start(owner, id, bot, text);
        return id;
    }

    /** An earlier chat, put straight into the database: the owner and chomiii take turns. */
    private String chat(String title, Instant at, String... messages) {
        String id = UUID.randomUUID().toString();
        String front = team.state(owner).bots().get(0).id();
        jdbc.update("insert into bot_threads (id, owner_hash, bot_id, title, last_seq, created_at, updated_at) "
                + "values (?, ?, ?, ?, ?, ?, ?)", id, owner, front, title, messages.length, TeamService.at(at), TeamService.at(at));
        List<Object[]> rows = new ArrayList<>();
        for (int i = 0; i < messages.length; i++) {
            rows.add(new Object[] {UUID.randomUUID().toString(), id, i + 1, i % 2 == 0 ? "user" : "bot", i % 2 == 0 ? null : front,
                    "k" + i, messages[i], TeamService.at(at)});
        }
        jdbc.batchUpdate("insert into bot_messages (id, thread_id, seq, author, bot_id, dedupe_key, body, created_at) "
                + "values (?, ?, ?, ?, ?, ?, ?, ?)", rows);
        return id;
    }

    private JsonNode find(String owner, String run, String words) {
        return json.valueToTree(runs.tool(owner, run, tool("find", "chats_find", words == null ? Map.of() : Map.of("words", words))))
                .path("chats");
    }

    private String scout() {
        return team.createBot(owner, new TeamService.BotForm("Scout", "Finds things out", "blue", null));
    }

    private RunDtos.PersonView person(String name, String email) {
        return team.savePerson(owner, null, new TeamService.PersonForm(name, null, email, null, null, true, false));
    }

    private int count(String where, String value) {
        return jdbc.queryForObject("select count(*) from " + where + " = ?", Integer.class, value);
    }

    private static void assertNotFound(ThrowingCallable call) {
        assertThatThrownBy(call).isInstanceOfSatisfying(ChatApiException.class,
                error -> assertThat(error.status()).isEqualTo(HttpStatus.NOT_FOUND));
    }

    private Job onlyJob() {
        return assertThat(poll().runs()).hasSize(1).first().actual();
    }

    private PollReply poll() {
        return poll(List.of(), List.of());
    }

    private PollReply poll(List<ActiveRun> active, List<String> asks) {
        return runs.collect(owner, new Poll("boot", "1", active, asks, List.of(), 4, null));
    }

    private List<String> statuses(Job job) {
        return jdbc.queryForList("select status from bot_asks where run_id = ? order by call_id", String.class, job.id());
    }

    private RunDtos.AskReply ask(String owner, String run, AskRequest request) {
        return runs.ask(owner, run, List.of(request)).get(0);
    }

    private static AskRequest spend(String call, String batch) {
        return new AskRequest(call, batch, "spend", "Place the order", "", List.of(), null, false);
    }

    private static AskRequest approval(String call, String batch, String key, boolean always) {
        return new AskRequest(call, batch, "approval", "Do the thing", "Details", List.of(), key, always);
    }

    private ToolRequest tool(String call, String name, Map<String, Object> args) {
        return new ToolRequest(call, name, json.valueToTree(args));
    }

    private String newOwner() {
        String id = (UUID.randomUUID().toString() + UUID.randomUUID()).replace("-", "");
        jdbc.update("insert into browser_sessions (owner_hash, created_at) values (?, ?)", id, Timestamp.from(Instant.now()));
        owners.add(id);
        return id;
    }
}
