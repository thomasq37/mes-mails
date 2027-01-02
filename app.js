'use strict';
const $ = id => document.getElementById(id);
const zone = $('contenu');
const VUES = { mails: vueMails, fichiers: vueFichiers, newsletters: vueNewsletters, menage: vueMenage };
let vue = 'mails', domaines = null, dossier = null, aOuvrir = '', minuteur;
let anciens = null, dansAnciens = false; // expéditeurs rangés dans Anciens, lus à la première ouverture
const tousDossiers = () => domaines ? [...domaines.fixes, ...domaines.liste, ...(anciens || [])] : [];
let listeOuverte = null; // domaine ou recherche à retrouver en revenant sur Mails
let filtre = { recherche: '', type: '', logos: false, dossier: '' };

function el(balise, props, ...enfants) {
  const e = document.createElement(balise);
  for (const [k, v] of Object.entries(props || {})) k.includes('-') || k === 'role' ? e.setAttribute(k, v) : e[k] = v;
  e.append(...enfants.filter(x => x !== null && x !== undefined && x !== ''));
  return e;
}
/** « nom » : expéditeur concerné, coupé par … s'il manque de place, avec le texte en dessous. */
function dire(texte, action, duree = 6000, nom = '') {
  if (!texte) $('message').replaceChildren();
  else $('message').replaceChildren(el('span', { className: 'annonce' }, nom ? el('strong', { textContent: nom }) : '', nom ? ' ' : '', nom ? el('span', { className: 'suite', textContent: texte }) : texte), action ? el('button', { onclick: () => { $('message').textContent = ''; action.faire(); } }, action.nom, action.qui ? ' ' : '', action.qui ? el('span', { className: 'qui', textContent: action.qui }) : '') : '');
  clearTimeout(minuteur);
  minuteur = setTimeout(() => $('message').textContent = '', duree);
}
const nb = (n, mot) => n.toLocaleString('fr-FR') + ' ' + mot + (n > 1 ? 's' : '');
const date = (ms, heure) => ms ? new Date(Number(ms)).toLocaleString('fr-FR',
  heure ? { dateStyle: 'long', timeStyle: 'short' } : { dateStyle: 'short' }) : '';
const poids = o => o < 1e6 ? Math.max(1, Math.round(o / 1000)) + ' Ko'
  : (o / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo';
function erreur(e) {
  if (e instanceof Expiree) montrerConnexion('Votre session a expiré, reconnectez-vous.');
  else dire(e.message);
}
const essayer = f => async (...a) => { try { await f(...a); } catch (e) { erreur(e); } };
const attendre = texte => el('p', { className: 'petit', textContent: texte || 'Chargement…' });

// ---------- Connexion ----------
function montrerConnexion(raison) {
  $('app').hidden = true;
  $('connexion').hidden = false;
  $('raison').textContent = CLIENT_ID ? raison || '' : 'Il manque l’identifiant Google dans config.js : suivez le README.';
  $('entrer').disabled = !CLIENT_ID;
}
$('entrer').onclick = () => connecter(false);
$('quitter').onclick = () => {
  sessionStorage.clear();
  localStorage.removeItem('adresse');
  localStorage.removeItem('contacts');
  localStorage.removeItem('favoris');
  localStorage.removeItem('entetes');
  entetesLus.clear();
  histoire = '';
  localStorage.removeItem('fichiers');
  fichiersParMail = {};
  localStorage.removeItem('comptes');
  comptes = {};
  favoris = new Set();
  localStorage.removeItem('surnoms');
  surnoms = {};
  localStorage.removeItem('jetes');
  localStorage.removeItem('jetes-attente');
  jetes = {};
  jetesAEcrire = {};
  location.reload();
};
$('actualiser').onclick = () => { domaines = null; onglet(vue, vue === 'mails' ? null : origine); };

// ---------- Tirer vers le bas pour actualiser (téléphone) ----------
(() => {
  const SEUIL = 64, rond = el('div', { id: 'tirer', role: 'status' }, el('span', { className: 'fleche' }), el('span', { className: 'dit' }));
  document.body.append(rond);
  let depart = null, tire = false, y = 0, occupe = false, repos = SEUIL;
  const trouverBarre = () => [...zone.querySelectorAll('.dossiers .champ, .filtres input[type=search]')].map(x => x.getBoundingClientRect())
    .find(r => r.width && r.top >= 0 && r.bottom <= innerHeight);
  /** Où le rond s'arrête : au milieu de la barre de recherche, sinon juste sous le bandeau. */
  const mesurer = () => {
    const barre = trouverBarre();
    repos = (barre ? barre.top + barre.height / 2 - rond.offsetHeight / 2 : document.querySelector('header').getBoundingClientRect().bottom + 8) - rond.offsetTop;
  };
  const placer = (n, anime) => {
    y = n;
    rond.classList.toggle('anime', !!anime);
    rond.classList.toggle('pret', n >= SEUIL);
    rond.style.transform = 'translate(-50%, ' + (n <= SEUIL ? n * repos / SEUIL : repos + (n - SEUIL) * .25) + 'px)';
    rond.style.opacity = Math.min(1, n / 40);
    rond.firstChild.style.rotate = n * 4 + 'deg';
  };
  /** La coche s'étire jusqu'à recouvrir la barre de recherche, puis s'efface. Faux si la barre n'est pas à l'écran. */
  const recouvrir = async attendreUnPeu => {
    const barre = trouverBarre();
    if (!barre || matchMedia('(prefers-reduced-motion:reduce)').matches) return false;
    await attendreUnPeu(220); // le temps de voir la coche dans le rond
    rond.classList.add('etale');
    Object.assign(rond.style, { left: barre.left + barre.width / 2 + 'px', width: barre.width + 'px', height: barre.height + 'px',
      transform: 'translate(-50%, ' + (barre.top - rond.offsetTop) + 'px)' });
    const partir = () => { rond.style.opacity = 0; }; // la barre ne doit pas rester en l'air si la page défile
    addEventListener('scroll', partir, { passive: true });
    await attendreUnPeu(1000);
    removeEventListener('scroll', partir);
    partir();
    await attendreUnPeu(280);
    rond.classList.remove('etale', 'fait');
    Object.assign(rond.style, { left: '', width: '', height: '' });
    rond.lastChild.textContent = '';
    placer(0);
    return true;
  };
  const actualiser = async () => {
    occupe = true;
    placer(SEUIL, true);
    rond.classList.add('tourne-rond');
    rond.lastChild.textContent = 'Actualisation…';
    const attendreUnPeu = ms => new Promise(r => setTimeout(r, ms)), pause = attendreUnPeu(500);
    let reussi = false;
    try {
      if (vue === 'mails' && domaines && histoire) {
        echecVerification = null;
        await verifier();
        if (echecVerification) erreur(echecVerification); else reussi = !!jeton();
      } else {
        domaines = null;
        reussi = await onglet(vue, vue === 'mails' ? null : origine) === true;
      }
    } catch (e) { erreur(e); }
    await pause;
    rond.classList.remove('tourne-rond');
    rond.lastChild.textContent = '';
    if (reussi) { // une coche, puis le rond remonte
      rond.firstChild.style.rotate = '';
      rond.classList.add('fait');
      rond.lastChild.textContent = 'À jour';
      if (await recouvrir(attendreUnPeu)) { occupe = false; return; }
      await attendreUnPeu(750);
    }
    placer(0, true);
    await attendreUnPeu(220);
    rond.classList.remove('fait');
    rond.lastChild.textContent = '';
    occupe = false;
  };
  zone.addEventListener('touchstart', e => {
    // Jamais pendant l'écriture d'un mail, une question ou un menu ouvert.
    depart = !occupe && e.touches.length === 1 && scrollY <= 0 && innerWidth <= 760 && !document.querySelector('.ecrire, dialog[open], .glisse.ouverte')
      ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null;
    tire = false;
  }, { passive: true });
  zone.addEventListener('touchmove', e => {
    if (!depart) return;
    const dx = e.touches[0].clientX - depart.x, dy = e.touches[0].clientY - depart.y;
    if (!tire) {
      if (Math.hypot(dx, dy) < 6) return;
      if (e.touches.length > 1 || dy < Math.abs(dx) * 1.3 || document.querySelector('dialog[open]')) { depart = null; return; } // défilement, glissement ou appui long
      tire = true;
      mesurer();
    }
    if (e.cancelable) e.preventDefault();
    placer(Math.max(0, Math.min(96, dy * .5)));
  }, { passive: false });
  const finir = annule => {
    if (depart && tire) { if (!annule && y >= SEUIL) actualiser(); else placer(0, true); }
    depart = null;
  };
  zone.addEventListener('touchend', () => finir(false));
  zone.addEventListener('touchcancel', () => finir(true));
})();

/** Mail touché dans une notification : gardé le temps d'une éventuelle connexion. */
function ouvrirDepuisNotification(id) {
  sessionStorage.setItem('mail', id);
  if (jeton() && !$('app').hidden) onglet('mails');
}

async function demarrer() {
  try {
    const profil = await gmail('profile');
    if (localStorage.getItem('adresse') !== profil.emailAddress) { // autre compte : rien de l'ancien ne vaut
      histoire = '';
      entetesLus.clear();
    }
    localStorage.setItem('adresse', profil.emailAddress);
    histoire = histoire || profil.historyId;
    $('connexion').hidden = true;
    $('app').hidden = false;
    onglet(sessionStorage.getItem('mail') ? 'mails' : sessionStorage.getItem('vue') || 'mails');
    dessinerRangements();
    majBulle();
    reglagesLus = chargerFavoris();
  } catch (e) { montrerConnexion(e.message); }
}

let origine = null; // page d'où l'on vient, gardée telle quelle : { nom, revenir }

/** Ouvre une rubrique en glissant, avec de quoi revenir exactement où l'on était. */
function allerVers(v, nom) {
  const avant = { vue, origine, noeuds: [...zone.childNodes], page: scrollY };
  const hauts = [...zone.querySelectorAll('.dossiers, .lecture')].map(x => [x, x.scrollTop]);
  const revenir = () => passer('arriere', () => {
    origine = avant.origine;
    if (avant.vue === 'mails' && !domaines) return void onglet('mails'); // relu entre-temps
    choisirOnglet(avant.vue);
    avant.noeuds.forEach(x => x.querySelectorAll?.('.arrive').forEach(y => y.classList.remove('arrive')));
    zone.replaceChildren(...avant.noeuds);
    hauts.forEach(([x, h]) => x.scrollTop = h);
    zone.querySelectorAll('[data-compte]').forEach(b => peindreCompte(b, b.dataset.compte));
    const partis = [...zone.querySelectorAll('.fichier[data-mail]')].filter(x => supprimes.has(x.dataset.mail));
    partis.forEach(x => x.remove());
    if (partis.length && !zone.querySelector('.fichier')) onglet(vue, origine);
    scrollTo(0, avant.page);
  }).then(redessiner);
  return passer('avant', () => {
    onglet(v, { nom, revenir });
    scrollTo(0, 0);
  });
}

/** Bouton de retour vers la page d'où l'on vient, s'il y en a une. */
const boutonOrigine = () => origine ? el('div', { className: 'barre' },
  el('button', { className: 'retour revenir contour', 'aria-label': origine.nom + ' : retour', onclick: origine.revenir }, el('span', { textContent: origine.nom }))) : '';

function choisirOnglet(v) {
  vue = VUES[v] ? v : 'mails';
  sessionStorage.setItem('vue', vue);
  document.querySelectorAll('[role=tab]').forEach(b => {
    b.setAttribute('aria-selected', b.dataset.vue === vue);
    if (b.dataset.vue === vue && $('titre')) $('titre').textContent = vue === 'mails' ? '' : (b.querySelector('.nom') || b).textContent;
  });
}

async function onglet(v, depuis = null) {
  choisirOnglet(v);
  origine = depuis;
  if (innerWidth > 760) compterTout(); // sur téléphone, à l'ouverture du menu
  const moi = vue, haut = el('div', { className: moi === 'mails' ? 'colonnes' : 'etroit' }, moi === 'mails' ? '' : boutonOrigine(), moi === 'fichiers' ? fantomes(6) : attendre());
  zone.replaceChildren(haut);
  try {
    await VUES[moi](haut);
    return true;
  } catch (e) {
    erreur(e);
    if (haut.isConnected) haut.replaceChildren(moi === 'mails' ? '' : boutonOrigine(), el('div', { className: 'etroit' }, el('p', { textContent: e.message }),
      el('button', { textContent: 'Réessayer', onclick: () => onglet(moi, depuis) })));
  }
}
// Sur téléphone, les rubriques sont dans un menu : il se referme une fois le choix fait.
let menuFerme = 0;
$('tiroir')?.addEventListener('beforetoggle', e => { if (e.newState === 'closed') menuFerme = Date.now(); else compterTout(); });
$('tiroir')?.addEventListener('click', e => {
  if (!e.target.closest('button') || !$('tiroir').matches(':popover-open')) return;
  $('tiroir').hidePopover();
  menuFerme = 0;
});
// Toucher à côté ferme le menu, sans ouvrir ce qui se trouve dessous.
document.addEventListener('click', e => {
  if (Date.now() - menuFerme > 400 || e.target.closest('#menu, #tiroir')) return;
  menuFerme = 0;
  e.preventDefault();
  e.stopImmediatePropagation();
}, true);
document.querySelectorAll('[role=tab]').forEach(b => b.onclick = () => {
  if (b.dataset.vue === 'mails' && vue === 'mails') { listeOuverte = dossier = null; dansAnciens = false; } // second appui : retour aux domaines
  onglet(b.dataset.vue);
});

// ---------- Mails ----------
const FIXES = { INBOX: 'Non classés', SENT: 'Envoyés', DRAFT: 'Brouillons' };
const SANS_NON_LUS = ['SENT', 'DRAFT'];

/** Expéditeurs d'Anciens : un libellé chacun, posé chaque nuit par le ménage. */
async function lireAnciens(progres, changes) {
  const connus = new Map((anciens || []).map(d => [d.id, d])), r = [];
  const voulus = (await libelles()).filter(l => l.name.startsWith('Anciens/') && l.name !== 'Anciens/Pièces jointes');
  for (let i = 0; i < voulus.length; i += 25) { // par lots : Gmail limite les demandes simultanées
    progres(i, voulus.length);
    r.push(...await Promise.all(voulus.slice(i, i + 25).map(async l => {
      if (changes && !changes.has(l.id)) return connus.get(l.id);
      let d = {};
      try { d = await gmail('labels/' + l.id); } catch (e) { if (e.code !== 404) throw e; }
      const nom = l.name.slice(8);
      return { id: l.id, nom, titre: nom, domaine: true, ancien: true, nonLus: d.messagesUnread || 0, total: d.messagesTotal || 0 };
    })));
  }
  anciens = r.filter(d => d?.total).sort((a, b) => a.nom.localeCompare(b.nom));
}

const estAnciens = d => !d.domaine && d.nom === 'Anciens';

/** Anciens s'ouvre sur ses expéditeurs, ou sur tous les mails tant que le ménage ne les a pas rangés. */
async function ouvrirAnciens(colonnes) {
  const cote = colonnes.firstChild;
  dansAnciens = true;
  listeOuverte = dossier = null;
  viderLecture(colonnes);
  if (!anciens) {
    cote.replaceChildren(attendre());
    try { await lireAnciens((n, t) => cote.firstChild.textContent = 'Lecture des anciens : ' + n + ' / ' + t); } catch (e) {
      dansAnciens = false;
      if (colonnes.isConnected) dessinerDossiers(colonnes);
      throw e;
    }
    if (!dansAnciens || !colonnes.isConnected) return;
  } else if (cote.querySelector('input')) cote.querySelector('input').value = '';
  if (!anciens.length) {
    dansAnciens = false;
    dessinerDossiers(colonnes);
    return ouvrirListe(colonnes, domaines.fixes.find(estAnciens));
  }
  dessinerDossiers(colonnes);
  cote.scrollTop = 0;
  scrollTo(0, 0);
}

function quitterAnciens(colonnes) {
  dansAnciens = false;
  listeOuverte = dossier = null;
  viderLecture(colonnes);
  colonnes.firstChild.querySelector('input').value = '';
  dessinerDossiers(colonnes);
  colonnes.firstChild.scrollTop = 0;
  scrollTo(0, 0);
}

function viderLecture(colonnes) {
  const lecture = colonnes.lastChild;
  lecture.tour = (lecture.tour || 0) + 1;
  delete lecture.dataset.mode;
  colonnes.classList.remove('ouvert');
  lecture.replaceChildren(el('p', { className: 'petit', textContent: 'Choisissez un expéditeur à gauche.' }));
}

async function lireDomaines(progres, changes) {
  const connus = new Map(changes && domaines ? [...domaines.fixes, ...domaines.liste].map(d => [d.id, d]) : []);
  const tous = await libelles();
  const voulus = tous.filter(l => l.name.startsWith('Domaines/') || l.name === 'Anciens' || FIXES[l.id]);
  let faits = 0;
  const details = await Promise.all(voulus.map(async l => {
    if (changes && !changes.has(l.id) && (connus.has(l.id) || vides.has(l.id))) return connus.get(l.id) || null;
    let d = {};
    try { d = await gmail('labels/' + l.id); } catch (e) { if (e.code !== 404) throw e; }
    progres(++faits, voulus.length);
    return { id: l.id, nom: l.name.replace('Domaines/', ''), titre: FIXES[l.id] || l.name.replace('Domaines/', ''),
      domaine: l.name.startsWith('Domaines/'), nonLus: SANS_NON_LUS.includes(l.id) ? 0 : d.messagesUnread || 0, total: d.messagesTotal || 0 };
  }));
  vides = new Set(details.map((d, i) => !d || !d.total ? voulus[i].id : '').filter(Boolean));
  const lus = details.filter(Boolean);
  domaines = { fixes: lus.filter(d => !d.domaine).sort((a, b) => !!FIXES[b.id] - !!FIXES[a.id] || Object.keys(FIXES).indexOf(a.id) - Object.keys(FIXES).indexOf(b.id)),
    liste: lus.filter(d => d.domaine && d.total) };
  if (anciens && (changes || dansAnciens)) await lireAnciens(() => {}, changes); else anciens = null;
}

// ---------- Mise à jour automatique ----------
let vides = new Set(), verification = null, encore = false, derniereVerification = 0;

/** Demande à Gmail ce qui a changé depuis la dernière fois, et ne relit que cela. */
let echecVerification = null;
function verifier() {
  if (verification) { encore = true; return verification; }
  derniereVerification = Date.now();
  verification = (async () => {
    do {
      encore = false;
      if (!histoire || !domaines || !jeton()) return;
      const changes = new Set();
      let page = '', suite = histoire;
      try {
        do {
          const r = await gmail('history?' + param({ startHistoryId: histoire, maxResults: 500, pageToken: page }));
          for (const h of r.history || []) {
            for (const x of [...(h.messagesAdded || []), ...(h.messagesDeleted || []), ...(h.labelsAdded || []), ...(h.labelsRemoved || [])]) {
              [...(x.message.labelIds || []), ...(x.labelIds || [])].forEach(l => changes.add(l));
            }
            // Reporte les changements dans l'ordre, sans rien relire.
            const changer = (liste, f) => (liste || []).forEach(x => { const m = entetesLus.get(x.message.id)?.m; if (m) m.labelIds = f(m.labelIds || [], x.labelIds || []); });
            changer(h.labelsAdded, (a, b) => [...new Set([...a, ...b])]);
            changer(h.labelsRemoved, (a, b) => a.filter(l => !b.includes(l)));
            (h.messagesDeleted || []).forEach(x => entetesLus.delete(x.message.id));
          }
          suite = r.historyId || suite;
          page = r.nextPageToken || '';
        } while (page);
      } catch (e) {
        if (e.code !== 404) throw e;
        suite = (await gmail('profile')).historyId; // trop ancien : tout relire
        entetesLus.clear();
        await lireDomaines(() => {});
        changes.add('INBOX');
      }
      if (changes.size) {
        await lireDomaines(() => {}, changes);
        redessiner();
        if (changes.has(libelleReglages)) chargerFavoris(); // changés sur un autre appareil
      }
      histoire = suite;
      garderEntetes();
    } while (encore);
  })().catch(e => { echecVerification = e; if (e instanceof Expiree) erreur(e); }) // sinon, on réessaiera à la prochaine occasion
    .finally(() => { verification = null; });
  return verification;
}

/** Met l'écran à jour sans déranger : ni pendant une lecture, ni pendant l'écriture. */
function redessiner() {
  const colonnes = zone.querySelector('.colonnes');
  if (vue !== 'mails' || !colonnes?.querySelector('.dossiers input')) return;
  if (!colonnes.firstChild.querySelector('.glisse.ouverte, .glisse.bouge')) dessinerDossiers(colonnes);
  const lecture = colonnes.lastChild;
  if (lecture.dataset.mode !== 'liste' || !listeOuverte || lecture.querySelector('.glisse.ouverte, .glisse.bouge')) return;
  const { d, jetons } = listeOuverte, frais = d.q ? d : tousDossiers().find(x => x.id === d.id);
  if (frais) ouvrirListe(colonnes, frais, jetons, true);
}

/** Retient le domaine et le mail ouverts, pour y revenir après un rechargement. */
function garderPlace() {
  const lecture = zone.querySelector('.lecture');
  if (listeOuverte) sessionStorage.setItem('liste', JSON.stringify(listeOuverte));
  if (vue === 'mails' && lecture?.dataset.mode === 'mail') sessionStorage.setItem('mail', lecture.dataset.mail);
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden || $('app').hidden) return;
  if (jeton()) return verifier();
  // Session finie pendant l'absence : reconnexion sans rien demander, en gardant sa place.
  if (!navigator.onLine || sessionStorage.getItem('essai') || document.querySelector('.ecrire, dialog[open]') || Object.keys(enAttente).length) return;
  garderPlace();
  connecter(true);
});
// Sans notifications sur cet appareil, rien ne signale un mail : on regarde quand la page est à l'écran.
setInterval(async () => {
  if (!document.hidden && !$('app').hidden && jeton() && !(await inscription().catch(() => null))) verifier();
}, 60000);

