import { initializeApp } from './firebase-app.js';
import { getAuth, signInAnonymously, connectAuthEmulator } from './firebase-auth.js';
import { getFirestore, connectFirestoreEmulator, doc, collection, setDoc, updateDoc, addDoc, getDoc, getDocs, deleteDoc, onSnapshot, query, where, writeBatch } from './firebase-firestore.js';
import qrcode from './qrcode.js';
import { config } from './config.js';
import { MISSIONS, SABOTAGES, QUESTIONS_ECRIT, MOTS, IDEES_ANECDOTES, QUIZ } from './donnees.js';
import { MORCEAUX, THEMES, CLASSIQUES, DROLES, LETTRES, ROBOTS, REPONSES_ROBOTS, MOTS_ROBOTS } from './extras.js';

// ---------- outils ----------
const $ = (s) => document.querySelector(s);
const e = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// espaces insécables avant ? ! : ; » et après «
const f = (t) => e(t).replace(/ ([?!:;»…])/g, '\u00a0$1').replace(/« /g, '«\u00a0');
const melange = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const hasard = (a) => a[Math.floor(Math.random() * a.length)];
const slug = (n) => n.trim().toLowerCase().normalize('NFD').replace(/[^a-z0-9]/g, '').slice(0, 24);
const net = (t, n = 200) => String(t || '').trim().replace(/\s+/g, ' ').slice(0, n);
const mem = { lire(k) { try { return localStorage.getItem('am-' + k); } catch { return null; } }, ecrire(k, v) { try { localStorage.setItem('am-' + k, v); } catch { /* navigation privée */ } } };
const ident = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
let minuterie;
function bulle(t) { const b = $('#bulle'); b.textContent = t; b.classList.add('oui'); clearTimeout(minuterie); minuterie = setTimeout(() => b.classList.remove('oui'), 3200); }
const pluriel = (n, mot) => `${n} ${mot}${Math.abs(n) > 1 ? 's' : ''}`;

// ---------- connexion ----------
const app = initializeApp(config);
const auth = getAuth(app);
const db = getFirestore(app);
if (location.hostname === 'localhost') { connectAuthEmulator(auth, 'http://localhost:9099', { disableWarnings: true }); connectFirestoreEmulator(db, 'localhost', 8080); }

const COULEURS = { orange: '#ff5a36', rose: '#ffc2d1', jaune: '#f6cf6b', bleue: '#5b78ff', verte: '#8fe0bd', 'crème': '#fff4dc' };
const S = { code: null, pid: null, so: undefined, joueurs: null, points: [], secret: null, accus: [], indices: [], mesq: [], coups: [], questions: [], buzz: null, vue: 'salon', ui: {} };
const D = (...c) => doc(db, 'soirees', S.code, ...c);
const C = (c) => collection(db, 'soirees', S.code, c);
const J = (p) => S.joueurs?.find((j) => j.id === p);
const nom = (p) => J(p)?.nom || '?';
const estMJ = () => !!S.pid && S.so?.mj === S.pid;
const score = (p) => S.points.reduce((t, x) => t + (x.pid === p ? x.n : 0), 0);
const classement = () => (S.joueurs || []).map((j) => ({ ...j, s: score(j.id) })).sort((a, b) => b.s - a.s || a.nom.localeCompare(b.nom));
const maj = (o) => updateDoc(D(), o);
const point = (id, pid, n, cat, t = '') => setDoc(D('points', id), { pid, n, cat, t, ts: Date.now() });
const joue = (cle) => mem.lire(`coup-${S.code}-${cle}`);
async function coup(cle, v) { mem.ecrire(`coup-${S.code}-${cle}`, String(v)); await setDoc(D('coups', `${cle}-${S.pid}`), { cle, pid: S.pid, v, ts: Date.now() }); }

let arrets = [], arretsPerso = [], arretBuzz = null, cleBuzz = '', persoPour = '';
const suivre = (liste, ref, fn) => {
  let arret = () => {}, fini = false;
  // si l'écoute tombe (droits pas encore à jour, coupure), on la relance
  const ouvrir = () => { if (!fini) arret = onSnapshot(ref, fn, (err) => { console.warn(err.code); setTimeout(ouvrir, 2500); }); };
  ouvrir(); liste.push(() => { fini = true; arret(); });
};
const docs = (s) => s.docs.map((d) => ({ id: d.id, ...d.data() }));

function entrer(code) {
  arrets.forEach((a) => a()); arrets = [];
  arretsPerso.forEach((a) => a()); arretsPerso = []; persoPour = ''; arretBuzz?.(); arretBuzz = null; cleBuzz = '';
  derniereVue = ''; // nouvelle soirée : on repart en haut de l'écran
  Object.assign(S, { code, so: undefined, joueurs: null, pid: null, points: [], secret: null, accus: [], indices: [], mesq: [], coups: [], questions: [], buzz: null, ui: {} });
  mem.ecrire('code', code);
  suivre(arrets, D(), (s) => {
    const avant = S.so?.jeu?.id, avantP = S.so?.podium;
    S.so = s.exists() ? s.data() : null;
    const j = S.so?.jeu;
    if (j && j.id !== avant) { S.vue = 'jeu'; S.ui = {}; navigator.vibrate?.(200); }
    if (!j && avant && S.vue === 'jeu') S.vue = 'classement';
    if (S.so?.podium && !avantP) { S.vue = 'podium'; navigator.vibrate?.([100, 60, 300]); }
    if (!S.so?.podium && avantP && S.vue === 'podium') S.vue = 'salon';
    if (j?.type !== 'blind') son.pause(); else if (estMJ()) preparer(j);
    ecouterBuzz(); peindre(); rendreCopie(); moteur();
  });
  suivre(arrets, C('joueurs'), (s) => {
    S.joueurs = docs(s).sort((a, b) => a.ts - b.ts);
    reconnaitre(); peindre(); moteur();
  });
  suivre(arrets, C('points'), (s) => { S.points = docs(s).sort((a, b) => b.ts - a.ts); peindre(); });
  suivre(arrets, C('indices'), (s) => { S.indices = docs(s).sort((a, b) => a.ts - b.ts); peindre(); });
  suivre(arrets, C('accusations'), (s) => {
    for (const c of s.docChanges()) {
      const a = c.doc.data();
      if (c.type === 'modified' && a.de === S.pid && a.statut !== 'attente') bulle(a.statut === 'vrai' ? `Bien vu ! ${nom(a.contre)} avoue : +2 points` : `Raté, ${nom(a.contre)} est innocent sur ce coup : −1 point`);
    }
    S.accus = docs(s); alerter(); peindre();
  });
}

let inscription = false; // vrai tant que le serveur n'a pas confirmé le prénom
function reconnaitre() {
  if (inscription) return;
  const p = mem.lire('pid-' + S.code);
  const moi = p && J(p);
  if (moi && moi.uid === auth.currentUser.uid) { S.pid = p; ecouterPerso(); }
  else if (S.pid && moi) { S.pid = null; persoPour = ''; arretsPerso.forEach((a) => a()); arretsPerso = []; bulle('Votre prénom est maintenant utilisé sur un autre téléphone'); }
  else S.pid = null;
}

function ecouterPerso() {
  const qui = `${S.code}/${S.pid}/${estMJ()}`;
  if (persoPour === qui || !S.so) return;
  persoPour = qui; arretsPerso.forEach((a) => a()); arretsPerso = [];
  suivre(arretsPerso, D('secrets', S.pid), (s) => {
    S.secret = s.exists() ? s.data() : {};
    if (!S.secret.mission && !s.metadata.fromCache) nouvelleMission();
    peindre();
  });
  if (estMJ()) {
    suivre(arretsPerso, C('coups'), (s) => { S.coups = docs(s).sort((a, b) => a.ts - b.ts); peindre(); moteur(); });
    suivre(arretsPerso, C('questions'), (s) => { S.questions = docs(s); peindre(); });
  }
  suivre(arretsPerso, query(C('questions'), where('uid', '==', auth.currentUser.uid)), (s) => { S.mesq = docs(s).filter((q) => q.pid === S.pid); peindre(); });
  try { navigator.wakeLock?.request('screen').catch(() => {}); } catch { /* sans effet */ }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.pid) navigator.wakeLock?.request('screen').catch(() => {}); });

function ecouterBuzz() {
  const j = S.so?.jeu;
  const cle = ['quiz', 'blind'].includes(j?.type) && j.phase === 'question' ? j.cle : '';
  if (cle === cleBuzz) return;
  cleBuzz = cle; arretBuzz?.(); arretBuzz = null; S.buzz = null; S.ui.rep = false;
  if (cle) arretBuzz = onSnapshot(D('buzz', cle), (s) => {
    const neuf = !S.buzz && s.exists();
    S.buzz = s.exists() ? s.data() : null;
    if (neuf) son.pause(); // la musique s'arrête au premier buzz
    if (neuf) navigator.vibrate?.(S.buzz.pid === S.pid ? 300 : 60);
    peindre();
  }, () => {});
}

// ---------- missions ----------
async function nouvelleMission() {
  const rang = Math.max(0, S.joueurs.findIndex((j) => j.id === S.pid));
  const n = (S.secret?.tirees || 0);
  // chacun avance dans sa propre tranche du paquet : pas de doublon entre convives tant qu'elle n'est pas épuisée
  const pas = Math.max(10, S.so.convives?.length || 0);
  const i = (rang + n * pas) % MISSIONS.length;
  const presents = S.joueurs.length >= 4 ? S.joueurs.map((j) => j.nom) : (S.so.convives || []);
  const autres = presents.filter((x) => slug(x) !== S.pid && x !== S.secret?.mission?.c);
  const c = hasard(autres.length ? autres : ['votre voisin']);
  await setDoc(D('secrets', S.pid), { tirees: n + 1, mission: { c, t: MISSIONS[i].replaceAll('{c}', c) } }, { merge: true });
}

// ---------- saboteur ----------
const CRITERES = [
  ['a un prénom de six lettres ou plus', (j) => slug(j.nom).length >= 6], ['a un prénom de six lettres ou moins', (j) => slug(j.nom).length <= 6],
  ['a un E dans son prénom', (j) => slug(j.nom).includes('e')], ['a un A dans son prénom', (j) => slug(j.nom).includes('a')],
  ['a un I dans son prénom', (j) => slug(j.nom).includes('i')], ['a un R dans son prénom', (j) => slug(j.nom).includes('r')],
  ["a un prénom qui finit par un E", (j) => slug(j.nom).endsWith('e')], ['a un prénom qui ne finit pas par un E', (j) => !slug(j.nom).endsWith('e')],
  ['a un prénom qui commence entre A et J', (j) => slug(j.nom)[0] <= 'j'], ['a un prénom qui commence entre K et Z', (j) => slug(j.nom)[0] > 'j'],
  ...Object.keys(COULEURS).map((c) => [`a choisi la couleur ${c}`, (j) => j.coul === c])
];
function indiceSurDuo(duo) {
  const total = S.joueurs.length;
  const ok = melange(CRITERES).filter(([t, fn]) => {
    const n = S.joueurs.filter(fn).length;
    return n >= Math.min(3, total - 1) && n < total && duo.some((p) => J(p) && fn(J(p))) && !S.indices.some((i) => i.qui.includes(t));
  }).sort((a, b) => Math.min(S.joueurs.filter(b[1]).length, 5) - Math.min(S.joueurs.filter(a[1]).length, 5));
  const c = ok[0];
  return c ? `L'un des deux saboteurs ${c[0]}.` : 'Regardez bien qui évite votre regard.';
}

// ---------- quiz ----------
const reponseQuiz = (id) => {
  const q = QUIZ.find((x) => x.id === id);
  if (q) return { t: q.q, k: q.k, r: q.r, c: q.c, n: q.n };
  const p = S.questions.find((x) => x.id === id);
  return p ? { t: p.t, k: 'Spécial convives', r: p.r, c: null, n: `Question proposée par ${nom(p.pid)}`, hors: [p.pid, slug(p.r)] } : null;
};
function questionPublique(jeu, i) {
  const q = reponseQuiz(jeu.ids[i]);
  const hors = (q?.hors || []).filter((p, k, a) => J(p) && a.indexOf(p) === k);
  return { ...jeu, i, essai: 0, phase: 'question', cle: `${jeu.id}-${i}-0`, q: { t: q?.t || 'Question retirée', k: q?.k || '' }, choix: null, exclus: hors, rep: null };
}

