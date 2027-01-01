/* Lucarne mobile
   Application autonome : les données vivent dans le téléphone (IndexedDB),
   TMDB est interrogé directement avec la clé saisie dans Profil.
   Portage de Lucarne PC (interface.py, episodes.py, ajout_series.py, mise_a_jour_tmdb.py). */
"use strict";

const VERSION = "5.1.0";          // à changer en même temps que dans sw.js
const LOGO = `<img class="logo-mini" src="icons/logo.svg" alt="Lucarne" width="26" height="26">`;
const SCHEMA = 4;                 // version de la structure des données (2 : fiches acteurs ; 3 : détails et commentaires des épisodes ; 4 : films)
const API = "https://api.themoviedb.org/3";
const IMG = "https://image.tmdb.org/t/p/";
const LANGUE = "fr-FR";
const DELAI_MAJ_H = 24;           // mise à jour TMDB automatique au plus une fois par jour
const DELAI_EXPORT_J = 30;        // rappel d'export au-delà de 30 jours
const REPORT_RAPPEL_J = 7;        // « Plus tard » masque le rappel pendant 7 jours
const DELAI_ACTEUR_J = 90;        // une fiche acteur est rafraîchie au-delà de 90 jours
const DELAI_FILM_VU_J = 30;       // un film déjà vu n'est rafraîchi qu'au-delà de 30 jours
const DEBUT_STATS = "2027-01-01"; // l'activité (onglets Activité et Films, récapitulatifs) ne compte qu'à partir de cette date
const DELAISSEE_J = 60;           // une série « En cours » est dite délaissée au-delà de 60 jours sans épisode
const MAX_FILMS_A_VOIR = 5;       // « À regarder » : au-delà, les films à voir sont repliés

const STATUTS_TMDB = { "Returning Series": "En cours de diffusion", "Ended": "Terminée", "Canceled": "Annulée",
  "In Production": "En production", "Planned": "Prévue", "Pilot": "Pilote" };
const TYPES_TMDB = { "Scripted": "Fiction", "Miniseries": "Mini-série", "Documentary": "Documentaire",
  "Reality": "Téléréalité", "Talk Show": "Talk-show", "News": "Information", "Video": "Vidéo" };
const CHAMPS_PERSO = ["statut", "note", "ambiance", "theme", "commentaire"];
const STATUTS_FILM = { "Released": "Sorti", "Post Production": "En postproduction", "In Production": "En production",
  "Planned": "Prévu", "Rumored": "Annoncé", "Canceled": "Annulé" };
const SUIVIS = { saisons: "Saisons", episodes: "Épisodes totaux", statut_tmdb: "Statut TMDB" };
const FILTRES = ["Tout", "Séries", "Films", "En cours", "À voir", "Vu", "En pause", "En attente", "Terminée", "Abandonnée", "Nouveaux épisodes"];
const PALIERS = [[9, 5, "9 et plus"], [8, 4, "8 à 8,9"], [7, 3, "7 à 7,9"], [5, 2, "5 à 6,9"], [-Infinity, 1, "Moins de 5"]];

// ======================================================================
// Outils
// ======================================================================
const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const virgule = x => x == null || x === "" ? "–" : String(x).replace(".", ",");
const fr1 = x => (Math.round(x * 10) / 10).toFixed(1).replace(".", ",");
const aujourdhui = () => new Date().toLocaleDateString("sv-SE");   // AAAA-MM-JJ en heure locale
const SE = (s, e) => `S${String(s).padStart(2, "0")}E${String(e).padStart(2, "0")}`;
const dateFr = d => d ? new Date(d + "T12:00:00").toLocaleDateString("fr-BE", {day: "numeric", month: "short", year: "numeric"}) : "";
const dateCourte = d => d ? new Date(d + "T12:00:00").toLocaleDateString("fr-BE", {weekday: "short", day: "numeric", month: "short"}) : "";
const dureeFr = m => m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, "0")}` : `${m} min`;
const pluriel = (n, mot) => `${n.toLocaleString("fr-BE")} ${mot}${n > 1 ? "s" : ""}`;
const initiales = n => String(n || "?").split(/\s+/).map(x => x[0]).slice(0, 2).join("").toUpperCase().replace(/É/g, "E");   // « É » → « E » en capitales (DESIGN.md)
const image = (url, taille) => url ? String(url).replace(/\/t\/p\/[a-z0-9]+\//, `/t/p/${taille}/`) : "";
const SVG_BULLE = `<svg class="bulle" viewBox="0 0 24 24" role="img" aria-label="commenté"><path d="M4 5h16v11H9l-5 4z"/></svg>`;
const SVG_COCHE = `<svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;

function classeNote(n) {
  if (n == null || n === "" || isNaN(Number(n))) return 0;
  for (const [min, c] of PALIERS) if (Number(n) >= min) return c;
  return 0;
}
const BADGE_FILM = `<span class="badge film">Film</span>`;
const pastille = n => `<span class="pastille n${classeNote(n)}">${virgule(n)}</span>`;

function toast(msg, erreur) {
  const t = $("#toast"); t.textContent = msg; t.className = "visible" + (erreur ? " erreur" : "");
  clearTimeout(t._h); t._h = setTimeout(() => t.className = "", erreur ? 5000 : 2200);
}
function img(url, taille, cls, alt = "") {
  return url ? `<img class="${cls || ""}" src="${esc(image(url, taille))}" alt="${esc(alt)}" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'${cls || ""} ph'}))">`
             : `<div class="${cls || ""} ph"></div>`;
}

// ======================================================================
// Stockage (IndexedDB)
// ======================================================================
const MAGASINS = ["series", "archives", "episodes", "vus", "casting", "meta", "acteurs", "details_episodes", "commentaires_episodes", "films"];
let base = null;

function ouvrirBase() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open("lucarne", 4);
    r.onupgradeneeded = () => { for (const m of MAGASINS) if (!r.result.objectStoreNames.contains(m)) r.result.createObjectStore(m); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  });
}
function transaction(magasins, mode, travail) {
  return new Promise((ok, ko) => {
    const t = base.transaction(magasins, mode);
    const res = travail(t);
    t.oncomplete = () => ok(res);
    t.onerror = () => ko(t.error);
    t.onabort = () => ko(t.error || new Error("Écriture interrompue"));
  });
}
const ecrire = (magasin, cle, valeur) => transaction([magasin], "readwrite", t => t.objectStore(magasin).put(valeur, cle));
const effacer = (magasin, cle) => transaction([magasin], "readwrite", t => t.objectStore(magasin).delete(cle));
function toutLire(magasin) {
  return new Promise((ok, ko) => {
    const st = base.transaction([magasin]).objectStore(magasin), out = {};
    const r = st.openCursor();
    r.onsuccess = () => { const c = r.result; if (c) { out[c.key] = c.value; c.continue(); } else ok(out); };
    r.onerror = () => ko(r.error);
  });
}

// ======================================================================
// Données en mémoire
// ======================================================================
let series = [], films = [], archives = [], episodes = {}, vus = {}, casting = {}, meta = {}, fichesActeurs = {}, detailsEpisodes = {}, commentairesEpisodes = {};
let indexActeurs = new Map();
// Un film se reconnaît à sa clé : « film_<numéro TMDB> » (TMDB numérote films et séries séparément).
const estFilm = x => String(x.k).startsWith("film_");
const tous = () => [...series, ...films];
const parTitre = (a, b) => String(a.titre).localeCompare(String(b.titre), "fr", {sensitivity: "base"});
const parCle = () => new Map(tous().map(s => [s.k, s]));

async function chargerTout() {
  const [s, a, e, v, c, m, ac, de, ce, fi] = await Promise.all(MAGASINS.map(toutLire));
  series = Object.values(s); archives = Object.values(a); episodes = e; vus = v; casting = c; meta = m; fichesActeurs = ac; detailsEpisodes = de; commentairesEpisodes = ce; films = Object.values(fi);
  for (const x of series) x.vus = nbVus(x);
  trier(); indexer();
}
function trier() { series.sort(parTitre); films.sort(parTitre); }
const nbVus = s => Object.keys(vus[s.k] || {}).length;
const sauverSerie = async s => { const {vus: _v, ...propre} = s; await ecrire("series", s.k, propre); figerBilan().catch(() => {}); };
const listes = () => {
  const l = meta.listes || {statuts: [], ambiances: [], themes: []};
  const out = {};
  for (const [cle, champ] of [["statuts", "statut"], ["ambiances", "ambiance"], ["themes", "theme"]]) {
    const b = [...(l[cle] || [])];
    for (const s of series) if (s[champ] && !b.includes(s[champ])) b.push(s[champ]);
    out[cle] = b;
  }
  return out;
};

function indexer() {
  indexActeurs = new Map();
  const presentes = new Set(tous().map(s => s.k));
  for (const [k, liste] of Object.entries(casting)) {
    if (!presentes.has(k)) continue;
    for (const a of liste || []) {
      if (!indexActeurs.has(a.id)) indexActeurs.set(a.id, {nom: a.nom, photo: a.photo, series: []});
      const e = indexActeurs.get(a.id);
      if (!e.photo && a.photo) e.photo = a.photo;
      e.series.push({k, role: a.role});
    }
  }
}

// ---------- Épisodes (portage d'episodes.py) ----------
const diffuse = (ep, auj) => !ep.date || ep.date <= auj;
function ordreDiffuses(k) {
  const d = episodes[k], auj = aujourdhui(), out = [];
  if (!d) return out;
  for (const s of [...d.saisons].sort((a, b) => a.n - b.n))
    for (const ep of s.episodes) if (diffuse(ep, auj)) out.push(`${s.n}-${ep.e}`);
  return out;
}
function prochainAVoir(k) {
  const v = vus[k] || {};
  return ordreDiffuses(k).find(c => !(c in v)) || null;
}
function trouverEp(k, cleEp) {
  const d = episodes[k]; if (!d) return null;
  const [sn, en] = cleEp.split("-").map(Number);
  const sa = d.saisons.find(x => x.n === sn);
  const ep = sa && sa.episodes.find(x => x.e === en);
  return ep ? {saison: sa, ep} : null;
}
const restants = s => { const v = vus[s.k] || {}; return ordreDiffuses(s.k).filter(c => !(c in v)).length; };
const derniereVue = k => Object.values(vus[k] || {}).filter(Boolean).sort().pop() || "";
const aNouveaux = s => s.statut === "Terminée" && Number(s.episodes) > 0 && (s.vus || 0) < Number(s.episodes);

// ---------- Films ----------
const sorti = f => f.sortie ? f.sortie <= aujourdhui() : f.statut_tmdb === "Sorti";
// Enregistre d'abord, puis met la mémoire à jour : un échec d'écriture ne laisse pas d'état faux à l'écran.
async function modifierFilm(f, champs) {
  await ecrire("films", f.k, {...f, ...champs});
  Object.assign(f, champs);
}
const marquerVu = f => modifierFilm(f, {statut: "Vu", vu_le: aujourdhui()});

async function cocher(s, cocherListe, decocherListe) {
  const v = {...(vus[s.k] || {})}, auj = aujourdhui();
  for (const c of cocherListe || []) if (!(c in v)) v[c] = auj;
  for (const c of decocherListe || []) delete v[c];
  await ecrire("vus", s.k, v);
  vus[s.k] = v; s.vus = Object.keys(v).length;
  figerBilan().catch(() => {});
  return s.vus;
}

function calendrier() {
  const auj = new Date(aujourdhui() + "T12:00:00");
  const iso = d => d.toLocaleDateString("sv-SE");
  const debut = iso(new Date(auj.getTime() - 30 * 864e5)), fin = iso(new Date(auj.getTime() + 180 * 864e5)), a = iso(auj);
  const recents = [], aVenir = [], annonces = [];
  for (const s of series) {
    const d = episodes[s.k]; if (!d) continue;
    const v = vus[s.k] || {};
    for (const sa of d.saisons) {
      if (!sa.episodes.length) { annonces.push({k: s.k, s: sa.n, nom: sa.nom, date: sa.date}); continue; }
      for (const ep of sa.episodes) {
        if (!ep.date) continue;
        const it = {k: s.k, s: sa.n, e: ep.e, titre: ep.titre, date: ep.date};
        if (debut <= ep.date && ep.date <= a && !(`${sa.n}-${ep.e}` in v)) recents.push(it);
        else if (a < ep.date && ep.date <= fin) { it.premier = ep.e === 1; aVenir.push(it); }
      }
    }
  }
  for (const f of films) {
    if (f.statut === "Vu" || sorti(f)) continue;
    if (f.sortie) aVenir.push({k: f.k, date: f.sortie}); else annonces.push({k: f.k, nom: f.statut_tmdb || "Pas encore sorti", date: null});
  }
  aVenir.sort((x, y) => x.date.localeCompare(y.date) || x.k.localeCompare(y.k) || x.s - y.s || x.e - y.e);
  annonces.sort((x, y) => (x.date || "9999").localeCompare(y.date || "9999"));
  return {recents, aVenir, annonces, aujourdhui: a};
}

// ======================================================================
// TMDB (portage d'ajout_series.py et episodes.py)
// ======================================================================
async function tmdb(chemin, params = {}) {
  const cle = (meta.reglages || {}).cle;
  if (!cle) throw new Error("Aucune clé TMDB : saisis-la dans Profil › Clé TMDB.");
  const url = new URL(API + chemin);
  const entetes = {Accept: "application/json"};
  if (cle.startsWith("eyJ")) entetes.Authorization = "Bearer " + cle; else url.searchParams.set("api_key", cle);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let essai = 0; essai < 5; essai++) {
    let r;
    try { r = await fetch(url, {headers: entetes}); }
    catch (e) { if (essai === 4) throw new Error("Pas de connexion à TMDB."); await pause(2000 * (essai + 1)); continue; }
    if (r.status === 429) { await pause((Number(r.headers.get("Retry-After")) || 2) * 1000 + 500); continue; }
    if (r.status === 401) throw new Error("Clé TMDB refusée (401). Vérifie-la dans Profil.");
    if (r.status === 404) return null;
    if (r.status >= 500) { await pause(2000 * (essai + 1)); continue; }
    if (!r.ok) throw new Error(`TMDB a répondu ${r.status}.`);
    return r.json();
  }
  throw new Error("TMDB ne répond pas.");
}
const pause = ms => new Promise(r => setTimeout(r, ms));
const url = (chemin, taille) => chemin ? IMG + taille + chemin : "";
const premier = (items, cle = "name") => ((items || []).find(i => i[cle]) || {})[cle] || "";

function extraireCasting(d, maxi = 150) {
  const ag = (d.aggregate_credits || {}).cast;
  const out = (ag || []).slice().sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999)).slice(0, maxi).map(a => {
    const roles = (a.roles || []).map(r => r.character).filter(Boolean);
    return {id: a.id, nom: a.name, role: roles[0] || "", photo: a.profile_path || "", ordre: a.order ?? 9999, episodes: a.total_episode_count};
  });
  return out.filter(a => a.id);
}

async function ficheSerie(num) {
  const d = await tmdb(`/tv/${num}`, {language: LANGUE, append_to_response: "aggregate_credits"});
  if (!d) return null;
  let synopsis = d.overview || "";
  if (!synopsis) { const en = await tmdb(`/tv/${num}`, {language: "en-US"}); if (en && en.overview) synopsis = "[EN] " + en.overview; }
  const saisons = (d.seasons || []).filter(s => (s.season_number || 0) > 0);
  const durees = d.episode_run_time || [];
  const duree = durees.length ? Math.round(durees.reduce((a, b) => a + b, 0) / durees.length) : ((d.last_episode_to_air || {}).runtime || null);
  const prem = d.first_air_date || "";
  const cast = extraireCasting(d);
  return {
    num: Number(num), k: "serie_" + num,
    titre: d.name || "", original: d.original_name || "", langue: d.original_language || "",
    pays: (d.origin_country || []).join(", "), annee: /^\d{4}/.test(prem) ? Number(prem.slice(0, 4)) : null,
    premiere: prem || null, derniere: d.last_air_date || null,
    statut_tmdb: STATUTS_TMDB[d.status] || d.status || null, format: TYPES_TMDB[d.type] || d.type || null,
    genres: (d.genres || []).map(g => g.name).filter(Boolean).slice(0, 5),
    note_tmdb: Math.round((d.vote_average || 0) * 10) / 10, votes: d.vote_count || 0,
    saisons: d.number_of_seasons || saisons.length,
    episodes: d.number_of_episodes || saisons.reduce((a, s) => a + (s.episode_count || 0), 0),
    duree, createur: premier(d.created_by) || null, acteurs: cast.slice(0, 3).map(a => a.nom),
    chaine: premier(d.networks) || null, production: premier(d.production_companies) || null,
    synopsis, affiche: url(d.poster_path, "w342"), fond: url(d.backdrop_path, "w780"),
    lien: `https://www.themoviedb.org/tv/${num}?language=fr`,
    _casting: cast,
  };
}

async function recupererEpisodes(num) {
  const b = await tmdb(`/tv/${num}`, {language: LANGUE});
  if (!b) return null;
  const numeros = (b.seasons || []).map(s => s.season_number).filter(n => n > 0).sort((a, c) => a - c);
  const infos = Object.fromEntries((b.seasons || []).map(s => [s.season_number, s]));
  const saisons = [];
  for (let i = 0; i < numeros.length; i += 20) {
    const lot = numeros.slice(i, i + 20);
    const d = await tmdb(`/tv/${num}`, {language: LANGUE, append_to_response: lot.map(n => "season/" + n).join(",")}) || {};
    for (const n of lot) {
      const sd = d["season/" + n] || {};
      const eps = (sd.episodes || []).filter(e => e.episode_number != null)
        .map(e => ({e: e.episode_number, titre: e.name || "", date: e.air_date || null, duree: e.runtime ?? null,
          resume: e.overview || "", image: e.still_path || "", note: e.vote_average ? Math.round(e.vote_average * 10) / 10 : null,
          votes: e.vote_count || 0, type: e.episode_type && e.episode_type !== "standard" ? e.episode_type : null}))
        .sort((a, c) => a.e - c.e);
      saisons.push({n, nom: (infos[n] || {}).name || `Saison ${n}`, date: (infos[n] || {}).air_date || sd.air_date || null, episodes: eps});
    }
  }
  const nx = b.next_episode_to_air;
  return {maj: aujourdhui(), statut: b.status, saisons,
    prochain: nx ? {s: nx.season_number, e: nx.episode_number, titre: nx.name, date: nx.air_date} : null};
}

