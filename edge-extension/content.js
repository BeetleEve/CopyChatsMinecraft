(() => {
  if (globalThis.__beetleRelayVersion === '1.2.0') return;
  globalThis.__beetleRelayVersion = '1.2.0';
  let busy = false;
  const completed = new Set();
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const text = el => (el.innerText || el.textContent || '').replace(/[\u200b\ufeff]/g, '').trim();
  const isBlaTube = location.hostname === 'blatube.com';
  function editorText(editor) {
    if (editor instanceof HTMLTextAreaElement) return editor.value.trim();
    const clone = editor.cloneNode(true);
    clone.querySelectorAll('.md-placeholder').forEach(el => el.remove());
    return text(clone);
  }
  function writeText(editor, value) {
    editor.focus({ preventScroll: true });
    if (editor instanceof HTMLTextAreaElement) {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(editor, value);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      const range = document.createRange(); range.selectNodeContents(editor);
      const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range);
      if (!document.execCommand(value ? 'insertText' : 'delete', false, value)) throw new Error('Редактор не принял текст');
    }
  }
  async function check(message) {
    const key = ChatBridgeRooms.key;
    if (!key(location.href) || key(location.href) !== key(message.url)) throw new Error('Открыта другая комната');
    const response = await chrome.runtime.sendMessage({ type: 'check', id: message.item.id, generation: message.generation });
    if (!response?.valid) throw new Error('Пересылка остановлена или задача устарела');
  }
  async function relay(message) {
    if (completed.has(message.item.id)) return { ok: true };
    if (busy) return { error: 'Поле чата занято другой отправкой' };
    busy = true;
    let editor;
    let inserted = false;
    try {
      await check(message);
      const editors = [...document.querySelectorAll(isBlaTube ? 'textarea.RoomChatPanel__input' : '.ProseMirror[contenteditable="true"]')].filter(visible);
      if (editors.length !== 1) throw new Error('Открой текстовый чат выбранной комнаты в Edge; поле сообщения не найдено');
      editor = editors[0];
      // ProseMirror placeholder text is inside the editor: exclude it when checking for a user draft.
      if (editorText(editor) || editor.querySelector('img:not(.ProseMirror-separator), video, audio')) throw new Error('В чате есть твой черновик; отправь или очисти его');
      writeText(editor, message.item.text);
      inserted = true;
      await wait(100);
      if (editorText(editor) !== message.item.text.trim()) throw new Error('Редактор изменил текст; отправка отменена');
      await check(message);
      const buttons = [...document.querySelectorAll(isBlaTube ? 'button.RoomChatPanel__send[type="submit"]' : '[data-test-tag="compose-submit"][role="button"], [role="button"][aria-label="Отправить сообщение"]')].filter(visible);
      if (buttons.length !== 1 || buttons[0].getAttribute('aria-disabled') === 'true' || buttons[0].disabled) throw new Error('Кнопка отправки недоступна');
      buttons[0].click();
      for (let n = 0; n < 50; n++) {
        await wait(100);
        if (!editorText(editor)) {
          completed.add(message.item.id);
          if (completed.size > 2000) completed.delete(completed.values().next().value);
          return { ok: true };
        }
      }
      throw new Error('Поле не очистилось после отправки; проверь чат');
    } catch (e) {
      // Clean up only our own exact text; never erase a draft edited by the user.
      if (inserted && editor && editorText(editor) === message.item.text.trim()) {
        try { writeText(editor, ''); } catch {}
      }
      return { error: e.message };
    } finally { busy = false; }
  }
  chrome.runtime.onMessage.addListener((message, sender, respond) => {
    if (message.type !== 'relay') return false;
    relay(message).then(respond, e => respond({ error: e.message }));
    return true;
  });
  const tick = () => chrome.runtime.sendMessage({ type: 'tick' }).catch(() => {});
  setInterval(tick, 1500);
  tick();
})();
