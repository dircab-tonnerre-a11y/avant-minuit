// Baccalauréat : même base Firebase et mêmes règles qu'« Avant minuit », soirées séparées (type « bac »).
import { initializeApp } from './firebase-app.js';
import { getAuth, signInAnonymously, connectAuthEmulator } from './firebase-auth.js';
import { getFirestore, connectFirestoreEmulator, doc, collection, setDoc, updateDoc, getDocs, deleteDoc, onSnapshot, writeBatch } from './firebase-firestore.js';
import qrcode from './qrcode.js';
import { config } from './config.js';
import { LISTES } from './listes.js';

// ---------- catégories : [identifiant, nom, façon de vérifier] ----------
// « liste » : liste de la catégorie puis dictionnaire ; « wiki » : Wikipédia ; « libre » : la table juge
const GROUPES = {
  'Les classiques': [['prenom', 'Prénom', 'prenom'], ['animal', 'Animal', 'liste'], ['ville', 'Ville', 'ville'], ['pays', 'Pays', 'liste'], ['metier', 'Métier', 'liste'], ['fruitleg', 'Fruit ou légume', 'liste'], ['vetement', 'Vêtement ou accessoire', 'liste'], ['sport', 'Sport ou loisir', 'liste'], ['couleur', 'Couleur', 'liste'], ['plante', 'Fleur, arbre ou plante', 'liste']],
  'Autour de nous': [['plat', 'Plat ou dessert', 'liste'], ['cuisineobj', 'Objet de cuisine', 'liste'], ['ecole', "Chose qu'on trouve à l'école", 'liste'], ['transport', 'Moyen de transport', 'liste'], ['instrument', 'Instrument de musique', 'liste'], ['corps', 'Partie du corps', 'liste'], ['capitale', 'Capitale', 'liste']],
  Culture: [['celebrite', 'Célébrité', 'wiki'], ['film', 'Film ou série', 'wiki'], ['artiste', 'Chanteur ou groupe', 'wiki'], ['chanson', 'Chanson', 'wiki'], ['personnage', 'Personnage de fiction', 'wiki'], ['marque', 'Marque', 'wiki'], ['jeu', 'Jeu ou jeu vidéo', 'wiki']],
  'Pour rire': [['cadeau', 'Cadeau de Noël raté', 'libre'], ['excuse', 'Excuse pour arriver en retard', 'libre'], ['perdu', "Chose qu'on perd tout le temps", 'libre'], ['pouvoir', 'Super-pouvoir décevant', 'libre'], ['rock', 'Nom de groupe de rock inventé', 'libre'], ['raclette', "Chose qu'on ne met pas dans une raclette", 'libre'], ['canape', "Chose qu'on trouve sous un canapé", 'libre'], ['pirate', 'Insulte de pirate', 'libre'], ['bruit', 'Bruit agaçant', 'libre'], ['resolution', 'Résolution pour 2027', 'libre']]
};
const CATS = Object.fromEntries(Object.values(GROUPES).flat().map(([id, n, type]) => [id, { id, n, type }]));
const REGLAGES = { cats: [...GROUPES['Les classiques'], ...GROUPES['Autour de nous']].map((c) => c[0]), n: 6, manches: 5, mode: 'une', dur: false };
const LETTRES = 'ABCDEFGHIJLMNOPRSTV', DURES = 'KQUWXYZ';
const ROBOTS = [{ nom: 'Robot Ada', coul: 'rose' }, { nom: 'Robot Bix', coul: 'verte' }, { nom: 'Robot Cléo', coul: 'orange' }];

