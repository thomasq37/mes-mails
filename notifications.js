'use strict';
// Bulle sur l'icône et notifications. L'inscription de l'appareil est enregistrée dans le
// mail de réglages, où le script Google (outils-mail/instantane) vient la lire.
const surIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const enApp = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const notifPossible = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const base64url = o => btoa(String.fromCharCode(...new Uint8Array(o))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

if ('serviceWorker' in navigator && top === self) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('message', e => { if (e.data?.mail) ouvrirDepuisNotification(e.data.mail); else if (e.data?.nouveau && !document.hidden) verifier(); });
}

async function inscription() {
  return notifPossible() && Notification.permission === 'granted'
    ? (await navigator.serviceWorker.ready).pushManager.getSubscription() : null;
}

async function activerNotifications() {
  if (await Notification.requestPermission() !== 'granted') throw new Error('Notifications refusées. Autorisez-les dans Réglages > Notifications > Mes mails.');
  const { reglages } = await lireReglages();
  let cle = reglages.push;
  if (!cle?.privee) {
    const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    cle = { privee: (await crypto.subtle.exportKey('jwk', paire.privateKey)).d,
      publique: base64url(await crypto.subtle.exportKey('raw', paire.publicKey)), appareils: [] };
  }
  const push = (await navigator.serviceWorker.ready).pushManager, publique = octets(cle.publique);
  const ancienne = await push.getSubscription();
  if (ancienne) await ancienne.unsubscribe(); // repart d'une adresse neuve, avec la bonne clé
  const s = await push.subscribe({ userVisibleOnly: true, applicationServerKey: publique });
  const appareil = { endpoint: s.endpoint, p256dh: base64url(s.getKey('p256dh')), auth: base64url(s.getKey('auth')) };
  await modifierReglages(r => {
    r.push = r.push?.privee ? r.push : cle;
    if (r.push.publique !== cle.publique) throw new Error('Un autre appareil vient de s’inscrire, recommencez.');
    r.push.appareils = [...(r.push.appareils || []).filter(a => a.endpoint !== ancienne?.endpoint), appareil].slice(-8);
  });
  majBulle();
}

async function couperNotifications() {
  const s = await inscription();
  if (!s) return;
  await s.unsubscribe();
  await modifierReglages(r => { if (r.push) r.push.appareils = (r.push.appareils || []).filter(a => a.endpoint !== s.endpoint); });
  await navigator.clearAppBadge?.();
}

// Même calcul que le script : tous les non lus, sauf Anciens.
let attenteBulle;
function majBulle() {
  if (!navigator.setAppBadge || !enApp()) return;
  clearTimeout(attenteBulle);
  attenteBulle = setTimeout(async () => {
    try {
      const n = (await identifiants('is:unread -label:Anciens')).length;
      await (n ? navigator.setAppBadge(n) : navigator.clearAppBadge());
    } catch (e) { /* la bulle sera corrigée au prochain mail */ }
  }, 1500);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && jeton()) majBulle(); });

function blocNotifications() {
  const bloc = el('section', {});
  const dessiner = async () => {
    const titre = el('h2', { textContent: 'Bulle et notifications' });
    if (surIphone && !enApp()) {
      return bloc.replaceChildren(titre, el('p', { textContent: 'Dans Safari : Partager > Sur l’écran d’accueil, en laissant « Ouvrir comme app web » activé. Ouvrez ensuite la page depuis son icône pour activer la bulle.' }));
    }
    if (!notifPossible()) return bloc.replaceChildren(titre, el('p', { textContent: 'Ce navigateur ne gère pas les notifications.' }));
    const active = await inscription().catch(() => null);
    const bouton = el('button', { className: active ? '' : 'fort', textContent: active ? 'Couper sur cet appareil' : 'Activer sur cet appareil', onclick: async () => {
      bouton.disabled = true;
      try {
        await (active ? couperNotifications() : activerNotifications());
        dire(active ? 'Notifications coupées.' : 'Notifications activées.');
      } catch (e) { erreur(e); }
      dessiner();
    } });
    bloc.replaceChildren(titre, el('p', { textContent: active ? 'Activées sur cet appareil : l’icône affiche le nombre de non lus, sauf Anciens.'
      : 'Une notification à chaque nouveau mail, et le nombre de non lus sur l’icône.' }), el('p', {}, bouton));
  };
  dessiner();
  return bloc;
}