// Date de sortie retenue : la sortie belge (cinéma d'abord), sinon la date générale de TMDB.
// Une sortie belge postérieure de plus d'un an est une ressortie : elle est ignorée.
function dateSortie(d) {
  const be = (((d.release_dates || {}).results || []).find(r => r.iso_3166_1 === "BE") || {}).release_dates || [];
  const premiere = types => be.filter(x => types.includes(x.type) && x.release_date).map(x => x.release_date.slice(0, 10)).sort()[0];
  const belge = premiere([2, 3]) || premiere([4, 5, 6]), generale = d.release_date || null;
  if (belge && (!generale || new Date(belge) - new Date(generale) < 365 * 864e5)) return {sortie: belge, sortie_be: true};
  return {sortie: generale, sortie_be: false};
}
async function ficheFilm(num) {
  const d = await tmdb(`/movie/${num}`, {language: LANGUE, append_to_response: "credits,release_dates"});
  if (!d) return null;
  let synopsis = d.overview || "";
  if (!synopsis) { const en = await tmdb(`/movie/${num}`, {language: "en-US"}); if (en && en.overview) synopsis = "[EN] " + en.overview; }
  const credits = d.credits || {}, dates = dateSortie(d), annee = String(d.release_date || dates.sortie || "").slice(0, 4);
  const cast = (credits.cast || []).filter(a => a.id).sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999)).slice(0, 150)
    .map(a => ({id: a.id, nom: a.name, role: a.character || "", photo: a.profile_path || "", ordre: a.order ?? 9999}));
  const pays = (d.origin_country || []).length ? d.origin_country : (d.production_countries || []).map(p => p.iso_3166_1);
  return {
    num: Number(num), k: "film_" + num,
    titre: d.title || "", original: d.original_title || "", langue: d.original_language || "",
    pays: pays.join(", "), annee: annee ? Number(annee) : null, ...dates,
    statut_tmdb: STATUTS_FILM[d.status] || d.status || null,
    genres: (d.genres || []).map(g => g.name).filter(Boolean).slice(0, 5),
    note_tmdb: Math.round((d.vote_average || 0) * 10) / 10, votes: d.vote_count || 0, duree: d.runtime || null,
    realisation: [...new Set((credits.crew || []).filter(c => c.job === "Director").map(c => c.name).filter(Boolean))],
    synopsis, affiche: url(d.poster_path, "w342"), fond: url(d.backdrop_path, "w780"),
    lien: `https://www.themoviedb.org/movie/${num}?language=fr`, maj: aujourdhui(),
    _casting: cast,
  };
}

// Séries et films sont cherchés séparément puis intercalés : chaque liste garde l'ordre de pertinence de TMDB.
async function rechercherTmdb(q) {
  const params = {query: q, language: LANGUE, include_adult: "false"};
  const [tv, cine] = await Promise.all([tmdb("/search/tv", params), tmdb("/search/movie", params)]);
  const lire = (d, prefixe) => ((d || {}).results || []).slice(0, 15).map(r => ({
    k: prefixe + r.id, num: r.id, titre: r.name || r.title, original: r.original_name || r.original_title,
    annee: (r.first_air_date || r.release_date || "").slice(0, 4),
    affiche: r.poster_path ? IMG + "w154" + r.poster_path : "", synopsis: (r.overview || "").slice(0, 260)}));
  const s = lire(tv, "serie_"), f = lire(cine, "film_"), out = [];
  for (let i = 0; i < Math.max(s.length, f.length); i++) out.push(...[s[i], f[i]].filter(Boolean));
  return out;
}

async function ajouterFilm(num) {
  const k = "film_" + num;
  if (films.some(f => f.k === k)) throw new Error("Ce film est déjà dans ta liste.");
  const d = await ficheFilm(num);
  if (!d) throw new Error("Film introuvable sur TMDB.");
  const {_casting, ...champs} = d;
  const f = {...champs, statut: "À voir", vu_le: null, note: null, ajoute_le: new Date().toISOString()};
  await transaction(["films", "casting"], "readwrite", t => { t.objectStore("films").put(f, k); t.objectStore("casting").put(_casting, k); });
  casting[k] = _casting; films.push(f); trier(); indexer();
  return f;
}

async function ajouterSerie(num) {
  const k = "serie_" + num;
  if (series.some(s => s.k === k)) throw new Error("Cette série est déjà dans ta liste.");
  const f = await ficheSerie(num);
  if (!f) throw new Error("Série introuvable sur TMDB.");
  const eps = await recupererEpisodes(num);
  const {_casting, ...s} = f;
  for (const c of CHAMPS_PERSO) s[c] = null;
  s.ajoute_le = aujourdhui();
  await transaction(["series", "casting", "episodes", "vus"], "readwrite", t => {
    t.objectStore("series").put(s, k);
    t.objectStore("casting").put(_casting, k);
    if (eps) t.objectStore("episodes").put(eps, k);
    t.objectStore("vus").put({}, k);
  });
  casting[k] = _casting; if (eps) episodes[k] = eps; vus[k] = {};
  s.vus = 0; series.push(s); trier(); indexer();
  return s;
}

// Archives communes aux séries et aux films : la clé dit dans quel magasin restaurer.
async function archiver(s) {
  const {vus: _v, ...a} = s, magasin = estFilm(s) ? "films" : "series"; a.archive_le = aujourdhui();
  await transaction([magasin, "archives"], "readwrite", t => { t.objectStore("archives").put(a, s.k); t.objectStore(magasin).delete(s.k); });
  archives.push(a); series = series.filter(x => x.k !== s.k); films = films.filter(x => x.k !== s.k); indexer();
}
async function restaurer(k) {
  const a = archives.find(x => x.k === k); if (!a) return;
  const {archive_le, ...s} = a, magasin = estFilm(s) ? "films" : "series";
  await transaction([magasin, "archives"], "readwrite", t => { t.objectStore(magasin).put(s, k); t.objectStore("archives").delete(k); });
  archives = archives.filter(x => x.k !== k);
  if (estFilm(s)) films.push(s); else { s.vus = nbVus(s); series.push(s); }
  trier(); indexer();
}

// ---------- Mise à jour TMDB de toute la collection (portage de mise_a_jour_tmdb.py) ----------
const filmAMettreAJour = f => f.statut !== "Vu" || !f.maj || (Date.now() - new Date(f.maj + "T12:00:00").getTime()) > DELAI_FILM_VU_J * 864e5;
// Renvoie les changements à noter au journal, ou null si le film n'existe plus sur TMDB.
async function mettreAJourFilm(f) {
  const d = await ficheFilm(f.num);
  if (!d) return null;
  if (!films.includes(f)) return [];          // archivé pendant la mise à jour
  const {_casting, num, k, ...champs} = d;
  const modifs = f.sortie !== d.sortie ? [`Sortie : ${dateFr(f.sortie) || "inconnue"} → ${dateFr(d.sortie) || "inconnue"}`] : [];
  Object.assign(f, champs);
  await transaction(["films", "casting"], "readwrite", t => { t.objectStore("films").put({...f}, f.k); t.objectStore("casting").put(_casting, f.k); });
  casting[f.k] = _casting;
  return modifs;
}
const etatMaj = {enCours: false, fait: 0, total: 0, message: ""};
async function mettreAJour() {
  if (etatMaj.enCours) return;
  if (!navigator.onLine) { etatMaj.message = "Hors connexion : mise à jour TMDB reportée."; return; }
  const file = [...series, ...films.filter(filmAMettreAJour)];
  Object.assign(etatMaj, {enCours: true, fait: 0, total: file.length, message: "Mise à jour TMDB en cours…"});
  rafraichirMaj();
  const journal = [];
  let erreurs = 0, changements = 0;
  async function ouvrier() {
    while (file.length) {
      const s = file.shift();
      try {
        const f = estFilm(s) ? null : await ficheSerie(s.num);
        const modifsFilm = estFilm(s) ? await mettreAJourFilm(s) : null;
        if (modifsFilm) { if (modifsFilm.length) { changements++; journal.push(`${s.titre} : ${modifsFilm.join(" ; ")}`); } }
        else if (!f) { journal.push(`${s.titre} : introuvable sur TMDB, fiche laissée telle quelle.`); }
        else {
          let eps = null;
          try { eps = await recupererEpisodes(s.num); } catch (e) { eps = null; }
          const {_casting, num, k, ...champs} = f;
          const modifs = Object.entries(SUIVIS).filter(([c]) => s[c] != null && f[c] != null && String(s[c]) !== String(f[c]))
            .map(([c, lib]) => `${lib} : ${s[c]} → ${f[c]}`);
          Object.assign(s, champs);
          await transaction(["series", "casting", "episodes"], "readwrite", t => {
            const {vus: _v, ...propre} = s;
            t.objectStore("series").put(propre, s.k);
            t.objectStore("casting").put(_casting, s.k);
            if (eps) t.objectStore("episodes").put(eps, s.k);
          });
          casting[s.k] = _casting; if (eps) episodes[s.k] = eps;
          if (modifs.length) { changements++; journal.push(`${s.titre} : ${modifs.join(" ; ")}`); }
        }
      } catch (e) {
        if (/401|Aucune clé/.test(e.message)) { file.length = 0; etatMaj.message = e.message; erreurs = -1; break; }
        erreurs++; journal.push(`${s.titre} : erreur (${e.message})`);
      }
      etatMaj.fait++; rafraichirMaj();
    }
  }
  await Promise.all([ouvrier(), ouvrier(), ouvrier(), ouvrier()]);
  indexer();
  if (erreurs >= 0) {
    meta.derniereMaj = new Date().toISOString();
    meta.journal = {date: meta.derniereMaj, lignes: journal};
    await ecrire("meta", "derniereMaj", meta.derniereMaj);
    await ecrire("meta", "journal", meta.journal);
    etatMaj.message = `Données TMDB à jour : ${pluriel(etatMaj.fait, "titre")}, ${changements} changement(s)` + (erreurs ? `, ${erreurs} erreur(s).` : ".");
  }
  etatMaj.enCours = false;
  rafraichirMaj();
  const ici = (location.hash.slice(1) || "regarder").split("/")[0];
  if ($("#fiche").hidden && (ici === "regarder" || ici === "liste")) router();   // pas sous une fiche, ni pendant une saisie
}
function majAutoSiNecessaire() {
  if (!(meta.reglages || {}).cle || !tous().length) return;
  const d = meta.derniereMaj ? new Date(meta.derniereMaj) : null;
  if (!d || (Date.now() - d.getTime()) > DELAI_MAJ_H * 3600e3) mettreAJour();
}
function rafraichirMaj() {
  const el = $("#etat-maj"); if (!el) return;
  el.innerHTML = etatMaj.enCours
    ? `Mise à jour TMDB ${etatMaj.fait} / ${etatMaj.total}<div class="mini-piste"><div style="width:${etatMaj.total ? etatMaj.fait / etatMaj.total * 100 : 0}%"></div></div>`
    : esc(etatMaj.message || (meta.derniereMaj ? `Dernière mise à jour : ${new Date(meta.derniereMaj).toLocaleString("fr-BE", {dateStyle: "medium", timeStyle: "short"})}` : "Aucune mise à jour TMDB pour l'instant."));
  const b = $("#b-maj"); if (b) b.disabled = etatMaj.enCours;
}

// ======================================================================
// Sauvegarde et transfert (format JSON)
// ======================================================================
function construireExport() {
  return {format: "lucarne", version: SCHEMA, exporte_le: new Date().toISOString(), origine: "Lucarne mobile " + VERSION,
    series: series.map(({vus: _v, ...s}) => s), films, archives, episodes, vus, casting, acteurs: fichesActeurs, details_episodes: detailsEpisodes, commentaires_episodes: commentairesEpisodes, listes: meta.listes || listes(), bilans: meta.bilans || {}};
}
async function exporter(partager) {
  const nom = `lucarne-sauvegarde-${new Date().toLocaleString("sv-SE").slice(0, 16).replace(/[-: ]/g, "").replace(/^(\d{8})/, "$1-")}`;
  const contenu = JSON.stringify(construireExport());
  let echec = "";
  if (partager) {
    // Partagé en .txt : Chrome Android refuse de partager un fichier .json (« Permission denied »). Le contenu est le même.
    const fichier = new File([contenu], nom + ".txt", {type: "text/plain"});
    try {
      if (!navigator.canShare || !navigator.canShare({files: [fichier]})) throw new Error("non pris en charge par ce navigateur");
      await navigator.share({files: [fichier], title: "Sauvegarde Lucarne"});
    } catch (e) {
      if (e.name === "AbortError") return false;   // partage annulé par l'utilisateur
      echec = e.message || e.name;
    }
  }
  if (!partager || echec) {
    const a = Object.assign(document.createElement("a"), {href: URL.createObjectURL(new Blob([contenu], {type: "application/json"})), download: nom + ".json"});
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }
  const date = new Date().toISOString();
  await ecrire("meta", "dernierExport", date); meta.dernierExport = date;
  if (echec) toast(`Partage impossible (${echec}). Fichier enregistré dans Téléchargements.`, true);
  return true;
}
// Bouton neutralisé pendant le partage : un second appui ferait échouer le premier.
async function partagerExport(bouton) {
  bouton.disabled = true;
  try { return await exporter(true); }
  catch (e) { toast("Export impossible : " + e.message, true); return false; }
  finally { bouton.disabled = false; }
}
// Texte du rappel d'export, ou "" s'il n'y a pas lieu de le montrer.
function texteRappelExport() {
  const jours = iso => Math.floor((Date.now() - new Date(iso).getTime()) / 864e5);
  if (meta.rappelReporte && jours(meta.rappelReporte) < REPORT_RAPPEL_J) return "";
  if (!meta.dernierExport) return "Tu n'as encore jamais exporté tes données.";
  const j = jours(meta.dernierExport);
  return j > DELAI_EXPORT_J ? `Ton dernier export date de ${j} jours.` : "";
}
async function importer(texte) {
  let d;
  try { d = JSON.parse(texte); } catch (e) { throw new Error("Ce fichier n'est pas une sauvegarde Lucarne lisible."); }
  if (!d || d.format !== "lucarne" || !Array.isArray(d.series)) throw new Error("Ce fichier n'est pas une sauvegarde Lucarne.");
  if (d.version > SCHEMA) throw new Error("Cette sauvegarde vient d'une version plus récente de Lucarne : mets d'abord l'application à jour.");
  d = migrerExport(d);
  const contenu = (s, f) => pluriel(s, "série") + (f ? ` et ${pluriel(f, "film")}` : "");
  const n = contenu(d.series.length, d.films.length), nv = Object.values(d.vus || {}).reduce((a, v) => a + Object.keys(v).length, 0);
  if (tous().length && !confirm(`Remplacer ta collection actuelle (${contenu(series.length, films.length)}) par celle de ce fichier (${n}, ${nv} épisodes vus) ?\n\nConseil : exporte d'abord tes données actuelles si tu n'es pas sûr.`)) return false;
  if (!tous().length && !confirm(`Importer ${n}, avec ${nv} épisodes vus ?`)) return false;
  await transaction(["series", "archives", "episodes", "vus", "casting", "meta", "acteurs", "details_episodes", "commentaires_episodes", "films"], "readwrite", t => {
    for (const m of ["series", "archives", "episodes", "vus", "casting", "acteurs", "details_episodes", "commentaires_episodes", "films"]) t.objectStore(m).clear();
    for (const f of d.films) t.objectStore("films").put(f, f.k);
    for (const [cle, v] of Object.entries(d.commentaires_episodes || {})) t.objectStore("commentaires_episodes").put(v, cle);
    for (const [cle, v] of Object.entries(d.details_episodes || {})) t.objectStore("details_episodes").put(v, cle);
    for (const [id, f] of Object.entries(d.acteurs || {})) t.objectStore("acteurs").put(f, Number(id));
    for (const s of d.series) t.objectStore("series").put(s, s.k);
    for (const a of d.archives || []) t.objectStore("archives").put(a, a.k);
    for (const [k, v] of Object.entries(d.episodes || {})) t.objectStore("episodes").put(v, k);
    for (const [k, v] of Object.entries(d.vus || {})) t.objectStore("vus").put(v, k);
    for (const [k, v] of Object.entries(d.casting || {})) t.objectStore("casting").put(v, k);
    if (d.listes) t.objectStore("meta").put(d.listes, "listes");
    t.objectStore("meta").put(d.bilans || {}, "bilans");       // absent des exports antérieurs à la 5.1.0
    t.objectStore("meta").put(SCHEMA, "schema");
    // Le fichier importé est la dernière sauvegarde connue : le rappel d'export compte à partir de sa date.
    const age = Date.now() - new Date(d.exporte_le).getTime();
    t.objectStore("meta").put(age >= 0 ? d.exporte_le : new Date().toISOString(), "dernierExport");
    t.objectStore("meta").delete("rappelReporte");
  });
  await chargerTout();
  demanderStockagePersistant();
  return n;
}
function migrerExport(d) {
  // Conversions des anciens fichiers d'export, version par version.
  if ((d.version || 1) < 2) d.acteurs = {};          // v1 → v2 : pas encore de fiches acteurs
  if ((d.version || 1) < 3) { d.details_episodes = {}; d.commentaires_episodes = {}; } // v2 → v3
  if ((d.version || 1) < 4) d.films = [];            // v3 → v4 : pas encore de films
  d.films = d.films || [];
  d.version = SCHEMA;
  return d;
}
async function migrerBase() {
  const actuel = meta.schema || (series.length ? 1 : SCHEMA);
  if (actuel >= SCHEMA) { if (!meta.schema) await ecrire("meta", "schema", SCHEMA); meta.schema = SCHEMA; return; }
  // Export de sécurité proposé avant toute conversion.
  if (confirm("Cette nouvelle version de Lucarne doit convertir tes données. Exporter une sauvegarde de sécurité avant ?")) await exporter(false);
  // v1 → v2 : magasin « acteurs » ; v2 → v3 : magasins « details_episodes » et « commentaires_episodes ». v3 → v4 : magasin « films ». Créés vides à l'ouverture de la base ;
  // les résumés et vignettes des épisodes arrivent à la mise à jour TMDB suivante. Rien d'autre ne change.
  await ecrire("meta", "schema", SCHEMA); meta.schema = SCHEMA;
}
async function demanderStockagePersistant() {
  try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (e) {}
}

// ======================================================================
// Navigation
// ======================================================================
let tousFilms = false;                 // « À regarder » : films à voir dépliés
let filtre = null, recherche = "", inclureAbandon = false, ficheOuverte = null, tousActeurs = false;
let ongletCourant = null, depuisFiche = false, derniereFicheK = null, acteurOuvert = null, episodeOuvert = null;
const positions = {};

let hashCourant = "";
const positionsFiche = {};
function router() {
  const h = location.hash.slice(1) || "regarder";
  if (!$("#fiche").hidden && hashCourant) positionsFiche[hashCourant] = $("#fiche").scrollTop;
  hashCourant = h;
  figerBilan().catch(() => {});
  $("#fiche").classList.remove("bilan");
  if (h.startsWith("annee/")) {
    const an = Number(h.slice(6));
    if (anneesBilan().includes(an)) { if ($("#fiche").hidden && ongletCourant) positions[ongletCourant] = window.scrollY; return ouvrirBilan(an); }
    history.replaceState(null, "", "#stats"); return router();
  }
  if (h.startsWith("fiche/") || h.startsWith("acteur/") || h.startsWith("episode/")) {
    if ($("#fiche").hidden && ongletCourant) positions[ongletCourant] = window.scrollY;
    if (h.startsWith("fiche/")) {
      const s = tous().find(x => x.k === h.slice(6));
      if (s) { ouvrirFiche(s); $("#fiche").scrollTop = positionsFiche[h] || 0; return; }
    } else if (h.startsWith("episode/")) {
      const [, k, sn, en] = h.split("/"), s = series.find(x => x.k === k);
      if (s && trouverEp(k, `${sn}-${en}`)) { ouvrirEpisode(s, Number(sn), Number(en)); $("#fiche").scrollTop = positionsFiche[h] || 0; return; }
    } else if (Number(h.slice(7)) > 0) { ouvrirActeur(Number(h.slice(7))); $("#fiche").scrollTop = positionsFiche[h] || 0; return; }
    history.replaceState(null, "", "#liste"); hashCourant = "liste";
    return router();
  }
  depuisFiche = !$("#fiche").hidden;
  fermerFiche();
  const onglet = h.split("/")[0];
  const actif = {stats: "profil", archives: "profil", journal: "profil", acteurs: "profil"}[onglet] || onglet;
  document.querySelectorAll("#onglets a").forEach(a => a.classList.toggle("actif", a.dataset.onglet === actif));
  const vues = {regarder: vueRegarder, liste: vueListe, ajouter: vueAjouter, profil: vueProfil, stats: vueStats, archives: vueArchives, acteurs: vueActeurs};
  (vues[onglet] || vueRegarder)();
  window.scrollTo(0, depuisFiche && onglet === ongletCourant ? positions[onglet] || 0 : 0);
  ongletCourant = onglet;
}
const allerFiche = k => { location.hash = "#fiche/" + k; };
function fermerFiche() {
  if ($("#fiche").hidden) return;
  $("#fiche").hidden = true; $("#fiche").innerHTML = ""; document.body.classList.remove("fiche-ouverte"); ficheOuverte = null; acteurOuvert = null; episodeOuvert = null;
}
document.addEventListener("click", e => {
  const el = e.target.closest("[data-k]:not(button)");
  if (el && !e.target.closest("#fiche .ep") && el.dataset.k) { e.preventDefault(); allerFiche(el.dataset.k); }
});