async function vueMails(colonnes) {
  const cote = el('aside', { className: 'dossiers' }, attendre()), lecture = el('section', { className: 'lecture' });
  colonnes.replaceChildren(cote, lecture);
  const notifie = sessionStorage.getItem('mail');
  let reprendre = false;
  sessionStorage.removeItem('mail');
  if (notifie === 'nouveau') nouveauMail(colonnes, false);
  else if (notifie) {
    colonnes.classList.add('ouvert');
    ouvrirMail(colonnes, notifie, () => { colonnes.classList.remove('ouvert'); onglet('mails'); }, 'Retour aux mails').catch(e => {
      lecture.replaceChildren(el('p', { textContent: e.code === 404 ? 'Ce mail n’existe plus.' : e.message }));
    });
  } else if (aOuvrir) {
    const id = aOuvrir;
    aOuvrir = '';
    colonnes.classList.add('ouvert');
    ouvrirMail(colonnes, id, origine?.revenir || (() => onglet('fichiers')), 'Retour aux pièces jointes', structures.get(id)).catch(e => {
      erreur(e);
      lecture.querySelector('.fantomes')?.replaceWith(el('p', { textContent: e.message }));
    });
  } else if (listeOuverte) {
    reprendre = true;
    colonnes.classList.add('ouvert');
    lecture.append(attendre());
  } else lecture.append(el('p', { className: 'petit', textContent: 'Choisissez un expéditeur à gauche.' }));
  if (!domaines) await lireDomaines((n, t) => cote.firstChild.textContent = 'Lecture des expéditeurs : ' + n + ' / ' + t);
  if (listeOuverte?.d.ancien && !anciens) { // place retrouvée après une reconnexion
    await lireAnciens((n, t) => { if (cote.firstChild) cote.firstChild.textContent = 'Lecture des anciens : ' + n + ' / ' + t; });
    dansAnciens = true;
  }
  if (!anciens?.length) dansAnciens = false;
  verifier(); // reporte ce qui a changé depuis la dernière visite
  dessinerDossiers(colonnes);
  if (!reprendre || !listeOuverte) return;
  const { d, jetons } = listeOuverte, frais = d.q ? d : tousDossiers().find(x => x.id === d.id);
  if (frais) return ouvrirListe(colonnes, frais, jetons);
  listeOuverte = dossier = null; // domaine vidé entre-temps
  colonnes.classList.remove('ouvert');
  lecture.replaceChildren(el('p', { className: 'petit', textContent: 'Choisissez un expéditeur à gauche.' }));
  dessinerDossiers(colonnes);
}

// ---------- Domaines favoris (gardés dans Gmail, donc les mêmes partout) ----------
let reglagesLus = null, favoris = new Set(), favorisEnCours = 0, libelleReglages = '';
try { favoris = new Set(JSON.parse(localStorage.getItem('favoris')) || []); } catch (e) { /* relus dans Gmail */ }

function montrerFavoris() {
  localStorage.setItem('surnoms', JSON.stringify(surnoms));
  zone.querySelectorAll('.lecture [data-nom]').forEach(x => x.replaceWith(nomDomaine({ titre: x.dataset.nom, nom: x.dataset.nom, domaine: true })));
  localStorage.setItem('favoris', JSON.stringify([...favoris]));
  const colonnes = zone.querySelector('.colonnes');
  if (vue === 'mails' && domaines && colonnes?.querySelector('.dossiers input')) dessinerDossiers(colonnes);
  const etoile = zone.querySelector('.etoile');
  if (etoile) etoile.maj();
}

async function chargerFavoris() {
  try {
    const avant = favoris, avantNoms = surnoms, { reglages, label } = await lireReglages();
    libelleReglages = label || '';
    // Comptés chaque nuit par le ménage, qui n'a pas la limite de Gmail en ligne.
    fichiersParMail = { ...reglages.fichiers, ...fichiersParMail };
    jetes = appliquerJetes(reglages.supprimes || {}, jetesAEcrire);
    garder('jetes', jetes);
    ecrireJetes();
    if (favorisEnCours || favoris !== avant || surnoms !== avantNoms) return; // modifiés pendant la lecture
    surnoms = reglages.surnoms || {};
    favoris = new Set(reglages.favoris || []);
    montrerFavoris();
  } catch (e) { /* on garde ceux de cet appareil */ }
}

