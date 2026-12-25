package com.chomiii.todo;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.support.TransactionTemplate;

@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:(postgresql|mysql):.*")
@SpringBootTest
@ActiveProfiles("local")
class TodoDatabaseTest {
    @Autowired TodoService service;
    @Autowired JdbcTemplate jdbc;
    @Autowired TransactionTemplate transactions;
    private final List<String> owners = new ArrayList<>();

    @AfterEach
    void cleanup() {
        for (String owner : owners) jdbc.update("delete from browser_sessions where owner_hash = ?", owner);
    }

    @Test
    void replayIsolationAndCompletion() {
        String a = owner();
        String b = owner();
        UUID key = UUID.randomUUID();
        var request = new TodoService.CreateTodo("  Buy milk ", "  tomorrow ",
                Instant.parse("2090-01-02T03:04:05.123456789Z"), "Africa/Harare");
        PersonalTodo created = service.create(a, key, request);
        assertThat(created.title()).isEqualTo("Buy milk");
        assertThat(created.dueAt()).isEqualTo(Instant.parse("2090-01-02T03:04:05.123456Z"));
        assertThat(service.create(a, key, request)).isEqualTo(created);
        assertThatThrownBy(() -> service.create(a, key, new TodoService.CreateTodo("Different", "tomorrow",
                request.dueAt(), request.timezone())))
                .isInstanceOf(IllegalStateException.class);
        assertThat(service.list(b, null, 100)).isEmpty();
        assertThatThrownBy(() -> service.complete(b, created.id())).isInstanceOf(IllegalArgumentException.class);
        PersonalTodo completed = service.complete(a, created.id());
        assertThat(completed.status()).isEqualTo("completed");
        assertThat(service.complete(a, created.id())).isEqualTo(completed);
        assertThat(service.create(a, key, request)).isEqualTo(completed);
        assertThat(service.list(a, null, 100)).containsExactly(completed);
        assertThat(service.list(a, null, 100).get(0).timezone()).isEqualTo("Africa/Harare");
    }

    @Test
    void outerTransactionFailureRollsBackCreate() {
        String owner = owner();
        UUID key = UUID.randomUUID();
        var request = new TodoService.CreateTodo("Task", null, null, null);
        assertThatThrownBy(() -> transactions.executeWithoutResult(status -> {
            service.create(owner, key, request);
            throw new IllegalStateException("failure after insert");
        })).isInstanceOf(IllegalStateException.class);
        assertThat(service.list(owner, null, 100)).isEmpty();
        assertThat(service.create(owner, key, request).title()).isEqualTo("Task");
    }

    @Test
    void concurrentRetriesReturnOneRecord() throws Exception {
        String owner = owner();
        UUID key = UUID.randomUUID();
        var request = new TodoService.CreateTodo("Task", null, null, null);
        var start = new CountDownLatch(1);
        try (var pool = Executors.newFixedThreadPool(2)) {
            var first = pool.submit(() -> { start.await(); return service.create(owner, key, request); });
            var second = pool.submit(() -> { start.await(); return service.create(owner, key, request); });
            start.countDown();
            assertThat(first.get(20, TimeUnit.SECONDS)).isEqualTo(second.get(20, TimeUnit.SECONDS));
            assertThat(service.list(owner, null, 100)).hasSize(1);
        }
    }

    @Test
    void listFiltersStatusBeforeApplyingLimitAndNeverCrossesOwners() {
        String a = owner();
        String b = owner();
        var request = new TodoService.CreateTodo("Task", null, null, null);
        var first = service.create(a, UUID.randomUUID(), request);
        var second = service.create(a, UUID.randomUUID(), request);
        service.create(a, UUID.randomUUID(), request);
        service.create(b, UUID.randomUUID(), request);
        service.complete(a, first.id());
        service.complete(a, second.id());
        assertThat(service.list(a, null, 2)).hasSize(2);
        assertThat(service.list(a, TodoService.Status.OPEN, 1))
                .singleElement().extracting(PersonalTodo::status).isEqualTo("open");
        assertThat(service.list(a, TodoService.Status.COMPLETED, 100))
                .extracting(PersonalTodo::id).containsExactlyInAnyOrder(first.id(), second.id());
        assertThat(service.list(b, TodoService.Status.COMPLETED, 100)).isEmpty();
    }

    @Test
    void maximumDueDateRoundTripsAtMicrosecondPrecision() {
        String owner = owner();
        var request = new TodoService.CreateTodo("Future", null,
                Instant.parse("9999-12-31T23:59:59.999999Z"), "Pacific/Auckland");
        var saved = service.create(owner, UUID.randomUUID(), request);
        assertThat(service.list(owner, null, 1)).containsExactly(saved);
    }

    private String owner() {
        String owner = UUID.randomUUID().toString().replace("-", "") + UUID.randomUUID().toString().replace("-", "");
        jdbc.update("insert into browser_sessions (owner_hash, created_at) values (?, ?)",
                owner, Timestamp.from(Instant.now()));
        owners.add(owner);
        return owner;
    }
}