// ---------- outils ----------
const $ = (s) => document.querySelector(s);
const e = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const f = (t) => e(t).replace(/ ([?!:;»…])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const melange = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const hasard = (a) => a[Math.floor(Math.random() * a.length)];
const slug = (n) => n.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').slice(0, 24);
const net = (t, n = 200) => String(t || '').trim().replace(/\s+/g, ' ').slice(0, n);
const mem = { lire(k) { try { return localStorage.getItem('bac-' + k); } catch { return null; } }, ecrire(k, v) { try { localStorage.setItem('bac-' + k, v); } catch { /* navigation privée */ } } };
const pluriel = (n, mot) => `${n} ${mot}${Math.abs(n) > 1 ? 's' : ''}`;
let minuterie;
function bulle(t) { const b = $('#bulle'); b.textContent = t; b.classList.add('oui'); clearTimeout(minuterie); minuterie = setTimeout(() => b.classList.remove('oui'), 3200); }

// ---------- vérification des réponses ----------
const nu = (t) => String(t || '').toLowerCase().replace(/œ/g, 'oe').replace(/æ/g, 'ae').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const brut = (t) => nu(t).replace(/[^a-z0-9]/g, '');
const simple = (t) => nu(t).replace(/^\s*(l['’]|(le|la|les|un|une|des|du)\s+)/, '').replace(/[^a-z0-9]/g, '');
// « La Rochelle » vaut en L pour une ville, mais « La tarte » ne vaut pas en L pour un dessert
const commence = (v, lettre, c) => { const l = lettre.toLowerCase(); return simple(v).startsWith(l) || (['ville', 'wiki', 'libre'].includes(c.type) && brut(v).startsWith(l)); };
const index = Object.fromEntries(Object.entries(LISTES).map(([k, l]) => [k, new Map(l.map((x) => [simple(x), x]))]));
let dico = null, chargement = null;
function chargerDico() {
  chargement ||= fetch('dictionnaire.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((d) => {
    dico = Object.fromEntries(Object.entries(d).map(([k, t]) => { const s = new Set(); let p = ''; for (const x of t.split('\n')) { p = p.slice(0, parseInt(x[0], 36)) + x.slice(1); s.add(p); } return [k, s]; }));
  }).catch(() => { chargement = null; });
  return chargement;
}
const singulier = (m) => [m, m.replace(/[sx]$/, ''), m.replace(/aux$/, 'al')];
const auDico = (v) => { const mots = nu(v).split(/[^a-z0-9]+/).filter((m) => m && !/^(d|l|de|du|des|la|le|les|a|au|aux|en|et)$/.test(m)); return mots.length > 0 && (singulier(simple(v)).some((m) => dico.mots.has(m)) || mots.every((m) => dico.mots.has(m))); };
function uneFaute(a, b) { // une lettre en trop, en moins ou différente
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i);
}
const DESCRIPTIONS = {
  celebrite: /acteur|actrice|chant|music|music|humorist|anim|journal|sport|jou(eu|e)r|joueuse|footbal|cycliste|nageu|judoka|tennis|pilote|réalisat|écrivain|romanci|poète|peintre|sculpt|polit|président|roi|reine|prince|homme|femme|scientif|physicien|mathémat|chimist|philosoph|cuisini|mannequin|danseu|compositeur|pianiste|guitarist|rappeu|personnalité|né en|née en|empereur|général|styliste|couturi|architect|explorat|astronaut|inventeur|vidéaste|influenceu|cinéaste|navigat/i,
  film: /film|série|téléfilm|sitcom|feuilleton|anime|dessin animé|sorti/i, artiste: /chant|music|music|groupe|rappeu|dj|duo|compositeur|interprète|guitarist|boys band|girl group/i, chanson: /chanson|single|titre|morceau|hymne|comptine/i,
  personnage: /personnage|héros|héroïne|fiction|super-héros|dieu|déesse|mytholog|saga/i, marque: /marque|entreprise|société|constructeur|fabricant|groupe|chaîne|enseigne|équipementier|multinationale/i, jeu: /jeu|jouet|console/i
};
// Wikipédia n'est interrogée que pour les noms propres ; sans réponse, la table tranche
async function wikipedia(noms) {
  const titres = [...new Set(noms.flatMap((n) => { const m = n.trim(); return [m[0].toUpperCase() + m.slice(1), m.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, a, b) => a + b.toUpperCase())]; }))].slice(0, 50);
  const trouve = new Map(); if (!titres.length) return trouve;
  const c = new AbortController(), t = setTimeout(() => c.abort(), 5000);
  try {
    const u = new URL('https://fr.wikipedia.org/w/api.php');
    u.search = new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', redirects: 1, prop: 'description', titles: titres.join('|') });
    const q = (await (await fetch(u, { signal: c.signal })).json()).query, vers = {};
    [...(q.normalized || []), ...(q.redirects || [])].forEach((x) => { vers[x.from] = x.to; });
    const pages = Object.fromEntries(q.pages.map((p) => [p.title, p]));
    for (const x of titres) { let y = x, k = 0; while (vers[y] && k++ < 4) y = vers[y]; const p = pages[y]; if (p && !p.missing && !trouve.get(brut(x))?.d) trouve.set(brut(x), { t: p.title, d: p.description || '' }); }
    return trouve;
  } catch { return null; } finally { clearTimeout(t); }
}
// rend { ok: vrai, faux ou null (à trancher), m: motif affiché }
function verifier(v, lettre, c, wiki) {
  const s = simple(v);
  if (!s) return { ok: false, m: '' };
  if (!commence(v, lettre, c)) return { ok: false, m: `Ne commence pas par ${lettre}` };
  if (c.type === 'libre') return { ok: true, m: 'À la table de juger' };
  if (c.type === 'wiki') {
    const w = wiki?.get(brut(v));
    if (!wiki) return { ok: null, m: "Wikipédia n'a pas répondu" };
    if (!w) return { ok: null, m: 'Pas de page à ce nom sur Wikipédia' };
    return DESCRIPTIONS[c.id].test(w.d) ? { ok: true, m: `Wikipédia : ${net(w.d, 70)}` } : { ok: null, m: w.d ? `Wikipédia : ${net(w.d, 70)}` : 'Page Wikipédia trouvée, sens à confirmer' };
  }
  if (c.type === 'prenom' || c.type === 'ville') {
    if (!dico) return { ok: null, m: "Dictionnaire indisponible" };
    const l = c.type === 'ville' ? dico.villes : dico.prenoms, nomme = c.type === 'ville' ? 'Ville connue' : 'Prénom connu';
    return l.has(brut(v)) || l.has(s) || l.has(brut(v).replace(/^st(e?)/, 'saint$1')) ? { ok: true, m: nomme } : { ok: null, m: c.type === 'ville' ? 'Pas dans la liste des villes' : 'Pas dans la liste des prénoms' };
  }
  const l = index[c.id];
  const exact = singulier(s).find((m) => l.has(m)) || (l.has(brut(v)) && brut(v)) || (l.has(s + 's') && s + 's');
  if (exact) return { ok: true, m: 'Reconnu' };
  if (s.length >= 5) for (const [k, x] of l) if (k[0] === s[0] && uneFaute(s, k)) return { ok: dico?.mots.has(s) ? null : true, m: dico?.mots.has(s) ? 'Dans le dictionnaire, catégorie à confirmer' : `À une lettre près : ${x}` };
  if (!dico) return { ok: null, m: 'Dictionnaire indisponible' };
  if (['pays', 'capitale'].includes(c.id)) return { ok: false, m: `Pas dans la liste des ${c.id === 'pays' ? 'pays' : 'capitales'}` };
  return auDico(v) ? { ok: null, m: 'Dans le dictionnaire, catégorie à confirmer' } : { ok: false, m: 'Introuvable au dictionnaire' };
}

// ---------- connexion ----------
const app = initializeApp(config), auth = getAuth(app), db = getFirestore(app);
if (location.hostname === 'localhost') { connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true }); connectFirestoreEmulator(db, 'localhost', 8080); }
const COULEURS = { orange: '#ff5a36', rose: '#ffc2d1', jaune: '#f6cf6b', bleue: '#5b78ff', verte: '#8fe0bd', 'crème': '#fff4dc' };
const VIDE = { so: undefined, joueurs: null, pid: null, points: [], coups: [], buzz: null, ui: {} };
const S = { code: null, vue: 'salon', ...VIDE };
const D = (...c) => doc(db, 'soirees', S.code, ...c), C = (c) => collection(db, 'soirees', S.code, c);
const J = (p) => S.joueurs?.find((j) => j.id === p), nom = (p) => J(p)?.nom || '?';
const estMJ = () => !!S.pid && S.so?.mj === S.pid;
const regl = () => ({ ...REGLAGES, ...S.so?.regl });
const score = (p) => S.points.reduce((t, x) => t + (x.pid === p ? x.n : 0), 0);
const classement = () => (S.joueurs || []).map((j) => ({ ...j, s: score(j.id) })).sort((a, b) => b.s - a.s || a.nom.localeCompare(b.nom));
const maj = (o) => updateDoc(D(), o);
const docs = (s) => s.docs.map((d) => ({ id: d.id, ...d.data() }));