// ---------- Expéditeurs déjà supprimés : signalés s'ils écrivent de nouveau ----------
let jetes = {}, jetesAEcrire = {}; // { nom: jour } ; en attente d'écriture dans Gmail, null pour oublier
try { jetes = JSON.parse(localStorage.getItem('jetes')) || {}; } catch (e) { /* relus dans Gmail */ }
try { jetesAEcrire = JSON.parse(localStorage.getItem('jetes-attente')) || {}; } catch (e) { /* rien en attente */ }
const MAX_JETES = 2000;
const dejaJete = d => !!d.domaine && !d.ancien && !favoris.has(d.nom) && Object.hasOwn(jetes, d.nom);

/** Applique des changements ; les plus anciens sont oubliés au-delà de la limite. */
function appliquerJetes(liste, changements) {
  const r = { ...liste };
  for (const [nom, jour] of Object.entries(changements)) { if (jour) r[nom] = jour; else delete r[nom]; }
  return Object.fromEntries(Object.entries(r).sort((a, b) => b[1].localeCompare(a[1])).slice(0, MAX_JETES));
}

function noterJete(nom, jour) {
  if (nom === 'moi') return;
  jetesAEcrire = { ...jetesAEcrire, [nom]: jour || null };
  jetes = appliquerJetes(jetes, { [nom]: jour });
  garder('jetes', jetes);
  garder('jetes-attente', jetesAEcrire);
}

let ecritureJetes = false;
async function ecrireJetes() {
  const envoi = jetesAEcrire;
  if (ecritureJetes || !Object.keys(envoi).length || !jeton()) return;
  ecritureJetes = true;
  try {
    await modifierReglages(r => { r.supprimes = appliquerJetes(r.supprimes || {}, envoi); });
    jetesAEcrire = Object.fromEntries(Object.entries(jetesAEcrire).filter(([nom, jour]) => envoi[nom] !== jour));
    garder('jetes-attente', jetesAEcrire);
  } catch (e) { /* gardé sur l'appareil : réessayé à la prochaine occasion */ } finally { ecritureJetes = false; }
}

/** L'expéditeur n'est plus signalé. */
function oublierJete(nom) {
  noterJete(nom, '');
  ecrireJetes();
  const colonnes = zone.querySelector('.colonnes');
  if (vue === 'mails' && domaines && colonnes?.querySelector('.dossiers input')) dessinerDossiers(colonnes);
}

// ---------- Nom personnel d'un domaine, affiché entre parenthèses ----------
let surnoms = {};
try { surnoms = JSON.parse(localStorage.getItem('surnoms')) || {}; } catch (e) { /* relus dans Gmail */ }
const surnom = d => d.domaine && Object.hasOwn(surnoms, d.nom) ? surnoms[d.nom] : '';

function nomDomaine(d) {
  const s = surnom(d), n = el('span', { className: 'nom' }, el('span', { textContent: d.titre }), s ? el('span', { className: 'surnom', textContent: ' (' + s + ')' }) : '');
  if (d.domaine) n.dataset.nom = d.nom;
  return n;
}

function nommerDomaine(d) {
  if (document.querySelector('dialog[open]')) return;
  const ancien = surnom(d);
  const champ = el('input', { type: 'text', value: ancien, maxLength: 40, placeholder: 'Par exemple : Ma banque', autocomplete: 'off', enterKeyHint: 'done' });
  const enregistrer = async texte => {
    boite.close();
    if (texte === ancien) return;
    const changer = t => { surnoms = { ...surnoms }; if (t) surnoms[d.nom] = t; else delete surnoms[d.nom]; montrerFavoris(); };
    changer(texte);
    favorisEnCours++;
    try {
      await modifierReglages(r => { r.surnoms = { ...r.surnoms }; if (texte) r.surnoms[d.nom] = texte; else delete r.surnoms[d.nom]; });
    } catch (e) {
      changer(ancien);
      erreur(e);
    } finally { favorisEnCours--; }
  };
  const boite = el('dialog', { className: 'question', 'aria-labelledby': 'question' }, el('form', { onsubmit: e => { e.preventDefault(); enregistrer(champ.value.replace(/\s+/g, ' ').trim()); } },
    el('h2', { id: 'question', textContent: 'Votre nom pour ' + d.titre }),
    el('label', { className: 'petit' }, 'Il s’affichera entre parenthèses.', champ),
    el('div', { className: 'actions' }, ancien ? el('button', { type: 'button', className: 'danger', textContent: 'Retirer', onclick: () => enregistrer('') }) : '',
      el('button', { type: 'button', textContent: 'Annuler', onclick: () => boite.close() }), el('button', { type: 'submit', className: 'fort', textContent: 'Enregistrer' }))));
  boite.onclose = () => boite.remove();
  document.body.append(boite);
  boite.showModal();
  champ.focus();
}

function boutonFavori(d) {
  const b = el('button', { className: 'etoile', onclick: async () => {
    const ajout = !favoris.has(d.nom);
    const changer = oui => { favoris = new Set(favoris); if (oui) favoris.add(d.nom); else favoris.delete(d.nom); montrerFavoris(); };
    changer(ajout);
    favorisEnCours++;
    try {
      await modifierReglages(r => { r.favoris = [...new Set(r.favoris || [])].filter(n => n !== d.nom).concat(ajout ? d.nom : []); });
    } catch (e) {
      changer(!ajout);
      erreur(e);
    } finally { favorisEnCours--; }
  } });
  b.maj = () => {
    const oui = favoris.has(d.nom);
    b.textContent = (oui ? '★' : '☆') + ' Favori';
    b.setAttribute('aria-pressed', oui);
  };
  b.maj();
  return b;
}

/** Rond de couleur devant un domaine : toujours la même pour un même nom. Simple décor, le nom reste écrit. */
function pastille(d) {
  if (!d.domaine) return el('span', { className: 'pastille fixe ' + (FIXES[d.id] ? d.id.toLowerCase() : 'anciens'), 'aria-hidden': 'true' });
  let n = 0;
  for (const c of d.nom) n = (n * 31 + c.codePointAt(0)) % 9973;
  return el('span', { className: 'pastille t' + n % 8, 'data-lettre': (d.nom.match(/[\p{L}\p{N}]/u) || ['#'])[0].toUpperCase(), 'aria-hidden': 'true' });
}

/** Sur téléphone, Non classés, Envoyés et Anciens sont dans le menu plutôt qu'en tête de liste. */
function dessinerRangements() {
  peindreTotal();
  $('rangements')?.replaceChildren(...[['INBOX', FIXES.INBOX], ['SENT', FIXES.SENT], ['DRAFT', FIXES.DRAFT], ['anciens', 'Anciens']].map(([cle, titre]) => {
    const connu = domaines?.fixes.find(d => d.titre === titre);
    return el('button', { className: cle.toLowerCase(), onclick: essayer(async () => {
      if (vue !== 'mails' || !domaines || !zone.querySelector('.dossiers input')) {
        listeOuverte = dossier = null;
        dansAnciens = false;
        await onglet('mails');
      }
      const d = domaines?.fixes.find(x => x.titre === titre), colonnes = zone.querySelector('.colonnes');
      if (vue !== 'mails' || !domaines || !colonnes) return; // autre rubrique choisie entre-temps
      if (!d) return dire('Aucun mail ici.');
      if (estAnciens(d)) return ouvrirAnciens(colonnes);
      dansAnciens = false;
      await ouvrirListe(colonnes, d);
    }) }, el('span', { className: 'nom', textContent: titre }), connu?.total ? el('span', { className: 'petit', textContent: connu.total }) : '');
  }));
}

function dessinerDossiers(colonnes) {
  dessinerRangements();
  const cote = colonnes.firstChild, ancien = cote.querySelector('input')?.value || '', haut = cote.scrollTop;
  const actif = document.activeElement, curseur = cote.contains(actif) && actif.type === 'search' ? actif.selectionStart : null;
  const bouton = d => {
    const ligne = el('button', { className: 'dossier' + (d.nonLus ? ' nonlu' : '') + (d.domaine ? '' : ' rangement' + ((d.id === 'INBOX' && d.nonLus) || dansAnciens ? ' attend' : '')), title: d.titre,
      'aria-current': String(d.id === dossier), onclick: () => estAnciens(d) && !dansAnciens ? essayer(ouvrirAnciens)(colonnes) : ouvrirListe(colonnes, d) },
      pastille(d), estAnciens(d) && dansAnciens ? el('span', { className: 'nom', textContent: 'Tous les anciens' }) : nomDomaine(d),
      d.nonLus && d.domaine && !d.ancien && favoris.has(d.nom) ? el('span', { className: 'etoile-favori', role: 'img', 'aria-label': 'Favori', textContent: '★' }) : '',
      d.nonLus && dejaJete(d) ? el('span', { className: 'deja', textContent: 'Déjà supprimé' }) : '',
      d.nonLus ? el('span', { className: 'badge', textContent: d.nonLus, 'aria-label': d.nonLus + ' non lus' }) : '',
      el('span', { className: 'petit', textContent: d.total }));
    return d.domaine ? glissable(ligne, d.titre, () => { supprimerDomaine(d); return true; }, true, () => nommerDomaine(d)) : ligne;
  };
  const recherche = el('input', { type: 'search', value: ancien, placeholder: dansAnciens ? 'Chercher dans les anciens' : 'Chercher un mail ou un expéditeur', 'aria-label': 'Chercher' });
  recherche.enterKeyHint = 'search';
  const liste = el('div'), partout = el('div');
  const chercher = () => {
    const q = recherche.value.trim();
    if (q) ouvrirListe(colonnes, { titre: 'Recherche : ' + q, q: dansAnciens ? 'label:Anciens (' + q + ')' : q });
  };
  const dessiner = () => {
    const mot = recherche.value.trim().toLowerCase();
    partout.replaceChildren(mot ? el('button', { className: 'dossier partout', onclick: chercher }, el('span', { className: 'pastille loupe', 'aria-hidden': 'true' }),
      el('span', { className: 'nom' }, el('span', { textContent: 'Chercher « ' + recherche.value.trim() + ' » dans les ' + (dansAnciens ? 'anciens' : 'mails') }))) : '');
    const ok = (dansAnciens ? anciens : domaines.liste).filter(d => !partis.has(d.id) && (d.nom + ' ' + surnom(d)).toLowerCase().includes(mot))
      .sort((a, b) => b.nonLus - a.nonLus || a.nom.localeCompare(b.nom));
    if (dansAnciens) return liste.replaceChildren(...(ok.length ? ok.sort((a, b) => a.nom.localeCompare(b.nom)).map(bouton) : [el('p', { className: 'petit', textContent: 'Aucun expéditeur trouvé.' })]));
    // Un favori avec des non lus monte dans le premier groupe, en tête et avec son étoile.
    const nonLus = ok.filter(d => d.nonLus).sort((a, b) => favoris.has(b.nom) - favoris.has(a.nom));
    const preferes = ok.filter(d => !d.nonLus && favoris.has(d.nom)), connus = ok.filter(d => !d.nonLus && dejaJete(d)), lus = ok.filter(d => !d.nonLus && !favoris.has(d.nom) && !dejaJete(d));
    liste.replaceChildren(...(nonLus.length ? [el('h2', { textContent: 'Avec des non lus' }), ...nonLus.map(bouton)] : []),
      ...(preferes.length ? [el('h2', { className: 'h-favoris', textContent: '★ Favoris' }), ...preferes.map(bouton)] : []),
      ...(connus.length ? [el('h2', { className: 'h-deja', textContent: 'Déjà supprimés avant' }), ...connus.map(bouton)] : []),
      ...(lus.length ? [el('h2', { textContent: 'Tout est lu' }), ...lus.map(bouton)] : []));
  };
  recherche.oninput = dessiner;
  recherche.onkeydown = e => { if (e.key === 'Enter') chercher(); };
  dessiner();
  const tete = !dansAnciens ? '' : el('div', { className: 'barre' }, el('button', { className: 'sortir contour', textContent: 'Mails', 'aria-label': 'Mails : quitter les anciens', onclick: () => quitterAnciens(colonnes) }),
    el('h1', {}, pastille({}), el('span', { className: 'nom', textContent: 'Anciens' })), el('span', { className: 'petit', textContent: nb(anciens.filter(d => !partis.has(d.id)).length, 'expéditeur') }));
  cote.replaceChildren(tete, el('div', { className: 'tete' }, el('div', { className: 'champ loupe' }, recherche),
    el('button', { className: 'fort ecrire-bouton crayon', title: 'Nouveau mail', onclick: () => nouveauMail(colonnes) }, el('span', { textContent: 'Nouveau mail' }))), partout,
    ...domaines.fixes.filter(d => !dansAnciens || estAnciens(d)).map(bouton), liste);
  cote.scrollTop = haut;
  if (curseur !== null) { recherche.focus({ preventScroll: true }); recherche.setSelectionRange(curseur, curseur); } // on tapait
}

let passage = null, hauteurListe = 0, enPassage = false;
/**
 * Téléphone : passe de la liste à un expéditeur (« avant ») ou l'inverse (« arriere »).
 * La page glisse depuis la droite, ou y repart. Sans animation ailleurs, ou si l'appareil n'en veut pas.
 */