// ======================================================================
// Écran « À regarder »
// ======================================================================
// Après un cochage : ne redessine que si l'on est toujours sur l'écran (l'utilisateur a pu changer d'onglet entre-temps).
function redessinerRegarder() { if (ongletCourant === "regarder" && $("#fiche").hidden) vueRegarder(); }
function vueRegarder() {
  const ecran = $("#ecran");
  if (!tous().length && !archives.length) {
    ecran.innerHTML = `<div class="entete-ecran"><h1>Bienvenue</h1></div>
      <div class="bloc"><h2>Ta collection est vide</h2>
        <p class="aide">Importe le fichier de sauvegarde préparé depuis Lucarne PC, ou commence une collection neuve en saisissant ta clé TMDB dans Profil puis en ajoutant des séries ou des films.</p>
        <div class="rangee"><button type="button" class="primaire" id="b-importer-accueil">Importer une sauvegarde</button>
        <button type="button" onclick="location.hash='#profil'">Aller au Profil</button></div></div>`;
    $("#b-importer-accueil").onclick = () => $("#fichier-import").click();
    return;
  }
  const enCours = series.filter(s => s.statut === "En cours").map(s => ({s, p: prochainAVoir(s.k)})).filter(x => x.p)
    .sort((a, b) => derniereVue(b.s.k).localeCompare(derniereVue(a.s.k)) || a.s.titre.localeCompare(b.s.titre, "fr"));
  const nouveaux = series.filter(s => s.statut === "Terminée").map(s => ({s, p: prochainAVoir(s.k)})).filter(x => x.p);
  const aJour = series.filter(s => s.statut === "En cours" && !prochainAVoir(s.k));
  const cartes = l => l.map(({s, p}) => {
    const t = trouverEp(s.k, p), r = restants(s), tot = Number(s.episodes) || 0, pct = tot ? Math.min(100, s.vus / tot * 100) : 0;
    return `<div class="carte-ep c${classeNote(s.note)}">
      ${img(s.affiche, "w154", "affiche")}
      <div class="info" data-k="${s.k}"><div class="t">${esc(s.titre)}</div>
        <div class="e">${SE(t.saison.n, t.ep.e)}${t.ep.titre ? " · " + esc(t.ep.titre) : ""}</div>
        <div class="r">${r} épisode${r > 1 ? "s" : ""} à voir</div>
        <div class="barre"><div style="width:${pct}%"></div></div></div>
      <button type="button" class="coche" data-vu="${s.k}|${p}" aria-label="Marquer ${esc(SE(t.saison.n, t.ep.e))} de ${esc(s.titre)} comme vu">${SVG_COCHE}</button></div>`;
  }).join("");
  const aVoir = films.filter(f => f.statut !== "Vu" && sorti(f)).sort((a, b) => String(b.ajoute_le || "").localeCompare(String(a.ajoute_le || "")) || parTitre(a, b));
  const cartesFilms = l => l.map(f => `<div class="carte-ep c${classeNote(f.note)}">
      ${img(f.affiche, "w154", "affiche")}
      <div class="info" data-k="${f.k}"><div class="t">${esc(f.titre)}</div>
        <div class="e">${[f.annee, f.duree ? dureeFr(f.duree) : ""].filter(Boolean).join(" · ")}</div>
        <div class="r">${(f.genres || []).slice(0, 2).map(esc).join(", ")}</div></div>
      <button type="button" class="coche" data-film="${f.k}" aria-label="Marquer ${esc(f.titre)} comme vu">${SVG_COCHE}</button></div>`).join("");
  const cal = calendrier(), m = parCle();
  const garde = it => { const s = m.get(it.k); return s && (inclureAbandon || s.statut !== "Abandonnée"); };
  const ligne = it => { const s = m.get(it.k);
    if (estFilm(s)) return `<div class="agenda-ligne" data-k="${it.k}"><span class="date">${dateCourte(it.date)}</span>${img(s.affiche, "w92", "")}
      <div><div class="ser">${esc(s.titre)}${BADGE_FILM}</div><div class="epi">${s.sortie_be ? "Sortie en Belgique" : "Sortie"}</div></div><span></span></div>`;
    return `<div class="agenda-ligne" data-k="${it.k}"><span class="date">${dateCourte(it.date)}</span>${img(s.affiche, "w92", "")}
      <div><div class="ser">${esc(s.titre)}${it.premier ? `<span class="badge">${it.s === 1 ? "Nouvelle série" : "Nouvelle saison"}</span>` : ""}</div>
      <div class="epi">${SE(it.s, it.e)}${it.titre ? " · " + esc(it.titre) : ""}</div></div>${pastille(s.note)}</div>`; };
  const auj = new Date(cal.aujourdhui + "T12:00:00");
  const finSem = new Date(auj); finSem.setDate(auj.getDate() + ((7 - auj.getDay()) % 7));
  const finSuiv = new Date(finSem); finSuiv.setDate(finSem.getDate() + 7);
  const iso = d => d.toLocaleDateString("sv-SE");
  const groupes = new Map();
  for (const it of cal.aVenir.filter(garde)) {
    let g = it.date <= iso(finSem) ? "Cette semaine" : it.date <= iso(finSuiv) ? "La semaine prochaine"
      : new Date(it.date + "T12:00:00").toLocaleDateString("fr-BE", {month: "long", year: "numeric"});
    g = g[0].toUpperCase() + g.slice(1);
    if (!groupes.has(g)) groupes.set(g, []);
    groupes.get(g).push(it);
  }
  const annonces = cal.annonces.filter(garde), rappel = texteRappelExport(), bilanPret = anneeAAnnoncer();
  // Le rappel se place avant l'en-tête : le style de la première série dépend de « .entete-ecran + .carte-ep ».
  $("#ecran").innerHTML = `
    ${bilanPret ? `<div class="bloc rappel-export annonce-bilan"><h2>Ton année ${bilanPret}</h2><p class="aide">${texteAnnonceBilan(bilanPret)}</p>
      <div class="rangee"><button type="button" id="b-bilan-voir">Voir</button><button type="button" id="b-bilan-plus-tard">Plus tard</button></div></div>` : ""}
    ${rappel ? `<div class="bloc rappel-export"><p class="aide">${rappel}</p>
      <div class="rangee"><button type="button" id="b-rappel-exporter">Exporter</button><button type="button" id="b-rappel-plus-tard">Plus tard</button></div></div>` : ""}
    <div class="entete-ecran"><h1>À regarder</h1><span class="compte">${pluriel(enCours.length, "série")} en cours${films.length ? `<br>${pluriel(aVoir.length, "film")} à voir` : ""}</span></div>
    ${cartes(enCours) || `<div class="vide">Aucune série « En cours » avec un épisode à regarder.</div>`}
    ${aJour.length ? `<div class="sous-titre">À jour, en attente de nouveaux épisodes : ${aJour.map(s => esc(s.titre)).join(", ")}.</div>` : ""}
    ${nouveaux.length ? `<h2 class="titre-section">Nouveaux épisodes (séries terminées)</h2>${cartes(nouveaux)}` : ""}
    ${aVoir.length ? `<h2 class="titre-section">Films à voir</h2>${cartesFilms(tousFilms ? aVoir : aVoir.slice(0, MAX_FILMS_A_VOIR))}
      ${aVoir.length > MAX_FILMS_A_VOIR && !tousFilms ? `<button type="button" class="lien" id="tous-films">Afficher les ${aVoir.length} films à voir</button>` : ""}` : ""}
    <h2 class="titre-section">À venir</h2>
    <label class="option-ligne"><input type="checkbox" id="inclure-abandon"${inclureAbandon ? " checked" : ""}> Inclure les séries abandonnées</label>
    ${[...groupes.entries()].map(([g, l]) => `<h3 class="sous-titre">${esc(g)}</h3>${l.map(ligne).join("")}`).join("")
      || `<div class="vide">${films.length ? "Aucun épisode ni film annoncé." : "Aucun épisode annoncé dans les six prochains mois."}</div>`}
    ${[["Saisons annoncées, épisodes pas encore connus", annonces.filter(a => !a.k.startsWith("film_"))], ["Films sans date de sortie", annonces.filter(a => a.k.startsWith("film_"))]]
      .filter(([, l]) => l.length).map(([titre, l]) => `<h3 class="sous-titre">${titre}</h3>${l.map(a => { const s = m.get(a.k);
      return `<div class="agenda-ligne" data-k="${a.k}"><span class="date">${a.date ? dateCourte(a.date) : "Date inconnue"}</span>${img(s.affiche, "w92", "")}
        <div><div class="ser">${esc(s.titre)}</div><div class="epi">${esc(a.nom)}</div></div>${estFilm(s) ? "<span></span>" : pastille(s.note)}</div>`; }).join("")}`).join("")}`;
  if (rappel) {
    $("#b-rappel-exporter").onclick = async e => { const b = e.currentTarget.closest(".bloc"); if (await partagerExport(e.currentTarget)) b.remove(); };
    $("#b-rappel-plus-tard").onclick = async e => {
      const b = e.currentTarget.closest(".bloc");
      meta.rappelReporte = new Date().toISOString(); await ecrire("meta", "rappelReporte", meta.rappelReporte);
      b.remove();
    };
  }
  if (bilanPret) {
    $("#b-bilan-voir").onclick = () => { location.hash = "#annee/" + bilanPret; };
    $("#b-bilan-plus-tard").onclick = async e => {
      const b = e.currentTarget.closest(".bloc");
      meta.bilanReporte = new Date().toISOString(); await ecrire("meta", "bilanReporte", meta.bilanReporte);
      b.remove();
    };
  }
  $("#inclure-abandon").onchange = e => { inclureAbandon = e.target.checked; vueRegarder(); };
  const plusFilms = $("#tous-films"); if (plusFilms) plusFilms.onclick = () => { tousFilms = true; const y = window.scrollY; vueRegarder(); window.scrollTo(0, y); };
  $("#ecran").querySelectorAll("button[data-film]").forEach(b => b.onclick = async () => {
    const f = films.find(x => x.k === b.dataset.film);
    b.classList.add("fait"); b.disabled = true;
    try { await marquerVu(f); toast(`${f.titre} vu`); setTimeout(redessinerRegarder, 350); }
    catch (e) { toast(e.message, true); vueRegarder(); }
  });
  $("#ecran").querySelectorAll("button[data-vu]").forEach(b => b.onclick = async () => {
    const [k, c] = b.dataset.vu.split("|"); const s = series.find(x => x.k === k);
    b.classList.add("fait"); b.disabled = true;
    try {
      await cocher(s, [c], []);
      const t = trouverEp(k, c); toast(`${s.titre} · ${SE(t.saison.n, t.ep.e)} vu`);
      if (!prochainAVoir(k) && s.statut !== "Terminée" && (Number(s.episodes) || 0) <= s.vus && s.statut_tmdb && /Terminée|Annulée/.test(s.statut_tmdb)
          && confirm(`Dernier épisode de « ${s.titre} » vu. Passer le statut à « Terminée » ?`)) { s.statut = "Terminée"; await sauverSerie(s); }
      setTimeout(vueRegarder, 350);
    } catch (e) { toast(e.message, true); vueRegarder(); }
  });
}

// ======================================================================
// Écran « Ma liste »
// ======================================================================
const correspond = (s, f) => f === "Tout" ? true : f === "Séries" ? !estFilm(s) : f === "Films" ? estFilm(s) : f === "Nouveaux épisodes" ? aNouveaux(s) : s.statut === f;
function vueListe() {
  const notees = tous().filter(s => classeNote(s.note) > 0).length;
  $("#ecran").innerHTML = `
    <div class="entete-ecran"><h1>Ma liste</h1><span class="compte">${pluriel(series.length, "série")} · ${films.length ? `${pluriel(films.length, "film")}<br>${pluriel(notees, "noté")}` : pluriel(notees, "notée")}</span></div>
    <label class="cache" for="recherche">Rechercher un titre</label>
    <input type="search" id="recherche" placeholder="Rechercher un titre" autocomplete="off" value="${esc(recherche)}">
    <div class="filtres" id="filtres"></div>
    <div class="grille-series" id="grille"></div>
    <div class="legende">${[[0, "sans note"], [1, "< 5"], [2, "5 à 6,9"], [3, "7 à 7,9"], [4, "8 à 8,9"], [5, "9 et +"]]
      .map(([c, l]) => `<span class="c${c}"><i></i>${l}</span>`).join("")}</div>`;
  $("#recherche").oninput = e => { recherche = e.target.value; dessinerGrille(); };
  $("#filtres").onclick = e => { const b = e.target.closest(".filtre"); if (!b) return;
    filtre = b.dataset.f === "Tout" || filtre === b.dataset.f ? null : b.dataset.f; dessinerFiltres(); dessinerGrille(); };
  dessinerFiltres(); dessinerGrille();
}
function dessinerFiltres() {
  $("#filtres").innerHTML = FILTRES.map(f => {
    const n = tous().filter(s => correspond(s, f)).length;
    if (f === "Nouveaux épisodes" && !n) return "";
    const actif = f === "Tout" ? !filtre : filtre === f;
    return `<button type="button" class="filtre${actif ? " actif" : ""}" data-f="${esc(f)}" aria-pressed="${actif}">${esc(f)}<span class="n">${n}</span></button>`;
  }).join("");
}
function dessinerGrille() {
  const q = norm(recherche.trim());
  const v = tous().sort(parTitre).filter(s => (!filtre || correspond(s, filtre)) && (!q || norm(s.titre).includes(q) || norm(s.original).includes(q)));
  $("#grille").innerHTML = v.map(s => {
    const tot = Number(s.episodes) || 0, pct = estFilm(s) ? (s.statut === "Vu" ? 100 : 0) : tot ? Math.min(100, Math.round(s.vus / tot * 100)) : 0;
    return `<a class="tuile c${classeNote(s.note)}" href="#fiche/${s.k}">
      <div class="cadre"><div class="ini">${esc(s.titre)}</div>
        ${s.affiche ? `<img src="${esc(image(s.affiche, "w185"))}" alt="" loading="lazy" onerror="this.remove()">` : ""}
        ${estFilm(s) ? `<span class="nv film">Film</span>` : aNouveaux(s) ? `<span class="nv">Nouveau</span>` : ""}
        <div class="barre${pct >= 100 ? " fini" : ""}"><div style="width:${pct}%"></div></div></div>
      <div class="t">${esc(s.titre)}</div></a>`;
  }).join("") || `<div class="vide" style="grid-column:1/-1">Aucun titre ne correspond.</div>`;
}