// ---------- blind test : le son sort du téléphone du maître du jeu ----------
const son = new Audio(); son.preload = 'auto';
let sonDe = 0;
const extraits = {};
['play', 'pause', 'ended'].forEach((t) => son.addEventListener(t, () => peindre()));
// Deezer répond en JSONP ; l'adresse d'un extrait expire, on la demande donc juste avant de jouer
function extrait(id) {
  const x = extraits[id];
  if (x && Date.now() - x.ts < 600000) return x.p;
  const p = new Promise((ok, ko) => {
    const nomRappel = `dz${id}_${Date.now()}`, sc = document.createElement('script');
    const fin = (u) => { clearTimeout(garde); delete window[nomRappel]; sc.remove(); if (u) ok(u); else { delete extraits[id]; ko(new Error('extrait')); } };
    const garde = setTimeout(() => fin(''), 9000);
    window[nomRappel] = (d) => fin(d?.preview);
    sc.onerror = () => fin('');
    sc.src = `https://api.deezer.com/track/${id}?output=jsonp&callback=${nomRappel}`;
    document.head.append(sc);
  });
  extraits[id] = { ts: Date.now(), p };
  return p;
}
function preparer(j) {
  const id = j.ids[j.i];
  if (j.ids[j.i + 1]) extrait(j.ids[j.i + 1]).catch(() => {});
  if (sonDe === id) return;
  sonDe = id; son.pause(); S.pret = false;
  extrait(id).then((u) => { if (sonDe === id) { son.src = u; son.load(); S.pret = true; peindre(); } })
    .catch(() => { if (sonDe === id) { S.pret = 'ko'; peindre(); } });
}
const morceau = (id) => MORCEAUX.find((m) => m[1] === id);
const titreBlind = (j, i) => ({ ...j, i, essai: 0, phase: 'question', cle: `${j.id}-${i}-0`, exclus: [], rep: null });