function passer(sens, changer) {
  if (enPassage || !document.startViewTransition || innerWidth > 760 || document.hidden || matchMedia('(prefers-reduced-motion:reduce)').matches) {
    changer();
    return Promise.resolve();
  }
  document.documentElement.dataset.sens = sens;
  const t = passage = document.startViewTransition(() => {
    enPassage = true; // un changement d'écran dans un autre ne glisse qu'une fois
    try { changer(); } finally { enPassage = false; }
  });
  t.ready.catch(() => {}); // passée : l'écran a quand même changé
  t.finished.catch(() => {}).then(() => {
    if (passage !== t) return;
    passage = null;
    delete document.documentElement.dataset.sens;
  });
  return t.updateCallbackDone;
}

/** Retour à la liste, là où on l'avait laissée. */
function revenirListe(colonnes) {
  listeOuverte = null;
  passer('arriere', () => {
    colonnes.classList.remove('ouvert');
    if (innerWidth <= 760) scrollTo(0, hauteurListe);
  });
}

/** Lignes grises, en attendant Gmail. */
const fantomes = n => el('div', { className: 'liste fantomes', role: 'status', 'aria-label': 'Chargement…' },
  ...Array.from({ length: n }, () => el('div', { className: 'fantome' }, el('span'), el('span'))));

async function ouvrirListe(colonnes, d, jetons = [''], discret = false) {
  const lecture = colonnes.lastChild, tour = lecture.tour = (lecture.tour || 0) + 1;
  dossier = d.id || null;
  lecture.dataset.domaine = d.id || '';
  listeOuverte = { d, jetons };
  const revenir = () => ouvrirListe(colonnes, d, jetons);
  const barre = () => el('div', { className: 'barre nom-en-haut' },
    el('button', { className: 'retour contour', textContent: dansAnciens ? 'Anciens' : 'Mails', 'aria-label': (dansAnciens ? 'Anciens' : 'Mails') + ' : retour à la liste', onclick: () => revenirListe(colonnes) }),
    el('h1', {}, d.id ? pastille(d) : '', nomDomaine(d)),
    d.domaine ? el('button', { className: 'icone crayon', title: 'Donner un nom', 'aria-label': 'Donner un nom à ' + d.titre, onclick: () => nommerDomaine(d) }) : '', d.total ? el('span', { className: 'petit', textContent: nb(d.total, 'mail') }) : '',
    d.domaine && !d.ancien ? boutonFavori(d) : '',
    dejaJete(d) ? el('button', { className: 'vert', textContent: 'Ne plus signaler', title: 'Déjà supprimé le ' + jetes[d.nom].split('-').reverse().join('/'), onclick: e => {
      oublierJete(d.nom);
      e.target.remove();
      dire('ne sera plus signalé.', null, 6000, d.titre);
    } }) : '',
    d.id && d.id !== 'DRAFT' ? boutonFichiers(d) : '',
    d.nonLus ? boutonToutLu(colonnes, d, revenir) : '', d.domaine ? boutonSupprimer(d) : '');
  let tete = null, arrivee;
  if (!discret) {
    lecture.dataset.mode = 'liste';
    const montrer = () => {
      if (tour !== lecture.tour) return;
      colonnes.classList.add('ouvert');
      if (domaines) dessinerDossiers(colonnes);
      tete = barre();
      lecture.replaceChildren(tete, fantomes(Math.min(d.total || 4, 8)));
      if (premier && innerWidth <= 760) scrollTo(0, 0);
    };
    const premier = !colonnes.classList.contains('ouvert');
    if (premier) hauteurListe = scrollY;
    if (premier) arrivee = passer('avant', montrer); else montrer();
    if (Date.now() - derniereVerification > 60000) verifier(); // lus ou supprimés ailleurs entre-temps
  }
  try {
    const r = await gmail('messages?' + param({ q: d.q, labelIds: d.id, maxResults: 25, pageToken: jetons.at(-1) }));
    const mails = await Promise.all((r.messages || []).map(m => lireEntetes(m.id)));
    await arrivee;
    // La liste reste prête derrière le mail : au retour, elle réapparaît telle quelle puis se met à jour.
    const ouvrirDepuisListe = (m, ligne) => {
      const garde = [...lecture.childNodes], haut = lecture.scrollTop, page = scrollY;
      const rentrer = () => passer('arriere', () => {
        if (!colonnes.isConnected) return;
        lecture.tour++;
        lecture.dataset.mode = 'liste';
        lecture.querySelectorAll('.arrive').forEach(x => x.classList.remove('arrive'));
        garde.forEach(x => x.classList?.remove('arrive'));
        lecture.replaceChildren(...garde);
        if (supprimes.has(m.id)) ligne.closest('.glisse')?.remove();
        else ligne.classList.toggle('nonlu', !!(entetesLus.get(m.id)?.m.labelIds || []).includes('UNREAD'));
        lecture.scrollTop = haut;
        if (innerWidth <= 760) scrollTo(0, page);
      }).then(redessiner);
      ouvrirMail(colonnes, m.id, rentrer, 'Retour à la liste', m).catch(e => {
        erreur(e);
        lecture.querySelector('.fantomes')?.replaceWith(el('p', { textContent: e.message }));
      });
    };
    if (tour !== lecture.tour || (discret && lecture.querySelector('.glisse.ouverte, .glisse.bouge'))) return; // un autre dossier a été ouvert entre-temps
    const lignes = mails.filter(m => !supprimes.has(m.id)).map(m => {
      const aFinir = (m.labelIds || []).includes('DRAFT'), envoye = aFinir || (m.labelIds || []).includes('SENT'), de = personne(entete(m, envoye ? 'to' : 'from')), nonLu = (m.labelIds || []).includes('UNREAD');
      const ligne = el('button', { className: 'mail' + (nonLu ? ' nonlu' : ''), onclick: () => ouvrirDepuisListe(m, ligne) },
        el('span', { textContent: ((m.labelIds || []).includes('STARRED') ? '★ ' : '') + (aFinir && d.id !== 'DRAFT' ? 'Brouillon ' : '') + (aFinir && !de.adresse ? 'sans destinataire' : (envoye ? 'à ' : '') + (de.nom || de.adresse || 'destinataire masqué')) }),
        el('span', { className: 'objet', textContent: entete(m, 'subject') || '(aucun objet)' }),
        el('span', { className: 'petit', textContent: date(m.internalDate) }));
      return glissable(ligne, entete(m, 'subject') || 'mail sans objet', () => supprimerMail(m));
    });
    // L'en-tête est déjà là, sauf pour une mise à jour en place.
    lecture.replaceChildren(discret || !tete?.isConnected ? barre() : tete,
      lignes.length ? el('div', { className: 'liste' + (discret ? '' : ' arrive') }, ...lignes) : el('p', { textContent: 'Aucun mail ici.' }),
      jetons.length > 1 || r.nextPageToken ? el('div', { className: 'barre', style: 'margin-top:14px' },
        el('button', { textContent: 'Plus récents', disabled: jetons.length < 2, onclick: () => ouvrirListe(colonnes, d, jetons.slice(0, -1)) }),
        el('button', { textContent: 'Plus anciens', disabled: !r.nextPageToken, onclick: () => ouvrirListe(colonnes, d, [...jetons, r.nextPageToken]) })) : '');
    if (!discret) lecture.scrollTop = 0;
  } catch (e) {
    if (discret && !(e instanceof Expiree)) return; // la liste déjà affichée reste valable
    await arrivee;
    erreur(e);
    if (tour === lecture.tour) lecture.replaceChildren(tete?.isConnected ? tete : barre(), el('p', { textContent: e.message }),
      el('button', { textContent: 'Réessayer', onclick: () => ouvrirListe(colonnes, d, jetons) }));
  }
}

// ---------- Supprimer un mail ----------
const supprimes = new Set(); // Gmail les renvoie parfois encore quelques secondes

function ajusterCompteurs(m, sens) {
  if (!domaines) return;
  tousDossiers().filter(d => (m.labelIds || []).includes(d.id)).forEach(d => {
    d.total = Math.max(0, d.total + sens);
    if (!SANS_NON_LUS.includes(d.id) && m.labelIds.includes('UNREAD')) d.nonLus = Math.max(0, d.nonLus + sens);
  });
  const colonnes = zone.querySelector('.colonnes');
  if (vue === 'mails' && colonnes?.querySelector('.dossiers input')) dessinerDossiers(colonnes);
}

/** Met un mail à la corbeille, avec la possibilité de revenir en arrière. Renvoie faux si Gmail refuse. */
async function supprimerMail(m) {
  const avant = { ...m, labelIds: [...(entetesLus.get(m.id)?.m.labelIds || m.labelIds || [])] };
  supprimes.add(m.id);
  try { await modifier([m.id], ['TRASH'], ['INBOX']); } catch (e) {
    supprimes.delete(m.id);
    erreur(e);
    return false;
  }
  ajusterCompteurs(avant, -1);
  majBulle();
  dire('Mail à la corbeille.', { nom: 'Annuler', faire: essayer(async () => {
    await modifier([m.id], avant.labelIds.includes('INBOX') ? ['INBOX'] : [], ['TRASH']);
    supprimes.delete(m.id);
    ajusterCompteurs(avant, 1);
    majBulle();
    redessiner();
    dire('Mail remis à sa place.');
  }) });
  setTimeout(() => supprimes.delete(m.id), 60000);
  setTimeout(verifier, 1500); // complète la liste avec le mail suivant
  return true;
}

/**
 * Glisser vers la gauche : un peu pour voir le bouton, jusqu'au bout pour l'actionner.
 * agir renvoie vrai si la ligne doit disparaître ; avec demande, il pose d'abord une question.
 */
function glissable(ligne, nom, agir, domaine = false, appuiLong = null) {
  const LARGEUR = 104;
  let minuterie, tenu = false;
  let depart = null, x = 0, finGeste = 0;
  const placer = (n, anime) => {
    x = n;
    ligne.style.transition = anime ? 'transform .2s' : 'none';
    ligne.style.transform = n ? 'translateX(' + n + 'px)' : '';
  };
  const fermer = () => { placer(0, true); boite.classList.remove('ouverte', 'loin'); };
  const supprimer = async () => {
    boite.classList.add('part');
    placer(-boite.offsetWidth, true);
    if (await agir()) {
      if (domaine) { // la ligne part, le reste de la liste n'est pas redessiné : on peut enchaîner
        await pause(200);
        const cote = boite.closest('.dossiers'), compte = cote?.querySelector('.barre .petit');
        boite.remove();
        if (compte && anciens) compte.textContent = nb(anciens.filter(d => !partis.has(d.id)).length, 'expéditeur');
        return;
      }
      const liste = boite.parentElement;
      boite.remove();
      if (liste && !liste.children.length) liste.replaceWith(el('p', { textContent: 'Aucun mail ici.' }));
    } else {
      boite.classList.remove('part');
      fermer();
    }
  };
  const boite = el('div', { className: 'glisse' }, el('button', { className: 'jeter', textContent: 'Supprimer', 'aria-label': 'Supprimer : ' + nom, onclick: supprimer }), ligne);
  boite.fermer = fermer;

  ligne.addEventListener('pointerdown', e => {
    finGeste = 0; // un nouvel appui compte toujours
    tenu = false;
    if (e.pointerType === 'mouse' || !e.isPrimary) return; // à la souris, le bouton apparaît au survol
    document.querySelectorAll('.glisse.ouverte').forEach(b => { if (b !== boite) b.fermer(); });
    depart = { px: e.clientX, py: e.clientY, x };
    clearTimeout(minuterie);
    if (appuiLong && !x) minuterie = setTimeout(tenir, 500);
  });
  const tenir = () => {
    clearTimeout(minuterie);
    if (boite.classList.contains('bouge')) return;
    tenu = true; // le doigt qui se lève ne doit pas ouvrir le domaine
    depart = null;
    appuiLong();
  };
  // Clic droit à la souris ; appui long sur Android, qui envoie le même signal.
  if (appuiLong) ligne.addEventListener('contextmenu', e => { e.preventDefault(); if (!tenu) tenir(); });
  ligne.addEventListener('pointermove', e => {
    if (!depart) return;
    const dx = e.clientX - depart.px, dy = e.clientY - depart.py;
    if (Math.hypot(dx, dy) > 8) clearTimeout(minuterie);
    if (!boite.classList.contains('bouge')) {
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.3) return; // défilement ou simple appui
      boite.classList.add('bouge');
      ligne.setPointerCapture(e.pointerId);
    }
    placer(Math.min(0, Math.max(-boite.offsetWidth, depart.x + dx)));
    boite.classList.toggle('loin', -x > boite.offsetWidth * .6);
  });
  const finir = annule => {
    clearTimeout(minuterie);
    if (!depart) return;
    depart = null;
    if (!boite.classList.contains('bouge')) return;
    boite.classList.remove('bouge');
    finGeste = Date.now();
    if (!annule && boite.classList.contains('loin')) return supprimer();
    if (!annule && -x > LARGEUR / 2) { boite.classList.add('ouverte'); placer(-LARGEUR, true); } else fermer();
  };
  ligne.addEventListener('pointerup', () => finir(false));
  ligne.addEventListener('pointercancel', () => finir(true));
  // Le relâchement du doigt ne doit pas ouvrir le mail ; un appui sur une ligne ouverte la referme.
  ligne.addEventListener('click', e => {
    if (tenu) { tenu = false; return e.stopImmediatePropagation(); }
    if (Date.now() - finGeste > 350 && !boite.classList.contains('ouverte')) return;
    e.stopImmediatePropagation();
    if (Date.now() - finGeste > 350) fermer();
  }, true);
  return boite;
}

