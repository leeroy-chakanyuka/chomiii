package com.chomiii.database;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;

/**
 * Runs the same versioned migrations the PostgreSQL suite proves, against the
 * locally installed MySQL, without Docker. Invoked explicitly with
 * {@code mvn verify -Plocal-mysql} using the disposable database supplied by
 * the environment (never creating or mutating anything itself):
 * <pre>
 *   CHOMIII_DB_URL=e.g. jdbc:mysql://localhost:3306/chomiii
 *   CHOMIII_DB_USER=...
 *   CHOMIII_DB_PASSWORD=...
 * </pre>
 * Kept as plain JDBC + Flyway (no Spring context) to stay cheap on this
 * machine. Missing environment variables fail loudly instead of skipping.
 */
class BackendMySqlLocalIT {

    private static final LocalDatabaseEnvironment CONFIG = LocalDatabaseEnvironment.system();

    @Test
    void connectsOverJdbcAndRunsSelectOne() throws Exception {
        try (Connection connection = openConnection();
             Statement statement = connection.createStatement();
             ResultSet result = statement.executeQuery("select 1")) {

            assertThat(result.next()).isTrue();
            assertThat(result.getInt(1)).isEqualTo(1);
        }
    }

    @Test
    void appliesEveryMigration() throws Exception {
        Flyway flyway = Flyway.configure()
                .dataSource(CONFIG.required("CHOMIII_DB_URL"),
                        CONFIG.required("CHOMIII_DB_USER"),
                        CONFIG.password())
                .load();
        flyway.migrate();

        assertThat(flyway.info().pending()).isEmpty();
        try (Connection connection = openConnection();
             Statement statement = connection.createStatement();
             ResultSet failed = statement.executeQuery(
                     "select count(*) from flyway_schema_history where success <> 1")) {
            assertThat(failed.next()).isTrue();
            assertThat(failed.getInt(1)).isZero();
        }
    }

    private static Connection openConnection() throws Exception {
        return DriverManager.getConnection(
                CONFIG.required("CHOMIII_DB_URL"),
                CONFIG.required("CHOMIII_DB_USER"),
                CONFIG.password());
    }
}
