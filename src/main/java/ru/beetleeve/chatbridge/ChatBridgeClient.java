package ru.beetleeve.chatbridge;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.fabric.api.client.message.v1.ClientReceiveMessageEvents;
import net.fabricmc.fabric.api.client.message.v1.ClientSendMessageEvents;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import java.nio.file.*;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

public final class ChatBridgeClient implements ClientModInitializer {
    private static final Gson JSON = new GsonBuilder().setPrettyPrinting().create();
    private final ExecutorService io = Executors.newSingleThreadExecutor(r -> { var t = new Thread(r, "chatbridge-io"); t.setDaemon(true); return t; });
    private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).build();
    private Config config;
    private boolean telegram, telemost;
    private long lastFailure;
    private Process bridge;
    private String chatMeetingUrl = "";
    public static final class Config {
        public String endpoint = "http://127.0.0.1:28761";
        public String secret = UUID.randomUUID().toString();
        public String telemostUrl = "";
        public String[] bridgeCommand = {};
    }
    private Path configPath() { return FabricLoader.getInstance().getConfigDir().resolve("chatbridge.json"); }
    @Override public void onInitializeClient() {
        try {
            if (Files.exists(configPath())) config = JSON.fromJson(Files.readString(configPath()), Config.class);
            else { config = new Config(); save(); }
            if (config == null || config.secret == null || config.secret.isBlank()) throw new IllegalArgumentException();
            var uri = URI.create(config.endpoint);
            if (!"http".equals(uri.getScheme()) || !"127.0.0.1".equals(uri.getHost())) throw new IllegalArgumentException();
        } catch (Exception e) { throw new IllegalStateException("Invalid config/chatbridge.json: endpoint must use http://127.0.0.1", e); }
        ClientSendMessageEvents.ALLOW_CHAT.register(this::outgoing);
        ClientReceiveMessageEvents.CHAT.register((message, signed, sender, type, time) -> {
            detectLink(message.getString());
            if (sender != null && ChatRules.allowed(sender.name())) forward(new ChatRules.Line(sender.name(), message.getString()));
            else if (sender == null) receive(message.getString());
        });
        ClientReceiveMessageEvents.GAME.register((message, overlay) -> { if (!overlay) receive(message.getString()); });
    }
    private void save() throws Exception { Files.createDirectories(configPath().getParent()); Files.writeString(configPath(), JSON.toJson(config)); }
    private void notice(String text) { Minecraft.getInstance().execute(() -> {
        var player = Minecraft.getInstance().player;
        if (player != null) player.sendSystemMessage(Component.literal("[Мост] " + text));
    }); }
    private boolean outgoing(String raw) {
        String s = raw.trim();
        String[] parts = s.split("\\s+", 2);
        String command = parts[0].toLowerCase(Locale.ROOT);
        if (ChatRules.roomUrl(s)) { setUrl(s); return false; }
        switch (command) {
            case "!старт", "!start", "!старти" -> {
                if (parts.length == 2) { if (!ChatRules.roomUrl(parts[1])) { notice("Нужна ссылка Телемоста /j/… или blatube.com/rooms/…"); return false; } setUrl(parts[1]); }
                if (chatMeetingUrl.isBlank()) { notice("Нет ссылки в чате этой игры. Вставь ссылку в чат или укажи после !старт."); return false; }
                telemost = true;
                send(Map.of("action", "start", "target", "telemost", "url", chatMeetingUrl));
                notice("Подключение к открытой вкладке Edge. Статус: !статус");
            }
            case "!тг", "!tg" -> { telegram = true; send(Map.of("action", "start", "target", "telegram")); notice("Telegram включён. Статус: !статус"); }
            case "!стоп", "!stop" -> { telegram = telemost = false; send(Map.of("action", "stop")); notice("Пересылка остановлена; неотправленная очередь будет удалена."); }
            case "!статус", "!status" -> { notice("Telegram=" + telegram + ", чат Edge=" + telemost + ", ссылка=" + chatMeetingUrl); send(Map.of("action", "status")); }
            case "!помощь", "!help" -> notice("Ссылка Телемоста/BlaTube → !старт; новая ссылка меняет чат; !тг; !стоп; !статус. B=BeetleEve, S=Sandmann.");
            default -> { detectLink(s); return true; }
        }
        return false;
    }
    private void setUrl(String url) {
        chatMeetingUrl = url;
        config.telemostUrl = url;
        try { save(); } catch (Exception e) { notice("Не удалось сохранить ссылку."); }
        String site = url.contains("blatube.com/") ? "BlaTube" : "Телемост";
        if (telemost) {
            send(Map.of("action", "start", "target", "telemost", "url", url));
            notice("Чат переключён на " + site + ": " + url);
        } else notice("Ссылка " + site + " получена из чата. Для включения: !старт");
    }
    private void detectLink(String text) {
        String link = ChatRules.findMeeting(text);
        if (link != null && !link.equals(chatMeetingUrl)) setUrl(link);
    }
    private void receive(String text) { detectLink(text); var line = ChatRules.parse(text); if (line != null) forward(line); }
    private void forward(ChatRules.Line line) {
        if ((!telegram && !telemost) || line.text().startsWith("!")) return;
        // Capture the enabled destinations now; queued work must not change its destination later.
        send(Map.of("action", "message", "text", line.labelled(), "telegram", telegram, "telemost", telemost, "url", chatMeetingUrl));
    }
    private void send(Map<String, ?> body) { io.submit(() -> {
        try {
            ensureBridge();
            var request = HttpRequest.newBuilder(URI.create(config.endpoint + "/event"))
                .timeout(Duration.ofSeconds(8)).header("Authorization", "Bearer " + config.secret)
                .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(JSON.toJson(body))).build();
            var response = http.send(request, HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) throw new IllegalStateException("HTTP " + response.statusCode());
            if (!body.get("action").equals("message")) notice(response.body());
        } catch (Exception e) {
            if (System.currentTimeMillis() - lastFailure > 15000) { lastFailure = System.currentTimeMillis(); notice("Мост недоступен. Запусти bridge или выполни Install.ps1. Сообщение не принято мостом."); }
        }
    }); }
    private void ensureBridge() throws Exception {
        if (config.bridgeCommand.length == 0) return;
        try { http.send(HttpRequest.newBuilder(URI.create(config.endpoint + "/health")).timeout(Duration.ofSeconds(1)).build(), HttpResponse.BodyHandlers.discarding()); return; }
        catch (Exception ignored) { }
        if (bridge == null || !bridge.isAlive()) {
            Path log = FabricLoader.getInstance().getGameDir().resolve("logs/chatbridge-helper.log");
            Files.createDirectories(log.getParent());
            bridge = new ProcessBuilder(config.bridgeCommand).redirectErrorStream(true).redirectOutput(ProcessBuilder.Redirect.appendTo(log.toFile())).start();
        }
        for (int n = 0; n < 30; n++) {
            try { http.send(HttpRequest.newBuilder(URI.create(config.endpoint + "/health")).timeout(Duration.ofSeconds(1)).build(), HttpResponse.BodyHandlers.discarding()); return; }
            catch (Exception ignored) { Thread.sleep(100); }
        }
        throw new IllegalStateException("Bridge startup timeout");
    }
}
