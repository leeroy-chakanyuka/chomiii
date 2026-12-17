package com.chomiii.session;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;

import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

/** A hosted copy, where only signing in opens anything. */
class AnonymousSessionFilterTest {
    private final AnonymousSessionFilter filter = new AnonymousSessionFilter(mock(JdbcTemplate.class), false,
            Set.of("http://localhost:5173", "http://192.168.1.20:5173"), token -> token.startsWith("good") ? "owner" : null, true);

    @ParameterizedTest
    @ValueSource(strings = {"/api/memories", "/api/memories/1", "/api/team/state", "/api/team", "/api/accounts",
            "/api/something-added-later"})
    void everythingAnOwnerHasNeedsAnAccount(String path) throws Exception {
        assertThat(status(path, null)).isEqualTo(401);
        assertThat(status(path, "bad".repeat(14) + "b")).isEqualTo(401);
        assertThat(status(path, "good".repeat(10) + "abc")).isEqualTo(200);
    }

    @Test
    void signingInItselfDoesNot() throws Exception {
        assertThat(status("/api/account", null)).isEqualTo(200);
        assertThat(status("/api/account/login", null)).isEqualTo(200);
    }

    @ParameterizedTest
    @CsvSource({"http://localhost:5173, 200", "http://127.0.0.1:5173, 200", "http://192.168.1.20:5173, 200",
            "http://192.168.1.21:5173, 403", "http://192.168.1.20:8080, 403", "https://evil.example, 403"})
    void onlyItsOwnAddressesMayChangeAnything(String page, int expected) throws Exception {
        var request = new MockHttpServletRequest("POST", "/api/team/threads");
        request.setServletPath("/api/team/threads");
        request.addHeader("Origin", page);
        request.setCookies(new jakarta.servlet.http.Cookie("chomiii_login", "good".repeat(10) + "abc"));
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        assertThat(response.getStatus()).isEqualTo(expected);
    }

    private int status(String path, String login) throws Exception {
        var request = new MockHttpServletRequest("GET", path);
        request.setServletPath(path);
        if (login != null) request.setCookies(new jakarta.servlet.http.Cookie("chomiii_login", login));
        var response = new MockHttpServletResponse();
        filter.doFilter(request, response, new MockFilterChain());
        return response.getStatus();
    }
}
