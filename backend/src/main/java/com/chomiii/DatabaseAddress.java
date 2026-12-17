package com.chomiii;

import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Database hosts hand out one address with the user and password inside, such as
 * {@code postgresql://user:password@host/name?sslmode=require}. Java wants those
 * apart, so this splits it and people can paste what their host gave them.
 */
final class DatabaseAddress {
    private DatabaseAddress() { }

    /** The three settings, or nothing when the address is already in Java's form. */
    static Map<String, String> settings(String address) {
        if (address == null || !address.strip().matches("(?i)postgres(ql)?://.+")) {
            return Map.of();
        }
        URI uri = URI.create(address.strip());
        if (uri.getHost() == null || uri.getRawUserInfo() == null || !uri.getRawUserInfo().contains(":")) {
            // The message must never repeat the address: it holds the password.
            throw new IllegalArgumentException("CHOMIII_DB_URL should look like postgresql://user:password@host/name");
        }
        String[] login = uri.getRawUserInfo().split(":", 2);
        StringBuilder jdbc = new StringBuilder("jdbc:postgresql://").append(uri.getHost());
        if (uri.getPort() != -1) {
            jdbc.append(':').append(uri.getPort());
        }
        jdbc.append(uri.getRawPath());
        if (uri.getRawQuery() != null) {
            jdbc.append('?').append(uri.getRawQuery());
        }
        Map<String, String> settings = new LinkedHashMap<>();
        settings.put("CHOMIII_DB_URL", jdbc.toString());
        settings.put("CHOMIII_DB_USER", decode(login[0]));
        settings.put("CHOMIII_DB_PASSWORD", decode(login[1]));
        return settings;
    }

    private static String decode(String value) {
        return URLDecoder.decode(value.replace("+", "%2B"), StandardCharsets.UTF_8);
    }
}