function boutonToutLu(colonnes, d, revenir) {
  const lecture = colonnes.lastChild;
  const b = el('button', { className: 'vert', textContent: 'Tout marquer comme lu', onclick: async () => {
    const tour = lecture.tour;
    b.disabled = true;
    try {
      const ids = await identifiants('', [d.id, 'UNREAD']);
      await modifier(ids, [], ['UNREAD']);
      majBulle();
      d.nonLus = 0;
      // Un même mail peut aussi compter dans la boîte de réception ou Anciens.
      await Promise.all((domaines?.fixes || []).filter(f => f !== d && !SANS_NON_LUS.includes(f.id)).map(async f => {
        f.nonLus = (await gmail('labels/' + f.id)).messagesUnread || 0;
      }));
      dire(nb(ids.length, 'mail') + (ids.length > 1 ? ' marqués comme lus.' : ' marqué comme lu.'));
      if (domaines && colonnes.isConnected) dessinerDossiers(colonnes);
      if (tour === lecture.tour) revenir(); // sauf si autre chose a été ouvert entre-temps
    } catch (e) { erreur(e); b.disabled = false; }
  } });
  return b;
}

/** Met les mails d'un expéditeur à la corbeille, sauf ceux avec une étoile. Sans question : « Annuler » remet tout. */
function supprimerDomaine(d) {
  const job = { d, etat: 'attente', ids: [], recus: [], id: d.id };
  partis.add(d.id);
  annulables.push(job);
  if (annulables.length > 30) annulables.shift();
  annoncer(job);
  if (dossier === d.id) {
    listeOuverte = dossier = null;
    const colonnes = zone.querySelector('.colonnes');
    if (colonnes?.classList.contains('ouvert')) passer('arriere', () => { montrerDomaines(d.id); if (innerWidth <= 760) scrollTo(0, hauteurListe); });
    else montrerDomaines(d.id);
  }
  enFile(async () => {
    if (job.etat === 'annule') return;
    job.etat = 'encours';
    try {
      job.ids = await identifiants('-is:starred', d.id);
      job.recus = job.ids.length ? await identifiants('in:inbox -is:starred', d.id) : [];
      if (job.ids.length) await modifier(job.ids, ['TRASH'], ['INBOX']);
    } catch (e) {
      job.etat = 'echec';
      retirerAnnulable(job);
      partis.delete(d.id);
      redessiner();
      throw e;
    }
    job.etat = 'fait';
    job.reste = true; // tant que le libellé existe
    majBulle();
    try {
      const reste = (await gmail('messages?' + param({ labelIds: d.id, maxResults: 1 }))).messages;
      if (reste) {
        const l = await gmail('labels/' + d.id);
        Object.assign(tousDossiers().find(x => x.id === d.id) || {}, { total: l.messagesTotal || 0, nonLus: l.messagesUnread || 0 });
        partis.delete(d.id);
        job.etoiles = true;
        redessiner();
      } else {
        await gmail('labels/' + d.id, null, 'DELETE');
        job.reste = false;
        job.jeteAvant = jetes[d.nom] || '';
        job.note = true;
        noterJete(d.nom, new Date().toLocaleDateString('sv')); // jour local, AAAA-MM-JJ
        if (domaines) domaines.liste = domaines.liste.filter(x => x.id !== d.id);
        if (anciens) anciens = anciens.filter(x => x.id !== d.id);
      }
    } catch (e) { if (e instanceof Expiree) throw e; } // les mails sont partis ; un libellé vide sera retiré par le ménage
    if (annulables.at(-1) === job && $('message').textContent.startsWith(d.titre + ' supprimé')) annoncer(job);
  });
}

const TOUS_MAILS = '*mails';
const partis = new Set(); // expéditeurs supprimés à l'écran, avant même la réponse de Gmail
const annulables = []; // suppressions qu'on peut défaire, la plus récente en dernier
let fileSuppressions = Promise.resolve(), verifierPlusTard;

/** Une suppression après l'autre ; l'écran, lui, n'attend pas. */
function enFile(faire) {
  clearTimeout(verifierPlusTard);
  fileSuppressions = fileSuppressions.then(faire).catch(erreur).then(() => {
    clearTimeout(verifierPlusTard);
    verifierPlusTard = setTimeout(() => { if (jeton()) { ecrireJetes(); verifier(); } }, 2500); // une seule fois, la série finie
  });
}

function retirerAnnulable(job) {
  const i = annulables.indexOf(job);
  if (i >= 0) annulables.splice(i, 1);
}

function annoncer(job) {
  const n = job.ids.length || job.d.total, pieces = job.ids.reduce((t, m) => t + (fichiersParMail[m] || 0), 0);
  dire('supprimé (' + nb(n, 'mail') + (pieces ? ', ' + nb(pieces, 'fichier') : '') + ').' + (job.etoiles ? ' Ceux avec une étoile sont restés.' : ''),
    { nom: 'Annuler', faire: () => annulerSuppression(job) }, 12000, job.d.titre);
}

function annulerSuppression(job) {
  const { d } = job;
  retirerAnnulable(job);
  const revenu = () => {
    partis.delete(d.id);
    montrerDomaines();
    const avant = annulables.at(-1); // après une série, on peut remonter plus loin
    dire('est revenu.', avant ? { nom: 'Annuler aussi', qui: avant.d.titre, faire: () => annulerSuppression(avant) } : null, avant ? 12000 : 6000, d.titre);
  };
  if (job.etat === 'attente') { job.etat = 'annule'; return revenu(); }
  dire('Remise en place…');
  enFile(async () => {
    if (job.etat !== 'fait') return; // la suppression a échoué : rien n'a bougé
    try {
      if (!job.reste) { // le libellé vide a été retiré
        job.id = (await gmail('labels', { name: (d.ancien ? 'Anciens/' : 'Domaines/') + d.nom })).id;
        job.reste = true;
        if (comptes[d.id] !== undefined) comptes[job.id] = comptes[d.id];
      }
      if (job.ids.length) await modifier(job.ids, [job.id], ['TRASH']);
      if (job.recus.length) await modifier(job.recus, ['INBOX'], []);
    } catch (e) {
      annulables.push(job); // on pourra réessayer
      if (e instanceof Expiree) throw e;
      return dire(e.message, { nom: 'Réessayer', faire: () => annulerSuppression(job) }, 12000);
    }
    if (job.note) noterJete(d.nom, job.jeteAvant);
    majBulle();
    const remettre = liste => [...liste.filter(x => x.id !== d.id && x.id !== job.id), { ...d, id: job.id }];
    if (d.ancien) { if (anciens) anciens = remettre(anciens).sort((a, b) => a.nom.localeCompare(b.nom)); } else if (domaines) domaines.liste = remettre(domaines.liste);
    revenu();
  });
}

/** Redessine la liste en gardant sa position ; referme le domaine s'il vient de disparaître. */
function montrerDomaines(retire) {
  const colonnes = zone.querySelector('.colonnes');
  if (vue !== 'mails' || !domaines || !colonnes?.querySelector('.dossiers input')) return;
  const lecture = colonnes.lastChild;
  if (retire && lecture.dataset.domaine === retire && lecture.dataset.mode !== 'ecrire') {
    lecture.tour = (lecture.tour || 0) + 1;
    delete lecture.dataset.mode;
    colonnes.classList.remove('ouvert');
    lecture.replaceChildren(el('p', { className: 'petit', textContent: 'Choisissez un expéditeur à gauche.' }));
  }
  dessinerDossiers(colonnes);
}

function boutonSupprimer(d) {
  return el('button', { className: 'danger', textContent: 'Supprimer tout', onclick: () => supprimerDomaine(d) });
}

const echapper = t => t.replace(/[&<>"]/g, c => '&#' + c.charCodeAt(0) + ';');

/** « apercu » : en-têtes déjà connus, affichés tout de suite pendant que la page glisse. */
async function ouvrirMail(colonnes, id, revenir, retour = 'Retour à la liste', apercu = null) {
  const lecture = colonnes.lastChild, tour = lecture.tour = (lecture.tour || 0) + 1;
  lecture.dataset.mode = 'mail';
  lecture.dataset.mail = id;
  // Garde les compteurs de la liste à jour sans tout relire.
  const compter = (m, n) => {
    if (!domaines) return;
    tousDossiers().filter(d => (m.labelIds || []).includes(d.id)).forEach(d => d.nonLus = Math.max(0, d.nonLus + n));
    dessinerDossiers(colonnes);
  };
  const entetes = (m, lien) => {
    const de = personne(entete(m, 'from'));
    return [el('div', { className: 'barre' },
      el('button', { className: 'contour', textContent: retour, onclick: revenir }),
      el('button', { className: 'danger', textContent: 'Supprimer', onclick: e => {
        e.target.disabled = true;
        supprimerMail(m).then(ok => { if (ok) revenir(); else e.target.disabled = false; });
      } }),
      el('button', { textContent: 'Marquer comme non lu', onclick: essayer(async () => {
        await modifier([id], ['UNREAD'], []);
        majBulle();
        compter(m, 1);
        revenir();
      }) }), lien || ''),
    el('h1', { textContent: entete(m, 'subject') || '(aucun objet)' }),
    el('p', { className: 'petit', textContent: 'De ' + (de.nom ? de.nom + ' <' + de.adresse + '>' : de.adresse) + ' · ' + date(m.internalDate, true) + ' · à ' + entete(m, 'to') })];
  };
  let arrivee;
  if (!apercu) lecture.replaceChildren(attendre());
  else arrivee = passer('avant', () => {
    if (tour !== lecture.tour) return;
    lecture.replaceChildren(...((apercu.labelIds || []).includes('DRAFT') ? [el('div', { className: 'barre' }, el('button', { className: 'contour', textContent: retour, onclick: revenir })), el('h1', { textContent: 'Brouillon' })] : entetes(apercu)), fantomes(4));
    lecture.scrollTop = 0;
    if (innerWidth <= 760) scrollTo(0, 0);
  });
  const m = await gmail('messages/' + id + '?format=full');
  await arrivee;
  if ((m.labelIds || []).includes('DRAFT')) return tour === lecture.tour ? ouvrirBrouillon(colonnes, m, revenir, retour) : undefined;
  const tout = parties(m.payload), corps = tout.filter(p => !jointe(p));
  const p = corps.find(x => x.mimeType === 'text/html') || corps.find(x => x.mimeType === 'text/plain');
  let page = p ? decoderTexte(await donnees(id, p), /charset="?([^";\s]+)/i.exec(entete(p, 'content-type'))?.[1] || '') : '';
  const brut = page;
  if (!p) page = '(mail sans texte)';
  else if (p.mimeType === 'text/plain') page = '<pre style="white-space:pre-wrap;font:inherit">' + echapper(page) + '</pre>';
  else for (const i of tout) { // images placées dans le texte du mail
    const cid = entete(i, 'content-id').replace(/[<>\s]/g, '');
    if (cid && /^image\/(png|jpeg|gif)$/.test(i.mimeType) && page.includes('cid:' + cid)) {
      const d = await donnees(id, i);
      page = page.replaceAll('cid:' + cid, 'data:' + i.mimeType + ';base64,' + d.replace(/-/g, '+').replace(/_/g, '/'));
    }
  }
  if (tour !== lecture.tour) return;
  const cadre = el('iframe', { title: 'Contenu du mail', sandbox: 'allow-popups allow-popups-to-escape-sandbox' });
  cadre.srcdoc = '<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><base target="_blank">' +
    '<style>body{font:15px/1.5 system-ui,sans-serif;margin:16px;color:#1c2330;background:#fff;overflow-wrap:anywhere}img{max-width:100%}</style>' + page;
  const ref = entete(m, 'message-id').replace(/[<>\s]/g, '');
  const lien = 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(localStorage.getItem('adresse')) +
    '#search/' + encodeURIComponent('rfc822msgid:' + ref);
  const fichiers = tout.filter(jointe), zoneReponse = el('div');
  const original = p?.mimeType === 'text/plain' ? brut : texteHtml(brut);
  const repondre = tous => { ouvrirReponse(zoneReponse, m, tous, original); };
  lecture.replaceChildren(...entetes(m, ref ? el('a', { href: lien, target: '_blank', rel: 'noreferrer', textContent: 'Ouvrir dans Gmail' }) : ''),
    fichiers.length ? el('div', { className: 'liste' }, ...fichiers.map(f => ligneFichier({ id, p: f }))) : '',
    el('div', { className: 'actions reponse' }, el('button', { className: 'fort', textContent: 'Répondre', onclick: () => repondre(false) }),
      destinataires(m, true).cc.length ? el('button', { textContent: 'Répondre à tous', onclick: () => repondre(true) }) : ''),
    zoneReponse, cadre, el('p', { className: 'petit', textContent: 'Les images distantes sont bloquées : elles servent souvent à savoir si vous avez lu le mail.' }));
  lecture.scrollTop = 0;
  if (sessionStorage.getItem('reponse ' + id)) repondre(false); // texte commencé avant une reconnexion
  if ((m.labelIds || []).includes('UNREAD')) {
    await modifier([id], [], ['UNREAD']);
    majBulle();
    compter(m, -1);
    if (tour !== lecture.tour) redessiner(); // déjà revenu à la liste
  }
}

