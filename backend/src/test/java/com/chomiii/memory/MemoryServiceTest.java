package com.chomiii.memory;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.chomiii.chat.ChatApiException;
import java.time.Instant;
import java.util.UUID;
import org.junit.jupiter.api.Test;

class MemoryServiceTest {
    private final MemoryRepository repository = mock(MemoryRepository.class);
    private final MemoryService service = new MemoryService(repository);

    @Test
    void savingIsExplicitAndValidated() {
        when(repository.create("owner", "I like green tea")).thenReturn(new PersonalMemory(UUID.randomUUID(),
                "I like green tea", "user_explicit", Instant.now(), Instant.now()));
        assertThat(service.create("owner", "  I like green tea  ").content()).isEqualTo("I like green tea");
        assertThatThrownBy(() -> service.create("owner", "  ")).isInstanceOf(ChatApiException.class);
        assertThatThrownBy(() -> service.create("owner", "X".repeat(501))).isInstanceOf(ChatApiException.class);
    }

    @Test
    void boundedMemoryCountCannotSilentlyGrow() {
        when(repository.count("owner")).thenReturn(100);
        assertThatThrownBy(() -> service.create("owner", "Another fact"))
                .isInstanceOf(ChatApiException.class)
                .hasMessageContaining("Memory is full");
        verify(repository, never()).create(anyString(), anyString());
    }
}