let arrets = [], arretsPerso = [], arretBuzz = null, cleBuzz = '', persoPour = '', inscription = false;
const suivre = (liste, ref, fn) => {
  let arret = () => {}, fini = false;
  const ouvrir = () => { if (!fini) arret = onSnapshot(ref, fn, (err) => { console.warn(err.code); setTimeout(ouvrir, 2500); }); };
  ouvrir(); liste.push(() => { fini = true; arret(); });
};
function fermer() { arrets.forEach((a) => a()); arretsPerso.forEach((a) => a()); arretBuzz?.(); arrets = []; arretsPerso = []; arretBuzz = null; cleBuzz = ''; persoPour = ''; derniereVue = ''; Object.assign(S, VIDE, { ui: {} }); }
function entrer(code) {
  fermer(); S.code = code; mem.ecrire('code', code);
  suivre(arrets, D(), (s) => {
    const avant = S.so?.jeu?.cle, finAvant = S.so?.fini;
    S.so = s.exists() && s.data().type === 'bac' ? s.data() : null;
    const j = S.so?.jeu;
    if (j && j.cle !== avant) { S.vue = 'jeu'; S.ui = {}; navigator.vibrate?.(200); }
    if (!j && avant && S.vue === 'jeu') S.vue = 'salon';
    if (S.so?.fini && !finAvant) { S.vue = 'podium'; navigator.vibrate?.([100, 60, 300]); }
    if (!S.so?.fini && S.vue === 'podium') S.vue = 'salon';
    ecouterBuzz(); peindre(); moteur();
  });
  suivre(arrets, C('joueurs'), (s) => { S.joueurs = docs(s).sort((a, b) => a.ts - b.ts); reconnaitre(); peindre(); moteur(); });
  suivre(arrets, C('points'), (s) => { S.points = docs(s); peindre(); });
}
function reconnaitre() {
  if (inscription) return;
  const p = mem.lire('pid-' + S.code), moi = p && J(p);
  if (moi && moi.uid === auth.currentUser.uid) {
    S.pid = p;
    const qui = `${S.code}/${p}/${estMJ()}`;
    if (persoPour === qui || !S.so) return;
    persoPour = qui; arretsPerso.forEach((a) => a()); arretsPerso = [];
    if (estMJ()) { chargerDico(); suivre(arretsPerso, C('coups'), (s) => { S.coups = docs(s); peindre(); moteur(); }); }
    navigator.wakeLock?.request('screen').catch(() => {});
  } else { if (S.pid && moi) bulle('Votre prénom est maintenant utilisé sur un autre téléphone'); S.pid = null; persoPour = ''; arretsPerso.forEach((a) => a()); arretsPerso = []; }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.pid) navigator.wakeLock?.request('screen').catch(() => {}); });

// ---------- la manche ----------
// Le premier qui a tout rempli crée le document « buzz » : un seul peut le faire, et tous les téléphones l'écoutent.
function ecouterBuzz() {
  const j = S.so?.jeu, cle = j?.phase === 'ecrire' ? j.cle : '';
  if (cle === cleBuzz) return;
  cleBuzz = cle; arretBuzz?.(); arretBuzz = null; S.buzz = null; S.gel = 0;
  if (cle && depart.cle !== cle) depart = { cle, t: Date.now() };
  if (cle) arretBuzz = onSnapshot(D('buzz', cle), (s) => {
    if (!s.exists() || S.buzz) return;
    S.buzz = s.data(); S.gel = Date.now(); navigator.vibrate?.(300);
    peindre(); // les cases se grisent tout de suite, puis la copie part telle quelle
    if (j.part.includes(S.pid)) envoyer(j, true).catch(() => bulle('Copie en attente de réseau'));
    moteur();
  }, () => {});
}
let depart = { cle: '', t: 0 };
const attente = () => Math.max(0, 3 - Math.floor((Date.now() - depart.t) / 1000));
const copie = (j) => { try { return JSON.parse(mem.lire(`copie-${S.code}-${j.cle}`)) || []; } catch { return []; } };
const vus = (j) => S.so.jeu.mode === 'tout' ? j.cats.length : Math.min(j.cats.length, +(mem.lire(`vus-${S.code}-${j.cle}`) || 1));
const coupDe = (j, fini) => ({ cle: j.cle, pid: S.pid, v: JSON.stringify(j.cats.map((_, k) => net(copie(j)[k], 40))), fini, ts: Date.now() });
const envoyer = (j, fini) => setDoc(D('coups', `${j.cle}-${S.pid}`), coupDe(j, fini));
function lancerManche(manche) {
  const r = regl(), alpha = [...LETTRES, ...(r.dur ? DURES : '')], deja = S.so.lettres || [];
  const libres = alpha.filter((l) => !deja.includes(l)), lettre = hasard(libres.length ? libres : alpha);
  // tirage au hasard dans les catégories choisies, en évitant celles déjà sorties tant qu'il en reste
  const vues = S.so.vues || [], neuves = melange(r.cats.filter((c) => !vues.includes(c))), cats = [...neuves, ...melange(r.cats.filter((c) => vues.includes(c)))].slice(0, r.n);
  const suite = neuves.length >= r.n ? [...vues, ...cats] : cats, id = Date.now().toString(36);
  return maj({ lettres: libres.length ? [...deja, lettre] : [lettre], vues: suite, fini: false, jeu: { cle: `${id}-m${manche}`, phase: 'ecrire', manche, sur: r.manches, mode: r.mode, lettre, cats: melange(cats), part: S.joueurs.map((j) => j.id) } });
}
const double = (l, x) => x.ok && l.some((y) => y.p !== x.p && y.ok && simple(y.v) === simple(x.v));
const note = (l, x) => !x.ok ? 0 : double(l, x) ? 5 : 10;
let verrou = false;
async function moteur() {
  const j = S.so?.jeu;
  if (!estMJ() || !j || j.phase !== 'ecrire' || !S.buzz || verrou) return;
  const cs = S.coups.filter((c) => c.cle === j.cle), finis = cs.filter((c) => c.fini).length;
  // on laisse le temps de lire qui a fini, puis on attend les copies cinq secondes au plus
  if (Date.now() - S.gel < (finis < j.part.length ? 5000 : 2500)) return;
  verrou = true;
  try {
    await Promise.race([chargerDico(), new Promise((ok) => setTimeout(ok, 8000))]);
    const cles = j.cats.map((id) => CATS[id]);
    const mots = Object.fromEntries(cs.map((c) => { try { return [c.pid, JSON.parse(c.v)]; } catch { return [c.pid, []]; } }));
    const aChercher = cles.flatMap((c, k) => c.type === 'wiki' ? j.part.map((p) => net(mots[p]?.[k], 40)).filter((v) => brut(v) && commence(v, j.lettre, c)) : []);
    const wiki = await wikipedia(aChercher);
    const rep = cles.map((c, k) => ({ l: j.part.map((p) => { const v = net(mots[p]?.[k], 40); return { p, v, ...verifier(v, j.lettre, c, wiki) }; }) }));
    await maj({ jeu: { ...j, phase: 'corriger', c: 0, rep, premier: S.buzz.stop ? null : S.buzz.pid } });
  } catch (err) { console.error(err); bulle('Petit souci de réseau, on réessaie'); } finally { verrou = false; }
}