/** Texte lisible d'un mail en HTML, sans rien charger ni exécuter. */
function texteHtml(html) {
  const d = new DOMParser().parseFromString(html, 'text/html');
  d.querySelectorAll('style,script,title').forEach(x => x.remove());
  d.querySelectorAll('br').forEach(x => x.replaceWith('\n'));
  d.querySelectorAll('p,div,tr,li,h1,h2,h3,blockquote').forEach(x => x.append('\n'));
  return d.body.textContent.replace(/[ \t\u00a0]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/** Texte à modifier d'un brouillon : garde les lignes, et l'adresse des liens. */
function texteBrouillon(racine) {
  let t = '';
  const ligne = () => { if (t && !t.endsWith('\n')) t += '\n'; };
  const lire = n => {
    if (n.nodeType === 3) {
      const x = n.data.replace(/[ \t\r\n]+/g, ' ');
      t += (!t || t.endsWith('\n')) ? x.replace(/^ /, '') : x;
      return;
    }
    if (n.nodeType !== 1 || /^(style|script|title|head)$/i.test(n.tagName)) return;
    if (n.tagName === 'BR') { t += '\n'; return; }
    const bloc = /^(p|div|tr|li|ul|ol|table|h[1-6]|blockquote|pre)$/i.test(n.tagName);
    if (bloc) ligne();
    if (n.tagName === 'LI') t += '- ';
    if (n.tagName === 'PRE') t += n.textContent; else n.childNodes.forEach(lire);
    const lien = n.tagName === 'A' ? (n.getAttribute('href') || '').replace(/^mailto:/i, '') : '';
    if (lien && !n.textContent.includes(lien)) t += ' (' + lien + ')';
    if (bloc) ligne();
  };
  lire(racine);
  return t.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').trim();
}

/** Reprend un brouillon : texte, fichiers et citation reviennent dans le formulaire. */
async function ouvrirBrouillon(colonnes, m, revenir, retour) {
  const lecture = colonnes.lastChild, tour = lecture.tour, tout = parties(m.payload), place = el('div', { style: 'margin-top:10px' });
  const moi = personne(entete(m, 'from')).adresse;
  const sortie = (...suite) => lecture.replaceChildren(el('div', { className: 'barre' }, el('button', { className: 'contour', textContent: retour, onclick: revenir }),
    el('button', { className: 'danger', textContent: 'Supprimer', onclick: e => {
      e.target.disabled = true;
      supprimerMail(m).then(ok => { if (ok) { sessionStorage.removeItem('brouillon ' + m.id); revenir(); } else e.target.disabled = false; });
    } })), el('h1', { textContent: 'Brouillon' }), ...suite);
  // Mail joint tel quel, ou autre adresse d'envoi : le reprendre ici en perdrait une partie.
  if (tout.some(p => p.mimeType === 'message/rfc822') || (moi && !estMoi(moi))) {
    return sortie(el('p', { textContent: 'L’app ne sait pas reprendre ce brouillon en entier. Terminez-le dans Gmail.' }),
      el('a', { className: 'bouton', href: 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(localStorage.getItem('adresse')) + '#drafts', target: '_blank', rel: 'noreferrer', textContent: 'Ouvrir dans Gmail' }));
  }
  const corps = tout.filter(p => !jointe(p)), h = corps.find(x => x.mimeType === 'text/html'), p = h || corps.find(x => x.mimeType === 'text/plain');
  const lu = p ? decoderTexte(await donnees(m.id, p), /charset="?([^";\s]+)/i.exec(entete(p, 'content-type'))?.[1] || '') : '';
  const [id, fichiers] = await Promise.all([idBrouillon(m.id), Promise.all(tout.filter(jointe).map(async f =>
    new File([octets(await donnees(m.id, f))], f.filename || 'fichier', { type: f.mimeType })))]);
  if (tour !== lecture.tour) return;
  let texte = lu.replace(/\r\n/g, '\n').trimEnd(), original, citation;
  if (h) {
    const d = new DOMParser().parseFromString(lu, 'text/html'), q = d.querySelector('.gmail_quote_container, .gmail_quote');
    if (q) {
      q.remove();
      q.querySelectorAll('img[src^="cid:"]').forEach(x => x.remove()); // image du mail d'origine, absente ici
      citation = { html: q.outerHTML, texte: texteBrouillon(q) };
    }
    texte = texteBrouillon(d.body);
    if (!d.querySelector('img[src^="cid:"]')) original = { texte, html: d.body.innerHTML }; // mise en forme gardée si le texte n'est pas touché
  }
  const adresses = nom => listeAdresses(entete(m, nom)), reponse = entete(m, 'in-reply-to');
  lecture.dataset.mode = 'ecrire';
  sortie(place);
  place.fichiers = fichiers;
  formulaire(place, { cle: 'brouillon ' + m.id, a: adresses('to'), cc: adresses('cc'), cci: adresses('bcc'), objet: entete(m, 'subject'), citation,
    brouillon: { id, mail: m.id, texte, original, suite: { fil: m.threadId, reponse, references: entete(m, 'references') } },
    fini: () => { if (place.isConnected) revenir(); } });
  lecture.scrollTop = 0;
}

const MAX_FICHIERS = 18e6; // 25 Mo une fois encodés, la limite de Gmail
const brouillon = cle => { try { return JSON.parse(sessionStorage.getItem(cle)) || {}; } catch (e) { return {}; } };

function ouvrirReponse(place, m, tous, original) {
  const { a, cc } = destinataires(m, tous), objet = entete(m, 'subject').trim(), de = personne(entete(m, 'from'));
  formulaire(place, { cle: 'reponse ' + m.id, m, a, cc, objet: /^re\s*:/i.test(objet) ? objet : 'Re: ' + objet,
    citation: original && { intro: 'Le ' + date(m.internalDate, true) + ', ' + (de.nom || de.adresse) + ' a écrit :', lignes: original.slice(0, 50000).split('\n').map(l => l.trimEnd()) } });
}

const enHtml = lignes => lignes.map(l => echapper(l).replace(/ {2}/g, ' &nbsp;')).join('<br>\n');

/** Mail recopié, comme le fait Gmail : un trait gris sur le côté, et des traits emboîtés pour les échanges plus anciens. */
function citationHtml(lignes, niveau = 1) {
  const morceaux = [];
  for (const l of lignes) {
    const cite = niveau < 20 && /^>/.test(l), dernier = morceaux.at(-1), t = cite ? l.replace(/^> ?/, '') : l;
    if (dernier?.cite === cite) dernier.lignes.push(t); else morceaux.push({ cite, lignes: [t] });
  }
  return '<blockquote class="gmail_quote" style="margin:0px 0px 0px 0.8ex;border-left:1px solid rgb(204,204,204);padding-left:1ex">' +
    morceaux.map(x => x.cite ? citationHtml(x.lignes, niveau + 1) : '<div>' + enHtml(x.lignes) + '</div>').join('\n') + '</blockquote>';
}

function nouveauMail(colonnes, glisser = true) {
  const lecture = colonnes.lastChild, place = el('div'), hauteur = scrollY;
  const avant = colonnes.classList.contains('ouvert') ? listeOuverte : null; // liste affichée à côté, sur ordinateur
  lecture.dataset.mode = 'ecrire';
  lecture.tour = (lecture.tour || 0) + 1;
  listeOuverte = dossier = null;
  // Mail envoyé, abandonné ou laissé : retour là où l'on était, sauf si l'on est déjà parti ailleurs.
  const fini = () => passer('arriere', () => {
    if (!place.isConnected) return;
    delete lecture.dataset.mode;
    colonnes.classList.remove('ouvert');
    lecture.replaceChildren(el('p', { className: 'petit', textContent: 'Choisissez un expéditeur à gauche.' }));
    if (domaines) dessinerDossiers(colonnes);
    scrollTo(0, hauteur);
    const d = avant && (avant.d.q ? avant.d : tousDossiers().find(x => x.id === avant.d.id));
    if (d) ouvrirListe(colonnes, d, avant.jetons);
  });
  const montrer = () => {
    colonnes.classList.add('ouvert');
    if (domaines) dessinerDossiers(colonnes);
    lecture.replaceChildren(el('div', { className: 'barre' },
      el('button', { className: 'retour contour', textContent: dansAnciens ? 'Anciens' : 'Mails', 'aria-label': (dansAnciens ? 'Anciens' : 'Mails') + ' : retour à la liste', onclick: fini }), // le texte commencé est gardé
      el('h1', { textContent: 'Nouveau mail' })), place);
    lecture.scrollTop = 0;
    formulaire(place, { cle: 'nouveau', a: [], cc: [], objet: '', fini });
    if (innerWidth <= 760) scrollTo(0, 0);
  };
  if (!glisser) return montrer();
  // L'iPhone ne sort le clavier que pendant l'appui : un champ invisible le retient jusqu'au formulaire.
  const relais = el('input', { className: 'relais', tabIndex: -1, 'aria-hidden': 'true' });
  if (innerWidth <= 760) {
    document.body.append(relais);
    relais.focus({ preventScroll: true });
  }
  passer('avant', montrer).catch(erreur).then(() => relais.remove());
}

/** Écriture d'un mail. Le texte survit à une reconnexion, pas les fichiers. */
function formulaire(place, { cle, m, a, cc, cci = [], objet, citation, brouillon: repris, fini }) {
  const garde = brouillon(cle), champ = (nom, valeur) => el('input', { value: valeur, 'aria-label': nom });
  const adresses = (nom, liste) => Object.assign(champ(nom, liste.join(', ')), { autocapitalize: 'off', spellcheck: false, inputMode: 'email' });
  const pour = adresses('Destinataires', a), copie = adresses('Copie', cc), sujet = champ('Objet', objet), cachee = cci.length ? adresses('Copie cachée', cci) : null;
  if (!m && (!repris || garde.sujet !== undefined)) { pour.value = garde.pour || ''; copie.value = garde.copie || ''; sujet.value = garde.sujet || ''; }
  if (cachee && garde.cachee !== undefined) cachee.value = garde.cachee;
  const texte = el('textarea', { rows: m ? 8 : 12, value: garde.texte ?? repris?.texte ?? '', placeholder: m ? 'Votre réponse' : 'Votre message', 'aria-label': m ? 'Votre réponse' : 'Votre message' });
  const citer = el('input', { type: 'checkbox', checked: true });
  let fichiers = place.fichiers || []; // gardés en passant de « Répondre » à « Répondre à tous »
  const vide = () => !texte.value.trim() && !fichiers.length;
  const garder = () => !repris && vide() && (m || !(pour.value + copie.value + sujet.value).trim()) ? sessionStorage.removeItem(cle)
    : sessionStorage.setItem(cle, JSON.stringify({ texte: texte.value, fichiers: fichiers.map(f => f.name),
      ...(m ? {} : { pour: pour.value, copie: copie.value, sujet: sujet.value, ...(cachee ? { cachee: cachee.value } : {}) }) }));
  let change = !!repris && garde.texte !== undefined;
  [texte, pour, copie, sujet, cachee].forEach(x => { if (x) x.oninput = () => { change = true; garder(); }; });

  const joints = el('div'), choix = el('input', { type: 'file', multiple: true, hidden: true, 'aria-label': 'Fichiers à joindre', onchange: () => {
    ajouter([...choix.files]);
    choix.value = '';
  } });
  const ajouter = nouveaux => {
    const total = [...fichiers, ...nouveaux].reduce((n, f) => n + f.size, 0);
    if (total > MAX_FICHIERS) return dire('Trop lourd (' + poids(total) + ') : Gmail accepte environ 18 Mo de fichiers par mail.');
    fichiers = [...fichiers, ...nouveaux];
    change = true;
    montrer();
  };
  const montrer = () => {
    place.fichiers = fichiers;
    joints.className = fichiers.length ? 'liste' : '';
    joints.replaceChildren(...fichiers.map(f => el('div', { className: 'ligne' }, el('div', {}, el('strong', { textContent: f.name }),
      el('div', { className: 'petit', textContent: poids(f.size) })),
      el('button', { className: 'discret', textContent: 'Retirer', 'aria-label': 'Retirer ' + f.name, onclick: () => { fichiers = fichiers.filter(x => x !== f); change = true; montrer(); } }))));
    garder();
  };

  const fermer = () => {
    sessionStorage.removeItem(cle);
    place.fichiers = [];
  };
  const annuler = el('button', { textContent: repris ? 'Fermer' : 'Abandonner', onclick: () => {
    if (repris ? change && !confirm('Fermer sans enregistrer vos changements ?') : !vide() && !confirm('Abandonner ce mail ?')) return;
    fermer();
    if (fini) { fini(); if (!repris) dire('Mail abandonné.'); } else place.replaceChildren();
  } });
  const lireAdresses = () => {
    const [vers, enCopie, enCache] = [pour, copie, cachee].map(x => x ? listeAdresses(x.value) : []);
    const faux = [...vers, ...enCopie, ...enCache].find(x => !adresseValide(x));
    if (faux) { dire('Adresse incorrecte : ' + faux); return null; }
    return { vers, enCopie, enCache };
  };
  const composer = ({ vers, enCopie, enCache }) => {
    const ecrit = texte.value.trimEnd(), cite = citation && citer.checked, intact = repris?.original && ecrit === repris.original.texte.trimEnd();
    const dessus = intact ? repris.original.html : '<div dir="ltr">' + enHtml(ecrit.split('\n')) + '</div>';
    return { m, suite: repris?.suite, a: vers, cc: enCopie, cci: enCache, objet: sujet.value, fichiers,
      texte: ecrit + (!cite ? '' : citation.html ? '\n\n' + citation.texte : '\n\n' + citation.intro + '\n' + citation.lignes.map(l => '> ' + l).join('\n')),
      html: !cite ? intact && dessus : dessus + '<br>\n' + (citation.html || '<div class="gmail_quote"><div dir="ltr" class="gmail_attr">' + echapper(citation.intro) + '<br></div>\n' +
        citationHtml(citation.lignes) + '</div>') };
  };
  const enregistrerIci = el('button', { textContent: repris ? 'Enregistrer' : 'Garder en brouillon', onclick: async () => {
    const qui = lireAdresses();
    if (!qui) return;
    if (!repris && vide() && !sujet.value.trim()) return dire('Votre mail est vide.');
    const champs = [...place.querySelectorAll('button,input,textarea')];
    champs.forEach(x => x.disabled = true);
    try {
      await enregistrerBrouillon(repris?.id, composer(qui));
      fermer();
      if (fini) fini(); else place.replaceChildren();
      dire('Enregistré dans Brouillons.');
      setTimeout(verifier, 1500);
    } catch (e) {
      if (e instanceof Expiree) sessionStorage.setItem('mail', m ? m.id : repris ? repris.mail : 'nouveau');
      erreur(e);
      champs.forEach(x => x.disabled = false);
    }
  } });
  const envoyer = el('button', { className: 'fort', textContent: 'Envoyer', onclick: async () => {
    const qui = lireAdresses();
    if (!qui) return;
    const { vers, enCopie, enCache } = qui;
    if (!vers.length) return dire('Ajoutez un destinataire.');
    if (vide()) return dire('Votre mail est vide.');
    if (!sujet.value.trim() && !confirm('Envoyer sans objet ?')) return;
    const champs = [...place.querySelectorAll('button,input,textarea')];
    champs.forEach(x => x.disabled = true);
    envoyer.textContent = 'Envoi…';
    try {
      await envoyerMail(composer(qui));
      let reste = '';
      if (repris) {
        supprimes.add(repris.mail); // la liste de Gmail peut encore le montrer quelques secondes
        try { await gmail('drafts/' + repris.id, null, 'DELETE'); } catch (e) {
          if (e.code !== 404) { supprimes.delete(repris.mail); reste = ' Le brouillon est resté dans Brouillons.'; } // le mail, lui, est parti
        }
      }
      noterContacts([...vers, ...enCopie].filter(x => !estMoi(x)).map(x => ({ nom: '', adresse: x })));
      garderContacts();
      fermer();
      const env = domaines?.fixes.find(d => d.id === 'SENT');
      if (env) env.total++;
      const bilan = (m ? 'Réponse envoyée à ' : 'Mail envoyé à ') + [...vers, ...enCopie, ...enCache].join(', ') + '.' + reste;
      if (fini) fini(); else place.replaceChildren(el('p', { className: 'petit', textContent: bilan }));
      dire(fini ? bilan : 'Réponse envoyée.');
      if (repris) setTimeout(verifier, 1500);
    } catch (e) {
      if (e instanceof Expiree) sessionStorage.setItem('mail', m ? m.id : repris ? repris.mail : 'nouveau'); // y revenir après la reconnexion
      erreur(e);
      champs.forEach(x => x.disabled = false);
      envoyer.textContent = 'Envoyer';
    }
  } });
  place.replaceChildren(el('div', { className: 'ecrire' }, el('label', {}, 'À', avecSuggestions(pour)), el('label', {}, 'Copie', avecSuggestions(copie)), cachee ? el('label', {}, 'Cachée', avecSuggestions(cachee)) : '', el('label', {}, 'Objet', sujet), texte, joints,
    citation ? el('label', { className: 'petit case' }, citer, repris ? ' Garder le mail cité sous mon texte' : ' Recopier le mail reçu sous ma réponse') : '',
    el('div', { className: 'actions' }, envoyer, el('button', { className: 'violet', textContent: 'Joindre un fichier', onclick: () => choix.click() }), enregistrerIci, annuler, choix)));
  const perdus = (garde.fichiers || []).filter(n => !fichiers.some(f => f.name === n));
  if (perdus.length) dire('Ajoutez de nouveau vos fichiers : ' + perdus.join(', '));
  if (fichiers.length) montrer();
  if (repris && !change) sessionStorage.removeItem(cle);
  (m || pour.value ? texte : pour).focus();
}

