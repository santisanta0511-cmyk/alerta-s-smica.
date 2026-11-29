/* Service worker: muestra notificaciones del sistema y recibe las alertas push
   que envía el servidor cuando la app está cerrada. Al tocarlas, abre o enfoca la app.
   No guarda nada en caché. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'Alerta Sísmica';
  event.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || '',
      tag: data.tag || 'alerta',
      icon: 'icon.svg',
      badge: 'icon.svg',
      lang: 'es',
      requireInteraction: Boolean(data.requireInteraction),
      vibrate: data.vibrate || [300, 100, 300],
      renotify: true,
      data: { url: './' },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ('focus' in client) return client.focus();
      }
      return self.clients.openWindow('./');
    })
  );
});