// ---------- faux convives, pour essayer seul ----------
let agenda = {};
function robots() {
  const j = S.so?.jeu; if (!S.so?.test || !estMJ() || j?.phase !== 'ecrire') return;
  const deb = agenda[j.cle] ||= { t: Date.now(), fin: 100 + Math.random() * 50, qui: hasard(ROBOTS), rendu: false };
  const mot = (id) => { const c = CATS[id], l = j.lettre.toLowerCase(), pris = c.type === 'liste' ? LISTES[id].filter((x) => simple(x)[0] === l) : dico ? [...(c.type === 'prenom' ? dico.prenoms : c.type === 'ville' ? dico.villes : dico.mots)].filter((x) => x[0] === l) : []; return pris.length ? hasard(pris) : ''; };
  const rendre = (b, part) => setDoc(D('coups', `${j.cle}-${slug(b.nom)}`), { cle: j.cle, pid: slug(b.nom), v: JSON.stringify(j.cats.map((id) => Math.random() < part ? mot(id) : '')), fini: true, ts: Date.now() });
  const ecoule = (Date.now() - deb.t) / 1000;
  if (!S.buzz && ecoule > deb.fin && !deb.fini) { deb.fini = true; rendre(deb.qui, 1).then(() => setDoc(D('buzz', j.cle), { pid: slug(deb.qui.nom), ts: Date.now() })).catch(() => {}); }
  if (S.buzz && !deb.rendu) { deb.rendu = true; ROBOTS.forEach((b) => { if (!(deb.fini && b === deb.qui)) rendre(b, Math.min(.85, .35 + ecoule / 120)).catch(() => {}); }); }
}

