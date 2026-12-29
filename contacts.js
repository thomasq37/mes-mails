'use strict';
// Suggestions d'adresses : les gens à qui on a écrit, puis les expéditeurs trouvés dans Gmail.
// La liste reste dans ce navigateur et disparaît à la déconnexion.
const JOUR = 864e5;
let contacts = null, lectureContacts = null;
const simplifier = t => t.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const robot = a => /(^|[._-])(no-?reply|ne-?pas-?repondre|donotreply|mailer-daemon|bounces?)([._@+-]|$)/i.test(a);

function personnes(texte) {
  return [...texte.matchAll(/(?:"((?:\\.|[^"\\])*)"|([^,;<>"]*))\s*<([^<>]+)>|([^\s,;<>"]+@[^\s,;<>"]+)/g)]
    .map(x => ({ nom: (x[1] || x[2] || '').replace(/\\(.)/g, '$1').trim(), adresse: (x[3] || x[4]).trim().toLowerCase() }))
    .map(x => simplifier(x.nom) === x.adresse ? { ...x, nom: '' } : x)
    .filter(x => adresseValide(x.adresse) && !estMoi(x.adresse) && !robot(x.adresse));
}

function noterContacts(liste, poids = 1) {
  for (const { nom, adresse } of liste) {
    const c = contacts.gens[adresse] = contacts.gens[adresse] || { nom: '', n: 0 };
    c.nom = c.nom || nom;
    c.n += poids;
  }
}

function garderContacts() {
  try { localStorage.setItem('contacts', JSON.stringify(contacts)); } catch (e) { /* plus de place : relu la prochaine fois */ }
}

/** Relève les destinataires des mails envoyés : 400 la première fois, puis les nouveaux. */
function chargerContacts() {
  if (!contacts) {
    try { contacts = JSON.parse(localStorage.getItem('contacts')); } catch (e) { /* illisible */ }
    if (!contacts?.gens) contacts = { gens: {}, vus: [], date: 0 };
  }
  if (lectureContacts || Date.now() - contacts.date < JOUR) return lectureContacts;
  lectureContacts = (async () => {
    const r = await gmail('messages?' + param({ labelIds: 'SENT', maxResults: 400 }));
    const ids = (r.messages || []).map(m => m.id), nouveaux = ids.filter(id => !contacts.vus.includes(id));
    for (let i = 0; i < nouveaux.length; i += 40) { // par petits lots, sans gêner le reste de la page
      const mails = await Promise.all(nouveaux.slice(i, i + 40).map(id => gmail('messages/' + id + '?' +
        param({ format: 'metadata', metadataHeaders: ['To', 'Cc', 'Bcc'] })).catch(e => { if (e.code === 404) return {}; throw e; })));
      mails.forEach(m => m.payload && ['to', 'cc', 'bcc'].forEach(h => noterContacts(personnes(entete(m, h)))));
      contacts.vus.push(...nouveaux.slice(i, i + 40));
    }
    contacts.vus = ids;
    contacts.date = Date.now();
    garderContacts();
  })().catch(() => {}).finally(() => { lectureContacts = null; }); // sans contacts, on tape l'adresse entière
  return lectureContacts;
}