// ======================================================================
// Écran « Ajouter »
// ======================================================================
let derniersResultats = [], derniereRecherche = "";
function vueAjouter() {
  const sansCle = !(meta.reglages || {}).cle;
  $("#ecran").innerHTML = `
    <div class="entete-ecran"><h1>Ajouter</h1></div>
    ${sansCle ? `<div class="bloc"><p class="aide">Saisis d'abord ta clé TMDB dans Profil pour pouvoir chercher des séries et des films.</p><button type="button" onclick="location.hash='#profil'">Aller au Profil</button></div>` : ""}
    <form class="form-ligne" id="form-recherche" role="search">
      <label class="cache" for="q-ajout">Titre à rechercher sur TMDB</label>
      <input type="search" id="q-ajout" placeholder="Titre de la série ou du film" autocomplete="off" value="${esc(derniereRecherche)}" enterkeyhint="search">
      <button type="submit" class="primaire">Chercher</button></form>
    <div id="resultats"></div>`;
  $("#form-recherche").onsubmit = async e => {
    e.preventDefault();
    const q = $("#q-ajout").value.trim(); if (!q) return;
    derniereRecherche = q; $("#q-ajout").blur();
    $("#resultats").innerHTML = `<div class="sous-titre">Recherche…</div>`;
    try { derniersResultats = await rechercherTmdb(q); dessinerResultats(); }
    catch (err) { $("#resultats").innerHTML = `<div class="err-champ">${esc(err.message)}</div>`; }
  };
  $("#resultats").onclick = async e => {
    const b = e.target.closest("button[data-ajout]"); if (!b) return;
    b.disabled = true; b.textContent = "Ajout…";
    try {
      const [type, num] = b.dataset.ajout.split("_"), film = type === "film";
      const s = await (film ? ajouterFilm : ajouterSerie)(Number(num)); toast(`« ${s.titre} » ajouté${film ? "" : "e"}`); allerFiche(s.k);
    }
    catch (err) { b.disabled = false; b.textContent = "Ajouter"; toast(err.message, true); }
  };
  if (derniersResultats.length) dessinerResultats();
}
function dessinerResultats() {
  const presentes = new Set(tous().map(s => s.k)), archivees = new Set(archives.map(a => a.k));
  $("#resultats").innerHTML = derniersResultats.map(x => {
    const k = x.k, film = estFilm(x);
    return `<div class="resultat">${x.affiche ? `<img src="${esc(x.affiche)}" alt="" loading="lazy">` : `<div class="ph"></div>`}
      <div class="info"><div class="t">${esc(x.titre)}${film ? BADGE_FILM : ""}</div>
        <div class="s">${[x.annee, x.original !== x.titre ? x.original : ""].filter(Boolean).map(esc).join(" · ")}</div>
        <div class="syn">${esc(x.synopsis)}</div></div>
      ${presentes.has(k) ? `<span class="deja">Dans ta liste</span>` : archivees.has(k) ? `<span class="deja">${film ? "Archivé" : "Archivée"}</span>`
        : `<button type="button" class="primaire" data-ajout="${k}">Ajouter</button>`}</div>`;
  }).join("") || `<div class="vide">Aucun résultat sur TMDB.</div>`;
}

// ======================================================================
// Écran « Profil »
// ======================================================================
const hVues = s => {
  const d = episodes[s.k], v = vus[s.k] || {};
  if (d) { let m = 0; for (const sa of d.saisons) for (const ep of sa.episodes) if (`${sa.n}-${ep.e}` in v) m += ep.duree || Number(s.duree) || 0; return m / 60; }
  return (s.vus || 0) * (Number(s.duree) || 0) / 60;
};
const hRestantes = s => Math.max(0, (Number(s.episodes) || 0) - (s.vus || 0)) * (Number(s.duree) || 0) / 60;

function vueProfil() {
  const r = meta.reglages || {};
  const notees = tous().filter(s => classeNote(s.note) > 0), filmsVus = films.filter(f => f.statut === "Vu");
  const moy = notees.length ? notees.reduce((a, s) => a + Number(s.note), 0) / notees.length : 0;
  const nv = series.reduce((a, s) => a + (s.vus || 0), 0), h = series.reduce((a, s) => a + hVues(s), 0) + filmsVus.reduce((a, f) => a + (Number(f.duree) || 0) / 60, 0);
  const theme = document.documentElement.dataset.theme;
  $("#ecran").innerHTML = `
    <div class="entete-ecran"><h1>Profil</h1></div>
    <div class="kpis">
      <div class="kpi"><div class="l">Séries</div><div class="v">${series.length}</div></div>
      <div class="kpi"><div class="l">Films</div><div class="v">${films.length}</div></div>
      <div class="kpi"><div class="l">Épisodes vus</div><div class="v">${nv.toLocaleString("fr-BE")}</div></div>
      <div class="kpi"><div class="l">Films vus</div><div class="v">${filmsVus.length}</div></div>
      <div class="kpi"><div class="l">Ta note moyenne</div><div class="v">${notees.length ? fr1(moy) : "–"}</div></div>
      <div class="kpi"><div class="l">Heures de visionnage</div><div class="v">${Math.round(h).toLocaleString("fr-BE")} h</div></div>
    </div>
    <button type="button" class="lien-ecran" onclick="location.hash='#stats'">Statistiques <span>›</span></button>
    <button type="button" class="lien-ecran" onclick="location.hash='#acteurs'">Acteurs de ta collection <span>${indexActeurs.size.toLocaleString("fr-BE")} ›</span></button>
    <button type="button" class="lien-ecran" onclick="location.hash='#archives'">Archives <span>${archives.length} ›</span></button>

    <div class="bloc"><h2>Données TMDB</h2>
      <p class="aide">Rafraîchit fiches, épisodes et casting de tes séries et de tes films. Se lance seule au plus une fois par jour, à l'ouverture.</p>
      <div class="etat-maj" id="etat-maj"></div>
      <div class="rangee"><button type="button" id="b-maj">Mettre à jour maintenant</button></div>
      ${meta.journal && meta.journal.lignes.length ? `<details style="margin-top:10px"><summary style="min-height:44px;display:flex;align-items:center;cursor:pointer">Journal de la dernière mise à jour (${meta.journal.lignes.length})</summary>
        <div class="journal">${meta.journal.lignes.map(l => `<div>${esc(l)}</div>`).join("")}</div></details>` : ""}</div>

    <div class="bloc"><h2>Sauvegarde et transfert</h2>
      <p class="aide">Un fichier unique contient toutes tes données (séries, films, épisodes vus, archives). Il se recharge sur un autre téléphone ou un ordinateur avec « Importer ».
        ${meta.dernierExport ? `<br>Dernier export : ${new Date(meta.dernierExport).toLocaleString("fr-BE", {dateStyle: "medium", timeStyle: "short"})}.` : "<br>Aucun export pour l'instant."}</p>
      <div class="rangee"><button type="button" id="b-partager" class="primaire">Exporter et partager…</button>
        <button type="button" id="b-telecharger">Exporter dans Téléchargements</button>
        <button type="button" id="b-importer">Importer un fichier</button></div></div>

    <div class="bloc"><h2>Clé TMDB</h2>
      <p class="aide">Clé d'API (32 caractères) ou jeton de lecture (commence par eyJ). Elle reste dans ce téléphone et n'est jamais exportée.</p>
      <label>Clé<input type="password" id="f-cle" value="${esc(r.cle || "")}" autocomplete="off" spellcheck="false"></label>
      <div class="rangee"><button type="button" id="b-cle" class="primaire">Enregistrer et tester</button></div></div>

    <div class="bloc"><h2>Affichage</h2>
      <div class="rangee"><button type="button" id="b-theme">${theme === "sombre" ? "Passer en mode clair" : "Passer en mode sombre"}</button></div></div>

    <div class="bloc"><h2>Application</h2>
      <p class="aide">Version ${VERSION}. Les mises à jour arrivent seules à l'ouverture, avec une connexion.</p>
      <div class="rangee"><button type="button" id="b-verif">Rechercher une mise à jour</button></div></div>`;
  rafraichirMaj();
  $("#b-maj").onclick = () => { if (!(meta.reglages || {}).cle) return toast("Saisis d'abord ta clé TMDB.", true); mettreAJour(); };
  $("#b-partager").onclick = e => partagerExport(e.currentTarget);
  $("#b-telecharger").onclick = async () => { if (await exporter(false)) toast("Fichier enregistré dans Téléchargements"); };
  $("#b-importer").onclick = () => $("#fichier-import").click();
  $("#b-theme").onclick = async () => {
    const t = document.documentElement.dataset.theme === "sombre" ? "clair" : "sombre";
    appliquerTheme(t); meta.reglages = {...(meta.reglages || {}), theme: t}; await ecrire("meta", "reglages", meta.reglages); vueProfil();
  };
  $("#b-cle").onclick = async () => {
    const cle = $("#f-cle").value.trim();
    meta.reglages = {...(meta.reglages || {}), cle}; await ecrire("meta", "reglages", meta.reglages);
    if (!cle) return toast("Clé effacée");
    try { await tmdb("/configuration"); toast("Clé TMDB valide"); } catch (e) { toast(e.message, true); }
  };
  $("#b-verif").onclick = async () => {
    const reg = navigator.serviceWorker && await navigator.serviceWorker.getRegistration();
    if (!reg) return toast("Mise à jour indisponible ici.", true);
    await reg.update(); if (!reg.waiting && !reg.installing) toast("Lucarne est à jour.");
  };
}
function appliquerTheme(t) {
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem("theme", t); } catch (e) {}
  document.querySelector('meta[name="theme-color"]').content = t === "sombre" ? "#0B0B0B" : "#FFFFFF";
}

function vueArchives() {
  $("#ecran").innerHTML = `<button type="button" class="retour" onclick="history.back()">‹ Profil</button>
    <div class="entete-ecran"><h1>Archives</h1><span class="compte">${archives.length}</span></div>
    ${archives.map(a => `<div class="resultat">${img(a.affiche, "w92", "")}
      <div class="info"><div class="t">${esc(a.titre)}${estFilm(a) ? BADGE_FILM : ""}</div><div class="s">${esc(a.statut || "Sans statut")}${a.archive_le ? ` · archivé${estFilm(a) ? "" : "e"} le ` + dateFr(a.archive_le) : ""}</div></div>
      <button type="button" data-restaurer="${a.k}">Restaurer</button></div>`).join("") || `<div class="vide">Aucune archive.</div>`}`;
  $("#ecran").querySelectorAll("[data-restaurer]").forEach(b => b.onclick = async () => {
    await restaurer(b.dataset.restaurer); toast(b.dataset.restaurer.startsWith("film_") ? "Film restauré" : "Série restaurée"); vueArchives();
  });
}

// ---------- Statistiques (portage de l'interface PC) ----------
function compter(f) {
  const m = new Map();
  for (const s of series) for (const v of [].concat(f(s))) { const k = v || "Non renseigné"; m.set(k, (m.get(k) || 0) + 1); }
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
function barres(paires, total, couleur) {
  const max = Math.max(1, ...paires.map(p => p[1]));
  return paires.map(([lab, n, cls]) => `<div class="hbar"><span class="lab">${esc(lab)}</span>
    <div class="piste"><div class="${cls || ""}" style="width:${n / max * 100}%;${cls ? "" : couleur ? "background:" + couleur : ""}"></div></div>
    <span class="val">${(total ? n / total * 100 : 0).toFixed(1).replace(".", ",")} % · ${n}</span></div>`).join("");
}
function barresVal(paires, max, couleur) {
  max = max || Math.max(1e-9, ...paires.map(p => p[1]));
  return paires.map(([lab, v, txt, cls]) => `<div class="hbar"><span class="lab">${esc(lab)}</span>
    <div class="piste"><div class="${cls || ""}" style="width:${Math.max(0, v) / max * 100}%;${cls ? "" : "background:" + couleur}"></div></div>
    <span class="val">${txt}</span></div>`).join("");
}
const estNotee = s => classeNote(s.note) > 0;
function moyennePar(f, min = 2) {
  const m = new Map();
  for (const s of series.filter(estNotee)) for (const k of [].concat(f(s)).filter(Boolean)) { const e = m.get(k) || [0, 0]; e[0] += Number(s.note); e[1]++; m.set(k, e); }
  return [...m.entries()].filter(([, e]) => e[1] >= min).map(([k, e]) => [k, e[0] / e[1], `${fr1(e[0] / e[1])} · ${e[1]}`, "n" + classeNote(e[0] / e[1])]).sort((a, b) => b[1] - a[1]);
}
function tauxAbandon(groupes) {
  return groupes.map(([lab, l]) => { const ab = l.filter(s => s.statut === "Abandonnée").length, n = l.length;
    return [lab, n ? ab / n * 100 : 0, `${n ? Math.round(ab / n * 100) : 0} % · ${ab}/${n}`, null, n]; }).filter(p => p[4] > 0);
}
function lignesSeries(liste, droite, vide = "Aucune série.") {
  return liste.map(s => `<div class="mini" data-k="${s.archive_le ? "" : s.k}">${img(s.affiche, "w92", "")}<span class="t">${esc(s.titre)}</span><span class="val">${droite(s)}</span></div>`).join("")
    || `<div class="sous-titre">${vide}</div>`;
}
const nomRegion = (() => { try { const d = new Intl.DisplayNames(["fr"], {type: "region"}); return c => { try { return d.of(c) || c; } catch (e) { return c; } }; } catch (e) { return c => c; } })();
const nomLangue = (() => { try { const d = new Intl.DisplayNames(["fr"], {type: "language"}); return c => { try { const n = d.of(c); return n ? n[0].toUpperCase() + n.slice(1) : c; } catch (e) { return c; } }; } catch (e) { return c => c; } })();
function nuage() {
  const pts = series.filter(s => estNotee(s) && Number(s.note_tmdb) > 0);
  const W = 340, H = 250, m = 32, x0 = 4, x1 = 10, y0 = 2, y1 = 10;
  const X = v => m + (v - x0) / (x1 - x0) * (W - m - 10), Y = v => H - m - (v - y0) / (y1 - y0) * (H - m - 10);
  let g = "";
  for (let v = x0; v <= x1; v++) g += `<line x1="${X(v)}" y1="${Y(y0)}" x2="${X(v)}" y2="${Y(y1)}" style="stroke:var(--grid)"/><text x="${X(v)}" y="${H - m + 16}" font-size="11" text-anchor="middle" style="fill:var(--text-3)">${v}</text>`;
  for (let v = y0; v <= y1; v += 2) g += `<line x1="${X(x0)}" y1="${Y(v)}" x2="${X(x1)}" y2="${Y(v)}" style="stroke:var(--grid)"/><text x="${m - 6}" y="${Y(v) + 4}" font-size="11" text-anchor="end" style="fill:var(--text-3)">${v}</text>`;
  g += `<line x1="${X(4)}" y1="${Y(4)}" x2="${X(10)}" y2="${Y(10)}" style="stroke:var(--border-strong)" stroke-dasharray="4 4"/>`;
  g += pts.map(s => `<circle cx="${X(Math.min(x1, Math.max(x0, Number(s.note_tmdb))))}" cy="${Y(Math.max(y0, Number(s.note)))}" r="4.5" style="fill:var(--n${classeNote(s.note)}c)" fill-opacity=".9" data-k="${s.k}"><title>${esc(s.titre)} — toi ${fr1(s.note)} · TMDB ${fr1(s.note_tmdb)}</title></circle>`).join("");
  g += `<text x="${(W + m) / 2}" y="${H - 2}" font-size="11.5" text-anchor="middle" style="fill:var(--text-2)">Note TMDB</text>
        <text x="11" y="${(H - m) / 2}" font-size="11.5" text-anchor="middle" style="fill:var(--text-2)" transform="rotate(-90 11 ${(H - m) / 2})">Ta note</text>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Ta note comparée à la note TMDB">${g}</svg>`;
}
function vueStats() {
  const onglet = location.hash.split("/")[1];
  (onglet === "series" ? vueStatsSeries : onglet === "films" ? vueStatsFilms : vueStatsActivite)();
}
// Les trois onglets partagent l'écran « #stats » ; passer de l'un à l'autre ne crée pas d'entrée d'historique.
function enteteStats(actif, portee) {
  return `<button type="button" class="retour" onclick="history.back()">‹ Profil</button>
    <div class="entete-ecran"><h1>Statistiques</h1><span class="compte">${portee}</span></div>
    <div class="filtres">${[["activite", "Activité"], ["series", "Séries"], ["films", "Films"]].map(([c, t]) =>
      `<button type="button" class="filtre${c === actif ? " actif" : ""}" aria-pressed="${c === actif}" onclick="location.replace('#stats/${c}')">${t}</button>`).join("")}</div>`;
}
function vueStatsSeries() {
  const n = series.length, notees = series.filter(estNotee);
  const paliers = PALIERS.map(([, c, lab]) => [lab, series.filter(s => classeNote(s.note) === c).length, "n" + c]);
  paliers.push(["Sans note", series.filter(s => classeNote(s.note) === 0).length, "n0"]);
  const comp = notees.filter(s => Number(s.note_tmdb) > 0).map(s => ({s, d: Number(s.note) - Number(s.note_tmdb)}));
  const ecart = comp.length ? comp.reduce((a, c) => a + c.d, 0) / comp.length : 0;
  const plus = [...comp].sort((a, b) => b.d - a.d).slice(0, 5), moins = [...comp].sort((a, b) => a.d - b.d).slice(0, 5);
  const signe = d => (d > 0 ? "+" : "") + fr1(d);
  const vusT = series.reduce((a, s) => a + (s.vus || 0), 0), tot = series.reduce((a, s) => a + (Number(s.episodes) || 0), 0);
  const enCours = series.filter(s => s.statut === "En cours"), aVoir = series.filter(s => s.statut === "À voir");
  const hEnCours = enCours.reduce((a, s) => a + hRestantes(s), 0), hAVoir = aVoir.reduce((a, s) => a + hRestantes(s), 0);
  const proches = enCours.filter(s => Number(s.episodes) > 0 && hRestantes(s) > 0).sort((a, b) => hRestantes(a) - hRestantes(b)).slice(0, 8);
  const nouveaux = series.filter(aNouveaux);
  const parGenre = [...new Set(series.flatMap(s => s.genres || []))].map(g => [g, series.filter(s => (s.genres || []).includes(g))]).filter(([, l]) => l.length >= 3);
  const tranches = [["1 saison", s => s.saisons == 1], ["2 saisons", s => s.saisons == 2], ["3 saisons", s => s.saisons == 3],
    ["4 à 5 saisons", s => s.saisons >= 4 && s.saisons <= 5], ["6 saisons et +", s => s.saisons >= 6]];
  const abGenre = tauxAbandon(parGenre).sort((a, b) => b[1] - a[1]);
  const abSaisons = tauxAbandon(tranches.map(([l, f]) => [l, series.filter(f)]));
  const top = (p, k = 10) => p.slice(0, k);
  const pct = p => p.map(([l, c]) => [l, c, `${fr1(c / n * 100)} % · ${c}`]);
  const acteurs = [...indexActeurs.entries()].map(([id, e]) => [e.nom, e.series.filter(x => x.k.startsWith("serie_")).length, id]).filter(([, c]) => c > 1).sort((a, b) => b[1] - a[1]);
  const longues = [...series].sort((a, b) => hVues(b) - hVues(a)).slice(0, 10);
  const decs = compter(s => s.annee ? Math.floor(s.annee / 10) * 10 + "s" : null).filter(([k]) => k !== "Non renseigné").sort((a, b) => a[0].localeCompare(b[0]));
  $("#ecran").innerHTML = `${enteteStats("series", "Toute ta collection")}
    <div class="carte progression"><div class="lib"><span>Progression globale</span><span><b>${vusT.toLocaleString("fr-BE")}</b> / ${tot.toLocaleString("fr-BE")} ép. · ${tot ? Math.round(vusT / tot * 100) : 0} %</span></div>
      <div class="piste"><div style="width:${tot ? vusT / tot * 100 : 0}%"></div></div></div>
    <h2 class="titre-section">Vue d'ensemble</h2>
    <div class="carte"><h3>Par statut personnel</h3>${barres(compter(s => s.statut), n, "var(--graph-1)")}</div>
    <div class="carte"><h3>Par statut TMDB</h3>${barres(compter(s => s.statut_tmdb), n, "var(--graph-2)")}</div>
    <div class="carte"><h3>Par note personnelle</h3>${barres(paliers, n)}</div>
    <div class="carte"><h3>Par genre</h3>${barres(compter(s => (s.genres && s.genres.length) ? s.genres : [null]), n, "var(--graph-1)")}
      <div class="note-bas">Une série peut avoir plusieurs genres : le total dépasse 100 %.</div></div>
    <h2 class="titre-section">Tes goûts</h2>
    <div class="carte"><h3>Ta note comparée à TMDB</h3>${nuage()}
      <div class="note-bas">Au-dessus de la diagonale : tu as mieux noté que TMDB. En moyenne, tes notes sont ${ecart >= 0 ? "supérieures" : "inférieures"} de ${fr1(Math.abs(ecart))} point à celles de TMDB (${comp.length} séries).</div></div>
    <div class="carte"><h3>Tu as plus aimé que le public</h3>${lignesSeries(plus.map(c => c.s), s => `${fr1(s.note)} / ${fr1(s.note_tmdb)} · <b class="plus-c">${signe(Number(s.note) - Number(s.note_tmdb))}</b>`)}
      <h3 style="margin-top:14px">Tu as moins aimé que le public</h3>${lignesSeries(moins.map(c => c.s), s => `${fr1(s.note)} / ${fr1(s.note_tmdb)} · <b class="moins-c">${signe(Number(s.note) - Number(s.note_tmdb))}</b>`)}</div>
    <div class="carte"><h3>Ta note moyenne par genre</h3>${barresVal(moyennePar(s => s.genres), 10)}<div class="note-bas">Genres présents dans au moins 2 séries notées.</div></div>
    <div class="carte"><h3>Ta note moyenne par ambiance</h3>${barresVal(moyennePar(s => s.ambiance), 10)}</div>
    <h2 class="titre-section">Ce qu'il te reste à voir</h2>
    <div class="kpis">
      <div class="kpi"><div class="l">Séries en cours</div><div class="v">${Math.round(hEnCours)} h</div><div class="l">sur ${enCours.length} séries</div></div>
      <div class="kpi"><div class="l">Séries à voir</div><div class="v">${Math.round(hAVoir)} h</div><div class="l">sur ${aVoir.length} séries</div></div></div>
    <div class="carte"><h3>En cours, les plus proches de la fin</h3>${lignesSeries(proches, s => `${Math.max(0, s.episodes - (s.vus || 0))} ép. · ${fr1(hRestantes(s))} h`)}</div>
    <div class="carte"><h3>Nouveaux épisodes à rattraper</h3>${lignesSeries(nouveaux, s => `${s.vus || 0} / ${s.episodes} ép.`)}</div>
    <h2 class="titre-section">Abandons</h2>
    <div class="carte"><h3>Taux d'abandon par genre</h3>${barresVal(abGenre, 100, "var(--danger)")}<div class="note-bas">Genres présents dans au moins 3 séries.</div></div>
    <div class="carte"><h3>Selon la longueur</h3>${barresVal(abSaisons, 100, "var(--danger)")}</div>
    <h2 class="titre-section">Répartitions</h2>
    <div class="carte"><h3>Par pays d'origine</h3>${barresVal(pct(top(compter(s => s.pays ? nomRegion(String(s.pays).split(", ")[0]) : null))), 0, "var(--graph-1)")}</div>
    <div class="carte"><h3>Par langue originale</h3>${barresVal(pct(top(compter(s => s.langue ? nomLangue(s.langue) : null))), 0, "var(--graph-1)")}</div>
    <div class="carte"><h3>Par chaîne</h3>${barresVal(pct(top(compter(s => s.chaine), 12)), 0, "var(--graph-2)")}</div>
    <div class="carte"><h3>Par décennie de lancement</h3>${barresVal(pct(decs), 0, "var(--graph-1)")}</div>
    <h2 class="titre-section">Classements</h2>
    <div class="carte"><h3>Acteurs les plus présents</h3>${top(acteurs, 12).map(([a, c, id]) => `<a class="hbar lien-acteur" href="#acteur/${id}"><span class="lab">${esc(a)}</span>
      <div class="piste"><div style="width:${c / acteurs[0][1] * 100}%;background:var(--graph-2)"></div></div><span class="val">${c} séries</span></a>`).join("")}</div>
    <div class="carte"><h3>Séries où tu as passé le plus de temps</h3>${lignesSeries(longues, s => `${Math.round(hVues(s))} h`)}</div>`;
}

