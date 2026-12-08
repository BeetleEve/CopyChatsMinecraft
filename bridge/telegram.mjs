export async function sendTelegram(config, text, request = fetch) {
  if (!config.telegramBotToken || !config.telegramChatId) throw new Error('Не настроен Telegram: запусти Install.ps1');
  const response = await request(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: config.telegramChatId, text }), signal: AbortSignal.timeout(20000)
  });
  const result = await response.json();
  if (!response.ok || !result.ok) {
    const error = new Error('Telegram API: ' + (result.description || response.status));
    error.retryAfter = result.parameters?.retry_after || 0;
    throw error;
  }
}
