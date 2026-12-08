(() => {
  const key = value => {
    try {
      const u = new URL(value);
      if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
      const path = ['telemost.yandex.ru', 'telemost.yandex.com'].includes(u.hostname) ? /^\/j\/([A-Za-z0-9_-]+)\/?$/
        : u.hostname === 'blatube.com' ? /^\/rooms\/([A-Za-z0-9_-]+)\/?$/ : null;
      const match = path?.exec(u.pathname);
      return match ? u.hostname + u.pathname.replace(/\/$/, '') : null;
    } catch { return null; }
  };
  globalThis.ChatBridgeRooms = Object.freeze({ key });
})();
