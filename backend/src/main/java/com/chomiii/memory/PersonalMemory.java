package com.chomiii.memory;

import java.time.Instant;
import java.util.UUID;

/** Something chomiii remembers about its owner. A suggestion counts for nothing until the owner approves it. */
public record PersonalMemory(UUID id, String content, String source,
        Instant createdAt, Instant updatedAt, String status, double confidence, UUID supersededBy) {
    public PersonalMemory(UUID id, String content, String source, Instant createdAt, Instant updatedAt) {
        this(id, content, source, createdAt, updatedAt, "active", 1.0, null);
    }
}