// ---------- vues ----------
const tete = (droite = '', retour = 'salon', mot = 'Le salon') => `<div class="tete"><button class="lien" data-a="aller" data-v="${retour}">${mot}</button><span>${f(droite)}</span></div>`;
const pourMJ = (html) => estMJ() ? `<div class="mj"><span>Arbitre</span>${html}<button class="lien" data-a="stop">Abandonner cette manche</button></div>` : '';
const lettreHtml = (l) => `<div class="lettre" aria-label="Lettre ${l}">${l}</div>`;
const CRAYONS = `<svg class="verres" aria-hidden="true" viewBox="0 0 390 230"><rect width="390" height="230" fill="#f6cf6b"/><circle cx="195" cy="290" r="215" fill="#ffdf8f"/>
<g font-family="Dela Gothic One,Arial Black,sans-serif" text-anchor="middle"><g transform="rotate(-11 92 112)"><rect x="40" y="60" width="104" height="104" rx="22" fill="#b8321a"/><rect x="40" y="52" width="104" height="104" rx="22" fill="#ff5a36"/><text x="92" y="128" font-size="68" fill="#1c1410">B</text></g><g transform="rotate(5 196 96)"><rect x="144" y="46" width="104" height="104" rx="22" fill="#d9c49a"/><rect x="144" y="38" width="104" height="104" rx="22" fill="#fff4dc"/><text x="196" y="114" font-size="68" fill="#1c1410">A</text></g><g transform="rotate(13 300 116)"><rect x="248" y="64" width="104" height="104" rx="22" fill="#d98ba0"/><rect x="248" y="56" width="104" height="104" rx="22" fill="#ffc2d1"/><text x="300" y="132" font-size="68" fill="#1c1410">C</text></g></g>
<g transform="rotate(-24 196 188)"><path d="M110 180h140v18H110z" fill="#0e3a2d"/><path d="M110 189h140v9H110z" fill="#1c1410" opacity=".2"/><path d="M250 180l26 9-26 9z" fill="#fff4dc"/><path d="M267 186l9 3-9 3z" fill="#1c1410"/><path d="M96 180h14v18H96z" fill="#ff5a36"/></g>
<path d="M0 204c70 22 130 24 195 8s130-14 195 6v14H0z" fill="#2340d8"/></svg>`;
const V = {
  porte: () => ['bleu', `${CRAYONS}<h1>Baccalauréat</h1><p>Une lettre, des catégories surprises, et le dictionnaire pour arbitre.</p>
    <div class="carte"><label for="code">J'ai un code de partie</label><input id="code" autocapitalize="characters" autocomplete="off" maxlength="5" placeholder="ABCDE"><button class="b" data-a="codeEntrer">Entrer</button></div>
    <div class="carte"><b>J'organise la partie</b><label for="hote">Mon prénom<input id="hote" autocomplete="off" maxlength="20" value="${e(mem.lire('hote') || '')}"></label><button class="b" data-a="creer">Créer la partie</button><button class="b vide" data-a="essai">Essayer seul, avec de faux joueurs</button></div>`],
  perdu: () => ['bleu', `<div class="attente" style="display:grid;gap:16px"><h1>Partie introuvable</h1><p>Le code ${e(S.code)} ne correspond à aucune partie.</p><button class="b jaune" data-a="quitter">Revenir à l'accueil</button></div>`],
  accueil() {
    const c = S.ui.coul || 'rose';
    return ['bleu', `${CRAYONS}<h1>Baccalauréat</h1><label for="autre">Votre prénom<input id="autre" autocomplete="off" maxlength="20"></label>
    ${S.joueurs.length ? `<p class="petit">Déjà là : ${S.joueurs.map((j) => e(j.nom)).join(', ')}. Si vous changez de téléphone, retapez le même prénom.</p>` : ''}
    <h2>Votre couleur</h2><div class="couleurs">${Object.entries(COULEURS).map(([k, v]) => `<button aria-label="Couleur ${k}" aria-pressed="${k === c}" class="${k === c ? 'oui' : ''}" style="background:${v}" data-a="coul" data-c="${k}"></button>`).join('')}</div>
    <button class="b jaune bas" data-a="rejoindre">Rejoindre la partie</button>`];
  },
  salon() {
    const cl = classement(), lien = `${location.origin}${location.pathname}?s=${S.code}`, j = S.so.jeu, r = regl();
    let qr = ''; if (estMJ() && !j) { const q = qrcode(0, 'M'); q.addData(lien); q.make(); qr = `<div class="carte"><b>Pour rejoindre : code ${S.code}</b><div class="qr">${q.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div><button class="b vide" data-a="partager" data-l="${e(lien)}">Envoyer le lien</button></div>`; }
    const joue = S.points.length > 0;
    return ['bleu', `<h1>${joue ? 'Le classement' : 'On attend tout le monde'}</h1>
    ${j ? `<button class="tuile" style="background:#fff4dc;color:#1c1410" data-a="aller" data-v="jeu"><span><b>Manche ${j.manche} en cours</b></span><span>Rejoindre</span></button>` : ''}
    <div>${cl.map((x, i) => `<div class="rang ${x.id === S.pid ? 'moi' : ''}"><span>${joue ? `${i + 1}. ` : ''}${e(x.nom)}</span><span>${joue ? pluriel(x.s, 'point') : 'Prêt'}</span></div>`).join('')}</div>
    ${estMJ() ? `${qr}${j ? '' : `<div class="carte"><b>${pluriel(r.manches, 'manche')} de ${r.n} catégories</b><p class="petit">Tirées au sort parmi ${r.cats.length} catégories choisies, ${r.mode === 'une' ? 'dévoilées une par une' : 'dévoilées toutes ensemble'}.</p><button class="b vide" data-a="aller" data-v="reglages">Choisir les catégories</button></div>
      <button class="b jaune bas" data-a="commencer">${joue ? 'Nouvelle partie' : `Commencer à ${S.joueurs.length}`}</button>${S.so.test ? '' : '<button class="lien" data-a="effacer">Effacer la partie et les réponses</button>'}`}` : `<p class="petit bas">${e(nom(S.so.mj))} lance la partie. Gardez cette page ouverte.</p>`}`];
  },
  reglages() {
    const r = regl();
    const choix = (nomR, vals) => `<div class="cats">${vals.map(([v, t]) => `<button class="cat ${r[nomR] === v ? 'oui' : ''}" aria-pressed="${r[nomR] === v}" data-a="regler" data-k="${nomR}" data-x='${JSON.stringify(v)}'>${t}</button>`).join('')}</div>`;
    return ['menthe', `${tete(`${r.cats.length} choisies`)}<h1>Les catégories</h1><p>Choisissez-en beaucoup : le tirage au sort décide lesquelles sortent, et dans quel ordre.</p>
    ${Object.entries(GROUPES).map(([g, l]) => { const tout = l.every((c) => r.cats.includes(c[0])); return `<div class="tete" style="margin-bottom:-8px"><h2>${g}</h2><button class="lien" data-a="groupe" data-g="${e(g)}">${tout ? 'Tout retirer' : 'Tout choisir'}</button></div>${g === 'Culture' ? '<p class="petit">Vérifiées sur Wikipédia, la table tranche souvent.</p>' : g === 'Pour rire' ? '<p class="petit">Pas de dictionnaire ici : la table juge.</p>' : ''}<div class="cats">${l.map(([id, n]) => `<button class="cat ${r.cats.includes(id) ? 'oui' : ''}" aria-pressed="${r.cats.includes(id)}" data-a="cat" data-c="${id}">${f(n)}</button>`).join('')}</div>`; }).join('')}
    <h2>Catégories par manche</h2>${choix('n', [4, 5, 6, 7, 8].map((x) => [x, x]))}
    <h2>Nombre de manches</h2>${choix('manches', [3, 5, 8, 10].map((x) => [x, x]))}
    <h2>Comment elles arrivent</h2>${choix('mode', [['une', 'Une par une'], ['tout', 'Toutes ensemble']])}<p class="petit">${r.mode === 'une' ? 'Chacun découvre la catégorie suivante quand il le demande. On peut passer et revenir.' : 'Tout s\'affiche en même temps que la lettre.'}</p>
    <h2>Lettres K, Q, U, W, X, Y, Z</h2>${choix('dur', [[false, 'Sans'], [true, 'Avec']])}
    <button class="b bas" data-a="aller" data-v="salon">C'est bon</button>`];
  },
  jeu() { const j = S.so.jeu; return j ? this[j.phase](j) : this.salon(); },
  ecrire(j) {
    const dedans = j.part.includes(S.pid), haut = tete(`Manche ${j.manche} sur ${j.sur}`), gel = !!S.buzz;
    if (!gel && attente()) return ['bleu', `${haut}<div class="compte" role="timer">${attente()}</div><p style="text-align:center;margin-bottom:auto">Préparez vos pouces</p>`];
    const n = vus(j), reste = j.cats.length - n;
    const stop = gel ? `<div class="carte sombre" role="alert"><p class="gros" style="font-size:22px">${S.buzz.stop ? 'Stop !' : S.buzz.pid === S.pid ? 'Vous avez tout rempli !' : `${e(nom(S.buzz.pid))} a tout rempli !`}</p><p>${estMJ() ? 'Je ramasse les copies et je vérifie.' : 'Stylos levés. On ramasse les copies et on vérifie.'}</p></div>` : '';
    return [`ciel${gel ? ' gele' : ''}`, `${haut}<div class="entete">${lettreHtml(j.lettre)}<div><b>Tout commence par ${j.lettre}</b><p class="petit">${j.mode === 'une' && !gel && dedans ? `Catégorie ${n} sur ${j.cats.length}` : `${j.cats.length} catégories`}</p></div></div>${stop}
    ${!dedans ? '<p>La manche a commencé sans vous. Vous jouerez la prochaine !</p>' : `${j.cats.slice(0, n).map((c, k) => `<label for="c${k}">${f(CATS[c].n)}<input id="c${k}" data-case="${k}" maxlength="40" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="${j.lettre}…" ${gel ? 'disabled' : ''}></label>`).join('')}
    ${gel ? '' : reste ? `<button class="b" data-a="suivante">Catégorie suivante</button><p class="petit">Une idée qui manque ? Passez, vous pourrez y revenir.</p>` : '<button class="b feu" data-a="finir">J\'ai tout rempli !</button><p class="petit">Le premier qui valide bloque aussitôt les cases des autres.</p>'}`}
    ${gel ? '' : pourMJ('<button class="b vide" data-a="couper">Arrêter la manche maintenant</button>')}`];
  },
  corriger(j) {
    const c = CATS[j.cats[j.c]], l = j.rep[j.c].l, mj = estMJ(), reste = l.filter((x) => x.ok === null).length;
    return ['ciel', `${tete(`Catégorie ${j.c + 1} sur ${j.cats.length}`)}<div class="entete">${lettreHtml(j.lettre)}<h1 style="font-size:24px">${f(c.n)}</h1></div>
    <div class="carte" style="gap:0">${l.map((x, k) => `<div class="rep ${x.ok === null ? 'douteux' : ''}"><span><span class="petit">${e(nom(x.p))}</span><br><b class="${x.ok === false && x.v ? 'non' : ''}">${x.v ? f(x.v) : 'Rien'}</b>${x.v ? `<br><span class="motif">${f(x.t === undefined ? x.m : x.t ? 'Accepté par la table' : 'Refusé par la table')}</span>` : ''}</span>
      ${!mj || !x.v ? `<b>${x.ok === null ? '?' : note(l, x)}</b>` : x.ok === null ? `<span class="choix"><button class="juge oui" data-a="juge" data-k="${k}" data-o="1">Oui</button><button class="juge" data-a="juge" data-k="${k}" data-o="0">Non</button></span>` : `<button class="juge ${x.ok ? 'oui' : ''}" aria-label="${x.ok ? 'Accepté, toucher pour refuser' : 'Refusé, toucher pour accepter'}" data-a="juge" data-k="${k}" data-o="${x.ok ? 0 : 1}">${x.ok ? note(l, x) : 'Refusé'}</button>`}</div>`).join('')}</div>
    <p class="petit">${reste ? (mj ? 'En jaune : la table tranche. Touchez Oui ou Non.' : 'En jaune : le dictionnaire hésite, à vous de trancher à voix haute.') : "Réponse unique : 10. La même que quelqu'un d'autre : 5."}</p>
    ${pourMJ(`<p class="petit">Une contestation ? Touchez une note pour changer la décision.</p><button class="b" data-a="avancer" ${reste ? 'disabled' : ''}>${reste ? `Encore ${pluriel(reste, 'réponse')} à trancher` : j.c + 1 < j.cats.length ? 'Catégorie suivante' : 'Voir le résultat'}</button>`)}`];
  },
  resultat(j) {
    const l = Object.entries(j.notes).sort((a, b) => b[1] - a[1]), g = l.filter((x) => x[1] === l[0][1]), cl = classement();
    return ['ciel', `${tete(`Manche ${j.manche} sur ${j.sur}`)}<h1>${!l[0][1] ? 'Personne ne marque' : g.length > 3 ? `${g.length} ex æquo en tête` : `${g.map((x) => e(nom(x[0]))).join(' et ')} ${g.length > 1 ? 'gagnent' : 'gagne'} la manche`}</h1>
    <div class="carte" style="gap:0">${cl.map((x, i) => `<div class="rep"><span><b>${i + 1}. ${e(x.nom)}</b><br><span class="petit">${j.notes[x.id] === undefined ? 'Absent de cette manche' : `+${j.notes[x.id]} dans la manche`}</span></span><b>${pluriel(x.s, 'point')}</b></div>`).join('')}</div>
    ${estMJ() ? `<button class="b bas" data-a="manche">${j.manche < j.sur ? 'Manche suivante' : 'Voir le podium'}</button>${j.manche < j.sur ? '<button class="lien" data-a="terminer">Terminer la partie ici</button>' : ''}` : `<p class="petit bas">${e(nom(S.so.mj))} lance la suite.</p>`}`];
  },
  podium() {
    const c = classement(), ex = c.filter((j) => j.s === c[0]?.s);
    const marche = (j, k, h, fond) => j ? `<div>${e(j.nom)}<div style="height:${h}px;background:${fond};color:#1c1410"><span class="gros">${k}</span>${j.s} pts</div></div>` : '<div></div>';
    return ['orange', `${tete()}<h1>${ex.length > 1 ? `${ex.map((j) => e(j.nom)).join(' et ')}, reçus avec mention` : `${e(c[0]?.nom)}, mention très bien`}</h1>
    <div class="podium">${marche(c[1], 2, 120, '#ffc2d1')}${marche(c[0], 1, 170, '#f6cf6b')}${marche(c[2], 3, 92, '#fff4dc')}</div>
    <div class="carte verte" style="margin-top:-16px;border-radius:0 0 20px 20px;gap:0">${c.slice(3).map((j, i) => `<div class="rang ${j.id === S.pid ? 'moi' : ''}"><span>${i + 4}. ${e(j.nom)}</span><span>${pluriel(j.s, 'point')}</span></div>`).join('') || '<p>Merci d\'avoir joué.</p>'}</div>
    ${estMJ() ? '<button class="b bas" data-a="commencer">Rejouer, compteurs à zéro</button>' : ''}`];
  }
};

