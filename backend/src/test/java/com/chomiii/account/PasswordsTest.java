package com.chomiii.account;

import static org.assertj.core.api.Assertions.assertThat;

import org.junit.jupiter.api.Test;

class PasswordsTest {
    @Test
    void onlyTheSamePasswordMatchesAndNoTwoHashesAreAlike() {
        String first = Passwords.hash("correct horse battery");
        assertThat(first).isNotEqualTo(Passwords.hash("correct horse battery")).doesNotContain("horse");
        assertThat(Passwords.matches("correct horse battery", first)).isTrue();
        assertThat(Passwords.matches("correct horse batter", first)).isFalse();
        assertThat(Passwords.matches("x", "not a hash")).isFalse();
    }
}
