'use strict';
// Connexion à Google et accès à l'API Gmail, sans aucun intermédiaire.
const PORTEE = 'https://www.googleapis.com/auth/gmail.modify';
const API = 'https://gmail.googleapis.com/gmail/v1/users/me/';
const API_ENVOI = 'https://gmail.googleapis.com/upload/gmail/v1/users/me/';
const REGLAGES = 'Reglages Mes mails';

class Expiree extends Error {}

// ---------- Connexion ----------
function connecter(silencieux) {
  const etat = crypto.randomUUID();
  sessionStorage.setItem('etat', etat);
  if (silencieux) sessionStorage.setItem('essai', '1');
  const p = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: location.origin + location.pathname,
    response_type: 'token', scope: PORTEE, state: etat });
  const adresse = localStorage.getItem('adresse');
  if (adresse) p.set('login_hint', adresse);
  if (silencieux) p.set('prompt', 'none');
  location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + p);
}

/** Au retour de Google : enregistre l'accès. Renvoie un message à afficher, ou ''. */
function retourConnexion() {
  const p = new URLSearchParams(location.hash.slice(1));
  if (!p.has('access_token') && !p.has('error')) return '';
  history.replaceState(null, '', location.pathname);
  const attendu = sessionStorage.getItem('etat'), silencieux = sessionStorage.getItem('essai');
  sessionStorage.removeItem('etat');
  if (!attendu || p.get('state') !== attendu) return 'Connexion interrompue, recommencez.';
  if (p.has('error')) return silencieux ? '' : 'Google a refusé la connexion (' + p.get('error') + ').';
  if (!(p.get('scope') || '').split(' ').includes(PORTEE)) return 'Il faut cocher l’accès à Gmail dans la fenêtre de Google.';
  sessionStorage.removeItem('essai');
  sessionStorage.setItem('jeton', p.get('access_token'));
  sessionStorage.setItem('fin', Date.now() + (Number(p.get('expires_in')) - 60) * 1000);
  return '';
}

function jeton() {
  return Date.now() < Number(sessionStorage.getItem('fin')) ? sessionStorage.getItem('jeton') : '';
}

function oublierJeton() {
  sessionStorage.removeItem('jeton');
  sessionStorage.removeItem('fin');
}

// ---------- Requêtes ----------
// Gmail accorde 6 000 points par minute. On compte les nôtres pour ralentir avant la limite,
// et le travail de fond en laisse toujours la moitié à ce que la personne demande.
const FENETRE = 60000, PAUSE = 8000, MAX_POINTS = 5400, MAX_FOND = 2400, MAX_COMPTE = 3600;
let depenses = [], reposJusque = 0;
try { depenses = JSON.parse(sessionStorage.getItem('depenses')) || []; } catch (e) { /* repart de zéro */ }

function cout(chemin) {
  if (/^messages\/send/.test(chemin)) return 100;
  if (/^messages\/batchModify/.test(chemin)) return 50;
  if (/^messages\/[^/]+\/modify/.test(chemin) || /^messages\?/.test(chemin)) return 5;
  if (/^messages\/[^/?]+\/attachments/.test(chemin)) return 20;
  if (/^messages\/[^/?]+/.test(chemin)) return /format=(metadata|minimal)/.test(chemin) ? 20 : 60;
  return /^labels\/./.test(chemin) ? 1 : 10;
}

async function reserver(points, fond) {
  const debut = Date.now();
  for (let prevenu = false; ;) {
    const t = Date.now();
    depenses = depenses.filter(([d]) => d > t - FENETRE);
    const total = depenses.reduce((n, [, c]) => n + c, 0), max = fond === 'compte' ? MAX_COMPTE : fond ? MAX_FOND : MAX_POINTS;
    if (t >= reposJusque && (total + points <= max || !depenses.length)) {
      const tranche = t - t % 1000, derniere = depenses.at(-1); // une entrée par seconde suffit
      if (derniere && derniere[0] === tranche + 999) derniere[1] += points; else depenses.push([tranche + 999, points]);
      sessionStorage.setItem('depenses', JSON.stringify(depenses));
      return;
    }
    if (!fond && !prevenu && Date.now() - debut > PAUSE / 2 && !document.querySelector('#message button')) { prevenu = true; dire('Gmail demande une petite pause, la suite arrive toute seule.'); }
    await pause(Math.min(1000, FENETRE / 60) + Math.random() * 100);
  }
}

let actives = 0;
const attente = [];
const pause = ms => new Promise(ok => setTimeout(ok, ms));

