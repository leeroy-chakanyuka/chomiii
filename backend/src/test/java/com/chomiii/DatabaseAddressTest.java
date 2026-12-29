package com.chomiii;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import org.junit.jupiter.api.Test;

class DatabaseAddressTest {
    @Test
    void splitsTheAddressAHostHandsOut() {
        assertThat(DatabaseAddress.settings("postgresql://chomiii:p%40ss+word@db.example.com:5433/app?sslmode=require&channel_binding=require"))
                .containsEntry("CHOMIII_DB_URL", "jdbc:postgresql://db.example.com:5433/app?sslmode=require&channel_binding=require")
                .containsEntry("CHOMIII_DB_USER", "chomiii")
                .containsEntry("CHOMIII_DB_PASSWORD", "p@ss+word");
        assertThat(DatabaseAddress.settings("postgres://a:b@host/app"))
                .containsEntry("CHOMIII_DB_URL", "jdbc:postgresql://host/app");
    }

    @Test
    void leavesJavaAddressesAlone() {
        assertThat(DatabaseAddress.settings("jdbc:mysql://localhost:3306/chomiii")).isEmpty();
        assertThat(DatabaseAddress.settings(null)).isEmpty();
    }

    @Test
    void neverRepeatsAnAddressItCannotRead() {
        assertThatThrownBy(() -> DatabaseAddress.settings("postgresql://secret-word@host/app"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessageNotContaining("secret-word");
    }
}
