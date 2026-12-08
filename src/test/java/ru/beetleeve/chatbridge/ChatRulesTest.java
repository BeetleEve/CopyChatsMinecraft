package ru.beetleeve.chatbridge;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class ChatRulesTest {
    @Test void extractsLinkFromIncomingChatAndUsesLatestMention() {
        assertEquals("https://blatube.com/rooms/room123", ChatRules.findMeeting("<Sandmann> пойдём https://blatube.com/rooms/room123"));
        assertEquals("https://blatube.com/rooms/next", ChatRules.findMeeting("https://telemost.yandex.ru/j/1 и https://blatube.com/rooms/next"));
        assertEquals("https://telemost.yandex.ru/j/123?skip_app=1", ChatRules.findMeeting("<Sandmann> вот звонок https://telemost.yandex.ru/j/123?skip_app=1"));
        assertEquals("https://telemost.yandex.ru/j/456", ChatRules.findMeeting("[Мир] ссылка: https://telemost.yandex.ru/j/456."));
        assertEquals("https://telemost.yandex.ru/j/2", ChatRules.findMeeting("https://telemost.yandex.ru/j/1 и https://telemost.yandex.ru/j/2"));
        assertNull(ChatRules.findMeeting("https://telemost.yandex.ru.evil.org/j/123"));
        assertNull(ChatRules.findMeeting("https://blatube.com/rooms/room123/other"));
        assertNull(ChatRules.findMeeting("https://blatube.com/rooms/room123.evil"));
        assertNull(ChatRules.findMeeting("просто сообщение"));
    }
    @Test void parsesBothPlayersAndLabels() {
        assertEquals("B: привет", ChatRules.parse("<BeetleEve> привет").labelled());
        assertEquals("S: домой?", ChatRules.parse("[Мир] [VIP] Sandmann » домой?").labelled());
        assertEquals("S: да", ChatRules.parse("§asandmann: да").labelled());
    }
    @Test void rejectsUnrelatedSystemMessagesAndOtherPlayers() {
        assertNull(ChatRules.parse("<Random> Sandmann: fake"));
        assertNull(ChatRules.parse("Sandmann joined the game"));
        assertNull(ChatRules.parse("[Мост] S: hello"));
        assertNull(ChatRules.parse("<Sandmann2> no"));
        assertFalse(ChatRules.allowed("Other"));
    }
    @Test void validatesMeetingLinkHostAndProtocol() {
        assertTrue(ChatRules.roomUrl("https://blatube.com/rooms/room123?x=1"));
        assertFalse(ChatRules.roomUrl("https://blatube.com.evil.org/rooms/room123"));
        assertFalse(ChatRules.roomUrl("https://evil@blatube.com/rooms/room123"));
        assertFalse(ChatRules.roomUrl("http://blatube.com/rooms/room123"));
        assertFalse(ChatRules.roomUrl("https://blatube.com/rooms/room123/other"));
        assertTrue(ChatRules.telemostUrl("https://telemost.yandex.ru/j/123"));
        assertFalse(ChatRules.telemostUrl("http://telemost.yandex.ru/j/123"));
        assertFalse(ChatRules.telemostUrl("https://telemost.yandex.ru.evil.org/j/123"));
        assertFalse(ChatRules.telemostUrl("https://evil@telemost.yandex.ru/j/123"));
        assertFalse(ChatRules.telemostUrl("https://telemost.yandex.ru:444/j/123"));
        assertFalse(ChatRules.telemostUrl("not a url"));
    }
}