function chercherContacts(mot, exclus) {
  const m = simplifier(mot);
  const rang = ([a, c]) => a.startsWith(m) || simplifier(c.nom).split(/[\s'-]+/).some(x => x.startsWith(m)) || simplifier(c.nom).startsWith(m) ? 0 : 1;
  return Object.entries(contacts.gens).filter(([a, c]) => !exclus.includes(a) && (a.includes(m) || simplifier(c.nom).includes(m)))
    .sort((x, y) => rang(x) - rang(y) || y[1].n - x[1].n || x[0].localeCompare(y[0])).slice(0, 6);
}

/** Expéditeurs de toute la boîte qui correspondent au mot tapé. */
async function chercherExpediteurs(mot) {
  const r = await gmail('messages?' + param({ q: 'from:(' + mot.replace(/[^\p{L}\p{N}@._ -]/gu, ' ') + ') -category:promotions', maxResults: 15 }));
  const mails = await Promise.all((r.messages || []).map(m => gmail('messages/' + m.id + '?' + param({ format: 'metadata', metadataHeaders: 'From' }))));
  noterContacts(mails.flatMap(m => personnes(entete(m, 'from'))).filter((x, i, t) => t.findIndex(y => y.adresse === x.adresse) === i)
    .filter(x => !contacts.gens[x.adresse]), 0);
  garderContacts();
}

let numeroListe = 0;
/** Ajoute la liste de suggestions sous un champ d'adresses. */
function avecSuggestions(champ) {
  chargerContacts();
  const liste = el('div', { className: 'suggestions', role: 'listbox', id: 'suggestions' + ++numeroListe, hidden: true });
  const cherches = new Set();
  let choix = -1, attente;
  for (const [k, v] of Object.entries({ role: 'combobox', autocomplete: 'off', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': liste.id })) champ.setAttribute(k, v);
  const morceau = () => /[^,;]*$/.exec(champ.value)[0];
  const fermer = () => { liste.hidden = true; choix = -1; champ.setAttribute('aria-expanded', 'false'); champ.removeAttribute('aria-activedescendant'); };
  const prendre = adresse => {
    const avant = champ.value.slice(0, champ.value.length - morceau().length);
    champ.value = (avant && !/\s$/.test(avant) ? avant + ' ' : avant) + adresse + ', ';
    champ.dispatchEvent(new Event('input')); // garde le brouillon à jour
    fermer();
    champ.focus();
  };
  const viser = n => {
    const lignes = [...liste.children];
    choix = (n + lignes.length) % lignes.length;
    lignes.forEach((x, i) => x.setAttribute('aria-selected', String(i === choix)));
    champ.setAttribute('aria-activedescendant', lignes[choix].id);
    lignes[choix].scrollIntoView({ block: 'nearest' });
  };
  const montrer = () => {
    const mot = morceau().trim(), avant = listeAdresses(champ.value.slice(0, champ.value.length - morceau().length));
    const trouves = mot && document.activeElement === champ ? chercherContacts(mot, avant) : [];
    if (!trouves.length || (trouves.length === 1 && trouves[0][0] === mot.toLowerCase())) return fermer();
    const vise = liste.children[choix]?.dataset.adresse;
    liste.replaceChildren(...trouves.map(([a, c], i) => {
      const ligne = el('div', { role: 'option', id: liste.id + '-' + i, 'aria-selected': 'false', onclick: () => prendre(a) },
        el('strong', { textContent: c.nom || a }), c.nom ? el('span', { className: 'petit', textContent: a }) : '');
      ligne.dataset.adresse = a;
      ligne.onmousedown = e => e.preventDefault(); // le champ garde le curseur
      return ligne;
    }));
    liste.hidden = false;
    champ.setAttribute('aria-expanded', 'true');
    choix = -1;
    const n = trouves.findIndex(([a]) => a === vise);
    if (n >= 0) viser(n);
  };
  champ.addEventListener('input', () => {
    montrer();
    clearTimeout(attente);
    const mot = morceau().trim();
    if (mot.length < 3 || cherches.has(mot)) return;
    attente = setTimeout(async () => {
      cherches.add(mot);
      try { await chercherExpediteurs(mot); if (morceau().trim().startsWith(mot)) montrer(); } catch (e) { cherches.delete(mot); }
    }, 400);
  });
  champ.addEventListener('keydown', e => {
    if (liste.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); viser(e.key === 'ArrowDown' ? choix + 1 : choix < 0 ? -1 : choix - 1); }
    else if (e.key === 'Enter' || (e.key === 'Tab' && !e.shiftKey && choix >= 0)) { e.preventDefault(); prendre(liste.children[Math.max(choix, 0)].dataset.adresse); }
    else if (e.key === 'Escape') { e.preventDefault(); fermer(); }
  });
  champ.addEventListener('blur', () => setTimeout(fermer, 150));
  return el('span', { className: 'avec-liste' }, champ, liste);
}
