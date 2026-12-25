package com.chomiii;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.client.TestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;

@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:(postgresql|mysql):.*")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("local")
class BrowserSessionDatabaseTest {
    @Autowired TestRestTemplate http;
    @Autowired JdbcTemplate jdbc;

    @Test
    void aNewBrowserGetsAPrivateSession() {
        var response = http.getForEntity("/api/account", String.class);

        assertThat(response.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(response.getHeaders().getFirst(HttpHeaders.SET_COOKIE)).contains("HttpOnly", "SameSite=Lax");
        assertThat(response.getHeaders().getCacheControl()).contains("no-store");
    }

    @Test
    void onlyThisSiteMayChangeAnything() {
        String cookie = session();
        assertThat(signOut(cookie, "http://localhost:5173").getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(signOut(cookie, "https://attacker.example").getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        var withoutOrigin = signOut(cookie, null);
        assertThat(withoutOrigin.getStatusCode()).isEqualTo(HttpStatus.FORBIDDEN);
        assertThat(withoutOrigin.getHeaders().getCacheControl()).contains("no-store");
    }

    @Test
    void aMadeUpSessionIsReplaced() {
        HttpHeaders headers = new HttpHeaders();
        headers.add(HttpHeaders.COOKIE, "chomiii_session=" + "A".repeat(43));
        var response = http.exchange("/api/account", HttpMethod.GET, new HttpEntity<>(headers), String.class);
        assertThat(response.getHeaders().getFirst(HttpHeaders.SET_COOKIE))
                .startsWith("chomiii_session=").doesNotContain("A".repeat(43));
    }

    @Test
    void storesOnlyTheHashOfTheSessionToken() {
        String cookie = session();
        String token = cookie.substring(cookie.indexOf('=') + 1);
        assertThat(token).hasSize(43);
        assertThat(jdbc.queryForObject("select count(*) from browser_sessions where owner_hash = ?",
                Integer.class, token)).isZero();
    }

    private String session() {
        return http.getForEntity("/api/account", String.class).getHeaders()
                .getFirst(HttpHeaders.SET_COOKIE).split(";", 2)[0];
    }

    private ResponseEntity<String> signOut(String cookie, String origin) {
        HttpHeaders headers = new HttpHeaders();
        headers.add(HttpHeaders.COOKIE, cookie);
        if (origin != null) headers.add(HttpHeaders.ORIGIN, origin);
        return http.exchange("/api/account/logout", HttpMethod.POST, new HttpEntity<>(headers), String.class);
    }
}