// ---------- Activité depuis le 1er janvier 2027 (version 5.1) ----------
// Seule source : les dates de cochage (`vus`) et de visionnage des films (`vu_le`). Une date inconnue (null) n'est jamais comptée.
// Les archives comptent aussi : archiver un titre n'efface pas ce qui a été regardé.
const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MOIS_COURTS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const majuscule = t => t ? t[0].toUpperCase() + t.slice(1) : t;
const jourSuivant = d => { const x = new Date(d + "T12:00:00"); x.setDate(x.getDate() + 1); return x.toLocaleDateString("sv-SE"); };
const ecartJours = (a, b) => Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5);
const quantieme = d => { const [, m, j] = d.split("-").map(Number); return `${j === 1 ? "1er" : j} ${MOIS[m - 1]}`; };
const heuresFr = h => h > 0 && h < 10 ? fr1(h) : Math.round(h).toLocaleString("fr-BE");

// Un élément par épisode ou film vu entre deux dates comprises : {date, x (série ou film), film, h (heures)}.
function visionnages(debut, fin) {
  const out = [], dans = d => d && d >= debut && d <= fin;
  for (const x of [...tous(), ...archives]) {
    if (estFilm(x)) { if (x.statut === "Vu" && dans(x.vu_le)) out.push({date: x.vu_le, x, film: true, h: (Number(x.duree) || 0) / 60}); continue; }
    const v = Object.entries(vus[x.k] || {}).filter(([, d]) => dans(d));
    if (!v.length) continue;
    const durees = {};
    for (const sa of (episodes[x.k] || {saisons: []}).saisons) for (const ep of sa.episodes) durees[`${sa.n}-${ep.e}`] = ep.duree;
    for (const [c, date] of v) out.push({date, x, film: false, h: (durees[c] || Number(x.duree) || 0) / 60});
  }
  return out;
}
const somme = (l, f) => l.reduce((a, v) => a + f(v), 0);
// Regroupe des visionnages : [[clé, heures]], du plus long au plus court.
function heuresPar(l, f) {
  const m = new Map();
  for (const v of l) for (const k of [].concat(f(v)).filter(Boolean)) m.set(k, (m.get(k) || 0) + v.h);
  return [...m.entries()].sort((a, b) => b[1] - a[1]);
}
function parJour(l) {
  const m = new Map();
  for (const v of l) m.set(v.date, (m.get(v.date) || 0) + 1);
  return m;
}
function plusLongueSuite(jours) {
  let mieux = {n: 0}, n = 0, du = null, hier = null;
  for (const d of [...jours.keys()].sort()) {
    if (hier && jourSuivant(hier) === d) n++; else { n = 1; du = d; }
    if (n > mieux.n) mieux = {n, du, au: d};
    hier = d;
  }
  return mieux;
}
const heuresParMois = l => MOIS.map((_, i) => somme(l.filter(v => Number(v.date.slice(5, 7)) === i + 1), v => v.h));

function vueStatsActivite() {
  const auj = aujourdhui(), an = Number(auj.slice(0, 4)), debut = [an + "-01-01", DEBUT_STATS].sort()[1];
  const l = visionnages(debut, auj), eps = l.filter(v => !v.film), fi = l.filter(v => v.film), h = x => somme(x, v => v.h);
  const jours = parJour(l), suite = plusLongueSuite(jours), mois = heuresParMois(l), max = Math.max(...mois);
  const semaine = ["Lundi", "Mardi", "Mercredi", "Jeudi", "Vendredi", "Samedi", "Dimanche"]
    .map((j, i) => [j, h(l.filter(v => (new Date(v.date + "T12:00:00").getDay() + 6) % 7 === i))]);
  const barresH = p => barresVal(p.map(([t, v]) => [t, v, `${heuresFr(v)} h`]), 0, "var(--graph-1)");
  const delaissees = series.filter(s => s.statut === "En cours" && prochainAVoir(s.k) && derniereVue(s.k))
    .map(s => ({s, d: derniereVue(s.k), j: ecartJours(derniereVue(s.k), auj)})).filter(x => x.j > DELAISSEE_J).sort((a, b) => b.j - a.j);
  const infos = new Map(delaissees.map(x => [x.s, x])), ligne = (a, b) => `<div class="mini fixe"><span class="t">${a}</span><span class="val">${b}</span></div>`;
  $("#ecran").innerHTML = `${enteteStats("activite", `Depuis le ${quantieme(debut)} ${an}`)}
    ${anneesBilan().map(a => `<button type="button" class="lien-ecran" onclick="location.hash='#annee/${a}'">Ton année ${a} <span>${bilanComplet(a) ? "Récapitulatif" : "Récapitulatif provisoire"} ›</span></button>`).join("")}
    <div class="kpis" style="margin-top:14px">
      <div class="kpi"><div class="l">Heures en ${an}</div><div class="v">${heuresFr(h(l))} h</div></div>
      <div class="kpi"><div class="l">Ce mois-ci</div><div class="v">${heuresFr(mois[Number(auj.slice(5, 7)) - 1])} h</div></div>
      <div class="kpi"><div class="l">Épisodes vus</div><div class="v">${eps.length.toLocaleString("fr-BE")}</div><div class="l">${heuresFr(h(eps))} h</div></div>
      <div class="kpi"><div class="l">Films vus</div><div class="v">${fi.length}</div><div class="l">${heuresFr(h(fi))} h</div></div></div>
    ${l.length ? `<div class="carte"><h3>Heures par mois</h3><div class="cols">${mois.map((v, i) => `<div><span>${v ? heuresFr(v) : ""}</span><i class="${v ? "" : "nul"}" style="--h:${max ? v / max * 96 : 0}px"></i><span>${MOIS[i][0].toUpperCase()}</span></div>`).join("")}</div></div>
    <div class="carte"><h3>Par jour de la semaine</h3>${barresH(semaine)}<div class="note-bas">Selon le jour où tu as coché.</div></div>
    <div class="carte"><h3>Régularité</h3>${ligne("Jours avec visionnage", `${jours.size} sur ${ecartJours(debut, auj) + 1}`)}${ligne("Plus longue suite de jours", pluriel(suite.n, "jour"))}</div>
    <div class="carte"><h3>Temps par genre</h3>${barresH(heuresPar(l, v => v.x.genres || []).slice(0, 10)) || `<div class="sous-titre">Aucun genre connu.</div>`}<div class="note-bas">Genres de TMDB. Un titre peut en avoir plusieurs.</div></div>`
      : `<div class="vide">Rien de coché depuis le ${quantieme(debut)} ${an}. Les graphiques apparaîtront dès le premier épisode ou film vu.</div>`}
    <div class="carte"><h3>Séries délaissées</h3>${lignesSeries(delaissees.map(x => x.s), s => `vue le ${dateFr(infos.get(s).d)} · ${infos.get(s).j} j`)}
      <div class="note-bas">En cours, sans épisode vu depuis plus de ${DELAISSEE_J} jours.</div></div>`;
}

function vueStatsFilms() {
  const l = visionnages(DEBUT_STATS, aujourdhui()).filter(v => v.film), vusF = l.map(v => v.x), notes = vusF.filter(estNotee);
  const comp = notes.filter(f => Number(f.note_tmdb) > 0).map(f => ({f, d: Number(f.note) - Number(f.note_tmdb)}));
  const moy = (x, c) => x.length ? fr1(somme(x, f => Number(f[c])) / x.length) : "–";
  const nombre = f => { const m = new Map(); for (const x of vusF) for (const k of f(x) || []) m.set(k, (m.get(k) || 0) + 1); return [...m.entries()].sort((a, b) => b[1] - a[1]); };
  const barresN = (p, c) => barresVal(p.map(([t, n]) => [t, n, pluriel(n, "film")]), 0, c);
  const reals = nombre(f => f.realisation).filter(([, n]) => n > 1).slice(0, 10);
  const ecarts = (garde, sens, cls) => lignesSeries(comp.filter(c => garde(c.d)).sort((a, b) => sens * (b.d - a.d)).slice(0, 5).map(c => c.f),
    f => { const d = Number(f.note) - Number(f.note_tmdb); return `${fr1(f.note)} / ${fr1(f.note_tmdb)} · <b class="${cls}">${d > 0 ? "+" : ""}${fr1(d)}</b>`; }, "Aucun film.");
  $("#ecran").innerHTML = `${enteteStats("films", "Films vus depuis le 1er janvier 2027")}
    <div class="kpis">
      <div class="kpi"><div class="l">Films vus</div><div class="v">${vusF.length}</div><div class="l">${heuresFr(somme(l, v => v.h))} h</div></div>
      <div class="kpi"><div class="l">Ta note moyenne</div><div class="v">${moy(notes, "note")}</div><div class="l">TMDB : ${moy(comp.map(c => c.f), "note_tmdb")}</div></div></div>
    ${vusF.length ? `<div class="carte"><h3>Par genre</h3>${barresN(nombre(f => f.genres), "var(--graph-1)")}<div class="note-bas">Un film peut avoir plusieurs genres.</div></div>
    <div class="carte"><h3>Réalisateurs les plus vus</h3>${barresN(reals, "var(--graph-2)") || `<div class="sous-titre">Aucun pour l'instant.</div>`}<div class="note-bas">À partir de 2 films.</div></div>
    <div class="carte"><h3>Tu as plus aimé que le public</h3>${ecarts(d => d > 0, 1, "plus-c")}
      <h3 style="margin-top:14px">Tu as moins aimé que le public</h3>${ecarts(d => d < 0, -1, "moins-c")}</div>`
      : `<div class="vide">Aucun film vu depuis le 1er janvier 2027.</div>`}`;
}

// ======================================================================
// Récapitulatif annuel « Ton année » (version 5.1)
// ======================================================================
const bilanComplet = an => aujourdhui() >= an + "-12-31";
function anneesBilan() {
  const ans = new Set();
  const noter = d => { if (d && d >= DEBUT_STATS && d <= aujourdhui()) ans.add(Number(d.slice(0, 4))); };
  for (const x of [...tous(), ...archives]) if (estFilm(x)) { if (x.statut === "Vu") noter(x.vu_le); } else Object.values(vus[x.k] || {}).forEach(noter);
  return [...ans].sort((a, b) => b - a);
}
const termineesEn = an => [...series, ...archives.filter(x => !estFilm(x))].filter(s => s.statut === "Terminée" && derniereVue(s.k).startsWith(String(an)));
// Les statuts n'ont pas de date. L'état de l'année en cours est donc noté à chaque changement : au 1er janvier, celui du 31 décembre reste figé.
async function figerBilan() {
  const an = Number(aujourdhui().slice(0, 4));
  if (an < Number(DEBUT_STATS.slice(0, 4))) return;
  const etat = {en_cours: series.filter(s => s.statut === "En cours").map(s => s.k), terminees: termineesEn(an).map(s => s.k)};
  const avant = (meta.bilans || {})[an];
  if (avant && JSON.stringify(avant) === JSON.stringify(etat)) return;
  meta.bilans = {...(meta.bilans || {}), [an]: etat};
  await ecrire("meta", "bilans", meta.bilans);
}
// Année à annoncer dans « À regarder » : du 31 décembre au 31 janvier, tant que le récapitulatif n'a pas été ouvert.
function anneeAAnnoncer() {
  const auj = aujourdhui(), a = Number(auj.slice(0, 4)), an = auj.slice(5) === "12-31" ? a : auj.slice(5, 7) === "01" ? a - 1 : 0;
  if (!an || (meta.bilanVu || 0) >= an || !anneesBilan().includes(an)) return 0;
  if (meta.bilanReporte && Date.now() - new Date(meta.bilanReporte).getTime() < REPORT_RAPPEL_J * 864e5) return 0;
  return an;
}
function texteAnnonceBilan(an) {
  const l = visionnages(an + "-01-01", an + "-12-31"), nf = l.filter(v => v.film).length;
  return `Ton récapitulatif est prêt : ${heuresFr(somme(l, v => v.h))} heures, ${pluriel(l.length - nf, "épisode")}, ${pluriel(nf, "film")}.`;
}

function calculerBilan(an) {
  const fin = [an + "-12-31", aujourdhui()].sort()[0], l = visionnages(an + "-01-01", fin);
  const eps = l.filter(v => !v.film), fi = l.filter(v => v.film), jours = parJour(l), cles = parCle();
  for (const a of archives) cles.set(a.k, a);
  const parSerie = heuresPar(eps, v => v.x.k).map(([k, h]) => ({s: cles.get(k), h, n: eps.filter(v => v.x.k === k).length}));
  const heures = new Map(parSerie.map(x => [x.s.k, x.h]));
  const notees = parSerie.map(x => x.s).filter(estNotee).sort((a, b) => b.note - a.note || heures.get(b.k) - heures.get(a.k));
  const genres = heuresPar(l, v => v.x.genres || []);
  // Genre le plus regardé où au moins une série est notée (TMDB a des genres réservés aux films).
  const genreNote = (genres.find(([g]) => notees.some(s => (s.genres || []).includes(g))) || [])[0];
  const duGenre = parSerie.map(x => x.s).filter(s => (s.genres || []).includes(genreNote));
  const ambiances = heuresPar(eps, v => v.x.ambiance), totalAmb = somme(ambiances, a => a[1]);
  const moyAmb = ambiances.map(([t]) => [t, notees.filter(s => s.ambiance === t)]).filter(([, x]) => x.length > 1)
    .map(([t, x]) => [t, somme(x, s => Number(s.note)) / x.length]).sort((a, b) => b[1] - a[1])[0];
  const etat = (meta.bilans || {})[an] || {en_cours: [], terminees: termineesEn(an).map(s => s.k)};
  const commencees = parSerie.map(x => x.s).filter(s => Object.values(vus[s.k]).every(d => d && d >= an + "-01-01"));
  const reels = ks => ks.map(k => cles.get(k)).filter(Boolean);
  return {an, fin, complet: bilanComplet(an), h: somme(l, v => v.h), nEp: eps.length, nFilms: fi.length, mois: heuresParMois(l), jours, suite: plusLongueSuite(jours),
    nJours: ecartJours(an + "-01-01", fin) + 1, parSerie, genres, mieux: notees[0], genreNote, duGenre, mieuxGenre: notees.find(s => (s.genres || []).includes(genreNote)),
    ambiances: ambiances.slice(0, 5).map(([t, h]) => [t, h, h / totalAmb * 100]), sansAmb: somme(eps.filter(v => !v.x.ambiance), v => v.h), moyAmb, heures,
    commencees, terminees: etat.terminees, enCours: etat.en_cours, termineesS: reels(etat.terminees), enCoursS: reels(etat.en_cours),
    films: fi.map(v => v.x), filmsNotes: fi.map(v => v.x).filter(estNotee).sort((a, b) => b.note - a.note).slice(0, 3)};
}