async function gmail(chemin, corps, methode, fond) {
  await reserver(cout(chemin), fond);
  if (actives >= 10) await new Promise(ok => attente.push(ok));
  actives++;
  try {
    for (let essai = 0; ; essai++) {
      const j = jeton();
      if (!j) throw new Expiree('Session expirée.');
      let rep;
      try {
        rep = await fetch(corps instanceof Blob ? API_ENVOI + chemin + '?uploadType=multipart' : API + chemin, { method: methode || (corps ? 'POST' : 'GET'),
          headers: { Authorization: 'Bearer ' + j, ...(corps ? { 'Content-Type': corps.type || 'application/json' } : {}) },
          body: corps instanceof Blob ? corps : corps ? JSON.stringify(corps) : undefined });
      } catch (e) {
        throw new Error('Pas de connexion à Gmail. Vérifiez Internet et réessayez.');
      }
      if (rep.ok) return rep.status === 204 ? {} : JSON.parse(await rep.text() || '{}');
      if (rep.status === 401) { oublierJeton(); throw new Expiree('Session expirée.'); }
      const texte = await rep.text();
      // Un envoi n'est jamais retenté après une erreur du serveur : il a pu partir.
      const limite = rep.status === 429 || (rep.status >= 500 && chemin !== 'messages/send') || (rep.status === 403 && /rateLimit|quotaExceeded/i.test(texte));
      if (limite && essai < 5) {
        // Tout le monde attend : insister ferait durer le blocage.
        reposJusque = Math.max(reposJusque, Date.now() + (rep.status >= 500 ? PAUSE / 8 : PAUSE) * (essai + 1));
        await reserver(cout(chemin), fond);
        continue;
      }
      if (/accessNotConfigured|SERVICE_DISABLED/.test(texte)) throw new Error('L’API Gmail n’est pas activée dans votre projet Google Cloud.');
      const err = new Error(limite ? 'Gmail limite les demandes, réessayez dans une minute.' : 'Gmail a répondu ' + rep.status + '.');
      err.code = rep.status;
      throw err;
    }
  } finally {
    actives--;
    if (attente.length) attente.shift()();
  }
}

const param = o => Object.entries(o).flatMap(([k, v]) => [].concat(v)
  .filter(x => x !== '' && x !== undefined).map(x => k + '=' + encodeURIComponent(x))).join('&');

async function identifiants(q, labelIds) {
  const ids = [];
  let pageToken = '';
  do {
    const r = await gmail('messages?' + param({ q, labelIds, pageToken, maxResults: 500 }));
    (r.messages || []).forEach(m => ids.push(m.id));
    pageToken = r.nextPageToken || '';
  } while (pageToken);
  return ids;
}

async function modifier(ids, addLabelIds, removeLabelIds) {
  // Pour un seul mail, cette commande coûte dix fois moins.
  if (ids.length === 1) await gmail('messages/' + ids[0] + '/modify', { addLabelIds, removeLabelIds });
  else for (let i = 0; i < ids.length; i += 1000)
    await gmail('messages/batchModify', { ids: ids.slice(i, i + 1000), addLabelIds, removeLabelIds });
  ids.forEach(id => { // les en-têtes déjà lus restent justes
    const m = entetesLus.get(id)?.m;
    if (m) m.labelIds = [...new Set([...(m.labelIds || []).filter(l => !removeLabelIds.includes(l)), ...addLabelIds])];
  });
}

/**
 * En-têtes des mails pour les listes, gardés sur l'appareil d'une visite à l'autre.
 * Ils ne changent jamais ; les libellés, eux, sont tenus à jour par l'historique de Gmail (verifier).
 */
const entetesLus = new Map(), MAX_ENTETES = 3000;
let histoire = '', sauvegarde;
try {
  const g = JSON.parse(localStorage.getItem('entetes'));
  if (g?.histoire) { histoire = g.histoire; g.mails.forEach(m => entetesLus.set(m.id, { m })); }
} catch (e) { /* relus dans Gmail */ }

async function lireEntetes(id) {
  const lu = entetesLus.get(id);
  if (lu) {
    entetesLus.delete(id); // remis en fin : les moins consultés partent les premiers
    entetesLus.set(id, lu);
    return lu.m;
  }
  const m = await gmail('messages/' + id + '?' + param({ format: 'metadata', metadataHeaders: ['From', 'To', 'Subject'], fields: 'id,threadId,labelIds,internalDate,payload(headers)' }));
  entetesLus.set(id, { m });
  garderEntetes();
  return m;
}

