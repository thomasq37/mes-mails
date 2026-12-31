// Nouvelle version de l'app : compare le code chargé à celui en ligne et propose un bouton.
// Rien à numéroter à chaque changement, et jamais de rechargement sans que la personne le demande.
const FICHIERS_APP = ['./', 'config.js', 'gmail.js', 'contacts.js', 'notifications.js', 'app.js', 'maj.js', 'style.css'];
const PAUSE_MAJ = 5 * 60000;

const lireCode = cache => Promise.all(FICHIERS_APP.map(async f => {
  const r = await fetch(f, { cache });
  if (!r.ok) throw new Error('Fichier illisible : ' + f);
  return r.text();
})).then(t => t.join('\0'));

const codeCharge = lireCode('force-cache').catch(() => ''); // ce que l'iPhone avait gardé, donc ce qui tourne
let derniereVerif = 0;

async function chercherVersion() {
  if (document.hidden || $('maj').children.length || Date.now() - derniereVerif < PAUSE_MAJ) return;
  derniereVerif = Date.now();
  try {
    const actuel = await codeCharge, enLigne = await lireCode('no-store');
    if (!actuel || actuel === enLigne) return;
    $('maj').replaceChildren(el('span', { textContent: 'Nouvelle version disponible.' }),
      el('button', { className: 'fort', textContent: 'Mettre à jour', onclick: mettreAJour }));
  } catch (e) { /* hors ligne : on regardera la prochaine fois */ }
}

async function mettreAJour(e) {
  if (document.querySelector('.ecrire')) return dire('Envoyez ou abandonnez d’abord votre mail en cours.');
  const b = e.target;
  b.disabled = true;
  b.textContent = 'Mise à jour…';
  try {
    try {
      if (Object.keys(enAttente).length) enregistrer();
      await envoi; // choix de newsletters et favoris en cours d'enregistrement
      await tourReglages;
    } catch (x) { /* même raison */ }
    await lireCode('reload'); // remplace les fichiers gardés par l'iPhone
    if (document.querySelector('.ecrire')) throw new Error('Envoyez ou abandonnez d’abord votre mail en cours.');
    // L'iPhone peut avoir gardé un app.js plus ancien que ce fichier : rien ici ne doit bloquer la mise à jour.
    try { garderPlace(); } catch (x) { /* on reviendra à la liste */ }
    location.reload();
  } catch (err) {
    b.disabled = false;
    b.textContent = 'Mettre à jour';
    dire(err instanceof TypeError ? 'Pas de connexion. Réessayez dans un instant.' : err.message);
  }
}

document.addEventListener('visibilitychange', chercherVersion);
setInterval(chercherVersion, PAUSE_MAJ);
chercherVersion();
