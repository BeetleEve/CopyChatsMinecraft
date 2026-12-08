package ru.beetleeve.chatbridge;

import java.net.URI;
import java.util.regex.Pattern;

public final class ChatRules {
    private static final Pattern MEETING_LINK = Pattern.compile("https://[^\\s<>\\\"«»]+", Pattern.CASE_INSENSITIVE);
    private static final Pattern SERVER_CHAT = Pattern.compile("^(?:\\[[^\\]\\r\\n]*]\\s*)*(?:<(?<angle>BeetleEve|Sandmann)>|(?<plain>BeetleEve|Sandmann)\\s*[:»>])\\s*(?<body>.+)$", Pattern.CASE_INSENSITIVE);
    public record Line(String sender, String text) {
        public String labelled() { return (sender.equalsIgnoreCase("Sandmann") ? "S" : "B") + ": " + text; }
    }
    public static boolean allowed(String name) { return name != null && (name.equalsIgnoreCase("BeetleEve") || name.equalsIgnoreCase("Sandmann")); }
    public static String findMeeting(String text) {
        var matches = MEETING_LINK.matcher(text.replaceAll("§.", ""));
        String latest = null;
        while (matches.find()) {
            String candidate = matches.group().replaceAll("[.,;!?)\\]}]+$", "");
            if (roomUrl(candidate)) latest = candidate;
        }
        return latest;
    }
    public static Line parse(String text) {
        var m = SERVER_CHAT.matcher(text.replaceAll("§.", ""));
        return m.matches() ? new Line(m.group("angle") != null ? m.group("angle") : m.group("plain"), m.group("body")) : null;
    }
    public static boolean telemostUrl(String text) {
        return roomUrl(text) && URI.create(text).getHost().toLowerCase(java.util.Locale.ROOT).startsWith("telemost.");
    }
    public static boolean roomUrl(String text) {
        try {
            var u = URI.create(text);
            return "https".equalsIgnoreCase(u.getScheme()) && u.getUserInfo() == null && (u.getPort() == -1 || u.getPort() == 443)
                && ((("telemost.yandex.ru".equalsIgnoreCase(u.getHost()) || "telemost.yandex.com".equalsIgnoreCase(u.getHost())) && u.getPath().matches("/j/[A-Za-z0-9_-]+/?"))
                    || ("blatube.com".equalsIgnoreCase(u.getHost()) && u.getPath().matches("/rooms/[A-Za-z0-9_-]+/?")));
        } catch (IllegalArgumentException e) { return false; }
    }
}