function calendrierBilan(b) {
  const palier = n => n > 4 ? 4 : n > 2 ? 3 : n, iso = (m, d) => `${b.an}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  // Trois blocs de quatre mois ; une colonne par semaine, lundi en haut ; un film compte comme un épisode.
  return [0, 4, 8].map(m0 => {
    const decalage = (new Date(iso(m0, 1) + "T12:00:00").getDay() + 6) % 7, cases = [];
    for (let m = m0, i = decalage; m < m0 + 4; m++) for (let d = 1; d <= new Date(b.an, m + 1, 0).getDate(); d++, i++) {
      const col = Math.floor(i / 7) + 2, j = iso(m, d), n = b.jours.get(j) || 0;
      if (d === 1) cases.push(`<span style="grid-area:1/${col}">${MOIS_COURTS[m]}</span>`);
      cases.push(`<i class="p${palier(n)}${j > b.fin ? " futur" : ""}" style="grid-area:${i % 7 + 2}/${col}"></i>`);
    }
    return `<div class="tiers">${["L", "", "M", "", "V", "", "D"].map((c, i) => c && `<em style="grid-area:${i + 2}/1">${c}</em>`).join("")}${cases.join("")}</div>`;
  }).join("") + `<div class="echelle">Par jour <i></i>0<i class="p1"></i>1<i class="p2"></i>2<i class="p3"></i>3-4<i class="p4"></i>5 et +</div>`;
}

// Pages du récapitulatif : {bas: bords du rayon en bas de la page, en % de la largeur ; h: contenu}. Le rayon de chaque page part du bas de la précédente.
// Une page sans donnée est omise.
function pagesBilan(b) {
  const aff = (x, t = "w185") => img(x.affiche, t, "aff"), pages = [], ajouter = (bas, h, si = true) => { if (si) pages.push({bas, h}); };
  const m = (i, suite = "") => `class="m${suite}" style="--i:${i}"`;
  const rang = l => { const n = Math.min(l.length, 12); return `<div class="rang" style="--pas:${n > 1 ? `min(4px, calc((100cqw - 68px - 35cqw - ${n} * min(13cqw, 8cqh)) / ${n - 1}))` : "0"}">${l.slice(0, n).map(x => aff(x)).join("")}</div>`; };
  const bloc = (n, l, t, i) => `<div ${m(i)}><div class="gros">${n}</div>${rang(l)}<p>${n > 1 ? t : t.replace("ées", "ée")}</p></div>`;
  const vedette = (sur, s, texte) => `<h2 ${m(0)}>${sur}</h2><div class="vedette">${aff(s, "w500")}</div>
    <div class="note m" style="--i:2"><div class="gros">${virgule(s.note)}</div></div>
    <div class="pied pousse"><div class="gros titre ajuste m" data-haut="11" style="--i:1">${esc(s.titre)}</div><p class="m" style="--i:3;margin-top:10px">${texte}</p></div>`;
  const maxi = Math.max(...b.mois), iMax = b.mois.indexOf(maxi), j = Math.floor(b.h / 24), reste = Math.round(b.h - j * 24);
  const detail = `${pluriel(b.nEp, "épisode")} et ${pluriel(b.nFilms, "film")}`, h = s => heuresFr(b.heures.get(s.k));

  ajouter([0, 100], `<div class="pousse"><div class="gros m" style="font-size:12cqw">Ton année</div><div class="gros m" style="--i:2;font-size:37cqw;letter-spacing:-.06em;margin-left:-.04em;line-height:.85">${b.an}</div>
    <p class="glisse m" style="--i:6"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>Glisse vers le haut</p>${b.complet ? "" : `<p style="font-size:13px;margin-top:8px">Provisoire : arrêté au ${quantieme(b.fin)}</p>`}</div>`);
  ajouter([30, 86], `<h2 ${m(0)}>${b.complet ? "Tu as passé" : "Tu as déjà passé"}</h2><div class="gros nombre ajuste compteur pousse" data-n="${Math.round(b.h)}">${heuresFr(b.h)}</div>
    <h2 class="m" style="--i:3;margin-top:2.4cqh">${b.h >= 2 ? "heures" : "heure"} devant tes séries et tes films</h2>
    <p class="m pousse" style="--i:5">${b.h >= 24 ? `Soit <b>${reste === 24 ? pluriel(j + 1, "jour") : pluriel(j, "jour") + (reste ? ` et ${pluriel(reste, "heure")}` : "")}</b> sans t'arrêter, pour ${detail}.` : `Pour ${detail}.`}</p>`);
  ajouter("max", `<h2 ${m(0)}>${majuscule(MOIS[iMax])}, ton mois le plus chargé</h2><p class="m" style="--i:2;margin-top:12px"><b>${heuresFr(maxi)} h</b>, soit ${Math.round(maxi / b.h * 100)} % de ton année.</p>
    <div class="mois">${b.mois.map((v, i) => `<div class="${i === iMax ? "max" : ""}" style="--h:${v / maxi * 100}%;--i:${i}"><span>${v ? Math.round(v) || "<1" : ""}</span><span>${MOIS[i][0].toUpperCase()}</span></div>`).join("")}</div>`, maxi > 0);
  ajouter([0, 74], `<h2 ${m(0)}>Tes séries en ${b.an}</h2><div class="trois">${bloc(b.commencees.length, b.commencees, "commencées dans l'année", 1)}${bloc(b.terminees.length, b.termineesS, "terminées dans l'année", 3)}${bloc(b.enCours.length, b.enCoursS, b.complet ? "en cours au 31 décembre" : "en cours aujourd'hui", 5)}</div>`,
    b.commencees.length + b.terminees.length + b.enCours.length > 0);
  ajouter([22, 100], b.mieux && vedette("Ta série la mieux notée", b.mieux, `Sur ${h(b.mieux)} h de visionnage.${Number(b.mieux.note_tmdb) > 0 ? ` Le public lui donne <b>${fr1(b.mieux.note_tmdb)}</b>.` : ""}`), !!b.mieux);
  const autres = b.genres.slice(1, 4), tailles = [12, 9.6, 7.6];
  ajouter([0, 46], b.genres.length && `<h2 ${m(0)}>Le genre que tu as le plus regardé</h2><div class="pousse"><div class="gros ajuste m" data-haut="30" style="--i:1;font-size:29cqw;letter-spacing:-.05em">${esc(b.genres[0][0])}</div><p class="m" style="--i:2;margin-top:8px"><b>${heuresFr(b.genres[0][1])} h</b></p></div>
    <div class="pousse">${autres.map(([g, v], i) => `<div class="ligne m" style="--i:${i + 3}"><span class="gros" style="--t:${g.length > 16 ? 5.6 : tailles[i]}cqw">${esc(g)}</span><b>${heuresFr(v)} h</b></div>`).join("")}</div>`, b.genres.length > 0);
  ajouter([34, 100], b.mieuxGenre && vedette(`Ta mieux notée du genre ${esc(b.genreNote)}`, b.mieuxGenre, `${b.duGenre.length > 1 ? `La première de tes <b>${b.duGenre.length} séries</b> du genre cette année.` : "La seule série du genre cette année."}${b.mieuxGenre === b.mieux ? " C'est aussi ta mieux notée, tous genres confondus." : ""}`), !!b.mieuxGenre);
  ajouter([8, 58], `<h2 ${m(0)}>L'ambiance de ton année</h2><div class="strates">${b.ambiances.map(([t, v, p], i) => `<div class="m" style="--p:${Math.max(1, Math.round(p))};--i:${i + 1}"><span class="gros ajuste">${esc(t)}</span><b>${heuresFr(v)} h · ${Math.round(p)} %</b></div>`).join("")}</div>
    <p ${m(6)}>${b.moyAmb ? `Celle que tu notes le mieux : <b>${esc(b.moyAmb[0])}, ${fr1(b.moyAmb[1])}</b> de moyenne.` : ""}${b.sansAmb >= .5 ? ` <span style="font-size:13px">${heuresFr(b.sansAmb)} h sans ambiance, non comptées.</span>` : ""}</p>`, b.ambiances.length > 0);
  const [un, ...suivantes] = b.parSerie;
  ajouter([52, 76], un && `<h2 ${m(0)}>${suivantes.length ? "Tes séries les plus regardées" : "La série que tu as regardée"}</h2><div class="premier">${aff(un.s, "w342")}<div ${m(1)}><div class="gros" style="font-size:22cqw;letter-spacing:-.05em;white-space:nowrap">${heuresFr(un.h)}<small>h</small></div><p style="margin-top:8px"><b>${esc(un.s.titre)}</b>${pluriel(un.n, "épisode")}</p></div></div>
    <ol>${suivantes.slice(0, 4).map((x, i) => `<li ${m(i + 2)}><span class="gros">${i + 2}</span>${aff(x.s)}<b>${esc(x.s.titre)}</b><span>${heuresFr(x.h)} h</span></li>`).join("")}</ol>`, !!un);
  const nf = b.nFilms, col = nf < 2 ? 1 : nf < 5 ? 2 : nf < 10 ? 3 : 4;
  ajouter([4, 84], `<div class="mur" style="--col:${col}">${b.films.slice(0, 16).map(f => aff(f, "w342")).join("")}</div><div class="sol"></div><div class="films"><h2 ${m(0)}><span style="font-size:2.3em;letter-spacing:-.05em">${nf}</span> film${nf > 1 ? "s" : ""}</h2>
    ${b.filmsNotes.length ? `<p class="m" style="--i:1;margin:8px 0 10px">${b.filmsNotes.length > 1 ? "Tes mieux notés" : "Ton mieux noté"}&nbsp;:</p>${b.filmsNotes.map((f, i) => `<div ${m(i + 2)}><span>${esc(f.titre)}</span><b>${virgule(f.note)}</b></div>`).join("")}` : ""}</div>`, nf > 0);
  const {n, du, au} = b.suite;
  ajouter([60, 84], `<h2 ${m(0)}>${pluriel(b.jours.size, "jour")} sur ${b.nJours}</h2><div class="an" role="img" aria-label="Calendrier ${b.an} : ${pluriel(b.jours.size, "jour")} avec visionnage, teinte selon le nombre d'épisodes vus">${calendrierBilan(b)}</div>
    <p ${m(3)}>${n > 1 ? `<b>${n} jours d'affilée</b>, du ${du.slice(5, 7) === au.slice(5, 7) ? Number(du.slice(8)) === 1 ? "1er" : Number(du.slice(8)) : quantieme(du)} au ${quantieme(au).replace(" ", "&nbsp;")}&nbsp;: ta plus longue suite.` : "Pas encore deux jours d'affilée."}</p>`);
  const trio = [...new Set([b.mieux, b.mieuxGenre, ...b.parSerie.map(x => x.s), ...b.films].filter(Boolean))].slice(0, 3);
  const meme = b.mieux && un && un.s === b.mieux;
  const phrases = [b.mieux && `<b>${esc(b.mieux.titre)}</b>, ta mieux notée${meme ? " et ta plus regardée" : ""}.`, un && !meme && `<b>${esc(un.s.titre)}</b>, ta plus regardée.`, b.genres.length && `<b>${esc(b.genres[0][0])}</b>, ton genre.`, b.ambiances.length && `<b>${esc(b.ambiances[0][0])}</b>, ton ambiance.`].filter(Boolean);
  ajouter([0, 100], `<div class="marque"><img src="icons/logo.svg" alt="" width="42" height="42"><h2 style="font-size:7.6cqw">Mon année ${b.an}</h2></div>
    <div class="gros pousse m" style="font-size:min(${b.h >= 1000 ? 26 : 36}cqw,20cqh);letter-spacing:-.06em;line-height:.85;white-space:nowrap">${heuresFr(b.h)}<small>h</small></div>
    <div class="cases m" style="--i:1">${[[b.nEp, "épisode"], [nf, "film"], [b.jours.size, "jour"], [b.commencees.length, "commencée"], [b.terminees.length, "terminée"], [b.enCours.length, "en cours"]].map(([x, t]) => `<div><div class="gros">${x}</div>${t}${x > 1 && t !== "en cours" ? "s" : ""}</div>`).join("")}</div>
    <div class="trio m" style="--i:2">${trio.map(x => aff(x, "w342")).join("")}</div><p class="m" style="--i:3;margin-top:12px;max-width:none;font-size:15px">${phrases.join(" ")}</p>`);
  return pages;
}

function ouvrirBilan(an) {
  ficheOuverte = null; acteurOuvert = null; episodeOuvert = null;
  document.body.classList.add("fiche-ouverte");
  const f = $("#fiche"), pages = pagesBilan(calculerBilan(an)), calme = matchMedia("(prefers-reduced-motion: reduce)").matches;
  f.hidden = false; f.classList.add("bilan"); f.scrollTop = 0;
  const vue = (trace, cls = "") => `<svg class="fenetre${cls}" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${trace}</svg>`;
  f.innerHTML = `<div class="scene"><div class="piste-bilan" tabindex="0" aria-label="Récapitulatif ${an}, à faire glisser vers le haut">${pages.map((p, i) => `<section>
      ${i ? "" : vue(`<path d="M0 0H100V43L0 27Z" fill="#1C1C1C"/><path d="M0 27L100 43V44L0 28Z" fill="#3A3A3A"/>`)}<div class="couche base">${p.h}</div><div class="couche lit" aria-hidden="true">${p.h}</div>
      ${i ? "" : vue(`<path d="M33 12L69 18V35L33 29Z" fill="#FFE57A"/><path d="M30.5 10L71.5 16.8V36.8L30.5 30ZM33 12.3V28.7L69 34.7V18.3Z" fill="#FFFFFF" fill-rule="evenodd"/><path d="M50 15l2 .3v16.7l-2-.3zM33 20l36 6v1L33 21z" fill="#FFFFFF"/>`)}</section>`).join("")}</div>
    <div class="rail" aria-hidden="true">${pages.map(() => "<i></i>").join("")}</div>
    <button type="button" class="fermer" aria-label="Fermer le récapitulatif"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>`;
  const piste = f.querySelector(".piste-bilan"), sections = [...piste.querySelectorAll("section")], rail = [...f.querySelectorAll(".rail i")];
  f.querySelector(".fermer").onclick = () => history.length > 1 ? history.back() : (location.hash = "#stats");

  function dessinerRayon() {
    if (!piste.isConnected) return obs.disconnect();
    const L = piste.clientWidth, g = piste.getBoundingClientRect().left; if (!L) return;
    let haut = [0, 0];
    pages.forEach((p, i) => {
      let bas = p.bas;
      if (bas === "max") { const r = sections[i].querySelector(".base .mois .max").getBoundingClientRect(); bas = [(r.left - g) / L * 100, (r.right - g) / L * 100]; }   // la lumière se resserre sur la colonne du mois
      sections[i].style.setProperty("--f", i ? `${haut[0]}% -1px, ${haut[1]}% -1px, ${bas[1]}% calc(100% + 1px), ${bas[0]}% calc(100% + 1px)` : "30.5% 30%, 71.5% 36.8%, 100% 52%, 100% 101%, 0% 101%, 0% 43%");
      haut = bas;
    });
    // Un titre trop long est réduit, jamais coupé (data-haut : hauteur maximale en % de l'écran).
    f.querySelectorAll(".ajuste").forEach(e => {
      const origine = e.dataset.taille ?? (e.dataset.taille = e.style.fontSize), max = (Number(e.dataset.haut) || 100) / 100 * piste.clientHeight;
      e.style.fontSize = origine;
      for (let t = parseFloat(getComputedStyle(e).fontSize); t > 14 && (e.scrollWidth > e.clientWidth + 1 || e.offsetHeight > max); t *= .94) e.style.fontSize = t + "px";
    });
  }
  let ici = -1;
  function compterHeures() {
    const els = f.querySelectorAll(".compteur"), fin = Number(els[0].dataset.n), t0 = performance.now(), texte = els[0].textContent;
    const pas = t => { const p = Math.min(1, Math.max(0, (t - t0) / 1200)); els.forEach(e => e.textContent = p < 1 ? Math.round(fin * (1 - (1 - p) ** 3)).toLocaleString("fr-BE") : texte); if (p < 1) requestAnimationFrame(pas); };
    requestAnimationFrame(pas);
  }
  function activer(i) {
    if (i === ici || !sections[i]) return; ici = i;
    rail.forEach((r, j) => r.classList.toggle("ici", j === i));
    if (sections[i].classList.contains("vu")) return;
    sections[i].classList.add("vu");
    if (i === 1 && !calme && Number(f.querySelector(".compteur").dataset.n) >= 10) compterHeures();
  }
  piste.addEventListener("scroll", () => activer(Math.round(piste.scrollTop / piste.clientHeight)), {passive: true});
  piste.addEventListener("keydown", e => {
    const sens = {ArrowDown: 1, PageDown: 1, " ": 1, ArrowUp: -1, PageUp: -1}[e.key]; if (!sens) return;
    e.preventDefault(); const s = sections[Math.max(0, Math.min(sections.length - 1, ici + sens))]; s.scrollIntoView({behavior: calme ? "auto" : "smooth"});
  });
  const obs = new ResizeObserver(dessinerRayon); obs.observe(piste);
  document.fonts.ready.then(dessinerRayon);
  activer(0); piste.focus({preventScroll: true});
  if (bilanComplet(an) && (meta.bilanVu || 0) < an) { meta.bilanVu = an; ecrire("meta", "bilanVu", an).catch(() => {}); }
}

// ======================================================================
// Fiche d'une série
// ======================================================================
function ouvrirFiche(s) {
  if (estFilm(s)) return ouvrirFilm(s);
  if (derniereFicheK !== s.k) tousActeurs = false;
  derniereFicheK = s.k;
  ficheOuverte = s; acteurOuvert = null; episodeOuvert = null;
  document.body.classList.add("fiche-ouverte");
  const f = $("#fiche"); f.hidden = false;
  const l = listes();
  const options = (liste, v) => `<option value=""></option>` + [...liste, ...(v && !liste.includes(v) ? [v] : [])].map(x => `<option${x === v ? " selected" : ""}>${esc(x)}</option>`).join("");
  const sousTitre = [s.original !== s.titre ? s.original : null, s.annee, s.pays, s.chaine].filter(Boolean).map(esc).join(" · ");
  const chips = [s.note_tmdb ? `<span class="chip"><span class="l">TMDB</span> ${virgule(s.note_tmdb)}</span>` : "",
    s.saisons ? `<span class="chip">${s.saisons} saison${s.saisons > 1 ? "s" : ""}</span>` : "",
    s.episodes ? `<span class="chip">${s.episodes} épisodes</span>` : "", s.duree ? `<span class="chip">${s.duree} min / ép.</span>` : "",
    s.statut_tmdb ? `<span class="chip">${esc(s.statut_tmdb)}</span>` : "", s.format ? `<span class="chip">${esc(s.format)}</span>` : ""].join("");
  f.innerHTML = `
    <div class="bandeau" style="${s.fond ? `background-image:url('${esc(s.fond)}')` : ""}">
      <div class="actions-haut"><button type="button" id="f-retour" aria-label="Retour"><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg></button>${LOGO}</div></div>
    <div class="tete c${classeNote(s.note)}" id="f-tete">${img(s.affiche, "w185", "")}
      <div class="txt"><h1>${esc(s.titre)}</h1><div class="sous">${sousTitre}</div></div></div>
    <div class="corps">
      <div class="tags">${(s.genres || []).map(g => `<span class="tag">${esc(g)}</span>`).join("")}</div>
      <div class="chips">${chips}</div>
      ${s.synopsis ? `<p class="synopsis replie" id="synopsis">${esc(s.synopsis)}</p><button type="button" class="lien" id="lire-suite" hidden>Lire la suite</button>` : ""}
      <div class="meta">${s.createur ? "Créée par " + esc(s.createur) : ""}${s.createur && s.lien ? " · " : ""}${s.lien ? `<a href="${esc(s.lien)}" target="_blank" rel="noopener">Voir sur TMDB</a>` : ""}</div>

      <div class="bloc"><div class="bloc-titre">Ma progression</div>
        <div class="progression"><div class="lib"><span id="prog-txt"></span><span id="temps"></span></div><div class="piste" id="prog"><div></div></div></div>
        <div id="prochain-box"></div>
        <div class="invite" id="invite"><span>Dernier épisode vu. Passer le statut à « Terminée » ?</span>
          <button type="button" id="oui-termine" class="primaire">Passer à Terminée</button><button type="button" id="non-termine">Non</button></div></div>

      <div class="bloc"><div class="bloc-titre">Mon avis</div>
        <div class="grille2">
          <label>Statut<select id="f-statut">${options(l.statuts, s.statut)}</select></label>
          <label>Note (sur 10)<input type="text" id="f-note" inputmode="decimal" value="${s.note == null ? "" : esc(virgule(s.note))}"><div class="err-champ" id="e-note"></div></label>
          <label class="large">Ambiance<select id="f-ambiance">${options(l.ambiances, s.ambiance)}</select></label>
          <label class="large">Commentaire<textarea id="f-commentaire" placeholder="Ton avis une fois la série terminée">${esc(s.commentaire || "")}</textarea></label>
        </div>
        <div class="sous-titre">Chaque modification est enregistrée automatiquement.</div></div>

      <div class="bloc"><div class="bloc-titre">Épisodes</div><div id="episodes"></div></div>
      <div class="bloc"><div class="bloc-titre" id="titre-casting">Casting</div><div id="acteurs"></div></div>
    </div>
    <div class="pied-fiche"><button type="button" class="danger" id="archiver">Archiver cette série</button>
      La série quitte ta liste et rejoint les archives (Profil › Archives), avec tes données.</div>`;
  f.scrollTop = 0;
  $("#f-retour").onclick = () => history.length > 1 ? history.back() : (location.hash = "#liste");
  const syn = $("#synopsis");
  if (syn && syn.scrollHeight > syn.clientHeight + 2) {
    const b = $("#lire-suite"); b.hidden = false;
    b.onclick = () => { const r = syn.classList.toggle("replie"); b.textContent = r ? "Lire la suite" : "Réduire"; };
  }
  for (const id of ["f-statut", "f-ambiance"]) $("#" + id).onchange = () => enregistrerAvis();
  $("#f-note").onchange = () => enregistrerAvis();
  $("#f-commentaire").onchange = () => enregistrerAvis();
  $("#archiver").onclick = async () => {
    if (!confirm(`Archiver « ${s.titre} » ?\n\nElle quitte ta liste et rejoint les archives, avec tes données. Tu pourras la restaurer.`)) return;
    await archiver(s); toast(`« ${s.titre} » archivée`); history.back();
  };
  $("#oui-termine").onclick = async () => { $("#invite").classList.remove("visible"); $("#f-statut").value = "Terminée"; await enregistrerAvis(); };
  $("#non-termine").onclick = () => $("#invite").classList.remove("visible");
  $("#episodes").addEventListener("change", surEpisodes);
  $("#episodes").addEventListener("click", surEpisodes);
  $("#prochain-box").addEventListener("click", surEpisodes);
  majProgression(); dessinerEpisodes(true); dessinerActeurs();
}

// Note saisie dans la fiche : nombre arrondi au dixième, null si vide, undefined (avec message) si elle est invalide.
function lireNote() {
  const brut = $("#f-note").value.trim().replace(",", ".");
  $("#e-note").textContent = "";
  if (brut === "") return null;
  const note = Number(brut);
  if (isNaN(note) || note < 0 || note > 10) { $("#e-note").textContent = "Une note entre 0 et 10."; return undefined; }
  return Math.round(note * 10) / 10;
}
async function enregistrerAvis() {
  const s = ficheOuverte; if (!s) return;
  const note = lireNote(); if (note === undefined) return;
  // « theme » n'est plus affiché depuis la 5.1.0 : ne pas l'écrire ici, la valeur déjà saisie reste dans les données et l'export.
  Object.assign(s, {statut: $("#f-statut").value || null, note, ambiance: $("#f-ambiance").value || null, commentaire: $("#f-commentaire").value.trim() || null});
  try { await sauverSerie(s); toast("Enregistré"); $("#f-tete").className = `tete c${classeNote(s.note)}`; }
  catch (e) { toast("Échec de l'enregistrement : " + e.message, true); }
}

function majProgression() {
  const s = ficheOuverte, tot = Number(s.episodes) || 0, v = s.vus || 0, pct = tot ? Math.min(100, Math.round(v / tot * 100)) : 0;
  $("#prog").firstElementChild.style.width = pct + "%";
  $("#prog").classList.toggle("fini", tot > 0 && v >= tot);
  $("#prog-txt").innerHTML = tot ? `<b>${v}</b> / ${tot} épisodes · ${pct} %` : `${v} épisodes vus`;
  const d = Number(s.duree) || 0;
  $("#temps").textContent = d ? `${fr1(hVues(s))} h vues` : "";
}

function dessinerEpisodes(ouvrirCourante) {
  const s = ficheOuverte, box = $("#episodes"), d = episodes[s.k];
  if (!d) { box.innerHTML = `<div class="sous-titre">La liste des épisodes apparaîtra après la mise à jour TMDB.</div>`; $("#prochain-box").innerHTML = ""; return; }
  const ouvertes = new Set([...box.querySelectorAll("details[open]")].map(x => Number(x.dataset.s)));
  const auj = aujourdhui(), v = vus[s.k] || {}, aVoir = prochainAVoir(s.k);
  if (aVoir) {
    const t = trouverEp(s.k, aVoir);
    $("#prochain-box").innerHTML = `<div class="prochain"><div class="txt">Prochain : <b>${SE(t.saison.n, t.ep.e)}</b>${t.ep.titre ? " · " + esc(t.ep.titre) : ""}
      <div class="d">${t.ep.date ? "Diffusé le " + dateFr(t.ep.date) : ""}</div></div>
      <button type="button" class="coche" data-cocher="${aVoir}" aria-label="Marquer ${SE(t.saison.n, t.ep.e)} comme vu">${SVG_COCHE}</button></div>`;
  } else {
    const p = d.prochain;
    $("#prochain-box").innerHTML = `<div class="prochain ajour"><div class="txt"><b>Tu es à jour.</b>
      <div class="d">${p && p.date ? `Prochain épisode ${SE(p.s, p.e)} le ${dateFr(p.date)}` : "Aucun nouvel épisode annoncé pour l'instant."}</div></div></div>`;
  }
  const saisonAVoir = aVoir ? Number(aVoir.split("-")[0]) : null;
  box.innerHTML = d.saisons.map(sa => {
    const diff = sa.episodes.filter(e => diffuse(e, auj));
    const nv = sa.episodes.filter(e => `${sa.n}-${e.e}` in v).length;
    const complete = diff.length > 0 && nv >= diff.length;
    const ouverte = ouvertes.has(sa.n) || (ouvrirCourante && sa.n === saisonAVoir);
    return `<details class="saison${complete ? " complete" : ""}" data-s="${sa.n}"${ouverte ? " open" : ""}>
      <summary><span class="nom-s">${esc(sa.nom)}</span><span class="compte-s">${nv} / ${sa.episodes.length}</span>
        ${diff.length ? `<button type="button" data-saison="${sa.n}" data-tout="${complete ? 0 : 1}">${complete ? "Tout décocher" : "Tout cocher"}</button>` : ""}</summary>
      ${sa.episodes.map(e => {
        const c = `${sa.n}-${e.e}`, vu = c in v, futur = e.date && e.date > auj;
        const quand = vu ? (v[c] ? "vu le " + dateFr(v[c]) : "vu") : (e.date ? (futur ? "sortie le " : "diffusé le ") + dateFr(e.date) : "");
        return `<div class="ep${vu ? " vu" : ""}${futur ? " futur" : ""}"><label class="case"><input type="checkbox" data-ep="${c}"${vu ? " checked" : ""}${futur ? " disabled" : ""} aria-label="${SE(sa.n, e.e)} vu"></label>
          <span class="num">E${String(e.e).padStart(2, "0")}</span><a class="t" href="#episode/${s.k}/${sa.n}/${e.e}">${esc(e.titre || "Épisode " + e.e)}${commentairesEpisodes[`${s.k}|${c}`] ? SVG_BULLE : ""}<span class="d">${quand}</span></a></div>`;
      }).join("")}</details>`;
  }).join("") || `<div class="sous-titre">Aucun épisode connu de TMDB.</div>`;
}

async function basculer(cocherListe, decocherListe) {
  const s = ficheOuverte;
  try {
    await cocher(s, cocherListe, decocherListe);
    majProgression(); dessinerEpisodes(false);
    const tot = Number(s.episodes) || 0;
    if (tot && s.vus >= tot && $("#f-statut").value !== "Terminée") $("#invite").classList.add("visible");
  } catch (e) { toast(e.message, true); dessinerEpisodes(false); }
}
function surEpisodes(e) {
  const b = e.target.closest("button[data-cocher]");
  if (b && e.type === "click") { basculer([b.dataset.cocher], []); return; }
  const bs = e.target.closest("button[data-saison]");
  if (bs && e.type === "click") {
    e.preventDefault();
    const s = ficheOuverte, sn = Number(bs.dataset.saison), sa = episodes[s.k].saisons.find(x => x.n === sn), auj = aujourdhui();
    const cles = sa.episodes.filter(x => diffuse(x, auj)).map(x => `${sn}-${x.e}`);
    if (bs.dataset.tout === "1") basculer(cles.filter(k => !(k in (vus[s.k] || {}))), []);
    else if (confirm(`Décocher tous les épisodes de « ${sa.nom} » ?`)) basculer([], cles);
    return;
  }
  const cb = e.target.closest("input[data-ep]");
  if (cb && e.type === "change") cb.checked ? basculer([cb.dataset.ep], []) : basculer([], [cb.dataset.ep]);
}

function photoHtml(chemin, nom) {
  return chemin ? `<img class="photo" src="${IMG}w185${esc(chemin)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=&quot;photo&quot;>${esc(initiales(nom))}</div>'">`
                : `<div class="photo">${esc(initiales(nom))}</div>`;
}
function dessinerActeurs() {
  const s = ficheOuverte, k = s.k, liste = casting[k], box = $("#acteurs");
  if (!liste || !liste.length) {
    box.innerHTML = (s.acteurs || []).map(a => `<div class="personne">${photoHtml("", a)}<div class="qui"><div class="nom">${esc(a)}</div></div></div>`).join("")
      + `<div class="sous-titre">Le casting complet apparaîtra après la mise à jour TMDB.</div>`;
    return;
  }
  // Importance d'un personnage = nombre d'épisodes où l'acteur apparaît ; à égalité, ordre TMDB (v2.1).
  const tot = Number(s.episodes) || Math.max(1, ...liste.map(a => Number(a.episodes) || 0));
  const seuilPrincipal = Math.max(1, Math.ceil(tot / 2));
  const tries = [...liste].sort((x, y) => (Number(y.episodes) || 0) - (Number(x.episodes) || 0) || (x.ordre ?? 9999) - (y.ordre ?? 9999));
  const groupes = [["Personnages principaux", []], ["Récurrents", []], ["Invités", []]];
  if (estFilm(s)) {   // pas d'épisodes : l'ordre du générique fait foi
    groupes.splice(0, 3, ["Rôles principaux", tries.slice(0, 10)], ["Autres rôles", tries.slice(10)]);
  } else for (const a of tries) {
    const n = Number(a.episodes) || 0;
    groupes[n >= seuilPrincipal ? 0 : n >= 3 ? 1 : 2][1].push(a);
  }
  const m = parCle();
  const ligne = a => {
    const e = indexActeurs.get(a.id), ailleurs = e ? e.series.filter(x => x.k !== k && m.has(x.k)) : [];
    return `<div class="acteur"><a class="personne lien-acteur" href="#acteur/${a.id}">${photoHtml(a.photo, a.nom)}
        <div class="qui"><div class="nom">${esc(a.nom)}</div><div class="role">${esc(a.role || "Rôle non précisé")}${a.episodes ? ` · ${a.episodes} ép.` : ""}</div></div></a>
      ${ailleurs.length ? `<div class="liens"><div class="aussi">Aussi dans ta collection :</div>${ailleurs.map(x => { const o = m.get(x.k);
        return `<div class="mini" data-k="${x.k}">${img(o.affiche, "w92", "")}<span class="t">${esc(o.titre)}${x.role ? ` <span style="color:var(--text-3)">· ${esc(x.role)}</span>` : ""}</span>${pastille(o.note)}</div>`; }).join("")}</div>` : ""}</div>`;
  };
  $("#titre-casting").textContent = `Casting · ${liste.length} acteurs`;
  box.innerHTML = groupes.filter(([, l]) => l.length).map(([titre, l]) => {
    const replie = (titre === "Invités" || titre === "Autres rôles") && !tousActeurs;
    return `<div class="groupe-casting"><div class="sous-titre">${titre} (${l.length})</div>
      ${replie ? `<button type="button" class="lien" id="voir-invites">Afficher les ${l.length} ${titre.toLowerCase()}</button>` : l.map(ligne).join("")}</div>`;
  }).join("");
  const b = $("#voir-invites"); if (b) b.onclick = () => { tousActeurs = true; dessinerActeurs(); };
}

// ======================================================================
// Fiche d'un film (version 5)
// ======================================================================
// Suivi personnel : statut (« À voir » ou « Vu »), vu_le (AAAA-MM-JJ, null si inconnue) et note.
function ouvrirFilm(f) {
  if (derniereFicheK !== f.k) tousActeurs = false;
  derniereFicheK = f.k;
  ficheOuverte = f; acteurOuvert = null; episodeOuvert = null;
  document.body.classList.add("fiche-ouverte");
  const pays = String(f.pays || "").split(", ").filter(Boolean).map(nomRegion).join(", ");
  const sousTitre = [f.original !== f.titre ? f.original : null, f.annee, pays].filter(Boolean).map(esc).join(" · ");
  const chips = [`<span class="chip">Film</span>`, f.note_tmdb ? `<span class="chip"><span class="l">TMDB</span> ${virgule(f.note_tmdb)}</span>` : "",
    f.duree ? `<span class="chip">${dureeFr(f.duree)}</span>` : "",
    f.statut_tmdb && f.statut_tmdb !== "Sorti" ? `<span class="chip">${esc(f.statut_tmdb)}</span>` : ""].join("");
  const meta = [(f.realisation || []).length ? "Réalisé par " + f.realisation.map(esc).join(", ") : "",
    f.lien ? `<a href="${esc(f.lien)}" target="_blank" rel="noopener">Voir sur TMDB</a>` : ""].filter(Boolean).join(" · ");
  const el = $("#fiche"); el.hidden = false;
  el.innerHTML = `
    <div class="bandeau" style="${f.fond ? `background-image:url('${esc(f.fond)}')` : ""}">
      <div class="actions-haut"><button type="button" id="f-retour" aria-label="Retour"><svg viewBox="0 0 24 24"><polyline points="15 18 9 12 15 6"/></svg></button>${LOGO}</div></div>
    <div class="tete c${classeNote(f.note)}" id="f-tete">${img(f.affiche, "w185", "")}
      <div class="txt"><h1>${esc(f.titre)}</h1><div class="sous">${sousTitre}</div></div></div>
    <div class="corps">
      <div class="tags">${(f.genres || []).map(g => `<span class="tag">${esc(g)}</span>`).join("")}</div>
      <div class="chips">${chips}</div>
      ${f.synopsis ? `<p class="synopsis replie" id="synopsis">${esc(f.synopsis)}</p><button type="button" class="lien" id="lire-suite" hidden>Lire la suite</button>` : ""}
      <div class="meta">${meta}</div>
      <div class="bloc"><div class="bloc-titre">Mon suivi</div><div id="suivi-film"></div>
        <div class="sous-titre">Chaque modification est enregistrée automatiquement.</div></div>
      <div class="bloc"><div class="bloc-titre" id="titre-casting">Casting</div><div id="acteurs"></div></div>
    </div>
    <div class="pied-fiche"><button type="button" class="danger" id="archiver">Archiver ce film</button>
      Le film quitte ta liste et rejoint les archives (Profil › Archives), avec tes données.</div>`;
  el.scrollTop = 0;
  $("#f-retour").onclick = () => history.length > 1 ? history.back() : (location.hash = "#liste");
  const syn = $("#synopsis");
  if (syn && syn.scrollHeight > syn.clientHeight + 2) {
    const b = $("#lire-suite"); b.hidden = false;
    b.onclick = () => { const r = syn.classList.toggle("replie"); b.textContent = r ? "Lire la suite" : "Réduire"; };
  }
  $("#archiver").onclick = async () => {
    if (!confirm(`Archiver « ${f.titre} » ?\n\nIl quitte ta liste et rejoint les archives, avec tes données. Tu pourras le restaurer.`)) return;
    await archiver(f); toast(`« ${f.titre} » archivé`); history.back();
  };
  dessinerSuiviFilm(f); dessinerActeurs();
}
function dessinerSuiviFilm(f) {
  const vu = f.statut === "Vu", dispo = sorti(f);
  $("#suivi-film").innerHTML = `
    ${vu ? "" : `<div class="prochain suivi"><div class="txt">${dispo ? `<b>Pas encore vu</b><div class="d">Un appui le marque vu aujourd'hui</div>`
      : `<b>Pas encore sorti</b><div class="d">${f.sortie ? `Sortie${f.sortie_be ? " en Belgique" : ""} le ${dateFr(f.sortie)}` : "Date de sortie inconnue"}</div>`}</div>
      ${dispo ? `<button type="button" class="coche" id="film-vu" aria-label="Marquer comme vu">${SVG_COCHE}</button>` : ""}</div>`}
    <div class="grille2">
      <label>Statut<select id="f-statut">${["À voir", "Vu"].map(x => `<option${x === f.statut ? " selected" : ""}>${x}</option>`).join("")}</select></label>
      <label>Note (sur 10)<input type="text" id="f-note" inputmode="decimal" value="${f.note == null ? "" : esc(virgule(f.note))}"><div class="err-champ" id="e-note"></div></label>
      ${vu ? `<label class="large">Vu le<input type="date" id="f-vu-le" max="${aujourdhui()}" value="${esc(f.vu_le || "")}"><div class="err-champ" id="e-vu-le"></div></label>` : ""}
    </div>`;
  const enregistrer = async champs => {
    try {
      await modifierFilm(f, champs); toast("Enregistré");
      if (ficheOuverte !== f) return;
      $("#f-tete").className = `tete c${classeNote(f.note)}`;
      if ("statut" in champs) dessinerSuiviFilm(f);
    } catch (e) { toast("Échec de l'enregistrement : " + e.message, true); }
  };
  const marquer = v => enregistrer(v ? {statut: "Vu", vu_le: aujourdhui()} : {statut: "À voir", vu_le: null});
  $("#f-statut").onchange = e => marquer(e.target.value === "Vu");
  $("#f-note").onchange = () => { const note = lireNote(); if (note !== undefined) enregistrer({note}); };
  const c = $("#film-vu"); if (c) c.onclick = () => marquer(true);
  const d = $("#f-vu-le");
  if (d) d.onchange = () => {
    const futur = d.value > aujourdhui();
    $("#e-vu-le").textContent = futur ? "Cette date est dans le futur." : "";
    if (!futur) enregistrer({vu_le: d.value || null});
  };
}

