'use strict';
// Reçoit les notifications envoyées par le tri instantané, même page fermée.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data.json(); } catch (err) { /* message illisible : notification simple */ }
  const bulle = Number.isInteger(m.nonLus) && self.navigator.setAppBadge
    ? (m.nonLus ? self.navigator.setAppBadge(m.nonLus) : self.navigator.clearAppBadge()).catch(() => {}) : null;
  const pages = self.clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage({ nouveau: true })));
  e.waitUntil(Promise.all([bulle, pages, self.registration.showNotification(m.titre || 'Nouveau mail',
    { body: m.texte || '', icon: 'icone.png', data: { id: m.id || '' } })]));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const id = (e.notification.data || {}).id || '';
  e.waitUntil((async () => {
    const page = (await self.clients.matchAll({ type: 'window' }))[0];
    if (!page) return self.clients.openWindow('./' + (id ? '?mail=' + encodeURIComponent(id) : ''));
    await page.focus();
    if (id) page.postMessage({ mail: id });
  })());
});