// ---------- Pièces jointes ----------
const EXT = { pdf: 'pdf', image: 'jpg jpeg png gif webp heic heif bmp tif tiff svg', document: 'doc docx odt rtf txt pages ppt pptx odp key',
  tableur: 'xls xlsx xlsm ods csv numbers' };
const NOMS = [['', 'Tout'], ['pdf', 'PDF'], ['image', 'Images'], ['document', 'Documents'], ['tableur', 'Tableurs']];
const APERCUS = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const extension = nom => nom.includes('.') ? nom.split('.').pop().toLowerCase() : '';

function ligneFichier(f, detail) {
  const nom = f.p.filename || 'sans nom', apercu = APERCUS[extension(nom)];
  const contenu = async type => new Blob([octets(await donnees(f.id, f.p))], { type });
  // Dans l'app de l'écran d'accueil, l'iPhone n'ouvre ni PDF ni téléchargement : on passe
  // par son menu de partage, qui demande un second appui une fois le fichier chargé.
  const partager = async () => {
    const fichier = new File([await contenu(apercu || f.p.mimeType || 'application/octet-stream')], nom, { type: apercu || f.p.mimeType });
    if (!navigator.canShare?.({ files: [fichier] })) return dire('Ouvrez ce mail dans Gmail pour voir ce fichier.');
    const boite = el('dialog', { 'aria-label': nom }, el('p', { textContent: nom }), el('div', { className: 'actions' },
      el('button', { className: 'fort', textContent: 'Ouvrir ou enregistrer', onclick: () => navigator.share({ files: [fichier] })
        .then(() => boite.close(), e => { if (e.name !== 'AbortError') dire('Partage impossible : ' + e.message); }) }),
      el('button', { textContent: 'Fermer', onclick: () => boite.close() })));
    boite.onclose = () => boite.remove();
    document.body.append(boite);
    boite.showModal();
  };
  const voir = async () => {
    if (apercu === 'application/pdf' && surIphone && enApp()) return partager();
    if (apercu === 'application/pdf') {
      const onglet = open('', '_blank'); // avant l'attente, sinon le navigateur le bloque
      try {
        const url = URL.createObjectURL(await contenu(apercu));
        if (onglet) onglet.location.replace(url); else dire('Autorisez les fenêtres pour voir le PDF, ou téléchargez-le.');
        setTimeout(() => URL.revokeObjectURL(url), 600000);
      } catch (e) { onglet?.close(); throw e; }
      return;
    }
    const url = URL.createObjectURL(await contenu(apercu));
    const boite = el('dialog', { 'aria-label': nom }, el('button', { textContent: 'Fermer', onclick: () => boite.close() }), el('img', { src: url, alt: nom }));
    boite.onclose = () => { boite.remove(); URL.revokeObjectURL(url); };
    document.body.append(boite);
    boite.showModal();
  };
  const telecharger = async () => {
    if (surIphone && enApp()) return partager();
    const url = URL.createObjectURL(await contenu('application/octet-stream'));
    el('a', { href: url, download: nom }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
  const genre = genreFichier(nom), court = { pdf: 'PDF', image: 'IMG' }[genre] || extension(nom).slice(0, 4).toUpperCase() || '?';
  const etiquette = el('span', { className: 'type ' + genre, 'aria-hidden': 'true', textContent: court });
  const lancer = action => async e => {
    const b = e.currentTarget;
    b.disabled = true;
    etiquette.replaceChildren(el('span', { className: 'tourne' }));
    await essayer(action)();
    etiquette.textContent = court;
    b.disabled = false;
  };
  const icone = (dessin, texte, onclick) => el('button', { className: 'icone ' + dessin, title: texte, 'aria-label': texte + ' ' + nom, onclick });
  // Toucher le fichier l'ouvre ; ce qui ne s'affiche pas dans un navigateur est téléchargé.
  const ligne = el('div', { className: 'ligne fichier' },
    el('button', { className: 'ouvrir', 'aria-label': (apercu ? 'Voir ' : 'Enregistrer ') + nom, onclick: lancer(apercu ? voir : telecharger) }, etiquette,
      el('span', { className: 'textes' }, el('strong', { textContent: nom }),
        detail ? el('span', { className: 'petit coupe', textContent: detail.quoi }) : '',
        el('span', { className: 'petit', textContent: [detail?.quand, poids(f.p.body?.size || 0)].filter(Boolean).join(' · ') }))),
    icone('bas', 'Télécharger', lancer(telecharger)),
    detail ? icone('enveloppe', 'Ouvrir le mail de', () => { aOuvrir = f.id; allerVers('mails', 'Pièces jointes'); }) : '');
  if (detail) ligne.dataset.mail = f.id;
  return ligne;
}

const genreFichier = nom => Object.keys(EXT).find(g => EXT[g].split(' ').includes(extension(nom))) || 'autre';

/** Une année seule cherche aussi les mails reçus cette année-là. */
function requeteFichiers() {
  const mots = filtre.recherche.trim().replace(/\b((?:19|20)\d\d)\b/g, (t, a, i, tout) =>
    /(^|\s)$/.test(tout.slice(0, i)) && /^(\s|$)/.test(tout.slice(i + 4)) ? `(${a} OR (after:${a}/1/1 before:${+a + 1}/1/1))` : t);
  const type = filtre.type ? '{' + EXT[filtre.type].split(' ').map(x => 'filename:' + x).join(' ') + '}' : '';
  return ['has:attachment -in:drafts', type, mots].filter(Boolean).join(' ');
}

// Demande les noms de fichiers sans télécharger leur contenu.
const CHAMPS = (function parts(n) {
  return 'partId,mimeType,filename,headers,body(size,attachmentId)' + (n ? ',parts(' + parts(n - 1) + ')' : '');
})(5);

const structures = new Map(); // la liste des fichiers d'un mail ne change jamais
async function lireStructure(id, fond) {
  if (!structures.has(id)) structures.set(id, await gmail('messages/' + id + '?' + param({ format: 'full', fields: 'id,internalDate,labelIds,payload(' + CHAMPS + ')' }), null, null, fond));
  return structures.get(id);
}

/** Petite image : logo ou signature, cachée sauf demande contraire. */
function estLogo(p) {
  const taille = p.body?.size || 0, image = EXT.image.split(' ').includes(extension(p.filename || ''));
  return image && (taille < 15000 || (taille < 150000 && /^image\d*\./i.test(p.filename)));
}

// ---------- Nombre de pièces jointes d'un domaine ----------
let fichiersParMail = {}; // gardé sur l'appareil : seuls les nouveaux mails sont à lire
try { fichiersParMail = JSON.parse(localStorage.getItem('fichiers')) || {}; } catch (e) { /* recompté */ }
let comptes = {}; // dernier résultat complet de chaque domaine
try { comptes = JSON.parse(localStorage.getItem('comptes')) || {}; } catch (e) { /* recompté */ }
const enCompte = new Map(); // calculs en cours : ils continuent si on quitte le domaine
const garder = (cle, valeur) => { try { localStorage.setItem(cle, JSON.stringify(valeur)); } catch (e) { /* plus de place : recompté la prochaine fois */ } };

function boutonFichiers(d) {
  const b = el('button', { className: 'violet', onclick: () => { filtre = { recherche: '', type: '', logos: false, dossier: d.id }; allerVers('fichiers', surnom(d) || d.titre); } });
  if (d.domaine) {
    b.dataset.compte = d.id;
    compterFichiers(d.id);
  }
  peindreCompte(b, d.id);
  return b;
}

/** Affiche un chiffre définitif, ou un rond qui tourne : jamais un résultat partiel. */
function peindreCompte(b, id) {
  const n = b.dataset.compte ? comptes[id] : undefined, calcul = n === undefined && enCompte.has(id);
  b.replaceChildren('Pièces jointes' + (n === undefined ? '' : ' (' + n + ')'), calcul ? el('span', { className: 'tourne', 'aria-hidden': 'true' }) : '');
  b.setAttribute('aria-busy', calcul);
  b.classList.toggle('aucune', n === 0);
}
const boutonsCompte = id => [...document.querySelectorAll('[data-compte]')].filter(b => b.dataset.compte === id);

function compterFichiers(id) {
  const deja = enCompte.get(id);
  if (deja) { deja.encore = true; return; } // un mail a pu arriver pendant le calcul
  const suivi = { encore: true };
  enCompte.set(id, suivi);
  (async () => {
    for (let echecs = 0; suivi.encore;) {
      suivi.encore = false;
      try {
        const n = await totalFichiers(id);
        if (!jeton()) return;
        comptes[id] = n;
        garder('comptes', comptes);
        if (!id) peindreTotal();
        boutonsCompte(id).forEach(b => peindreCompte(b, id));
      } catch (e) {
        if (e instanceof Expiree) { if (id && boutonsCompte(id).length) erreur(e); return; }
        if (++echecs < 4) { await pause(PAUSE * echecs); suivi.encore = true; continue; }
        // Un ancien zéro n'est plus sûr : on pourrait supprimer le domaine en s'y fiant.
        if (comptes[id] === 0) delete comptes[id];
      }
    }
  })().finally(() => {
    enCompte.delete(id);
    boutonsCompte(id).forEach(b => peindreCompte(b, id));
  });
}

/** Totaux du menu : mails des expéditeurs de la page Mails, pièces jointes de toute la boîte. */
function compterTout() {
  peindreTotal();
  if (jeton()) compterFichiers('');
}
function peindreTotal() {
  if (domaines) {
    const n = domaines.liste.filter(d => !partis.has(d.id)).reduce((t, d) => t + d.total, 0);
    if (n !== comptes[TOUS_MAILS]) { comptes[TOUS_MAILS] = n; garder('comptes', comptes); }
  }
  for (const [id, n] of [['total-fichiers', comptes['']], ['total-mails', comptes[TOUS_MAILS]]])
    $(id)?.replaceChildren(n === undefined ? '' : n.toLocaleString('fr-FR'));
}

async function totalFichiers(id) {
  await reglagesLus; // ils contiennent le comptage de la nuit
  const ids = await identifiants('has:attachment -in:drafts', id);
  const reste = ids.filter(m => fichiersParMail[m] === undefined);
  while (reste.length) {
    // Prioritaire tant que le domaine est à l'écran, en fond sinon.
    const rang = boutonsCompte(id).length ? 'compte' : true;
    await Promise.all(reste.splice(0, 5).map(async m => {
      if (fichiersParMail[m] !== undefined) return; // lu entre-temps par un autre comptage
      try { fichiersParMail[m] = parties((await lireStructure(m, rang)).payload).filter(p => jointe(p) && !estLogo(p)).length; } catch (e) {
        if (e.code !== 404) throw e; // supprimé entre-temps : il ne compte plus
      }
    }));
    if (jeton()) garder('fichiers', fichiersParMail);
  }
  return ids.reduce((n, m) => n + (fichiersParMail[m] || 0), 0);
}

async function vueFichiers(haut) {
  const recherche = el('input', { type: 'search', value: filtre.recherche, placeholder: 'Nom, expéditeur, année, mot dans le document…', 'aria-label': 'Chercher une pièce jointe' });
  const types = el('div', { className: 'actions puces', role: 'group', 'aria-label': 'Type de fichier' });
  const logos = el('input', { type: 'checkbox', checked: filtre.logos, onchange: () => { filtre.logos = logos.checked; chercher(); } });
  const liste = el('div', { className: 'liste' }), pied = el('div', { className: 'pied' });
  // Les noms suffisent : inutile de relire les compteurs de chaque domaine.
  const tous = (await libelles()).filter(l => l.name.startsWith('Domaines/') || l.name === 'Anciens' || (FIXES[l.id] && l.id !== 'DRAFT') || l.id === filtre.dossier)
    .map(l => ({ id: l.id, titre: FIXES[l.id] || l.name.replace('Domaines/', '').replace(/^Anciens\/(.*)/, '$1 (anciens)'), fixe: !l.name.includes('/') }))
    .sort((a, b) => b.fixe - a.fixe || a.titre.localeCompare(b.titre));
  if (!tous.some(d => d.id === filtre.dossier)) filtre.dossier = ''; // domaine retiré entre-temps
  const option = d => {
    const s = d.fixe ? '' : surnom({ domaine: true, nom: d.titre });
    return el('option', { value: d.id, textContent: d.titre + (s ? ' (' + s + ')' : '') });
  };
  const domaine = el('select', { 'aria-label': 'Expéditeur', onchange: () => { filtre.dossier = domaine.value; chercher(); } },
    el('option', { value: '', textContent: 'Tous les expéditeurs' }), ...tous.filter(d => d.fixe).map(option),
    el('optgroup', { label: 'Expéditeurs' }, ...tous.filter(d => !d.fixe).map(option)));
  domaine.value = filtre.dossier;
  let tour = 0;
  const chercher = async (pageToken = '') => {
    const n = pageToken ? tour : ++tour;
    types.replaceChildren(...NOMS.map(([cle, nom]) => el('button', { className: 'puce ' + (cle || 'tout'), textContent: nom, 'aria-pressed': String(filtre.type === cle),
      onclick: () => { filtre.type = cle; chercher(); } })));
    if (!pageToken) liste.replaceChildren();
    liste.hidden = !liste.children.length;
    pied.replaceChildren(pageToken ? attendre('Recherche…') : fantomes(6));
    try {
      const r = await gmail('messages?' + param({ q: requeteFichiers(), labelIds: filtre.dossier, maxResults: 15, pageToken }));
      const mails = await Promise.all((r.messages || []).map(m => lireStructure(m.id)));
      if (n !== tour) return;
      for (const m of mails) for (const p of parties(m.payload).filter(jointe)) {
        const ext = extension(p.filename || '');
        if (filtre.type && !EXT[filtre.type].split(' ').includes(ext)) continue;
        if (!filtre.logos && estLogo(p)) continue;
        const envoye = (m.labelIds || []).includes('SENT'), qui = personne(entete(m, envoye ? 'to' : 'from'));
        liste.append(ligneFichier({ id: m.id, p }, { quoi: [(envoye ? 'à ' : '') + (qui.nom || qui.adresse), entete(m, 'subject')].filter(Boolean).join(' · '), quand: date(m.internalDate) }));
      }
      liste.hidden = !liste.children.length;
      pied.replaceChildren(r.nextPageToken ? el('button', { textContent: 'Voir plus', onclick: () => chercher(r.nextPageToken) })
        : liste.children.length ? '' : filtre.recherche.trim() ? 'Aucune pièce jointe trouvée. Gmail cherche des mots entiers, pas des morceaux de mots.' : 'Aucune pièce jointe ici.');
    } catch (e) {
      erreur(e);
      if (n === tour) pied.replaceChildren(el('button', { textContent: 'Réessayer', onclick: () => chercher(pageToken) }));
    }
  };
  let attente2;
  recherche.oninput = () => { clearTimeout(attente2); attente2 = setTimeout(() => { filtre.recherche = recherche.value; chercher(); }, 800); };
  haut.replaceChildren(boutonOrigine(), el('div', { className: 'filtres' }, recherche, domaine, types,
    el('label', { className: 'petit' }, logos, ' Afficher aussi les logos et images de signature')), liste, pied);
  await chercher();
}

// ---------- Newsletters ----------
let enAttente = {}, envoi = Promise.resolve(), compte;
// Plusieurs clics rapprochés font un seul enregistrement.
function choisir(adresse, choix) {
  enAttente[adresse] = choix;
  clearTimeout(compte);
  compte = setTimeout(enregistrer, 1500);
}
function enregistrer() {
  clearTimeout(compte);
  envoi = envoi.then(async () => {
    const lot = enAttente;
    if (!Object.keys(lot).length) return;
    enAttente = {};
    try { await enregistrerChoix(lot); dire('Choix enregistrés.'); } catch (e) {
      enAttente = { ...lot, ...enAttente };
      erreur(e);
      if (!(e instanceof Expiree)) dire('Choix non enregistrés : ' + e.message);
    }
  });
  return envoi;
}
addEventListener('beforeunload', e => { if (Object.keys(enAttente).length) { enregistrer(); e.preventDefault(); } });

async function vueNewsletters(haut) {
  await enregistrer();
  const { reglages: r } = await lireReglages();
  const connues = Object.fromEntries((r.decider || []).map(x => [x.adresse, x]));
  const groupe = c => Object.entries(r.newsletters).filter(([, p]) => p.choix === c).map(([a, p]) => ({ adresse: a, ...connues[a], demande: p.date }));
  const decider = (r.decider || []).filter(x => !r.newsletters[x.adresse]);
  const ligne = (x, boutons) => {
    const actions = el('div', { className: 'actions' });
    const petit = el('div', { className: 'petit', textContent: [x.nom ? x.adresse : '', x.mails ? nb(x.mails, 'mail') : '',
      x.date ? 'dernier le ' + date(x.date * 1000) : '', x.demande ? 'choix du ' + x.demande.split('-').reverse().join('/') : ''].filter(Boolean).join(' · ') });
    const types = { garder: ['Garder', 'vert', 'gardee', 'Gardée'], quitter: ['Se désabonner', 'danger', 'a_quitter', 'Désabonnement au prochain ménage'],
      revoir: ['Changer d’avis', 'discret', '', 'Remise à décider'] };
    const proposer = () => actions.replaceChildren(...boutons.map(b => el('button', { textContent: types[b][0], className: types[b][1], onclick: () => {
      choisir(x.adresse, types[b][2]);
      actions.replaceChildren(el('span', { className: 'petit', textContent: types[b][3] }));
    } })));
    proposer();
    return el('div', { className: 'ligne' }, el('div', {}, el('strong', { textContent: x.nom || x.adresse }), petit), actions);
  };
  const pli = (nom, liste, boutons) => liste.length ? el('details', {}, el('summary', { textContent: nom + ' (' + liste.length + ')' }),
    el('div', { className: 'liste' }, ...liste.map(x => ligne(x, boutons)))) : '';
  haut.replaceChildren(el('h2', { textContent: 'À décider (' + decider.length + ')' }),
    decider.length ? el('div', { className: 'liste' }, ...decider.map(x => ligne(x, ['garder', 'quitter'])))
      : el('p', { textContent: r.rapport ? 'Rien à décider.' : 'La liste apparaîtra après le premier ménage.' }),
    el('p', { className: 'petit', textContent: 'Les désabonnements sont faits au prochain ménage : la page ne peut pas les envoyer elle-même.' }),
    r.sansUnClic ? el('p', { className: 'petit', textContent: nb(r.sansUnClic, 'expéditeur') + ' sans désabonnement en un clic : laissés de côté.' }) : '',
    pli('Désabonnement au prochain ménage', groupe('a_quitter'), ['revoir']), pli('Gardées', groupe('gardee'), ['revoir']),
    pli('Désabonnées', groupe('refusee'), ['revoir']), pli('Désabonnement impossible', groupe('echec'), ['garder', 'quitter']));
}

// ---------- Ménage ----------
async function vueMenage(haut) {
  await enregistrer();
  const r = (await lireReglages()).reglages.rapport;
  const li = texte => el('li', { textContent: texte });
  haut.replaceChildren(blocNotifications(), el('h2', { textContent: 'Chaque matin, automatiquement' }), el('ol', {},
    li('Newsletters refusées : désabonnement, mails à la corbeille.'), li('Expéditeurs silencieux depuis un an : vers Anciens, où ils sont rangés par expéditeur.'),
    li('Nouveaux mails : classés par expéditeur.'), li('Expéditeurs sans aucun mail : retirés.')),
    el('p', {}, el('a', { className: 'bouton', href: LIEN_MENAGE, target: '_blank', rel: 'noreferrer', textContent: 'Lancer maintenant sur GitHub' })),
    el('p', { className: 'petit', textContent: 'Sur GitHub, cliquez sur « Run workflow ».' }),
    el('h2', { textContent: r ? 'Dernier ménage, ' + date(r.date * 1000, true) : 'Aucun ménage pour l’instant' }),
    r ? el('ul', {}, li(nb(r.newsletters, 'mail') + ' de newsletters à la corbeille'),
      li(nb(r.archives, 'mail') + ' vers Anciens' + (r.expediteurs.length ? ' : ' + r.expediteurs.slice(0, 15).join(', ') +
        (r.expediteurs.length > 15 ? ' et ' + (r.expediteurs.length - 15) + ' autres' : '') : '')),
      li(nb(r.classes, 'mail') + ' classés'), r.anciens ? li(nb(r.anciens, 'ancien') + ' rangés par expéditeur') : '', li(r.vides.length ? 'Expéditeurs vides retirés : ' + r.vides.join(', ') : 'Aucun expéditeur vide')) : '', listeJetes());
}

function listeJetes() {
  const noms = Object.entries(jetes).sort((a, b) => b[1].localeCompare(a[1]) || a[0].localeCompare(b[0]));
  if (!noms.length) return '';
  return el('details', {}, el('summary', { textContent: 'Expéditeurs supprimés (' + noms.length + ')' }),
    el('p', { className: 'petit', textContent: 'S’ils écrivent de nouveau, ils sont signalés dans la liste des mails.' }),
    el('div', { className: 'liste' }, ...noms.map(([nom, jour]) => {
      const l = el('div', { className: 'ligne serree' }, el('div', {}, el('strong', { textContent: nom }), el('div', { className: 'petit', textContent: 'supprimé le ' + jour.split('-').reverse().join('/') })),
        el('button', { className: 'discret', textContent: 'Oublier', 'aria-label': 'Oublier ' + nom, onclick: () => { oublierJete(nom); l.remove(); } }));
      return l;
    })));
}

// ---------- Départ ----------
if (top !== self) document.body.replaceChildren(); // jamais dans la page d'un autre site
else {
  const mail = new URLSearchParams(location.search).get('mail');
  if (/^[\w-]+$/.test(mail || '')) sessionStorage.setItem('mail', mail);
  if (mail) history.replaceState(null, '', location.pathname + location.hash);
  try { listeOuverte = JSON.parse(sessionStorage.getItem('liste')); } catch (e) { /* tant pis pour la place */ }
  const raison = retourConnexion();
  if (jeton()) sessionStorage.removeItem('liste');
  if (jeton()) demarrer();
  else if (CLIENT_ID && !raison && localStorage.getItem('adresse') && !sessionStorage.getItem('essai')) connecter(true);
  else montrerConnexion(raison);
}