// ---------- peinture ----------
let dernier = '', derniereVue = '';
function peindre() {
  if (!auth.currentUser) return;
  let v = S.vue;
  if (!S.code) v = 'porte'; else if (S.so === undefined || !S.joueurs) return; else if (S.so === null) v = 'perdu'; else if (!S.pid) v = 'accueil';
  if (v === 'reglages' && !estMJ()) v = 'salon';
  let cl, html;
  try { [cl, html] = V[v](); } catch (err) { console.error(err); return; }
  if (S.so?.test && S.pid) html = `<div class="essai"><b>Partie d'essai</b><button data-a="finEssai">Terminer</button></div>${html}`;
  html = html.replace(/ ([?!:»])(?=[\s<])/g, '\u00a0$1');
  if (html === dernier && $('#ecran').className === cl) return;
  const j = S.so?.jeu, el = $('#ecran'), cle = v + (v === 'jeu' && j ? j.cle + j.phase + (j.c ?? '') : ''), meme = cle === derniereVue;
  const garde = {}, actif = document.activeElement?.id; let sel;
  if (meme) { el.querySelectorAll('input').forEach((i) => { garde[i.id] = i.value; }); if (garde[actif] !== undefined) sel = [document.activeElement.selectionStart, document.activeElement.selectionEnd]; }
  el.className = cl; el.innerHTML = html; dernier = html; derniereVue = cle;
  document.body.style.background = getComputedStyle(el).backgroundColor;
  for (const id in garde) { const i = document.getElementById(id); if (i) i.value = garde[id]; }
  if (j) { const c = copie(j); el.querySelectorAll('[data-case]').forEach((i) => { if (!i.value) i.value = c[i.dataset.case] || ''; }); }
  const i = meme && sel && document.getElementById(actif);
  if (i && !i.disabled) { i.focus({ preventScroll: true }); try { i.setSelectionRange(...sel); } catch { /* sans sélection */ } }
  if (!meme || cl.includes('gele')) window.scrollTo(0, 0);
}
const alerter = (html) => { $('#alerte').innerHTML = html; };
let suite;
function confirmer(texte, oui, fn) { suite = fn; alerter(`<div class="carte" role="alertdialog" aria-label="Confirmation"><p>${f(texte)}</p><button class="b" data-a="oui">${f(oui)}</button><button class="b vide" data-a="non">Annuler</button></div>`); }