// ======================================================================
// Acteurs (version 2) : fiche acteur, rôles dans la collection, liste des acteurs
// ======================================================================
// Fiche enregistrée dans le magasin « acteurs » (clé = identifiant TMDB de la personne) :
// {id, nom, photo, bio, bio_langue, naissance, deces, lieu, metier, imdb, roles_tv: [{num, role, episodes}], maj}
async function chargerFicheActeur(id) {
  const d = await tmdb(`/person/${id}`, {language: LANGUE, append_to_response: "tv_credits"});
  if (!d) throw new Error("Cette personne est introuvable sur TMDB.");
  let bio = (d.biography || "").trim(), langue = "fr";
  if (!bio) {
    const en = await tmdb(`/person/${id}`, {language: "en-US"});
    if (en && (en.biography || "").trim()) { bio = en.biography.trim(); langue = "en"; }
  }
  const credits = ((d.tv_credits || {}).cast || []).filter(c => c && c.id)
    .map(c => ({num: c.id, role: c.character || "", episodes: c.episode_count ?? null}));
  const f = {id: Number(id), nom: d.name || "", photo: d.profile_path || "", bio, bio_langue: bio ? langue : null,
    naissance: d.birthday || null, deces: d.deathday || null, lieu: d.place_of_birth || null,
    metier: d.known_for_department || null, imdb: d.imdb_id || null, roles_tv: credits, maj: aujourdhui()};
  await ecrire("acteurs", f.id, f);
  fichesActeurs[f.id] = f;
  return f;
}
const ficheActeurPerimee = f => !f || !f.maj || (Date.now() - new Date(f.maj + "T12:00:00").getTime()) > DELAI_ACTEUR_J * 864e5;

// Rôles de l'acteur dans les séries et films de la collection : casting local (hors connexion), complété par ses crédits TV TMDB.
function rolesDansCollection(id) {
  const m = parCle(), roles = new Map();
  const e = indexActeurs.get(id);
  for (const x of (e ? e.series : [])) {
    if (!m.has(x.k)) continue;
    const a = (casting[x.k] || []).find(c => c.id === id) || {};
    roles.set(x.k, {k: x.k, role: x.role || a.role || "", episodes: a.episodes ?? null, source: "casting"});
  }
  const f = fichesActeurs[id];
  for (const c of (f && f.roles_tv) || []) {
    const k = "serie_" + c.num;
    if (!m.has(k)) continue;
    const r = roles.get(k);
    if (!r) roles.set(k, {k, role: c.role, episodes: c.episodes, source: "tmdb"});
    else { if (!r.role && c.role) r.role = c.role; if (r.episodes == null && c.episodes != null) r.episodes = c.episodes; }
  }
  return [...roles.values()].map(r => ({...r, s: m.get(r.k)}))
    .sort((a, b) => (Number(a.s.annee) || 9999) - (Number(b.s.annee) || 9999) || a.s.titre.localeCompare(b.s.titre, "fr"));
}
function identiteActeur(id) {
  const f = fichesActeurs[id], e = indexActeurs.get(id);
  return {nom: (f && f.nom) || (e && e.nom) || "Acteur", photo: (f && f.photo) || (e && e.photo) || ""};
}
function age(naissance, fin) {
  if (!naissance) return null;
  const a = new Date(naissance + "T12:00:00"), b = fin ? new Date(fin + "T12:00:00") : new Date();
  let n = b.getFullYear() - a.getFullYear();
  if (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate())) n--;
  return n;
}

