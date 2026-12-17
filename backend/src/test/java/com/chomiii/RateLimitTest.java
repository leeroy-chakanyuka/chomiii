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
import org.springframework.test.context.ActiveProfiles;

/** Its own origin gives it its own server, so other tests cannot use up its allowance. */
@EnabledIfEnvironmentVariable(named = "CHOMIII_DB_URL", matches = "jdbc:postgresql:.*")
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = "chomiii.public-origin=http://localhost:5174")
@ActiveProfiles("local")
class RateLimitTest {
    @Autowired
    TestRestTemplate http;

    @Test
    void oneBusyBrowserIsSlowedDownWithoutStoppingTheOthers() {
        String busy = session();
        String other = session();

        for (int i = 0; i < 60; i++) assertThat(memories(busy).getStatusCode()).isEqualTo(HttpStatus.OK);
        var limited = memories(busy);
        assertThat(limited.getStatusCode()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(limited.getHeaders().getFirst(HttpHeaders.RETRY_AFTER)).isEqualTo("60");
        assertThat(memories(other).getStatusCode()).isEqualTo(HttpStatus.OK);
    }

    private String session() {
        return memories(null).getHeaders().getFirst(HttpHeaders.SET_COOKIE).split(";", 2)[0];
    }

    private ResponseEntity<String> memories(String cookie) {
        HttpHeaders headers = new HttpHeaders();
        if (cookie != null) headers.add(HttpHeaders.COOKIE, cookie);
        return http.exchange("/api/memories", HttpMethod.GET, new HttpEntity<>(headers), String.class);
    }
}