// ---------- baccalauréat ----------
const SPRINT = 20; // secondes laissées aux autres quand quelqu'un a fini
const simple = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/œ/g, 'oe').replace(/^\s*(l['’]|(le|la|les|un|une|des|du)\s+)/, '').replace(/[^a-z0-9]/g, '');
// « La Rochelle » vaut en L pour une ville, mais « La tarte » ne vaut pas en L pour un dessert
const commence = (v, lettre, cat) => simple(v).startsWith(lettre.toLowerCase()) || (/^(Ville|Personnage|Nom de groupe)/.test(cat) && !!simple(v) && v.trim().normalize('NFD')[0].toUpperCase() === lettre);
const cleCopie = (j) => `copie-${S.code}-${j.cle}`;
const copie = (j) => { try { return JSON.parse(mem.lire(cleCopie(j))) || []; } catch { return []; } };
const envoyerCopie = (j, fini) => setDoc(D('coups', `${j.cle}-${S.pid}`), { cle: j.cle, pid: S.pid, v: JSON.stringify(copie(j)), fini, ts: Date.now() });
let sprintVu = null, rendu = '';
const restant = () => sprintVu ? Math.max(0, SPRINT - Math.floor((Date.now() - sprintVu.t) / 1000)) : SPRINT;
// au premier « J'ai fini », chaque téléphone lance son compte à rebours, puis envoie la copie telle quelle
function rendreCopie() {
  const j = S.so?.jeu;
  if (j?.type !== 'bac' || j.phase !== 'ecrire' || !j.sprint) { sprintVu = null; return; }
  if (sprintVu?.cle !== j.cle) sprintVu = { cle: j.cle, t: Date.now() };
  if (restant() || rendu === j.cle || !S.pid || !j.part.includes(S.pid)) return;
  rendu = j.cle; envoyerCopie(j, true).catch(() => { rendu = ''; }); peindre();
}
function mancheBac(j, manche) {
  const deja = S.so.lettres || [], reste = [...LETTRES].filter((l) => !deja.includes(l)), lettre = hasard(reste.length ? reste : [...LETTRES]);
  const vues = S.so.bacCats || [], neuves = (l) => { const n = l.filter((c) => !vues.includes(c)); return melange(n.length >= 3 ? n : l).slice(0, 3); };
  const cats = [...neuves(CLASSIQUES), ...neuves(DROLES)];
  return maj({ lettres: [...deja, lettre], bacCats: [...vues, ...cats].slice(-18), jeu: { id: j.id, type: 'bac', part: j.part, phase: 'ecrire', manche, lettre, cats, cle: `${j.id}-m${manche}`, faits: [], sprint: 0 } });
}
// 10 points par réponse unique, 5 si quelqu'un a la même, 0 si vide ou refusée
function notesBac(rep) {
  const t = {};
  rep.forEach(({ l }) => l.forEach((x) => { t[x.p] = (t[x.p] || 0) + (!x.ok ? 0 : l.some((y) => y !== x && y.ok && simple(y.v) === simple(x.v)) ? 5 : 10); }));
  return t;
}

// ---------- moteur : tourne sur le téléphone du maître du jeu ----------
let verrou = false, encore = false;
async function moteur(force = false) {
  const j = S.so?.jeu;
  if (!estMJ() || !j || !S.joueurs) return;
  if (verrou) { encore = true; return; }
  verrou = true;
  try {
    const cs = S.coups.filter((c) => c.cle === j.cle && j.part?.includes(c.pid));
    const faits = cs.map((c) => c.pid);
    if (j.type === 'ecrit' && j.phase === 'ecrire') {
      if (force && cs.length < 2) return bulle('Il faut au moins deux réponses');
      if (force || cs.length >= j.part.length) {
        const m = melange(cs), b = writeBatch(db);
        b.set(D('prive', j.id), { auteurs: m.map((c) => c.pid) });
        m.forEach((c, i) => b.set(D('secrets', c.pid), { papier: `${j.id}-${i}` }, { merge: true }));
        b.update(D(), { jeu: { ...j, phase: 'deviner', papiers: m.map((c) => c.v), i: 0, cle: `${j.id}-p0`, faits: [] } });
        return await b.commit();
      }
    } else if (j.type === 'ecrit' && j.phase === 'deviner') {
      const auteur = (await getDoc(D('prive', j.id))).data().auteurs[j.i];
      const votes = cs.filter((c) => c.pid !== auteur);
      if (force || votes.length >= j.part.length - 1) {
        const bons = votes.filter((c) => c.v === auteur).map((c) => c.pid);
        await Promise.all(bons.map((p) => point(`${j.cle}-${p}`, p, 2, 'trouve')));
        const trompes = votes.length - bons.length;
        if (trompes) await point(`${j.cle}-a`, auteur, trompes, 'trompe');
        return await maj({ jeu: { ...j, phase: 'revele', auteur, bons, trompes } });
      }
    } else if (j.type === 'intrus' && j.phase === 'mot') {
      if (force || cs.length >= j.part.length) return await maj({ jeu: { ...j, phase: 'vote', cle: `${j.id}-${j.manche}-v`, faits: [] } });
    } else if (j.type === 'intrus' && j.phase === 'vote') {
      if (force || cs.length >= j.part.length) {
        const pr = (await getDoc(D('prive', j.id))).data();
        const compte = {}; cs.forEach((c) => { compte[c.v] = (compte[c.v] || 0) + 1; });
        const max = Math.max(0, ...Object.values(compte));
        const pris = max > 0 && compte[pr.intrus] === max;
        const bons = cs.filter((c) => c.v === pr.intrus && c.pid !== pr.intrus).map((c) => c.pid);
        await Promise.all(bons.map((p) => point(`${j.cle}-${p}`, p, 2, 'intrus')));
        if (!pris) await point(`${j.cle}-i`, pr.intrus, 4, 'intrus');
        return await maj({ jeu: { ...j, phase: 'revele', intrus: pr.intrus, mots: pr.mots, pris, bons, compte } });
      }
    }
    if (j.type === 'bac') {
      if (j.phase !== 'ecrire') return;
      const finis = cs.filter((c) => c.fini).map((c) => c.pid);
      const ecoule = j.sprint ? Date.now() - j.sprint : 0;
      if (force || finis.length >= j.part.length || ecoule > (SPRINT + 4) * 1000) {
        if (force && !j.sprint) return await maj({ 'jeu.sprint': Date.now() });
        const rep = j.cats.map((_, k) => ({ l: j.part.map((p) => { const c = cs.find((x) => x.pid === p); let v = ''; try { v = net(JSON.parse(c?.v || '[]')[k], 40); } catch { /* copie illisible */ } return { p, v, ok: commence(v, j.lettre, j.cats[k]) }; }) }));
        return await maj({ jeu: { ...j, phase: 'corriger', c: 0, rep } });
      }
      if (finis.length !== j.faits.length || (finis.length && !j.sprint)) await maj({ 'jeu.faits': finis, 'jeu.sprint': j.sprint || Date.now(), 'jeu.premier': j.premier || finis[0] });
      return;
    }
    if (j.faits && faits.length !== j.faits.length) await maj({ 'jeu.faits': faits });
  } catch (err) { console.error(err); bulle('Petit souci de réseau, on réessaie'); }
  finally { verrou = false; if (encore) { encore = false; setTimeout(() => moteur(), 0); } }
}
async function lancerManche(jeu, manche) {
  const reste = MOTS.map((_, i) => i).filter((i) => !(S.so.mots || []).includes(i));
  const idx = hasard(reste.length ? reste : MOTS.map((_, i) => i));
  const [commun, voisin] = melange(MOTS[idx]);
  const intrus = hasard(jeu.part), b = writeBatch(db);
  jeu.part.forEach((p) => b.set(D('secrets', p), { mot: p === intrus ? voisin : commun, motDe: `${jeu.id}-${manche}` }, { merge: true }));
  b.set(D('prive', jeu.id), { intrus, mots: [commun, voisin] });
  b.update(D(), { mots: [...(S.so.mots || []), idx], jeu: { id: jeu.id, type: 'intrus', part: jeu.part, phase: 'mot', manche, ordre: melange(jeu.part), cle: `${jeu.id}-${manche}-d`, faits: [] } });
  await b.commit();
}

// ---------- soirée d'essai : de faux convives, joués par le téléphone du maître du jeu ----------
const robots = () => (S.joueurs || []).filter((j) => j.robot);
let agenda = {};
// chaque action est programmée une seule fois, après un délai au hasard (en secondes)
function bientot(cle, min, max, fn) {
  const t = Date.now();
  if (agenda[cle] === undefined) agenda[cle] = t + (min + Math.random() * (max - min)) * 1000;
  if (agenda[cle] === true || t < agenda[cle]) return;
  agenda[cle] = true;
  Promise.resolve(fn()).catch((err) => console.warn('robot', cle, err.code || err.message));
}
const coupRobot = (cle, pid, v, plus = {}) => setDoc(D('coups', `${cle}-${pid}`), { cle, pid, v, ts: Date.now(), ...plus });
function animerRobots() {
  if (!S.so?.test || !estMJ()) return;
  const j = S.so.jeu, rs = robots(), sab = S.so.sab;
  const autre = (p, liste) => hasard(liste.filter((x) => x !== p));
  if (j) for (const b of rs) {
    const k = `${j.cle}-${j.phase}-${b.id}`;
    if (j.type === 'ecrit' && j.phase === 'ecrire') bientot(k, 3, 9, () => coupRobot(j.cle, b.id, hasard(REPONSES_ROBOTS.filter((x) => !S.coups.some((c) => c.v === x)))));
    if (j.type === 'ecrit' && j.phase === 'deviner') bientot(k, 3, 8, async () => { const { auteurs } = (await getDoc(D('prive', j.id))).data(); if (auteurs[j.i] !== b.id) await coupRobot(j.cle, b.id, autre(b.id, j.part)); });
    if (j.type === 'intrus' && j.phase === 'mot' && j.ordre.find((p) => !j.faits.includes(p)) === b.id) bientot(k, 2, 4, () => coupRobot(j.cle, b.id, 1));
    if (j.type === 'intrus' && j.phase === 'vote') bientot(k, 4, 9, () => coupRobot(j.cle, b.id, autre(b.id, j.part)));
    if (['quiz', 'blind'].includes(j.type) && j.phase === 'question' && !S.buzz && !j.exclus.includes(b.id)) bientot(k, 14, 40, () => S.buzz ? null : setDoc(D('buzz', j.cle), { pid: b.id, ts: Date.now() }));
    if (j.type === 'bac' && j.phase === 'ecrire') {
      const rendre = () => S.coups.some((c) => c.cle === j.cle && c.pid === b.id) ? null : coupRobot(j.cle, b.id, JSON.stringify(j.cats.map(() => Math.random() < .12 ? '' : hasard(MOTS_ROBOTS[j.lettre]))), { fini: true });
      if (j.sprint) bientot(k + 's', 3, 14, rendre); else bientot(k, 60, 100, rendre);
    }
  }
  if (sab?.phase === 'jeu') {
    for (const b of rs) bientot(`${sab.id}-v-${b.id}`, 10, 30, () => coupRobot('sab', b.id, JSON.stringify(melange(S.joueurs.map((x) => x.id).filter((x) => x !== b.id)).slice(0, 2))));
    // si vous êtes saboteur, votre complice ne fait qu'un sabotage et vous laisse les autres
    sab.liste.slice(0, S.secret?.sab?.id === sab.id ? 1 : 2).forEach((i, n) => bientot(`${sab.id}-f-${i}`, 12 + n * 20, 20 + n * 20, async () => {
      const { duo } = (await getDoc(D('prive', 'sab'))).data();
      if (!S.indices.some((x) => x.idx === i)) await setDoc(D('indices', 'sab-' + i), { idx: i, quoi: SABOTAGES[i][1], qui: indiceSurDuo(duo), ts: Date.now() });
    }));
  }
  if (S.vue === 'missions') bientot('accuse', 9, 12, () => { const b = hasard(rs); return addDoc(C('accusations'), { de: b.id, contre: S.pid, t: 'Vous essayez de nous faire dire quelque chose, bip', statut: 'attente', ts: Date.now() }); });
  for (const a of S.accus) if (a.statut === 'attente' && rs.some((b) => b.id === a.contre)) bientot('rep-' + a.id, 3, 5, async () => {
    const vrai = Math.random() < .5;
    await updateDoc(D('accusations', a.id), { statut: vrai ? 'vrai' : 'faux' });
    await point(`a-${a.id}`, a.de, vrai ? 2 : -1, vrai ? 'limier' : 'rate', vrai ? `${nom(a.de)} a démasqué ${nom(a.contre)}` : '');
  });
}
setInterval(animerRobots, 700);

// ---------- vues ----------
const tete = (droite = '', retour = 'salon', mot = 'Le salon') => `<div class="tete"><button class="lien" data-a="aller" data-v="${retour}">${mot}</button><span>${f(droite)}</span></div>`;
const minuit = () => {
  const m = new Date(); if (m.getMonth() === 0) return 'Bonne année !';
  const t = Math.ceil((new Date(m.getFullYear() + 1, 0, 1) - m) / 60000), h = Math.floor(t / 60), j = Math.floor(h / 24);
  return j ? `${j} j ${h % 24} h` : h ? `${h} h ${String(t % 60).padStart(2, '0')}` : `${t} min`;
};
const boutons = (liste, action, choisis = []) => `<div class="trio">${liste.map((j) => `<button class="nom ${choisis.includes(j.id) ? 'oui' : ''}" aria-pressed="${choisis.includes(j.id)}" data-a="${action}" data-p="${e(j.id)}">${e(j.nom)}</button>`).join('')}</div>`;
const barre = (n, t) => `<div class="petit"><b>${n} sur ${t}</b></div><div class="barre"><i style="width:${t ? Math.round(100 * n / t) : 0}%"></i></div>`;
const pourMJ = (html) => estMJ() ? `<div class="mj"><span>Maître du jeu</span>${html}<button class="lien" data-a="stop">Arrêter ce jeu</button></div>` : '';
const autres = (part) => S.joueurs.filter((j) => j.id !== S.pid && (!part || part.includes(j.id)));

const VERRES = `<svg class="verres" aria-hidden="true" viewBox="0 0 390 262"><rect width="390" height="262" fill="#ff5a36"/><circle cx="195" cy="300" r="215" fill="#ff7a4d"/>
<g transform="translate(0 -52)"><g transform="rotate(-13 140 200)"><path d="M62 96h150c0 56-32 86-75 86s-75-30-75-86z" fill="#fff4dc"/><path d="M70 122h134c-7 38-34 60-67 60s-60-22-67-60z" fill="#f6cf6b"/><path d="M137 182c43 0 75-30 75-86h-20c0 50-24 78-55 86z" fill="#1c1410" opacity=".13"/><path d="M132 180h10v112h-10z" fill="#fff4dc"/><path d="M98 304c4-14 24-16 39-16s35 2 39 16z" fill="#fff4dc"/><circle cx="112" cy="146" r="5" fill="#fff4dc"/><circle cx="158" cy="154" r="6" fill="#fff4dc"/></g>
<g transform="rotate(13 250 200)"><path d="M178 96h150c0 56-32 86-75 86s-75-30-75-86z" fill="#ffc2d1"/><path d="M186 122h134c-7 38-34 60-67 60s-60-22-67-60z" fill="#f6cf6b"/><path d="M253 182c43 0 75-30 75-86h-20c0 50-24 78-55 86z" fill="#1c1410" opacity=".13"/><path d="M248 180h10v112h-10z" fill="#ffc2d1"/><path d="M214 304c4-14 24-16 39-16s35 2 39 16z" fill="#ffc2d1"/><circle cx="230" cy="150" r="6" fill="#fff4dc"/><circle cx="276" cy="150" r="5" fill="#fff4dc"/></g></g>
<g fill="#0e3a2d"><path d="M40 40l22 13-5 9-22-13zM330 30l8 6-15 21-8-6z"/><circle cx="196" cy="22" r="8"/></g><g fill="#2340d8"><path d="M104 22l22-8 4 9-22 8z"/><circle cx="360" cy="110" r="8"/><circle cx="24" cy="128" r="7"/></g>
<path d="M0 236c70 22 130 24 195 8s130-14 195 6v14H0z" fill="#0e3a2d"/></svg>`;
const MASQUE = `<svg aria-hidden="true" viewBox="0 0 342 196" style="width:70%;align-self:center;flex:none"><path d="M8 48C62 4 124 12 171 40 218 12 280 4 334 48c9 82-36 140-92 140-40 0-57-32-71-60-14 28-31 60-71 60C44 188-1 130 8 48z" fill="#ff5a36"/><path d="M171 40c47-28 109-36 163 8 9 82-36 140-92 140-40 0-57-32-71-60z" fill="#1c1410" opacity=".16"/><path d="M54 94c22-26 62-24 82 6-20 24-60 24-82-6zM288 94c-22-26-62-24-82 6 20 24 60 24 82-6z" fill="#1c1410"/><circle cx="104" cy="98" r="8" fill="#f6cf6b"/><circle cx="246" cy="98" r="8" fill="#f6cf6b"/></svg>`;

const V = {
  porte() {
    const invites = mem.lire('invites') || '';
    return ['vert', `${VERRES}<h1>Avant minuit</h1><p>Sept jeux, une seule table.</p>
    <div class="carte"><label for="code">J'ai un code de soirée</label><input id="code" autocapitalize="characters" autocomplete="off" maxlength="5" placeholder="ABCDE"><button class="b" data-a="codeEntrer">Entrer</button></div>
    <div class="carte verte" style="border:2px solid #356353"><b>J'organise la soirée</b>
    <label for="hote">Mon prénom</label><input id="hote" autocomplete="off" value="${e(mem.lire('hote') || '')}">
    <label for="invites">Prénoms des autres convives, séparés par des virgules</label><textarea id="invites">${e(invites)}</textarea>
    <button class="b jaune" data-a="creer">Créer la soirée</button><button class="b vide" data-a="essai">Essayer seul, avec de faux convives</button></div>`];
  },
  perdu: () => ['vert', `<div class="attente" style="display:grid;gap:16px"><h1>Soirée introuvable</h1><p>Le code ${e(S.code)} ne correspond à aucune soirée.</p><button class="b jaune" data-a="quitter">Saisir un autre code</button></div>`],
  accueil() {
    const pris = Object.fromEntries(S.joueurs.map((j) => [j.id, j]));
    const noms = [...new Set([...(S.so.convives || []), ...S.joueurs.map((j) => j.nom)])];
    const c = S.ui.coul || 'rose', choisi = S.ui.nom;
    return ['vert', `${VERRES}<h1>Avant minuit</h1><p>Sept jeux, une seule table, un seul vainqueur.</p>
    <h2>Qui êtes-vous ?</h2><div class="trio">${noms.map((n) => `<button class="nom ${choisi === n ? 'oui' : ''}" aria-pressed="${choisi === n}" data-a="nom" data-n="${e(n)}">${e(n)}${pris[slug(n)] ? '<small>déjà là</small>' : ''}</button>`).join('')}</div>
    <label for="autre">Pas dans la liste ?<input id="autre" autocomplete="off" maxlength="20" placeholder="Votre prénom"></label>
    <h2>Votre couleur</h2><div class="couleurs">${Object.entries(COULEURS).map(([k, v]) => `<button aria-label="Couleur ${k}" aria-pressed="${k === c}" class="${k === c ? 'oui' : ''}" style="background:${v}" data-a="coul" data-c="${k}"></button>`).join('')}</div>
    <button class="b jaune bas" data-a="rejoindre">Rejoindre la partie</button>`];
  },
  anecdotes() {
    const idees = IDEES_ANECDOTES[(S.mesq.length + (S.joueurs.findIndex((j) => j.id === S.pid) || 0)) % IDEES_ANECDOTES.length];
    return ['rose', `${tete(pluriel(S.mesq.length, 'anecdote'))}<h1>Un secret pour le quiz ?</h1>
    <p>Racontez une chose vraie que la table ignore. Elle deviendra une question. Deux ou trois, c'est parfait.</p>
    <div class="carte"><label for="anec">Qui, à cette table,<textarea id="anec" maxlength="140" placeholder="${e(idees)}"></textarea></label>
    <b>La réponse, c'est</b><div class="trio">${[J(S.pid), ...autres()].map((j) => `<button class="nom ${(S.ui.sujet || S.pid) === j.id ? 'oui' : ''}" style="min-height:48px;box-shadow:0 0 0 2px #1c1410" aria-pressed="${(S.ui.sujet || S.pid) === j.id}" data-a="sujet" data-p="${j.id}">${j.id === S.pid ? 'Moi' : e(j.nom)}</button>`).join('')}</div>
    <button class="b" data-a="anecdote">Ajouter au quiz</button></div>
    ${S.mesq.length ? `<h2>Déjà dans le chapeau</h2>${S.mesq.map((q) => `<div class="carte" style="flex-direction:row;justify-content:space-between;align-items:center"><span>${f(q.t)}<br><b>${e(q.r)}</b></span><button class="lien" data-a="retirerQ" data-id="${q.id}">Retirer</button></div>`).join('')}` : ''}
    <button class="b vide bas" data-a="aller" data-v="salon">${S.mesq.length ? "C'est tout pour moi" : 'Plus tard'}</button>`];
  },
  salon() {
    const cl = classement(), r = cl.findIndex((j) => j.id === S.pid), moi = cl[r], sab = S.so.sab, j = S.so.jeu;
    const nouv = S.points.filter((p) => p.t).slice(0, 4);
    const noms = { ecrit: 'Qui a écrit ça ?', intrus: "L'Intrus", quiz: 'Le Grand Quiz 2026', blind: 'Blind test', bac: 'Baccalauréat' };
    return ['vert', `<div class="tete" style="align-items:flex-end"><div><div style="font-weight:400">${new Date().getMonth() ? 'Minuit dans' : 'Il est minuit passé'}</div><div class="gros" style="font-size:38px" id="minuit">${minuit()}</div></div>
    <button class="b jaune" style="width:auto;min-height:46px;font-size:16px" data-a="aller" data-v="classement">${r + 1}${r ? 'e' : 'er'}, ${pluriel(moi?.s || 0, 'point')}</button></div>
    ${j ? `<button class="tuile" style="background:#fff4dc;color:#1c1410" data-a="aller" data-v="jeu"><span><b>${f(noms[j.type])}</b><span>La partie est en cours</span></span><span>Rejoindre</span></button>` : ''}
    <h2>En cours toute la soirée</h2><div class="duo">
    <button class="tuile haute" style="background:#ff5a36;color:#1c1410" data-a="aller" data-v="missions"><svg aria-hidden="true" width="66" height="48"><rect width="66" height="48" rx="5" fill="#fff4dc"/><path d="M0 3l33 27L66 3V0H0z" fill="#f3d9ae"/><circle cx="33" cy="28" r="9" fill="#1c1410"/></svg><span><b>Missions secrètes</b><span>Une mission vous attend</span></span></button>
    <button class="tuile haute" style="background:#1c1410;color:#fff4dc" data-a="aller" data-v="saboteur"><svg aria-hidden="true" width="76" height="48"><path d="M2 12c12-10 26-8 36-2 10-6 24-8 36 2 2 20-8 32-20 32-9 0-13-8-16-14-3 6-7 14-16 14C10 44 0 32 2 12z" fill="#ff5a36"/><ellipse cx="22" cy="24" rx="9" ry="6"/><ellipse cx="54" cy="24" rx="9" ry="6"/></svg><span><b>Le Saboteur</b><span>${!sab ? 'Pas encore lancé' : sab.phase === 'revele' ? 'Affaire classée' : pluriel(S.indices.length, 'indice')}</span></span></button></div>
    <button class="tuile" style="background:#ffc2d1;color:#1c1410" data-a="aller" data-v="anecdotes"><span><b>Mes anecdotes</b><span>${S.mesq.length ? pluriel(S.mesq.length, 'question') + ' pour le quiz' : 'Le quiz a besoin de vous'}</span></span><span>Ajouter</span></button>
    ${nouv.length ? `<h2>Dernières nouvelles</h2><div class="carte">${nouv.map((p) => `<p class="petit">${f(p.t)}</p>`).join('')}</div>` : ''}
    <h2>À table</h2><div class="puces">${S.joueurs.map((x) => `<span class="puce" style="background:${COULEURS[x.coul] || '#fff4dc'}">${e(x.nom)}</span>`).join('')}</div>
    ${estMJ() ? `<button class="b clair bas" data-a="aller" data-v="mj">Maître du jeu</button>` : `<p class="petit bas">${e(nom(S.so.mj))} lance les autres jeux entre les plats.</p>`}`];
  },
  classement: () => ['vert', `${tete()}<h1>Le classement</h1><div>${classement().map((j, i) => `<div class="rang ${j.id === S.pid ? 'moi' : ''}"><span>${i + 1}. ${e(j.nom)}</span><span>${pluriel(j.s, 'point')}</span></div>`).join('')}</div>`],
  mj() {
    const n = S.questions.length, sab = S.so.sab, fin = S.so.quizFaits || [], reste = QUIZ.filter((q) => !fin.includes(q.id)).length;
    const lien = `${location.origin}${location.pathname}?s=${S.code}`;
    const qr = qrcode(0, 'M'); qr.addData(lien); qr.make();
    return ['creme', `${tete()}<h1>Maître du jeu</h1>
    <div class="carte verte"><b>Pour rejoindre : code ${S.code}</b><div class="qr">${qr.createSvgTag({ cellSize: 4, margin: 0, scalable: true })}</div><button class="b clair" data-a="partager" data-l="${e(lien)}">Envoyer le lien</button>
    <p class="petit">${pluriel(S.joueurs.length, 'convive')} sur ${S.so.convives?.length || '?'} : ${S.joueurs.map((j) => e(j.nom)).join(', ')}</p></div>
    <h2>Toute la soirée</h2>
    ${S.so.test && sab?.phase !== 'jeu' ? `<div class="duo"><button class="b" data-a="sabLancer" data-r="s">Le Saboteur, en saboteur</button><button class="b vide" data-a="sabLancer" data-r="e">Le Saboteur, en enquêteur</button></div><p class="petit">Ce soir, ce sera tiré au sort. Ici, vous pouvez essayer les deux rôles.</p>`
      : !sab ? `<button class="b" data-a="sabLancer">Lancer le Saboteur (à ${S.joueurs.length})</button><p class="petit">À lancer quand tout le monde est arrivé. Le tirage reste secret, même pour vous.</p>`
      : sab.phase === 'jeu' ? `<div class="duo"><button class="b vide" data-a="sabIndice">Envoyer un indice</button><button class="b" data-a="sabFin">Clore le vote</button></div><p class="petit">${S.coups.filter((c) => c.cle === 'sab').length} votes enregistrés. Prévenez la table avant de clore, vers 23 h 30.</p>`
        : `<p>Le Saboteur est terminé.</p>`}
    <h2>Lancer un jeu pour toute la table</h2>
    <button class="tuile" style="background:#ffc2d1" data-a="aller" data-v="choixEcrit"><span><b>Qui a écrit ça ?</b><span>Vous choisissez la question</span></span></button>
    <button class="tuile" style="background:#f6cf6b" data-a="intrusLancer"><span><b>L'Intrus</b><span>Trois manches, environ dix minutes</span></span></button>
    <button class="tuile" style="background:#8fe0bd" data-a="aller" data-v="choixBlind"><span><b>Blind test</b><span>La musique sort de votre téléphone</span></span></button>
    <button class="tuile" style="background:#fff;box-shadow:inset 0 0 0 2px #1c1410" data-a="bacLancer"><span><b>Baccalauréat</b><span>Une lettre, six catégories, trois manches</span></span></button>
    <div class="carte" style="background:#2340d8;color:#fff"><b class="gros" style="font-size:18px">Le Grand Quiz 2026</b><p class="petit">${reste} questions prêtes, et ${pluriel(n, 'anecdote')} des convives (${S.questions.filter((q) => !fin.includes(q.id)).length} pas encore posées)</p>
    <div class="trio">${[10, 20, 30].map((x) => `<button class="nom" data-a="quizLancer" data-n="${x}">${x}</button>`).join('')}</div></div>
    <h2>À l'approche de minuit</h2>
    ${S.so.podium ? '<button class="b vide" data-a="podium" data-o="0">Rouvrir les jeux</button>' : '<button class="b feu" data-a="podium" data-o="1">Révéler le podium à toute la table</button>'}
    ${S.so.test ? '' : `${S.so.jeu ? '' : '<h2>Avant la fête</h2><button class="b vide" data-a="essai">Essayer seul, avec de faux convives</button><p class="petit">Une soirée à part : rien de ce que vous y ferez ne compte ici.</p>'}
    <button class="lien" data-a="effacer">Effacer la soirée et toutes les réponses</button>`}`];
  },
  choixBlind() {
    const th = S.ui.th || 'tout', faits = S.so.blindFaits || [], n = MORCEAUX.filter((m) => (th === 'tout' || m[0] === th) && !faits.includes(m[1])).length;
    return ['menthe', `${tete('', 'mj', 'Maître du jeu')}<h1>Blind test</h1><p>L'extrait sort de votre téléphone. Montez le son, ou reliez-le à une enceinte. Les autres buzzent.</p>
      <h2>Le thème</h2><div class="duo">${Object.entries(THEMES).map(([k, t]) => `<button class="nom ${th === k ? 'oui' : ''}" aria-pressed="${th === k}" data-a="theme" data-t="${k}">${t}</button>`).join('')}</div>
      <p class="petit">${n} morceaux pas encore joués dans ce thème</p>
      <h2>Combien de morceaux ?</h2><div class="trio">${[10, 15, 20].map((x) => `<button class="nom" data-a="blindLancer" data-n="${x}" ${n ? '' : 'disabled'}>${x}</button>`).join('')}</div>
      <div class="carte"><p>Titre et interprète : 2 points. Un seul des deux : 1 point. Une erreur : 1 point de moins, et la musique reprend.</p><p class="petit">Vous pouvez jouer aussi : la réponse ne s'affiche qu'après un buzz.</p></div>`];
  },
  choixEcrit: () => ['rose', `${tete('', 'mj', 'Maître du jeu')}<h1>Quelle question ?</h1>
    <label for="perso">Écrire la vôtre<input id="perso" maxlength="120" autocomplete="off"></label><button class="b" data-a="ecritPerso">Lancer ma question</button>
    <h2>Ou choisir</h2>${QUESTIONS_ECRIT.map((q, i) => `<button class="tuile" style="background:#fff4dc;min-height:60px;${(S.so.ecrits || []).includes(q) ? 'opacity:.55' : ''}" data-a="ecritLancer" data-i="${i}">${f(q)}</button>`).join('')}`],
  missions() {
    const m = S.secret?.mission, mes = S.points.filter((p) => p.pid === S.pid);
    const ok = mes.filter((p) => p.cat === 'mission' && p.n > 0).length, vu = S.accus.filter((a) => a.contre === S.pid && a.statut === 'vrai').length;
    return ['orange', `${tete()}<h1>Votre mission, ${e(nom(S.pid))}</h1>
    ${S.ui.cache ? `<button class="secret cache" style="min-height:290px" data-a="cacher">Toucher pour revoir la mission</button>` : `<div class="enveloppe"><p class="gros">${f(m?.t || 'Elle arrive…')}</p><div class="tete"><span>3 points</span><button class="b vide" style="width:auto;min-height:44px;padding:0 18px" data-a="cacher">Cacher</button></div></div>`}
    <div class="duo"><button class="b" data-a="reussie">Réussie</button><button class="b vide" data-a="changer">Changer (−1 pt)</button></div>
    <p><b>${ok} réussie${ok > 1 ? 's' : ''}</b>, ${vu} fois démasqué. Personne ne doit deviner ce que vous faites.</p>
    <button class="tuile bas" style="background:#0e3a2d;color:#fff4dc" data-a="aller" data-v="demasquer"><span><b>Quelqu'un est bizarre ?</b><span>Démasquez sa mission et gagnez 2 points</span></span></button>`];
  },
  demasquer() {
    const c = S.ui.cible;
    return ['orange', `${tete('', 'missions', 'Ma mission')}<h1>Qui prenez-vous la main dans le sac ?</h1>${boutons(autres(), 'cible', [c])}
    <label for="soupcon">Quelle est sa mission, d'après vous ?<textarea id="soupcon" maxlength="160" placeholder="Placer le mot « pingouin » partout"></textarea></label>
    <p class="petit">La personne recevra votre accusation et devra avouer ou nier. Bien vu : 2 points. À côté : 1 point de moins.</p>
    <button class="b bas" data-a="accuser" ${c ? '' : 'disabled'}>${c ? `Accuser ${e(nom(c))}` : 'Choisissez un suspect'}</button>`];
  },
  saboteur() {
    const sab = S.so.sab, role = S.secret?.sab;
    if (!sab) return ['noir', `${tete()}${MASQUE}<h1>Le Saboteur</h1><p>Deux d'entre vous vont saboter la soirée, sans méchanceté. Les autres devront les démasquer avant 23 h 30.</p><p>Le tirage au sort aura lieu quand tout le monde sera là.</p>`];
    if (sab.phase === 'revele') return ['noir', `${tete()}${MASQUE}<h1>C'étaient ${sab.duo.map((p) => e(nom(p))).join(' et ')} !</h1><p>${pluriel(sab.faits, 'sabotage')} sur 3, et ${pluriel(sab.bons, 'soupçon')} bien placé${sab.bons > 1 ? 's' : ''} dans la table.</p>
      <div class="carte">${sab.liste.map((i) => `<p>${f(SABOTAGES[i][0])}<br><b>${sab.idx.includes(i) ? 'Fait' : 'Pas fait'}</b></p>`).join('')}</div>`];
    const sus = S.ui.sus || JSON.parse(joue('sab') || '[]');
    const indices = S.indices.map((i) => `<div><b class="petit">${new Date(i.ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</b><p>${i.quoi ? f(i.quoi) + ' ' : ''}${f(i.qui)}</p></div>`).join('');
    const liste = `<div class="carte">${indices || "<p>Aucun indice pour l'instant. Ouvrez l'œil.</p>"}</div>`;
    if (role?.id === sab.id) return ['noir', `${tete()}${S.ui.cache ? `<button class="secret" data-a="cacher">Toucher pour revoir votre rôle</button>` : `${MASQUE}<h1>Vous êtes saboteur</h1><p>Votre complice est <b style="color:#f6cf6b">${e(nom(role.complice))}</b>. À vous deux, réussissez trois sabotages avant le vote de 23 h 30.</p>
      ${sab.liste.map((i) => { const fait = S.indices.some((x) => x.idx === i); return `<button class="tuile" style="min-height:66px;background:${fait ? '#ff5a36;color:#1c1410' : '#3a2d26;color:#fff4dc'}" data-a="sabFait" data-i="${i}" ${fait ? 'disabled' : ''}><span>${f(SABOTAGES[i][0])}</span><span class="petit" style="white-space:nowrap">${fait ? 'Fait' : 'À faire'}</span></button>`; }).join('')}
      <p class="petit">2 points chacun par sabotage, mais chaque sabotage envoie un indice aux autres.</p><button class="b vide" data-a="cacher">Cacher cet écran</button>`}<h2>Ce que savent les autres</h2>${liste}`];
    return ['noir', `${tete()}<h1>Qui sabote la soirée ?</h1><p>Vous êtes enquêteur. 3 points par saboteur démasqué.</p>${liste}
      <h2>Désignez deux suspects (${sus.length} sur 2)</h2>${boutons(autres(), 'suspect', sus)}
      <p class="petit">Vos soupçons sont enregistrés tout de suite, et modifiables jusqu'à la clôture du vote.</p>`];
  },
  jeu() { const j = S.so.jeu; return j ? this[j.type](j) : this.classement(); },
  ecrit(j) {
    const dedans = j.part.includes(S.pid);
    if (j.phase === 'ecrire') return ['rose', `${tete('Qui a écrit ça ?')}<h1>${f(j.q)}</h1>
      ${!dedans ? '<p>La partie a commencé sans vous. Vous jouerez la prochaine !</p>' : joue(j.cle) ? `<div class="papier"><p>${f(joue(j.cle))}</p></div><p>C'est dans le chapeau. On attend les autres.</p>`
        : `<div class="papier"><label for="reponse">Votre réponse, anonyme<textarea id="reponse" maxlength="180" placeholder="Une phrase suffit" style="padding:10px 0;font-size:20px;min-height:140px;background:none;border-radius:0"></textarea></label></div><p>Brouillez les pistes : 1 point pour chaque convive qui se trompe d'auteur.</p><button class="b" data-a="repondre">Glisser dans le chapeau</button>`}
      <div class="bas" style="display:grid;gap:8px">${barre(j.faits.length, j.part.length)}</div>${pourMJ('<button class="b vide" data-a="forcer">Fermer le chapeau</button>')}`];
    const papier = `<div class="papier"><p class="gros">${f(j.papiers[j.i])}</p></div>`, n = `Papier ${j.i + 1} sur ${j.papiers.length}`;
    if (j.phase === 'deviner') {
      const mien = S.secret?.papier === `${j.id}-${j.i}`, v = joue(j.cle);
      return ['rose', `${tete(n)}<p>${f(j.q)}</p>${papier}
      ${mien ? "<h2>C'est votre papier.</h2><p>Gardez l'air innocent pendant que les autres votent.</p>" : !dedans ? '' : `<h2>Qui a écrit ça ?</h2>${boutons(autres(j.part), 'parier', [v])}${v ? '<p>Pari enregistré.</p>' : '<p class="petit">2 points si vous trouvez.</p>'}`}
      <div class="bas" style="display:grid;gap:8px">${barre(j.faits.length, j.part.length - 1)}</div>${pourMJ('<button class="b vide" data-a="forcer">Révéler maintenant</button>')}`];
    }
    return ['rose', `${tete(n)}${papier}<h1>C'était ${e(nom(j.auteur))} !</h1><p>${j.bons.length ? `Bien vu : ${j.bons.map((p) => e(nom(p))).join(', ')}.` : "Personne n'a trouvé."}${j.trompes ? ` ${e(nom(j.auteur))} gagne ${pluriel(j.trompes, 'point')}.` : ''}</p>
      ${pourMJ(`<button class="b" data-a="papierSuivant">${j.i + 1 < j.papiers.length ? 'Papier suivant' : 'Terminer'}</button>`)}`];
  },
  intrus(j) {
    const dedans = j.part.includes(S.pid), n = `Manche ${j.manche} sur 3`;
    const aMoi = S.secret?.motDe === `${j.id}-${j.manche}`, vu = S.ui['mot' + j.manche];
    const mot = !dedans ? '<p>La partie a commencé sans vous. Vous jouerez la prochaine !</p>' : `<button class="secret ${vu ? '' : 'cache'}" data-a="voirMot" data-m="${j.manche}">${vu ? `<span class="gros">${f(aMoi ? S.secret.mot : '…')}</span><span>Toucher pour cacher</span>` : 'Toucher pour voir votre mot'}</button>`;
    if (j.phase === 'mot') {
      const tour = j.ordre.find((p) => !j.faits.includes(p));
      return ['or', `${tete(n)}<h1>Votre mot secret</h1>${mot}<p>L'un de vous a reçu un mot voisin, sans le savoir. Chacun son tour, donnez un seul mot d'indice, à voix haute.</p>
      <h2>Ordre de parole</h2><div class="puces">${j.ordre.map((p) => `<span class="puce ${j.faits.includes(p) ? 'fait' : p === tour ? 'la' : ''}">${e(nom(p))}</span>`).join('')}</div>
      ${tour === S.pid ? '<button class="b bas" data-a="dit">J\'ai donné mon indice</button>' : `<div class="carte verte bas"><b>C'est à ${e(nom(tour))}.</b></div>`}${pourMJ('<button class="b vide" data-a="forcer">Passer au vote</button>')}`];
    }
    if (j.phase === 'vote') { const v = joue(j.cle); return ['or', `${tete(n)}<h1>Qui est l'intrus ?</h1><p>Discutez, accusez, puis votez.</p>${dedans ? boutons(autres(j.part), 'parier', [v]) : ''}${v ? '<p>Vote enregistré, modifiable tant que tout le monde n\'a pas voté.</p>' : ''}<h2>Votre mot</h2>${mot}
      <div class="bas" style="display:grid;gap:8px">${barre(j.faits.length, j.part.length)}</div>${pourMJ('<button class="b vide" data-a="forcer">Clore le vote</button>')}`]; }
    return ['or', `${tete(n)}<h1>L'intrus, c'était ${e(nom(j.intrus))} !</h1><p>${j.pris ? 'Démasqué. 2 points pour :' : `Passé entre les gouttes : 4 points pour ${e(nom(j.intrus))}.`}${j.bons.length ? ` ${j.pris ? '' : '2 points aussi pour : '}${j.bons.map((p) => e(nom(p))).join(', ')}.` : ''}</p>
      <div class="duo"><div class="carte"><span class="petit">Le mot commun</span><b>${f(j.mots[0])}</b></div><div class="carte sombre"><span class="petit">Celui de l'intrus</span><b>${f(j.mots[1])}</b></div></div>
      ${pourMJ(`<button class="b" data-a="mancheSuivante">${j.manche < 3 ? 'Manche suivante' : 'Terminer'}</button>`)}`];
  },
  quiz(j) {
    const b = S.buzz, exclu = j.exclus.includes(S.pid), rep = estMJ() ? reponseQuiz(j.ids[j.i]) : null;
    const haut = `${tete(`Question ${j.i + 1} sur ${j.ids.length}`)}<span class="puce" style="align-self:flex-start;background:${j.q.k === 'Tonnerre' ? '#f6cf6b' : j.q.k === '2026' ? '#8fe0bd' : '#ffc2d1'}">${f(j.q.k)}</span><h1 style="font-size:26px">${f(j.q.t)}</h1>
    ${j.choix && j.phase === 'question' ? `<div class="duo">${j.choix.map((c) => `<div class="carte" style="padding:12px 14px"><b>${f(c)}</b></div>`).join('')}</div>` : ''}`;
    if (j.phase === 'reponse') return ['bleu', `${haut}<div class="carte"><span class="petit">Réponse</span><p class="gros" style="font-size:24px">${f(j.rep.r)}</p>${j.rep.n ? `<p>${f(j.rep.n)}</p>` : ''}<b>${j.rep.p ? `2 points pour ${e(nom(j.rep.p))}` : "Personne ne marque"}</b></div>
      ${pourMJ(`<button class="b jaune" data-a="questionSuivante">${j.i + 1 < j.ids.length ? 'Question suivante' : 'Terminer le quiz'}</button>`)}`];
    const texte = !b ? 'Buzzer' : b.pid === S.pid ? 'À vous !' : e(nom(b.pid));
    return ['bleu', `${haut}<button class="buzzer" data-a="buzzer" ${b || exclu ? 'disabled' : ''}><span>${texte}</span></button>
      <div class="carte"><p>${b ? (b.pid === S.pid ? 'Vous avez la main. Répondez à voix haute.' : `<b>${e(nom(b.pid))}</b> a la main et répond à voix haute.`) : exclu ? (j.q.k === 'Spécial convives' && !j.essai ? 'Chut, vous connaissez la réponse. On vous laisse savourer.' : 'Vous avez déjà tenté votre chance.') : 'Le premier qui buzze répond à voix haute. 2 points si c\'est juste, 1 de moins sinon.'}</p></div>
      ${pourMJ(b ? (S.ui.rep ? `<p>Réponse : <b>${f(rep?.r)}</b></p><div class="duo"><button class="b jaune" data-a="juge" data-o="1">Juste</button><button class="b clair" data-a="juge" data-o="0">Faux</button></div>` : '<button class="b jaune" data-a="voirRep">Voir la réponse</button><p class="petit">Si c\'est vous qui avez buzzé, répondez avant de regarder.</p>')
        : `<div class="duo">${rep?.c && !j.choix ? '<button class="b clair" data-a="choix">Donner 4 choix</button>' : ''}<button class="b vide" data-a="juge" data-o="rien">Personne ne sait</button></div>`)}`];
  },
  blind(j) {
    const b = S.buzz, exclu = j.exclus.includes(S.pid), m = estMJ() ? morceau(j.ids[j.i]) : null;
    const haut = tete(`Morceau ${j.i + 1} sur ${j.ids.length}`);
    if (j.phase === 'reponse') return ['menthe', `${haut}<h1>${f(j.rep.t)}</h1><div class="carte"><p class="gros" style="font-size:21px">${f(j.rep.a)}</p><b>${j.rep.p ? `${pluriel(j.rep.n, 'point')} pour ${e(nom(j.rep.p))}` : 'Personne ne marque'}</b></div>
      ${pourMJ(`<button class="b" data-a="morceauSuivant">${j.i + 1 < j.ids.length ? 'Morceau suivant' : 'Terminer le blind test'}</button><button class="b vide" data-a="ecouter">${son.paused ? "Réécouter l'extrait" : 'Pause'}</button>`)}`];
    const texte = !b ? 'Buzzer' : b.pid === S.pid ? 'À vous !' : e(nom(b.pid));
    const lecteur = S.pret === 'ko' ? `<p>Cet extrait ne répond pas. Vérifiez le réseau, ou passez au suivant.</p><button class="b vide" data-a="reessayer">Réessayer</button>` : `<button class="b" data-a="ecouter" ${S.pret ? '' : 'disabled'}>${!S.pret ? 'Chargement…' : son.paused ? (son.currentTime > 0 && !son.ended ? 'Reprendre' : "Lancer l'extrait") : 'Pause'}</button>`;
    return ['menthe', `${haut}<h1>Quel est ce morceau ?</h1><button class="buzzer sur-menthe" data-a="buzzer" ${b || exclu ? 'disabled' : ''}><span>${texte}</span></button>
      <div class="carte"><p>${b ? (b.pid === S.pid ? 'Vous avez la main : le titre et l\'interprète ?' : `<b>${e(nom(b.pid))}</b> a la main et répond à voix haute.`) : exclu ? 'Vous avez déjà tenté votre chance.' : 'Tendez l\'oreille. Titre et interprète : 2 points.'}</p></div>
      ${pourMJ(b ? (S.ui.rep ? `<p>${f(m?.[3])}, <b>${f(m?.[2])}</b></p><button class="b" data-a="jugeBlind" data-o="2">Titre et interprète : 2 points</button><div class="duo"><button class="b vide" data-a="jugeBlind" data-o="1">Un seul : 1 point</button><button class="b vide" data-a="jugeBlind" data-o="0">Faux</button></div>` : '<button class="b" data-a="voirRep">Voir la réponse</button><p class="petit">Si c\'est vous qui avez buzzé, répondez avant de regarder.</p>')
        : `${lecteur}<button class="b vide" data-a="jugeBlind" data-o="rien">Personne ne sait</button>`)}`];
  },
  bac(j) {
    const dedans = j.part.includes(S.pid), haut = tete(`Manche ${j.manche} sur 3`), lettre = `<div class="lettre" aria-label="Lettre ${j.lettre}">${j.lettre}</div>`;
    if (j.phase === 'ecrire') {
      const rendue = j.faits.includes(S.pid) || rendu === j.cle || S.ui.rendu === j.cle;
      return ['ciel', `${haut}<div style="display:flex;gap:16px;align-items:center">${lettre}<div><h1 style="font-size:25px">Baccalauréat</h1><p class="petit">Tout doit commencer par ${j.lettre}.</p></div></div>
      ${j.sprint ? `<div class="carte sombre" style="flex-direction:row;align-items:center;justify-content:space-between"><b>${j.premier ? `${e(nom(j.premier))} a fini !` : 'Dernières secondes !'}</b><span class="gros" id="compte"></span></div>` : ''}
      ${!dedans ? '<p>La partie a commencé sans vous. Vous jouerez la prochaine !</p>' : rendue ? `<div class="carte"><p class="gros" style="font-size:22px">Copie rendue</p><p>On attend les autres.</p></div>`
        : `${j.cats.map((c, k) => `<label for="bac${k}">${f(c)}<input id="bac${k}" data-bac="${k}" maxlength="40" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="${j.lettre}…"></label>`).join('')}<button class="b" data-a="bacFini">J'ai fini !</button><p class="petit">Le premier qui finit laisse ${SPRINT} secondes aux autres. Une case vide ne vaut rien, mais on peut finir quand même.</p>`}
      ${pourMJ(j.sprint ? '' : '<button class="b vide" data-a="forcer">Lancer le compte à rebours</button>')}`];
    }
    if (j.phase === 'corriger') {
      const l = j.rep[j.c].l, mj = estMJ();
      return ['ciel', `${haut}<div style="display:flex;gap:16px;align-items:center">${lettre}<h1 style="font-size:24px">${f(j.cats[j.c])}</h1></div>
      <div class="carte" style="gap:0">${l.map((x, k) => { const double = x.ok && l.some((y, q) => q !== k && y.ok && simple(y.v) === simple(x.v)); return `<div class="rang bacrep"><span><span class="petit">${e(nom(x.p))}</span><br><b class="${x.ok ? '' : 'barre-mot'}">${x.v ? f(x.v) : 'Rien'}</b></span>${mj && x.v ? `<button class="juge ${x.ok ? 'oui' : ''}" aria-pressed="${x.ok}" data-a="bacJuge" data-k="${k}">${x.ok ? (double ? '5' : '10') : 'Refusé'}</button>` : `<b>${x.ok ? (double ? '5' : '10') : '0'}</b>`}</div>`; }).join('')}</div>
      <p class="petit">Réponse unique : 10. La même que quelqu'un d'autre : 5. Une réponse douteuse ? La table tranche.</p>
      ${pourMJ(`<p class="petit">Touchez une note pour refuser ou accepter la réponse.</p><button class="b" data-a="bacSuite">${j.c + 1 < j.cats.length ? 'Catégorie suivante' : 'Voir le résultat'}</button>`)}`];
    }
    const cl = Object.entries(j.notes).sort((a, b) => b[1] - a[1]);
    return ['ciel', `${haut}<h1>${cl[0][1] ? `${cl.filter((x) => x[1] === cl[0][1]).map((x) => e(nom(x[0]))).join(' et ')} ${cl.filter((x) => x[1] === cl[0][1]).length > 1 ? 'gagnent' : 'gagne'} la manche` : 'Personne ne gagne la manche'}</h1>
      <div class="carte" style="gap:0">${cl.map(([p, n]) => `<div class="rang bacrep"><span><b>${e(nom(p))}</b><br><span class="petit">${n} au baccalauréat</span></span><b>${j.gains[p] ? '+' + pluriel(j.gains[p], 'point') : ''}</b></div>`).join('')}</div>
      ${pourMJ(`<button class="b" data-a="bacManche">${j.manche < 3 ? 'Manche suivante' : 'Terminer'}</button>`)}`];
  },
  podium() {
    const c = classement(), t = [];
    const best = (titre, motif, fn) => { const m = S.joueurs.map((j) => [j, fn(j.id)]).sort((a, b) => b[1] - a[1])[0]; if (m?.[1] > 0) { const ex = S.joueurs.filter((j) => fn(j.id) === m[1]); t.push([titre, motif(m[1]), ex.length > 2 ? `${ex.length} ex æquo` : ex.map((j) => j.nom).join(' et ')]); } };
    const nb = (cat, plus = true) => (p) => S.points.filter((x) => x.pid === p && x.cat === cat && (!plus || x.n > 0)).length;
    const so = (cat) => (p) => S.points.reduce((a, x) => a + (x.pid === p && x.cat === cat ? x.n : 0), 0);
    best('Agent double', (n) => pluriel(n, 'mission') + ` réussie${n > 1 ? 's' : ''}`, nb('mission'));
    best('Fin limier', (n) => pluriel(n, 'convive') + ` démasqué${n > 1 ? 's' : ''}`, nb('limier'));
    best('Plume suspecte', (n) => `A trompé ${n} fois la table`, so('trompe'));
    best('Tête bien pleine', (n) => pluriel(n, 'bonne réponse').replace('bonne r', n > 1 ? 'bonnes r' : 'bonne r') + ' au quiz', nb('quiz'));
    best("Flair d'or", (n) => `${n} fois sur la bonne piste`, nb('trouve'));
    best('Oreille absolue', (n) => `${pluriel(n, 'morceau').replace('morceaus', 'morceaux')} reconnu${n > 1 ? 's' : ''}`, nb('blind'));
    best('Dictionnaire vivant', (n) => `${pluriel(n, 'point')} au baccalauréat`, so('bac'));
    const marche = (j, k, h, fond) => j ? `<div>${e(j.nom)}<div style="height:${h}px;background:${fond}"><span class="gros">${k}</span>${j.s} pts</div></div>` : '<div></div>';
    const ex = c.filter((j) => j.s === c[0]?.s);
    return ['orange', `${tete()}<h1>${ex.length > 1 ? `${ex.map((j) => e(j.nom)).join(' et ')} règnent sur 2027` : `${e(c[0]?.nom)} règne sur 2027`}</h1><p>Classement final, tous jeux confondus</p>
      <div class="podium">${marche(c[1], 2, 120, '#ffc2d1')}${marche(c[0], 1, 170, '#f6cf6b')}${marche(c[2], 3, 92, '#fff4dc')}</div>
      <div class="carte verte" style="margin-top:-16px;flex:1;border-radius:0 0 20px 20px"><div>${c.slice(3).map((j, i) => `<div class="rang ${j.id === S.pid ? 'moi' : ''}"><span>${i + 4}. ${e(j.nom)}</span><span>${pluriel(j.s, 'point')}</span></div>`).join('')}</div>
      ${t.length ? '<h2>Les trophées de la soirée</h2>' : ''}<div>${t.map((x) => `<div class="rang"><span><b>${x[0]}</b><br><span class="petit">${x[1]}</span></span><b style="color:#f6cf6b;text-align:right">${e(x[2])}</b></div>`).join('')}</div></div>`];
  }
};

// ---------- peinture : ne touche à l'écran que s'il change, et garde la saisie en cours ----------
let dernier = '', derniereVue = '';
function peindre() {
  let v;
  if (!auth.currentUser) return;
  if (!S.code) v = 'porte';
  else if (S.so === undefined || !S.joueurs) return;
  else if (S.so === null) v = 'perdu';
  else if (!S.pid) v = 'accueil';
  else v = S.vue;
  if (v === 'mj' && !estMJ()) v = 'salon';
  let cl, html;
  try { [cl, html] = V[v](); } catch (err) { console.error(err); return; }
  if (S.so?.test && S.pid) html = `<div class="essai"><b>Soirée d'essai</b><button data-a="finEssai">Terminer</button></div>${html}`;
  html = html.replace(/ ([?!:»])(?=[\s<])/g, '\u00a0$1'); // jamais de ponctuation seule en début de ligne
  if (html === dernier) return;
  const el = $('#ecran'), cle = v + (v === 'jeu' ? S.so.jeu?.cle + S.so.jeu?.phase : ''), meme = cle === derniereVue;
  const garde = {}, actif = document.activeElement?.id;
  let sel;
  if (meme) { el.querySelectorAll('input,textarea').forEach((i) => { garde[i.id] = i.value; }); if (actif && garde[actif] !== undefined) sel = [document.activeElement.selectionStart, document.activeElement.selectionEnd]; }
  el.className = cl; el.innerHTML = html; dernier = html; derniereVue = cle;
  document.body.style.background = getComputedStyle(el).backgroundColor;
  for (const id in garde) { const i = document.getElementById(id); if (i) i.value = garde[id]; }
  if (meme && actif) { const i = document.getElementById(actif); if (i) { i.focus({ preventScroll: true }); if (sel) try { i.setSelectionRange(...sel); } catch { /* champ sans sélection */ } } }
  const co = $('#compte'); if (co) co.textContent = restant();
  // baccalauréat : on retrouve sa copie après un détour par le salon ou un rechargement
  const jb = S.so?.jeu;
  if (jb?.type === 'bac' && el.querySelector('[data-bac]')) { const c = copie(jb); el.querySelectorAll('[data-bac]').forEach((i) => { if (!i.value) i.value = c[i.dataset.bac] || ''; }); }
  if (!meme) window.scrollTo(0, 0);
}
let alerteHtml = '';
function alerter(html) {
  if (html === undefined) {
    const a = S.pid && S.accus.find((x) => x.contre === S.pid && x.statut === 'attente');
    if (a) html = `<div class="carte" role="alertdialog" aria-label="Accusation"><p class="gros" style="font-size:24px">${e(nom(a.de))} vous accuse !</p><p>D'après cette personne, votre mission est :</p><p><b>${f(a.t)}</b></p><p class="petit">Votre vraie mission : ${f(S.secret?.mission?.t)}</p><p>On joue franc jeu.</p><div class="duo"><button class="b" data-a="avouer" data-id="${a.id}">J'avoue</button><button class="b vide" data-a="nier" data-id="${a.id}">Raté !</button></div></div>`;
    else if (alerteHtml.includes('alertdialog" aria-label="Accusation')) html = '';
    else return;
  }
  if (html !== alerteHtml) { alerteHtml = html; $('#alerte').innerHTML = html; }
}
let suite;
function confirmer(texte, oui, fn) { suite = fn; alerter(`<div class="carte" role="alertdialog" aria-label="Confirmation"><p>${f(texte)}</p><button class="b" data-a="oui">${f(oui)}</button><button class="b vide" data-a="non">Annuler</button></div>`); }

// ---------- actions ----------
const val = (id) => document.getElementById(id)?.value || '';
const allerA = (v) => { S.vue = v; S.ui = {}; peindre(); };
async function sinscrire(n, coul, reprise) {
  const p = slug(n);
  inscription = true;
  try {
    if (reprise) await updateDoc(D('joueurs', p), { uid: auth.currentUser.uid });
    else await setDoc(D('joueurs', p), { nom: n, coul, uid: auth.currentUser.uid, ts: Date.now() });
  } finally { inscription = false; }
  mem.ecrire('pid-' + S.code, p);
  S.vue = reprise ? 'salon' : 'anecdotes'; reconnaitre(); peindre();
}
const nouveauCode = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), (x) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[x % 24]).join('');
async function tirerDuo(duo) {
      const id = ident(), liste = melange(SABOTAGES.map((_, i) => i)).slice(0, 3), b = writeBatch(db);
      b.set(D('secrets', duo[0]), { sab: { id, complice: duo[1] } }, { merge: true }); b.set(D('secrets', duo[1]), { sab: { id, complice: duo[0] } }, { merge: true });
      b.set(D('prive', 'sab'), { duo }); b.update(D(), { sab: { id, phase: 'jeu', liste } }); await b.commit(); bulle('Les rôles sont distribués'); allerA('saboteur');
}
async function vider() {
  for (const c of ['points', 'coups', 'questions', 'accusations', 'indices', 'buzz', 'prive', 'secrets']) await Promise.all((await getDocs(C(c))).docs.map((x) => deleteDoc(x.ref)));
  await Promise.all(S.joueurs.filter((j) => j.id !== S.pid).map((j) => deleteDoc(D('joueurs', j.id))));
  await deleteDoc(D());
}
async function lancerEcrit(q) {
  if (S.joueurs.length < 3) return bulle('Il faut être au moins trois');
  const id = ident();
  await maj({ ecrits: [...(S.so.ecrits || []), q], jeu: { id, type: 'ecrit', phase: 'ecrire', q, part: S.joueurs.map((j) => j.id), cle: `${id}-e`, faits: [] } });
}
const A = {
  aller: (d) => allerA(d.v),
  oui: () => { const fn = suite; suite = null; alerter(''); alerter(); return fn?.(); },
  non: () => { suite = null; alerter(''); alerter(); },
  codeEntrer: () => { const c = val('code').trim().toUpperCase(); if (c.length < 4) return bulle('Le code fait cinq lettres'); entrer(c); },
  quitter: () => { arrets.forEach((a) => a()); arretsPerso.forEach((a) => a()); arrets = []; arretsPerso = []; persoPour = ''; S.code = null; S.pid = null; mem.ecrire('code', ''); history.replaceState(null, '', location.pathname); peindre(); },
  async essai() {
    const n = net(S.pid ? nom(S.pid) : val('hote'), 20); if (!slug(n)) return bulle('Il me faut votre prénom');
    const vrai = S.so && S.pid ? S.code : '', code = nouveauCode(), moi = slug(n), uid = auth.currentUser.uid, t = Date.now(), b = writeBatch(db);
    b.set(doc(db, 'soirees', code), { mj: moi, test: true, convives: [n, ...ROBOTS.map((x) => x.nom)], cree: t, jeu: null, podium: false });
    b.set(doc(db, 'soirees', code, 'joueurs', moi), { nom: n, coul: 'jaune', uid, ts: t });
    ROBOTS.forEach((x, i) => b.set(doc(db, 'soirees', code, 'joueurs', slug(x.nom)), { nom: x.nom, coul: x.coul, uid, ts: t + i + 1, robot: true }));
    ROBOTS.forEach((x) => b.set(doc(collection(db, 'soirees', code, 'questions')), { t: `Qui, à cette table, ${x.anecdote} ?`, r: x.nom, pid: slug(x.nom), uid, ts: t }));
    await b.commit();
    mem.ecrire('vrai', vrai); mem.ecrire('pid-' + code, moi); agenda = {};
    S.vue = 'mj'; history.replaceState(null, '', '?s=' + code); entrer(code);
  },
  finEssai: () => confirmer("Terminer l'essai ? Tout ce qui vient d'être joué sera effacé. Votre vraie soirée n'est pas touchée.", "Terminer l'essai", async () => {
    await vider();
    const vrai = mem.lire('vrai'); mem.ecrire('vrai', '');
    if (!vrai) return A.quitter();
    S.vue = 'mj'; history.replaceState(null, '', '?s=' + vrai); entrer(vrai);
  }),
  async creer() {
    const n = net(val('hote'), 20); if (!slug(n)) return bulle('Il me faut votre prénom');
    const liste = [n, ...val('invites').split(',').map((x) => net(x, 20)).filter((x) => slug(x))];
    const code = nouveauCode();
    S.code = code; mem.ecrire('hote', n); mem.ecrire('invites', liste.slice(1).join(', ')); mem.ecrire('pid-' + code, slug(n));
    const b = writeBatch(db);
    b.set(doc(db, 'soirees', code), { mj: slug(n), convives: [...new Set(liste)], cree: Date.now(), jeu: null, podium: false });
    b.set(doc(db, 'soirees', code, 'joueurs', slug(n)), { nom: n, coul: 'jaune', uid: auth.currentUser.uid, ts: Date.now() });
    await b.commit(); S.vue = 'mj'; history.replaceState(null, '', '?s=' + code); entrer(code);
  },
  nom: (d) => { S.ui.nom = d.n; peindre(); },
  coul: (d) => { S.ui.coul = d.c; peindre(); },
  rejoindre() {
    const n = net(val('autre'), 20) || S.ui.nom; if (!n || !slug(n)) return bulle('Choisissez votre prénom');
    if (J(slug(n))) return confirmer(`${n} joue déjà sur un téléphone. C'est bien vous, sur un nouvel appareil ?`, "Oui, c'est moi", () => sinscrire(n, null, true));
    return sinscrire(n, S.ui.coul || 'rose', false);
  },
  sujet: (d) => { S.ui.sujet = d.p; peindre(); },
  async anecdote() {
    let t = net(val('anec'), 140).replace(/[.?! ]+$/, ''); if (t.length < 4) return bulle('Quelques mots de plus ?');
    t = `Qui, à cette table, ${t[0].toLowerCase()}${t.slice(1)} ?`;
    const r = nom(S.ui.sujet || S.pid);
    document.getElementById('anec').value = ''; S.ui.sujet = null; bulle('Dans le chapeau !');
    await addDoc(C('questions'), { t, r, pid: S.pid, uid: auth.currentUser.uid, ts: Date.now() });
  },
  retirerQ: (d) => deleteDoc(D('questions', d.id)),
  partager: async (d) => { try { if (navigator.share) await navigator.share({ title: 'Avant minuit', url: d.l }); else { await navigator.clipboard.writeText(d.l); bulle('Lien copié'); } } catch { /* partage annulé */ } },
  // missions
  cacher: () => { S.ui.cache = !S.ui.cache; peindre(); },
  reussie: () => confirmer('Mission accomplie sans vous faire prendre ? Tout le monde verra ce que vous avez fait.', 'Oui, 3 points pour moi', async () => {
    const m = S.secret.mission, n = S.secret.tirees; if (!m) return;
    await point(`m-${S.pid}-${n}`, S.pid, 3, 'mission', `${nom(S.pid)} a réussi sa mission : « ${m.t} »`); await nouvelleMission(); bulle('Bravo ! Nouvelle mission.');
  }),
  changer: () => confirmer('Changer de mission coûte un point.', 'Changer', async () => { await point(`c-${S.pid}-${S.secret.tirees}`, S.pid, -1, 'change'); await nouvelleMission(); }),
  cible: (d) => { S.ui.cible = d.p; peindre(); },
  async accuser() {
    const t = net(val('soupcon'), 160); if (t.length < 4) return bulle('Décrivez sa mission en quelques mots');
    const c = S.ui.cible; if (S.accus.some((a) => a.de === S.pid && a.contre === c && a.statut === 'attente')) return bulle(`${nom(c)} n'a pas encore répondu`);
    await addDoc(C('accusations'), { de: S.pid, contre: c, t, statut: 'attente', ts: Date.now() }); bulle(`Accusation envoyée à ${nom(c)}`); allerA('missions');
  },
  async avouer(d) {
    const a = S.accus.find((x) => x.id === d.id), m = S.secret.mission;
    await updateDoc(D('accusations', d.id), { statut: 'vrai' });
    await point(`a-${d.id}`, a.de, 2, 'limier', `${nom(a.de)} a démasqué ${nom(S.pid)} : « ${m.t} »`); await nouvelleMission(); bulle('Démasqué ! Voici une nouvelle mission.');
  },
  async nier(d) { const a = S.accus.find((x) => x.id === d.id); await updateDoc(D('accusations', d.id), { statut: 'faux' }); await point(`a-${d.id}`, a.de, -1, 'rate'); },
  // saboteur
  async sabLancer(d) {
    if (S.joueurs.length < 4) return bulle('Il faut être au moins quatre');
    if (S.so.test) { await Promise.all(S.indices.map((i) => deleteDoc(D('indices', i.id)))); await Promise.all(S.coups.filter((c) => c.cle === 'sab').map((c) => deleteDoc(D('coups', c.id)))); mem.ecrire(`coup-${S.code}-sab`, '[]'); return tirerDuo(d.r === 's' ? [S.pid, hasard(robots()).id] : melange(robots().map((b) => b.id)).slice(0, 2)); }
    const absents = (S.so.convives || []).filter((n) => !J(slug(n)));
    return confirmer(absents.length ? `Pas encore arrivés : ${absents.join(', ')}. Ils ne pourront pas être saboteurs. Lancer quand même ?` : 'Tout le monde est là. Tirer les deux saboteurs au sort ?', 'Tirer au sort', async () => {
      return tirerDuo(melange(S.joueurs.map((j) => j.id)).slice(0, 2));
    });
  },
  sabFait: (d) => confirmer(`« ${SABOTAGES[d.i][0]} » : c'est fait ? Un indice partira chez les enquêteurs.`, "C'est fait", () => setDoc(D('indices', 'sab-' + d.i), { idx: +d.i, quoi: SABOTAGES[d.i][1], qui: indiceSurDuo([S.pid, S.secret.sab.complice]), ts: Date.now() })),
  async sabIndice() { const { duo } = (await getDoc(D('prive', 'sab'))).data(); await addDoc(C('indices'), { idx: null, quoi: '', qui: indiceSurDuo(duo), ts: Date.now() }); bulle('Indice envoyé à toute la table'); },
  async suspect(d) {
    const s = S.ui.sus || JSON.parse(joue('sab') || '[]');
    S.ui.sus = s.includes(d.p) ? s.filter((x) => x !== d.p) : [...s, d.p].slice(-2);
    const v = JSON.stringify(S.ui.sus); peindre(); await coup('sab', v);
  },
  sabFin: () => confirmer('Clore le vote et révéler les saboteurs à toute la table ?', 'Révéler', async () => {
    const { duo } = (await getDoc(D('prive', 'sab'))).data(), votes = S.coups.filter((c) => c.cle === 'sab' && !duo.includes(c.pid));
    let bons = 0; const idx = S.indices.filter((i) => i.idx !== null).map((i) => i.idx), b = writeBatch(db);
    votes.forEach((c) => { const n = JSON.parse(c.v).filter((p) => duo.includes(p)).length; bons += n; if (n) b.set(D('points', 'sab-' + c.pid), { pid: c.pid, n: 3 * n, cat: 'enquete', t: '', ts: Date.now() }); });
    duo.forEach((p) => { if (idx.length) b.set(D('points', 'sab-' + p), { pid: p, n: 2 * idx.length, cat: 'sabotage', t: '', ts: Date.now() }); });
    b.update(D(), { sab: { ...S.so.sab, phase: 'revele', duo, idx, faits: idx.length, bons } }); await b.commit(); allerA('saboteur');
  }),
  // qui a écrit ça
  ecritLancer: (d) => lancerEcrit(QUESTIONS_ECRIT[d.i]),
  ecritPerso: () => { const q = net(val('perso'), 120); if (q.length < 5) return bulle('Écrivez une question'); return lancerEcrit(q); },
  repondre: () => { const t = net(val('reponse'), 180); if (t.length < 2) return bulle('Une petite réponse ?'); const p = coup(S.so.jeu.cle, t); peindre(); return p; },
  parier: (d) => { const p = coup(S.so.jeu.cle, d.p); peindre(); return p; },
  forcer: () => moteur(true),
  papierSuivant() { const j = S.so.jeu, i = j.i + 1; return i < j.papiers.length ? maj({ jeu: { ...j, phase: 'deviner', i, cle: `${j.id}-p${i}`, faits: [], auteur: null, bons: [] } }) : maj({ jeu: null }); },
  stop: () => confirmer('Arrêter ce jeu pour tout le monde ? Les points déjà marqués sont gardés.', 'Arrêter', () => maj({ jeu: null })),
  // intrus
  intrusLancer: () => S.joueurs.length < 3 ? bulle('Il faut être au moins trois') : lancerManche({ id: ident(), part: S.joueurs.map((j) => j.id) }, 1),
  voirMot: (d) => { S.ui['mot' + d.m] = !S.ui['mot' + d.m]; peindre(); },
  dit: () => coup(S.so.jeu.cle, 1),
  mancheSuivante: () => { const j = S.so.jeu; return j.manche < 3 ? lancerManche(j, j.manche + 1) : maj({ jeu: null }); },
  // quiz
  async quizLancer(d) {
    const n = +d.n, faits = S.so.quizFaits || [], libre = (l) => melange(l.filter((q) => !faits.includes(q.id)).map((q) => q.id));
    const perso = libre(S.questions).slice(0, Math.round(n * 0.3)), ton = libre(QUIZ.filter((q) => q.k === 'Tonnerre')).slice(0, Math.round(n * 0.2));
    const ids = melange([...perso, ...ton, ...libre(QUIZ.filter((q) => q.k === '2026')).slice(0, n - perso.length - ton.length)]);
    if (!ids.length) return bulle('Toutes les questions ont été posées');
    await maj({ jeu: questionPublique({ id: ident(), type: 'quiz', ids }, 0), quizFaits: [...faits, ids[0]] });
  },
  async buzzer() { const j = S.so.jeu; try { await setDoc(D('buzz', j.cle), { pid: S.pid, ts: Date.now() }); } catch { /* quelqu'un a été plus rapide */ } },
  voirRep: () => { S.ui.rep = true; peindre(); },
  choix: () => { const q = reponseQuiz(S.so.jeu.ids[S.so.jeu.i]); return maj({ 'jeu.choix': melange([q.r, ...q.c]) }); },
  async juge(d) {
    const j = S.so.jeu, q = reponseQuiz(j.ids[j.i]), p = S.buzz?.pid, rep = { r: q?.r || '', n: q?.n || '', p: null };
    if (d.o === 'rien') return maj({ jeu: { ...j, phase: 'reponse', rep } });
    if (!p) return;
    if (d.o === '1') { await point(j.cle, p, 2, 'quiz'); return maj({ jeu: { ...j, phase: 'reponse', rep: { ...rep, p } } }); }
    await point(j.cle, p, -1, 'quiz');
    const exclus = [...j.exclus, p], essai = j.essai + 1;
    return maj({ jeu: exclus.length >= S.joueurs.length ? { ...j, phase: 'reponse', rep } : { ...j, exclus, essai, cle: `${j.id}-${j.i}-${essai}` } });
  },
  questionSuivante() { const j = S.so.jeu, i = j.i + 1; return i < j.ids.length ? maj({ jeu: questionPublique(j, i), quizFaits: [...(S.so.quizFaits || []), j.ids[i]] }) : maj({ jeu: null }); },
  // blind test
  theme: (d) => { S.ui.th = d.t; peindre(); },
  async blindLancer(d) {
    const th = S.ui.th || 'tout', faits = S.so.blindFaits || [];
    const ids = melange(MORCEAUX.filter((m) => (th === 'tout' || m[0] === th) && !faits.includes(m[1])).map((m) => m[1])).slice(0, +d.n);
    if (!ids.length) return bulle('Tous les morceaux de ce thème sont passés');
    await maj({ jeu: titreBlind({ id: ident(), type: 'blind', ids }, 0), blindFaits: [...faits, ids[0]] });
  },
  ecouter() { if (!son.paused) return son.pause(); if (son.ended) son.currentTime = 0; return son.play().catch(() => bulle("L'extrait refuse de démarrer, touchez encore")); },
  reessayer: () => { sonDe = 0; preparer(S.so.jeu); peindre(); },
  async jugeBlind(d) {
    const j = S.so.jeu, m = morceau(j.ids[j.i]), p = S.buzz?.pid, rep = { a: m[2], t: m[3], p: null, n: 0 };
    if (d.o === 'rien') return maj({ jeu: { ...j, phase: 'reponse', rep } });
    if (!p) return;
    const n = +d.o;
    if (n) { son.play().catch(() => {}); await point(j.cle, p, n, 'blind'); return maj({ jeu: { ...j, phase: 'reponse', rep: { ...rep, p, n } } }); }
    const exclus = [...j.exclus, p], essai = j.essai + 1, fin = exclus.length >= S.joueurs.length;
    if (!fin) son.play().catch(() => {});
    await point(j.cle, p, -1, 'blind');
    return maj({ jeu: fin ? { ...j, phase: 'reponse', rep } : { ...j, exclus, essai, cle: `${j.id}-${j.i}-${essai}` } });
  },
  morceauSuivant() { const j = S.so.jeu, i = j.i + 1; son.pause(); return i < j.ids.length ? maj({ jeu: titreBlind(j, i), blindFaits: [...(S.so.blindFaits || []), j.ids[i]] }) : maj({ jeu: null }); },
  // baccalauréat
  bacLancer: () => S.joueurs.length < 3 ? bulle('Il faut être au moins trois') : mancheBac({ id: ident(), part: S.joueurs.map((j) => j.id) }, 1),
  bacFini() {
    const j = S.so.jeu, vides = j.cats.filter((_, k) => !(copie(j)[k] || '').trim()).length;
    const rendre = () => { S.ui.rendu = j.cle; const p = envoyerCopie(j, true); peindre(); return p; };
    return vides ? confirmer(`Il vous reste ${vides} case${vides > 1 ? 's' : ''} vide${vides > 1 ? 's' : ''}. Rendre votre copie quand même ?`, 'Oui, je rends', rendre) : rendre();
  },
  bacJuge(d) { const j = S.so.jeu, rep = structuredClone(j.rep), x = rep[j.c].l[d.k]; x.ok = !x.ok; return maj({ 'jeu.rep': rep }); },
  async bacSuite() {
    const j = S.so.jeu;
    if (j.c + 1 < j.cats.length) return maj({ 'jeu.c': j.c + 1 });
    const notes = notesBac(j.rep), gains = {};
    // points de la soirée : 4 au premier de la manche, 2 au deuxième, 1 au troisième (ex æquo compris)
    Object.entries(notes).forEach(([p, n]) => { const rang = Object.values(notes).filter((x) => x > n).length; if (n && rang < 3) gains[p] = [4, 2, 1][rang]; });
    await Promise.all(Object.entries(gains).map(([p, n]) => point(`${j.cle}-${p}`, p, n, 'bac')));
    return maj({ jeu: { ...j, phase: 'resultat', notes, gains } });
  },
  bacManche: () => { const j = S.so.jeu; return j.manche < 3 ? mancheBac(j, j.manche + 1) : maj({ jeu: null }); },
  podium: (d) => d.o === '1' ? confirmer('Révéler le podium sur tous les téléphones ?', 'Révéler', () => maj({ podium: true, jeu: null })) : maj({ podium: false }),
  effacer: () => confirmer('Effacer définitivement la soirée, les scores et toutes les réponses, pour tout le monde ?', 'Tout effacer', async () => {
    await vider(); A.quitter();
  })
};
const recents = {};
document.addEventListener('click', async (ev) => {
  const b = ev.target.closest('[data-a]'); if (!b || b.disabled) return;
  const a = b.dataset.a, k = a + JSON.stringify(b.dataset);
  // double appui : on ignore le second pour les actions qui écrivent
  if (!['cacher', 'voirMot', 'aller', 'suspect', 'oui', 'non', 'bacJuge', 'ecouter', 'theme'].includes(a)) { if (Date.now() - (recents[k] || 0) < 900) return; recents[k] = Date.now(); }
  try { await A[a](b.dataset); } catch (err) { console.error(a, err); bulle(err.code === 'permission-denied' ? (a === 'creer' ? 'Firebase refuse : les règles Firestore ne sont pas encore publiées' : 'Action refusée : rouvrez la page') : 'Le réseau hésite, réessayez'); }
});
document.addEventListener('input', (ev) => {
  const k = ev.target.dataset?.bac, j = S.so?.jeu; if (k === undefined || j?.type !== 'bac') return;
  const c = copie(j); c[k] = ev.target.value; mem.ecrire(cleCopie(j), JSON.stringify(Array.from(c, (x) => x || '')));
});
// chaque case quittée est aussi sauvegardée en ligne, au cas où le téléphone s'endorme
document.addEventListener('change', (ev) => { const j = S.so?.jeu; if (ev.target.dataset?.bac !== undefined && j?.type === 'bac' && j.phase === 'ecrire' && rendu !== j.cle && S.ui.rendu !== j.cle) envoyerCopie(j, false).catch(() => {}); });
setInterval(() => { if (S.so?.jeu?.type !== 'bac' || !S.so.jeu.sprint) return; const c = $('#compte'); if (c) c.textContent = restant(); rendreCopie(); if (S.so.jeu.phase === 'ecrire' && Date.now() - S.so.jeu.sprint > (SPRINT + 4) * 1000) moteur(); }, 500);
setInterval(() => { const m = $('#minuit'); if (m) m.textContent = minuit(); }, 10000);

// ---------- styles des jeux ajoutés ----------
document.head.append(Object.assign(document.createElement('style'), { textContent: `.menthe{background:#8fe0bd}.ciel{background:#bcd0ff}
.sur-menthe::before{box-shadow:0 14px 0 #4fa583}
.lettre{flex:none;width:92px;height:92px;border-radius:22px;background:#2340d8;color:#fff;display:grid;place-items:center;font:400 54px 'Dela Gothic One','Arial Black',sans-serif}
.bacrep{border-color:#d9c49a;align-items:center}.bacrep:last-child{border:0}.barre-mot{text-decoration:line-through;opacity:.65}
.juge{min-width:76px;min-height:44px;border-radius:22px;background:none;box-shadow:inset 0 0 0 2px #1c1410;padding:0 12px}.juge.oui{background:#1c1410;color:#fff4dc}
#compte{font-size:34px}
.essai{display:flex;justify-content:space-between;align-items:center;gap:12px;background:#1c1410;color:#fff4dc;border-radius:16px;padding:4px 6px 4px 16px;font-size:15px;box-shadow:0 0 0 2px #fff4dc}.essai button{min-height:40px;padding:0 16px;border-radius:12px;background:#f6cf6b;color:#1c1410;font-size:15px}` }));

// ---------- départ ----------
const prefixe = new URLSearchParams(location.hash.slice(1));
if (prefixe.has('hote')) { mem.ecrire('hote', prefixe.get('hote')); mem.ecrire('invites', prefixe.get('invites') || ''); }
let refus = '';
auth.authStateReady().then(() => auth.currentUser || signInAnonymously(auth)).catch((err) => { refus = err.code; }).then(async () => {
  await auth.authStateReady();
  if (!auth.currentUser) { $('#ecran').innerHTML = `<p class="attente">${/admin-restricted|operation-not-allowed|configuration-not-found/.test(refus) ? "La connexion anonyme n'est pas activée dans Firebase (Authentication, Méthodes de connexion)." : 'Connexion impossible. Vérifiez le réseau, puis rechargez la page.'}</p>`; return; }
  const code = (new URLSearchParams(location.search).get('s') || (prefixe.has('hote') ? '' : mem.lire('code')) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5);
  if (code) entrer(code); else peindre();
});
