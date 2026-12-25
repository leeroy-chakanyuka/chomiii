package com.chomiii.memory;

import com.chomiii.chat.ChatApiException;
import java.util.List;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class MemoryService {
    private static final int MAX_ITEMS = 100;
    private static final int MAX_CHARS = 500;
    private final MemoryRepository repository;

    public MemoryService(MemoryRepository repository) {
        this.repository = repository;
    }

    @Transactional(readOnly = true)
    public List<PersonalMemory> list(String owner) {
        return repository.list(owner);
    }

    @Transactional
    public PersonalMemory create(String owner, String content) {
        String clean = validated(content);
        repository.lockOwner(owner);
        if (repository.count(owner) >= MAX_ITEMS) {
            throw new ChatApiException(HttpStatus.CONFLICT,
                    "Memory is full. Delete an old memory before adding another.");
        }
        return repository.create(owner, clean);
    }

    @Transactional
    public PersonalMemory replace(String owner, UUID id, String content) {
        repository.lockOwner(owner);
        if (!repository.update(owner, id, validated(content))) throw missing("Memory not found.");
        return found(owner, id);
    }

    @Transactional
    public PersonalMemory approve(String owner, UUID id) {
        repository.lockOwner(owner);
        if (!repository.approve(owner, id)) throw missing("Suggested memory not found.");
        return found(owner, id);
    }

    /** Approves a suggestion in place of one active memory, which stays as history. */
    @Transactional
    public PersonalMemory approveReplacing(String owner, UUID id, UUID supersededId) {
        repository.lockOwner(owner);
        if (id.equals(supersededId) || !repository.supersede(owner, supersededId, id)) {
            throw missing("Active memory to replace not found.");
        }
        if (!repository.approve(owner, id)) throw missing("Suggested memory not found.");
        return found(owner, id);
    }

    @Transactional
    public void delete(String owner, UUID id) {
        repository.lockOwner(owner);
        if (!repository.delete(owner, id)) throw missing("Memory not found.");
    }

    @Transactional
    public void clear(String owner) {
        repository.lockOwner(owner);
        repository.clear(owner);
    }

    private PersonalMemory found(String owner, UUID id) {
        return repository.find(owner, id).orElseThrow(() -> missing("Memory not found."));
    }

    private static ChatApiException missing(String message) {
        return new ChatApiException(HttpStatus.NOT_FOUND, message);
    }

    private static String validated(String content) {
        String clean = content == null ? "" : content.strip();
        if (clean.isEmpty() || clean.length() > MAX_CHARS) {
            throw new ChatApiException(HttpStatus.BAD_REQUEST,
                    "A memory must have 1–500 characters.");
        }
        return clean;
    }
}