function garderEntetes() {
  clearTimeout(sauvegarde);
  sauvegarde = setTimeout(ecrireEntetes, 1000);
}
function ecrireEntetes() {
  clearTimeout(sauvegarde);
  if (!histoire || !jeton()) return;
  while (entetesLus.size > MAX_ENTETES) entetesLus.delete(entetesLus.keys().next().value);
  try { localStorage.setItem('entetes', JSON.stringify({ histoire, mails: [...entetesLus.values()].map(x => x.m) })); } catch (e) {
    localStorage.removeItem('entetes'); // plus de place : relus la prochaine fois
  }
}
addEventListener('pagehide', ecrireEntetes);

const libelles = async () => (await gmail('labels')).labels || [];

// ---------- Contenu ----------
function octets(base64url) {
  const b = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
const entete = (m, nom) => ((m.payload || m).headers || []).find(h => h.name.toLowerCase() === nom)?.value || '';

function personne(texte) {
  const m = /^\s*(?:"((?:\\.|[^"\\])*)"|([^<]*?))\s*<([^<>]+)>/.exec(texte);
  return m ? { nom: (m[1] || m[2] || '').replace(/\\(.)/g, '$1').trim(), adresse: m[3].toLowerCase() }
    : { nom: '', adresse: texte.trim().toLowerCase() };
}

function decoderTexte(donnees, jeu) {
  const o = octets(donnees);
  if (!/^(iso-2022|utf-16)/i.test(jeu)) {
    try { return new TextDecoder('utf-8', { fatal: true }).decode(o); } catch (e) { /* autre codage */ }
  }
  try { return new TextDecoder(jeu || 'latin1').decode(o); } catch (e) { return new TextDecoder('latin1').decode(o); }
}

/** Toutes les parties d'un mail, à plat ; un mail joint reste un seul fichier. */
function parties(p) {
  return p.parts && p.mimeType !== 'message/rfc822' ? p.parts.flatMap(parties) : [p];
}
const jointe = p => !!p.filename || /^\s*attachment/i.test(entete(p, 'content-disposition'));

async function donnees(id, p) {
  return p.body?.data || (p.body?.attachmentId
    ? (await gmail('messages/' + id + '/attachments/' + p.body.attachmentId)).data || '' : '');
}

// ---------- Réponses ----------
const listeAdresses = texte => texte.replace(/"(?:\\.|[^"\\])*"/g, '').split(/[,;]/)
  .map(x => (/<([^<>]+)>/.exec(x) || [0, x])[1].trim().toLowerCase()).filter(Boolean);
const adresseValide = a => /^[^\s@<>"(),:;]+@[^\s@<>"(),:;]+\.[^\s@<>"(),:;]+$/.test(a);

function estMoi(adresse) {
  const n = a => a.toLowerCase().replace(/^([^@+]*)(?:\+[^@]*)?@(?:gmail|googlemail)\.com$/, (t, l) => l.replace(/\./g, '') + '@gmail.com');
  return n(adresse) === n(localStorage.getItem('adresse') || '');
}

/** À qui répondre. Pour un mail qu'on a envoyé, on réécrit aux mêmes personnes. */
function destinataires(m, tous) {
  const lire = h => listeAdresses(entete(m, h)), de = personne(entete(m, 'from')).adresse;
  const a = estMoi(de) ? lire('to') : lire('reply-to').length ? lire('reply-to') : [de];
  const cc = !tous ? [] : [...(estMoi(de) ? [] : lire('to')), ...lire('cc')].filter(x => !estMoi(x) && !a.includes(x));
  return { a: [...new Set(a)], cc: [...new Set(cc)] };
}

// Texte non ASCII dans un en-tête, par morceaux courts (RFC 2047).
const enteteCode = texte => /^[\x20-\x7e]*$/.test(texte) ? texte
  : Array.from(texte).reduce((r, c) => { r.at(-1).length < 14 ? r[r.length - 1] += c : r.push(c); return r; }, [''])
    .map(x => '=?utf-8?B?' + base64(x) + '?=').join('\r\n ');

let monNom;
async function nomExpediteur() {
  if (monNom === undefined) {
    try {
      monNom = ((await gmail('settings/sendAs')).sendAs || []).find(x => x.isPrimary)?.displayName || '';
    } catch (e) { if (e instanceof Expiree) throw e; monNom = ''; }
  }
  return monNom;
}

const lireBase64 = fichier => new Promise((ok, non) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1));
  r.onerror = () => non(new Error('Impossible de lire ' + fichier.name + ', ajoutez-le de nouveau.'));
  r.readAsDataURL(fichier);
});
const lignes76 = t => t.replace(/.{76}/g, '$&\r\n');