// ---------- actions ----------
const val = (id) => document.getElementById(id)?.value || '';
const nouveauCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (x) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[x % 24]).join('');
async function creer(n, test) {
  const code = nouveauCode(), uid = auth.currentUser.uid, t = Date.now(), b = writeBatch(db), avant = mem.lire('regl');
  let r = REGLAGES; try { r = { ...REGLAGES, ...JSON.parse(avant) }; r.cats = r.cats.filter((c) => CATS[c]); } catch { /* premiers réglages */ }
  b.set(doc(db, 'soirees', code), { type: 'bac', mj: slug(n), cree: t, regl: r, jeu: null, fini: false, test });
  b.set(doc(db, 'soirees', code, 'joueurs', slug(n)), { nom: n, coul: 'jaune', uid, ts: t });
  if (test) ROBOTS.forEach((x, i) => b.set(doc(db, 'soirees', code, 'joueurs', slug(x.nom)), { ...x, uid, ts: t + i + 1, robot: true }));
  await b.commit();
  mem.ecrire('hote', n); mem.ecrire('pid-' + code, slug(n)); S.vue = 'salon'; history.replaceState(null, '', '?s=' + code); entrer(code);
}
async function vider() {
  for (const c of ['points', 'coups', 'buzz']) await Promise.all((await getDocs(C(c))).docs.map((x) => deleteDoc(x.ref)));
  await Promise.all(S.joueurs.filter((j) => j.id !== S.pid).map((j) => deleteDoc(D('joueurs', j.id))));
  await deleteDoc(D()); A.quitter();
}
async function regler(o) { const r = { ...regl(), ...o }; mem.ecrire('regl', JSON.stringify(r)); await maj({ regl: r }); }
async function sinscrire(n, reprise) {
  const p = slug(n), uid = auth.currentUser.uid; inscription = true;
  try { if (reprise) await updateDoc(D('joueurs', p), { uid }); else await setDoc(D('joueurs', p), { nom: n, coul: S.ui.coul || 'rose', uid, ts: Date.now() }); } finally { inscription = false; }
  mem.ecrire('pid-' + S.code, p); S.vue = S.so.jeu ? 'jeu' : 'salon'; reconnaitre(); peindre();
}
const A = {
  aller: (d) => { S.vue = d.v; S.ui = {}; peindre(); },
  oui: () => { const fn = suite; suite = null; alerter(''); return fn?.(); },
  non: () => { suite = null; alerter(''); },
  codeEntrer: () => { const c = val('code').trim().toUpperCase(); if (c.length < 5) return bulle('Le code fait cinq lettres'); entrer(c); },
  quitter: () => { fermer(); S.code = null; mem.ecrire('code', ''); history.replaceState(null, '', location.pathname); peindre(); },
  creer: () => { const n = net(val('hote'), 20); return slug(n) ? creer(n, false) : bulle('Il me faut votre prénom'); },
  essai: () => { const n = net(val('hote'), 20); return slug(n) ? creer(n, true) : bulle('Il me faut votre prénom'); },
  finEssai: () => confirmer("Terminer l'essai ? Il sera effacé.", 'Terminer', vider),
  effacer: () => confirmer('Effacer la partie, les scores et les réponses, pour tout le monde ?', 'Tout effacer', vider),
  coul: (d) => { S.ui.coul = d.c; peindre(); },
  rejoindre() {
    const n = net(val('autre'), 20); if (!slug(n)) return bulle('Il me faut votre prénom');
    return J(slug(n)) ? confirmer(`${n} joue déjà sur un téléphone. C'est bien vous, sur un nouvel appareil ?`, "Oui, c'est moi", () => sinscrire(n, true)) : sinscrire(n, false);
  },
  partager: async (d) => { try { if (navigator.share) await navigator.share({ title: 'Baccalauréat', url: d.l }); else { await navigator.clipboard.writeText(d.l); bulle('Lien copié'); } } catch { /* partage annulé */ } },
  cat: (d) => { const c = regl().cats; return regler({ cats: c.includes(d.c) ? c.filter((x) => x !== d.c) : [...c, d.c] }); },
  groupe: (d) => { const l = GROUPES[d.g].map((c) => c[0]), c = regl().cats, tout = l.every((x) => c.includes(x)); return regler({ cats: tout ? c.filter((x) => !l.includes(x)) : [...new Set([...c, ...l])] }); },
  regler: (d) => regler({ [d.k]: JSON.parse(d.x) }),
  async commencer() {
    const r = regl(); if (S.joueurs.length < 2) return bulle('Il faut être au moins deux');
    if (r.cats.length < r.n) { bulle(`Choisissez au moins ${r.n} catégories`); return A.aller({ v: 'reglages' }); }
    await Promise.all(S.points.map((p) => deleteDoc(D('points', p.id)))); return lancerManche(1);
  },
  suivante() {
    const j = S.so.jeu, n = vus(j); if (n >= j.cats.length) return;
    mem.ecrire(`vus-${S.code}-${j.cle}`, n + 1); peindre(); document.getElementById('c' + n)?.focus();
    envoyer(j, false).catch(() => {}); // sauvegarde en ligne, au cas où le téléphone s'endort
  },
  async finir() {
    const j = S.so.jeu, c = copie(j); if (S.buzz) return;
    const vide = j.cats.findIndex((_, k) => !brut(c[k])); if (vide >= 0) { document.getElementById('c' + vide)?.focus(); return bulle('Il reste une case vide'); }
    const faux = j.cats.findIndex((id, k) => !commence(c[k], j.lettre, CATS[id])); if (faux >= 0) { document.getElementById('c' + faux)?.focus(); return bulle(`« ${net(c[faux], 24)} » ne commence pas par ${j.lettre}`); }
    const b = writeBatch(db); b.set(D('coups', `${j.cle}-${S.pid}`), coupDe(j, true)); b.set(D('buzz', j.cle), { pid: S.pid, ts: Date.now() });
    try { await b.commit(); } catch (err) { if (!S.buzz && err.code !== 'permission-denied') throw err; /* quelqu'un a été plus rapide */ }
  },
  couper: () => confirmer('Arrêter la manche pour tout le monde ? Les copies sont ramassées comme elles sont.', 'Arrêter', () => setDoc(D('buzz', S.so.jeu.cle), { pid: S.pid, stop: true, ts: Date.now() }).catch(() => {})),
  juge(d) { const j = S.so.jeu, rep = structuredClone(j.rep), x = rep[j.c].l[d.k]; x.ok = d.o === '1'; x.t = x.ok; return maj({ 'jeu.rep': rep }); },
  async avancer() {
    const j = S.so.jeu; if (j.rep[j.c].l.some((x) => x.ok === null)) return;
    if (j.c + 1 < j.cats.length) return maj({ 'jeu.c': j.c + 1 });
    const notes = Object.fromEntries(j.part.map((p) => [p, 0])); j.rep.forEach(({ l }) => l.forEach((x) => { notes[x.p] += note(l, x); }));
    const b = writeBatch(db); Object.entries(notes).forEach(([pid, n]) => b.set(D('points', `${j.cle}-${pid}`), { pid, n, cat: 'bac', t: '', ts: Date.now() }));
    b.update(D(), { jeu: { ...j, phase: 'resultat', notes, rep: null, c: null } }); return b.commit();
  },
  manche: () => { const j = S.so.jeu; return j.manche < j.sur ? lancerManche(j.manche + 1) : maj({ jeu: null, fini: true }); },
  terminer: () => confirmer('Terminer la partie maintenant et afficher le podium ?', 'Afficher le podium', () => maj({ jeu: null, fini: true })),
  stop: () => confirmer("Abandonner cette manche ? Elle ne comptera pas.", 'Abandonner', () => maj({ jeu: null }))
};
const recents = {};
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-a]'); if (!b || b.disabled) return;
  const a = b.dataset.a, k = a + JSON.stringify(b.dataset);
  if (['creer', 'essai', 'rejoindre', 'commencer', 'manche', 'avancer', 'partager'].includes(a)) { if (Date.now() - (recents[k] || 0) < 700) return; recents[k] = Date.now(); }
  try { await A[a](b.dataset); } catch (err) { console.error(a, err); bulle(err.code === 'permission-denied' ? 'Action refusée : rouvrez la page' : 'Le réseau hésite, réessayez'); }
});
document.addEventListener('input', (ev) => {
  const k = ev.target.dataset?.case, j = S.so?.jeu; if (k === undefined || !j || S.buzz) return;
  const c = copie(j); c[k] = ev.target.value; mem.ecrire(`copie-${S.code}-${j.cle}`, JSON.stringify(Array.from(c, (x) => x || '')));
});
// touche Entrée : case vide suivante, sinon nouvelle catégorie, sinon validation
document.addEventListener('keydown', (ev) => {
  const k = ev.target.dataset?.case; if (ev.key !== 'Enter' || k === undefined || S.buzz) return;
  ev.preventDefault(); const j = S.so.jeu, n = vus(j), c = copie(j);
  for (let i = +k + 1; i < n; i++) if (!brut(c[i])) return document.getElementById('c' + i).focus();
  if (n < j.cats.length) A.suivante(); else A.finir().catch(() => bulle('Le réseau hésite, réessayez'));
});
setInterval(() => { if (S.so?.jeu?.phase !== 'ecrire') return; if (S.vue === 'jeu' && Date.now() - depart.t < 4500) peindre(); robots(); if (S.buzz) moteur(); }, 250);

// ---------- départ ----------
let refus = '';
auth.authStateReady().then(() => auth.currentUser || signInAnonymously(auth)).catch((err) => { refus = err.code; }).then(async () => {
  await auth.authStateReady();
  if (!auth.currentUser) { $('#ecran').innerHTML = `<p class="attente">Connexion impossible (${e(refus)}). Vérifiez le réseau, puis rechargez la page.</p>`; return; }
  const code = (new URLSearchParams(location.search).get('s') || mem.lire('code') || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  if (code) entrer(code); else peindre();
});