function ouvrirActeur(id) {
  acteurOuvert = id; ficheOuverte = null; episodeOuvert = null;
  document.body.classList.add("fiche-ouverte");
  const f = $("#fiche"); f.hidden = false;
  dessinerActeur(id);
  const fiche = fichesActeurs[id];
  if (ficheActeurPerimee(fiche) && (meta.reglages || {}).cle && navigator.onLine) {
    chargerFicheActeur(id).then(() => { if (acteurOuvert === id) dessinerActeur(id); })
      .catch(err => { if (acteurOuvert === id) dessinerActeur(id, err.message); });
  }
}
function dessinerActeur(id, erreur) {
  const fiche = fichesActeurs[id], {nom, photo} = identiteActeur(id), roles = rolesDansCollection(id);
  const enCours = !fiche && !erreur && (meta.reglages || {}).cle && navigator.onLine;
  const naiss = fiche && fiche.naissance, deces = fiche && fiche.deces, a = age(naiss, deces);
  const lignes = [
    naiss ? `Né(e) le ${dateFr(naiss)}${!deces && a != null ? ` (${a} ans)` : ""}` : "",
    deces ? `Décédé(e) le ${dateFr(deces)}${a != null ? ` à ${a} ans` : ""}` : "",
    fiche && fiche.lieu ? esc(fiche.lieu) : "",
  ].filter(Boolean);
  let bio;
  if (fiche && fiche.bio) bio = `<p class="synopsis replie" id="synopsis">${fiche.bio_langue === "en" ? "[EN] " : ""}${esc(fiche.bio)}</p><button type="button" class="lien" id="lire-suite" hidden>Lire la suite</button>`;
  else if (fiche) bio = `<p class="sous-titre">TMDB n'a pas de biographie pour cette personne.</p>`;
  else if (erreur) bio = `<p class="err-champ">${esc(erreur)}</p><button type="button" id="reessayer">Réessayer</button>`;
  else if (enCours) bio = `<p class="sous-titre">Chargement de la biographie…</p>`;
  else bio = `<p class="sous-titre">${(meta.reglages || {}).cle ? "Hors connexion : la biographie se chargera à la prochaine ouverture avec une connexion." : "Saisis ta clé TMDB dans Profil pour charger la biographie."}</p>`;
  $("#fiche").innerHTML = `
    <div class="barre-haut"><button type="button" class="retour" id="f-retour">‹ Retour</button>${LOGO}</div>
    <div class="tete-acteur">${photo ? `<img src="${IMG}w342${esc(photo)}" alt="" onerror="this.outerHTML='<div class=&quot;ph-acteur&quot;>${esc(initiales(nom))}</div>'">` : `<div class="ph-acteur">${esc(initiales(nom))}</div>`}
      <div class="txt"><h1>${esc(nom)}</h1>${lignes.map(l => `<div class="sous">${l}</div>`).join("")}
        ${fiche && fiche.metier && fiche.metier !== "Acting" ? `<div class="sous">${esc(fiche.metier)}</div>` : ""}</div></div>
    <div class="corps">
      ${bio}
      <div class="meta"><a href="https://www.themoviedb.org/person/${id}?language=fr" target="_blank" rel="noopener">Voir sur TMDB</a>${fiche && fiche.imdb ? ` · <a href="https://www.imdb.com/name/${esc(fiche.imdb)}/" target="_blank" rel="noopener">IMDb</a>` : ""}</div>
      <div class="bloc"><div class="bloc-titre">Dans ta collection · ${pluriel(roles.length, "titre")}</div>
        ${roles.map(r => `<a class="role-serie" href="#fiche/${r.k}">${img(r.s.affiche, "w92", "")}
          <div class="qui"><div class="t">${esc(r.s.titre)}${r.s.annee ? ` <span class="an">${r.s.annee}</span>` : ""}${estFilm(r.s) ? BADGE_FILM : ""}</div>
            <div class="role">${r.role ? esc(r.role) : "Rôle non précisé"}${r.episodes ? ` · ${r.episodes} ép.` : ""}</div></div>${pastille(r.s.note)}</a>`).join("")
          || `<div class="sous-titre">Aucun titre de ta collection pour l'instant.</div>`}
        ${fiche ? `<div class="note-bas">Rôles issus du casting de tes séries et films, et de la filmographie TMDB (mise à jour le ${dateFr(fiche.maj)}).</div>` : ""}</div>
    </div>`;
  $("#f-retour").onclick = () => history.length > 1 ? history.back() : (location.hash = "#acteurs");
  const syn = $("#synopsis");
  if (syn && syn.scrollHeight > syn.clientHeight + 2) {
    const b = $("#lire-suite"); b.hidden = false;
    b.onclick = () => { const r = syn.classList.toggle("replie"); b.textContent = r ? "Lire la suite" : "Réduire"; };
  }
  const r = $("#reessayer");
  if (r) r.onclick = () => { dessinerActeur(id); chargerFicheActeur(id).then(() => { if (acteurOuvert === id) dessinerActeur(id); }).catch(err => { if (acteurOuvert === id) dessinerActeur(id, err.message); }); };
}

// ---------- Liste des acteurs de la collection ----------
let rechercheActeur = "", triActeurs = "series", plusieursSeules = true, limiteActeurs = 100;
function vueActeurs() {
  $("#ecran").innerHTML = `<button type="button" class="retour" onclick="history.back()">‹ Profil</button>
    <div class="entete-ecran"><h1>Acteurs</h1><span class="compte" id="compte-acteurs"></span></div>
    <label class="cache" for="q-acteur">Rechercher un acteur</label>
    <input type="search" id="q-acteur" placeholder="Rechercher un acteur" autocomplete="off" value="${esc(rechercheActeur)}">
    <div class="filtres">
      <button type="button" class="filtre${triActeurs === "series" ? " actif" : ""}" data-tri="series" aria-pressed="${triActeurs === "series"}">Par nombre de titres</button>
      <button type="button" class="filtre${triActeurs === "nom" ? " actif" : ""}" data-tri="nom" aria-pressed="${triActeurs === "nom"}">Par nom</button>
    </div>
    <label class="option-ligne"><input type="checkbox" id="plusieurs"${plusieursSeules ? " checked" : ""}> Seulement les acteurs présents dans plusieurs titres</label>
    <div id="liste-acteurs"></div>`;
  $("#q-acteur").oninput = e => { rechercheActeur = e.target.value; limiteActeurs = 100; dessinerListeActeurs(); };
  $("#plusieurs").onchange = e => { plusieursSeules = e.target.checked; limiteActeurs = 100; dessinerListeActeurs(); };
  $("#ecran").querySelectorAll("[data-tri]").forEach(b => b.onclick = () => { triActeurs = b.dataset.tri; limiteActeurs = 100; vueActeurs(); });
  dessinerListeActeurs();
}
function dessinerListeActeurs() {
  const q = norm(rechercheActeur.trim()), m = parCle();
  let l = [...indexActeurs.entries()].map(([id, e]) => ({id, nom: e.nom, photo: e.photo, ks: e.series.filter(x => m.has(x.k))}))
    .filter(a => a.ks.length && (q ? norm(a.nom).includes(q) : (!plusieursSeules || a.ks.length > 1)));
  l.sort(triActeurs === "nom" ? (a, b) => a.nom.localeCompare(b.nom, "fr") : (a, b) => b.ks.length - a.ks.length || a.nom.localeCompare(b.nom, "fr"));
  $("#compte-acteurs").textContent = `${l.length.toLocaleString("fr-BE")}`;
  $("#liste-acteurs").innerHTML = l.slice(0, limiteActeurs).map(a => `<a class="ligne-acteur" href="#acteur/${a.id}">${photoHtml(a.photo, a.nom)}
      <div class="qui"><div class="nom">${esc(a.nom)}</div>
        <div class="role">${a.ks.slice(0, 3).map(x => esc(m.get(x.k).titre)).join(", ")}${a.ks.length > 3 ? "…" : ""}</div></div>
      <span class="nb">${a.ks.length}</span></a>`).join("")
    + (l.length > limiteActeurs ? `<button type="button" class="lien" id="plus-acteurs">Afficher les ${Math.min(100, l.length - limiteActeurs)} suivants</button>` : "")
    + (l.length ? "" : `<div class="vide">Aucun acteur ne correspond.</div>`);
  const b = $("#plus-acteurs"); if (b) b.onclick = () => { limiteActeurs += 100; dessinerListeActeurs(); };
}

// ======================================================================
// Page d'un épisode (version 3)
// ======================================================================
// Résumé, vignette, note et type viennent de episodes[k] (mise à jour TMDB quotidienne).
// Invités et équipe sont chargés à l'ouverture et gardés dans « details_episodes » (clé "serie_X|s-e") :
// {invites: [{id, nom, role, photo}], realisation: [noms], scenario: [noms], resume, resume_langue, image, note, votes, type, maj}
const DELAI_DETAILS_J = 90;
const TYPES_EP = {finale: "Final", mid_season: "Mi-saison"};
async function chargerDetailsEpisode(s, sn, en) {
  const d = await tmdb(`/tv/${s.num}/season/${sn}/episode/${en}`, {language: LANGUE});
  if (!d) throw new Error("Épisode introuvable sur TMDB.");
  let resume = (d.overview || "").trim(), langue = resume ? "fr" : null;
  if (!resume) {
    const anglais = await tmdb(`/tv/${s.num}/season/${sn}/episode/${en}`, {language: "en-US"});
    if (anglais && (anglais.overview || "").trim()) { resume = anglais.overview.trim(); langue = "en"; }
  }
  const metiers = (...noms) => [...new Set((d.crew || []).filter(c => noms.includes(c.job)).map(c => c.name).filter(Boolean))];
  const det = {
    invites: (d.guest_stars || []).filter(g => g && g.id).sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
      .map(g => ({id: g.id, nom: g.name || "", role: g.character || "", photo: g.profile_path || ""})),
    realisation: metiers("Director"), scenario: metiers("Writer", "Screenplay", "Teleplay", "Story"),
    resume, resume_langue: langue, image: d.still_path || "", note: d.vote_average ? Math.round(d.vote_average * 10) / 10 : null,
    votes: d.vote_count || 0, type: d.episode_type && d.episode_type !== "standard" ? d.episode_type : null, maj: aujourdhui()};
  const cle = `${s.k}|${sn}-${en}`;
  await ecrire("details_episodes", cle, det);
  detailsEpisodes[cle] = det;
  return det;
}
function ordreTous(k) {
  const d = episodes[k], out = [];
  if (d) for (const sa of [...d.saisons].sort((a, b) => a.n - b.n)) for (const ep of sa.episodes) out.push([sa.n, ep.e]);
  return out;
}
function ouvrirEpisode(s, sn, en) {
  episodeOuvert = `${s.k}|${sn}-${en}`; ficheOuverte = null; acteurOuvert = null;
  document.body.classList.add("fiche-ouverte");
  $("#fiche").hidden = false;
  dessinerEpisode(s, sn, en);
  const det = detailsEpisodes[episodeOuvert];
  const perime = !det || !det.maj || (Date.now() - new Date(det.maj + "T12:00:00").getTime()) > DELAI_DETAILS_J * 864e5;
  if (perime && (meta.reglages || {}).cle && navigator.onLine) {
    const cle = episodeOuvert;
    chargerDetailsEpisode(s, sn, en).then(() => { if (episodeOuvert === cle) dessinerEpisode(s, sn, en); })
      .catch(err => { if (episodeOuvert === cle) dessinerEpisode(s, sn, en, err.message); });
  }
}
function dessinerEpisode(s, sn, en, erreur) {
  // Un texte en cours de saisie survit au rafraîchissement de la page (arrivée des invités, bascule vu).
  const zone = $("#com-ep"), brouillon = zone && zone.dataset.cle === `${s.k}|${sn}-${en}` ? zone.value : null;
  const cle = `${s.k}|${sn}-${en}`, t = trouverEp(s.k, `${sn}-${en}`), ep = t.ep, det = detailsEpisodes[cle];
  const resume = (ep.resume || "").trim() ? {txt: ep.resume, en: false} : det && det.resume ? {txt: det.resume, en: det.resume_langue === "en"} : null;
  const image = ep.image || (det && det.image), note = ep.note ?? (det && det.note), votes = ep.votes || (det && det.votes) || 0;
  const type = ep.type || (det && det.type);
  const v = vus[s.k] || {}, c = `${sn}-${en}`, vu = c in v, auj = aujourdhui(), futur = ep.date && ep.date > auj;
  const liste = ordreTous(s.k), i = liste.findIndex(([a, b]) => a === sn && b === en);
  const prec = i > 0 ? liste[i - 1] : null, suiv = i >= 0 && i < liste.length - 1 ? liste[i + 1] : null;
  const enCours = !det && !erreur && (meta.reglages || {}).cle && navigator.onLine;
  const m = parCle();
  const infos = [ep.date ? (futur ? "Sortie le " : "Diffusé le ") + dateFr(ep.date) : "", ep.duree ? ep.duree + " min" : "",
    note ? `TMDB ${virgule(note)}${votes ? ` (${votes} vote${votes > 1 ? "s" : ""})` : ""}` : ""].filter(Boolean).join(" · ");
  let bas;
  if (det) {
    bas = `${det.realisation.length ? `<div class="meta"><b>Réalisation :</b> ${det.realisation.map(esc).join(", ")}</div>` : ""}
      ${det.scenario.length ? `<div class="meta"><b>Scénario :</b> ${det.scenario.map(esc).join(", ")}</div>` : ""}
      <div class="bloc"><div class="bloc-titre">Invités de l'épisode · ${det.invites.length}</div>
        ${det.invites.map(g => { const e = indexActeurs.get(g.id), ailleurs = e ? e.series.filter(x => x.k !== s.k && m.has(x.k)).map(x => m.get(x.k).titre) : [];
          return `<a class="personne lien-acteur" href="#acteur/${g.id}">${photoHtml(g.photo, g.nom)}<div class="qui"><div class="nom">${esc(g.nom)}</div>
            <div class="role">${esc(g.role || "Rôle non précisé")}</div>${ailleurs.length ? `<div class="aussi">Dans ta collection : ${ailleurs.slice(0, 3).map(esc).join(", ")}${ailleurs.length > 3 ? "…" : ""}</div>` : ""}</div></a>`; }).join("")
          || `<div class="sous-titre">TMDB ne liste aucun invité pour cet épisode.</div>`}</div>`;
  } else if (erreur) bas = `<p class="err-champ">${esc(erreur)}</p><button type="button" id="reessayer">Réessayer</button>`;
  else if (enCours) bas = `<p class="sous-titre">Chargement des invités et de l'équipe…</p>`;
  else bas = `<p class="sous-titre">${(meta.reglages || {}).cle ? "Hors connexion : invités et équipe se chargeront à la prochaine ouverture avec une connexion." : "Saisis ta clé TMDB dans Profil pour charger les invités et l'équipe."}</p>`;
  const lienNav = (x, sens) => x ? `<button type="button" class="nav-ep" data-va="${x[0]}/${x[1]}">${sens === -1 ? "‹ " : ""}${SE(x[0], x[1])}${sens === 1 ? " ›" : ""}</button>` : `<span></span>`;
  $("#fiche").innerHTML = `
    <div class="barre-haut"><button type="button" class="retour" id="f-retour">‹ ${esc(s.titre)}</button>${LOGO}</div>
    <div class="vignette-ep">${image ? `<img src="${IMG}w780${esc(image)}" alt="" onerror="this.remove()">` : ""}</div>
    <div class="corps">
      <div class="se-ep">${SE(sn, en)}${type ? `<span class="badge">${esc(TYPES_EP[type] || type)}</span>` : ""}</div>
      <h1 class="titre-ep">${esc(ep.titre || "Épisode " + en)}</h1>
      <div class="sous">${infos}</div>
      <div class="prochain${vu ? " ajour" : ""}"><div class="txt">${vu ? `<b>Vu</b><div class="d">${v[c] ? "le " + dateFr(v[c]) : "date inconnue"}</div>` : futur ? "<b>Pas encore diffusé</b>" : "<b>Pas encore vu</b>"}</div>
        ${futur ? "" : `<button type="button" class="coche${vu ? " fait" : ""}" id="basculer-vu" aria-label="${vu ? "Marquer comme non vu" : "Marquer comme vu"}">${SVG_COCHE}</button>`}</div>
      ${resume ? `<p class="synopsis">${resume.en ? "[EN] " : ""}${esc(resume.txt)}</p>` : `<p class="sous-titre">${det || !enCours ? "Pas de résumé sur TMDB pour cet épisode." : "Chargement du résumé…"}</p>`}
      <div class="bloc"><div class="bloc-titre">Commentaire</div>
        <label class="cache" for="com-ep">Commentaire sur l'épisode</label>
        <textarea id="com-ep" placeholder="Ton avis sur cet épisode">${esc(brouillon ?? ((commentairesEpisodes[cle] || {}).texte || ""))}</textarea>
        <div class="sous-titre">Enregistré automatiquement.</div></div>
      ${bas}
      <div class="nav-episodes">${lienNav(prec, -1)}${lienNav(suiv, 1)}</div>
    </div>`;
  $("#f-retour").onclick = () => history.length > 1 ? history.back() : (location.hash = "#fiche/" + s.k);
  const com = $("#com-ep"); com.dataset.cle = cle;
  let minuterie = null;
  const sauverCom = async () => {
    clearTimeout(minuterie);
    const texte = com.value.trim();
    try {
      if (texte) { const v = {texte, maj: aujourdhui()}; await ecrire("commentaires_episodes", cle, v); commentairesEpisodes[cle] = v; }
      else if (commentairesEpisodes[cle]) { await effacer("commentaires_episodes", cle); delete commentairesEpisodes[cle]; }
    } catch (e) { toast("Échec de l'enregistrement : " + e.message, true); }
  };
  com.oninput = () => { clearTimeout(minuterie); minuterie = setTimeout(sauverCom, 700); };
  com.onchange = () => sauverCom().then(() => toast("Enregistré"));
  $("#fiche").querySelectorAll(".nav-ep").forEach(b => b.onclick = () => location.replace(`#episode/${s.k}/${b.dataset.va}`));
  const bv = $("#basculer-vu");
  if (bv) bv.onclick = async () => {
    try { vu ? await cocher(s, [], [c]) : await cocher(s, [c], []); toast(vu ? `${SE(sn, en)} décoché` : `${SE(sn, en)} vu`); dessinerEpisode(s, sn, en); }
    catch (e) { toast(e.message, true); }
  };
  const r = $("#reessayer");
  if (r) r.onclick = () => { dessinerEpisode(s, sn, en); chargerDetailsEpisode(s, sn, en).then(() => { if (episodeOuvert === cle) dessinerEpisode(s, sn, en); }).catch(err => { if (episodeOuvert === cle) dessinerEpisode(s, sn, en, err.message); }); };
}

// ======================================================================
// Mises à jour de l'application (service worker)
// ======================================================================
function installerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  let rechargement = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (!rechargement) { rechargement = true; location.reload(); } });
  navigator.serviceWorker.register("sw.js").then(reg => {
    const proposer = w => {
      $("#banniere").hidden = false;
      $("#b-recharger").onclick = async () => {
        $("#b-recharger").disabled = true;
        const r = await navigator.serviceWorker.getRegistration();
        (r && r.waiting || w).postMessage("activer");
        // Si l'ancienne version est encore occupée, l'activation peut attendre : fermer l'application la débloque.
        setTimeout(() => { if (!rechargement) $("#banniere span").textContent = "Pour terminer la mise à jour, ferme Lucarne (retire-la des applications récentes) puis rouvre-la."; }, 4000);
      };
    };
    if (reg.waiting && navigator.serviceWorker.controller) proposer(reg.waiting);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      w.addEventListener("statechange", () => { if (w.state === "installed" && navigator.serviceWorker.controller) proposer(w); });
    });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); });
  }).catch(() => {});
}

// ======================================================================
// Démarrage
// ======================================================================
$("#fichier-import").addEventListener("change", async e => {
  const f = e.target.files[0]; e.target.value = "";
  if (!f) return;
  try {
    const n = await importer(await f.text());
    if (n !== false) { toast(`Importé : ${n}`); location.hash = "#regarder"; router(); majAutoSiNecessaire(); }
  } catch (err) { toast(err.message, true); }
});
window.addEventListener("hashchange", router);

(async function demarrer() {
  try {
    base = await ouvrirBase();
    await chargerTout();
    await migrerBase();
    if (meta.reglages && meta.reglages.theme) appliquerTheme(meta.reglages.theme);
  } catch (e) {
    $("#ecran").innerHTML = `<div class="vide">Impossible d'ouvrir les données de Lucarne : ${esc(e.message)}</div>`;
    return;
  }
  router();
  installerServiceWorker();
  setTimeout(majAutoSiNecessaire, 1500);
})();