/** Envoie un mail ; m est le mail auquel on répond, s'il y en a un. */
/** Le mail complet, prêt pour Gmail. « m » : mail auquel on répond ; « suite » : fil d'un brouillon repris. */
async function construireMail({ m, suite, a, cc, cci = [], objet, texte, html, fichiers }) {
  const propre = t => t.replace(/[\r\n]+\s*/g, ' ').trim();
  const ref = m ? propre(entete(m, 'message-id')) : '';
  const moi = localStorage.getItem('adresse'), nom = propre(await nomExpediteur());
  const limite = 'limite-' + crypto.randomUUID();
  const entetes = [
    'From: ' + (nom ? (/^[\w ]+$/.test(nom) || /[^\x20-\x7e]/.test(nom) ? enteteCode(nom) : '"' + nom.replace(/(["\\])/g, '\\$1') + '"') + ' <' + moi + '>' : moi),
    ...(a.length ? ['To: ' + a.join(',\r\n ')] : []), ...(cc.length ? ['Cc: ' + cc.join(',\r\n ')] : []), ...(cci.length ? ['Bcc: ' + cci.join(',\r\n ')] : []),
    'Subject: ' + enteteCode(propre(objet)),
    ...(ref ? ['In-Reply-To: ' + ref, 'References: ' + (entete(m, 'references').split(/\s+/).filter(Boolean).slice(-10).join('\r\n ') + '\r\n ' + ref).trim()] : []),
    ...(suite?.reponse ? ['In-Reply-To: ' + propre(suite.reponse), 'References: ' + propre(suite.references || suite.reponse).split(' ').slice(-11).join('\r\n ')] : []),
    'MIME-Version: 1.0'];
  const partie = (type, t) => ['Content-Type: ' + type + '; charset="utf-8"', 'Content-Transfer-Encoding: base64', '',
    lignes76(base64(t.replace(/\r?\n/g, '\r\n')))].join('\r\n');
  // Avec une version mise en forme : le lecteur de mail choisit, le texte seul servant de secours.
  const choix = 'choix-' + crypto.randomUUID();
  const corps = !html ? partie('text/plain', texte) : ['Content-Type: multipart/alternative; boundary="' + choix + '"', '',
    '--' + choix, partie('text/plain', texte), '--' + choix, partie('text/html', html), '--' + choix + '--', ''].join('\r\n');
  const mail = [entetes.join('\r\n') + '\r\n'];
  if (!fichiers.length) mail.push(corps);
  else {
    mail.push('Content-Type: multipart/mixed; boundary="' + limite + '"\r\n\r\n--' + limite + '\r\n' + corps);
    for (const f of fichiers) {
      const type = /^[\w.+-]+\/[\w.+-]+$/.test(f.type) && !/^(message|multipart)\//.test(f.type) ? f.type : 'application/octet-stream';
      const code = encodeURIComponent(propre(f.name)).replace(/['()*]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase());
      mail.push('\r\n--' + limite + '\r\nContent-Type: ' + type + '\r\nContent-Transfer-Encoding: base64\r\n' +
        "Content-Disposition: attachment;\r\n filename*=UTF-8''" + code + '\r\n\r\n', lignes76(await lireBase64(f)));
    }
    mail.push('\r\n--' + limite + '--\r\n');
  }
  const fil = m || suite?.fil ? { threadId: m ? m.threadId : suite.fil } : {};
  return { fil, entier: new Blob(mail), objet: propre(objet) };
}

const base64Url = async blob => (await lireBase64(blob)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function envoyerMail(mail) {
  const { fil, entier, objet } = await construireMail(mail), avant = new Set(await derniersEnvois());
  try {
    if (entier.size <= PETIT_ENVOI) {
      return await gmail('messages/send', { ...fil, raw: await base64Url(entier) });
    }
    // Gros fichiers : adresse prévue pour eux, mais dont le navigateur n'a pas le droit de lire
    // la réponse. L'appel semble donc échouer même quand le mail est parti.
    const envoi = 'envoi-' + crypto.randomUUID();
    return await gmail('messages/send', new Blob(['--' + envoi + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
      JSON.stringify(fil), '\r\n--' + envoi + '\r\nContent-Type: message/rfc822\r\n\r\n',
      entier, '\r\n--' + envoi + '--'], { type: 'multipart/related; boundary=' + envoi }));
  } catch (e) {
    if (e instanceof Expiree || (e.code && e.code < 500)) throw e; // refus net : rien n'est parti
    if (await estParti(avant, objet)) return {};
    throw new Error('Envoi non confirmé par Gmail. Regardez dans Envoyés avant de recommencer.');
  }
}

/** Crée le brouillon, ou remplace celui d'identifiant « id ». */
async function enregistrerBrouillon(id, mail) {
  const { fil, entier } = await construireMail(mail);
  if (entier.size > PETIT_ENVOI) throw new Error('Trop de fichiers pour un brouillon : environ 3 Mo au plus ici.');
  return gmail('drafts' + (id ? '/' + id : ''), { message: { ...fil, raw: await base64Url(entier) } }, id ? 'PUT' : 'POST');
}

/** Identifiant du brouillon qui contient ce mail : Gmail en utilise deux différents. */
async function idBrouillon(mail) {
  let pageToken = '';
  do {
    const r = await gmail('drafts?' + param({ maxResults: 500, pageToken }));
    const b = (r.drafts || []).find(x => x.message.id === mail);
    if (b) return b.id;
    pageToken = r.nextPageToken || '';
  } while (pageToken);
  throw new Error('Ce brouillon n’existe plus.');
}

const PETIT_ENVOI = 5e6, VERIFS_ENVOI = [300, 1500, 3000, 5000];
const derniersEnvois = async () => ((await gmail('messages?' + param({ labelIds: 'SENT', maxResults: 10 }))).messages || []).map(x => x.id);

/** Sans réponse claire de Gmail, cherche dans Envoyés un nouveau mail portant cet objet. */
async function estParti(avant, objet) {
  const simple = t => t.replace(/\s+/g, ' ').trim();
  for (const ms of VERIFS_ENVOI) {
    await pause(ms);
    try {
      for (const id of await derniersEnvois()) {
        if (!avant.has(id) && simple(entete(await lireEntetes(id), 'subject')) === simple(objet)) return true;
      }
    } catch (e) { if (e instanceof Expiree) return false; } // coupure : on réessaie
  }
  return false;
}

// ---------- Réglages partagés avec le ménage ----------
async function lireReglages() {
  const label = (await libelles()).find(l => l.name === REGLAGES);
  const ids = label ? await identifiants('', label.id) : [];
  if (!ids.length) return { reglages: { newsletters: {} }, ids, label: label?.id };
  // Le plus récent, si deux appareils ont enregistré en même temps.
  const mails = await Promise.all(ids.slice(0, 5).map(id => gmail('messages/' + id + '?format=full')));
  mails.sort((a, b) => Number(b.internalDate) - Number(a.internalDate));
  const p = parties(mails[0].payload).find(x => x.mimeType === 'text/plain');
  return { reglages: { newsletters: {}, ...JSON.parse(decoderTexte(await donnees(mails[0].id, p), 'utf-8')) }, ids, label: label.id };
}

const base64 = texte => btoa(Array.from(new TextEncoder().encode(texte), o => String.fromCharCode(o)).join(''));

/** Applique des choix { adresse: 'gardee' | 'a_quitter' | '' } sans écraser le reste. */
function enregistrerChoix(choix) {
  const jour = new Date().toLocaleDateString('sv-SE');
  return modifierReglages(reglages => {
    for (const [a, c] of Object.entries(choix)) {
      if (c) reglages.newsletters[a] = { choix: c, date: jour };
      else delete reglages.newsletters[a];
    }
  });
}

/** Relit les réglages, les modifie, puis remplace le mail qui les contient. */
let tourReglages = Promise.resolve(); // une modification à la fois, sinon la seconde effacerait la première
function modifierReglages(changer) {
  const suite = tourReglages.then(() => remplacerReglages(changer));
  tourReglages = suite.catch(() => {});
  return suite;
}
async function remplacerReglages(changer) {
  let { reglages, ids, label } = await lireReglages();
  changer(reglages);
  label = label || (await gmail('labels', { name: REGLAGES })).id;
  const moi = localStorage.getItem('adresse');
  const mail = ['From: ' + moi, 'To: ' + moi,
    'Subject: =?utf-8?B?' + base64('Réglages de Mes mails (ne pas supprimer)') + '?=',
    'Date: ' + new Date().toUTCString().replace('GMT', '+0000'), 'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="utf-8"', 'Content-Transfer-Encoding: base64', '',
    base64(JSON.stringify(reglages)).replace(/.{76}/g, '$&\r\n')].join('\r\n');
  await gmail('messages', { labelIds: [label],
    raw: btoa(mail).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') });
  if (ids.length) await modifier(ids, ['TRASH'], []);
  return reglages;
}
