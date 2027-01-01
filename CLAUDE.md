# Lucarne mobile – consignes pour Claude

Application personnelle de suivi de séries et de films (remplaçant de TV Time) pour Christian, installée sur son GSM Android
comme application web installable (PWA). Publiée par GitHub Pages depuis la branche `main` :
https://alexvataar.github.io/Lucarne/

L'interface, les commentaires du code et les messages sont en français.

## Règles impératives

1. **Ne jamais travailler directement sur `main`.** GitHub Pages publie `main` : tout envoi sur `main` arrive sur le
   téléphone. Travailler sur une branche (`v2`, `correction-xxx`…), et n'envoyer (push) qu'avec l'accord explicite de Christian.
2. **Aucune donnée personnelle dans le dépôt** (il est public) : ni fichier d'export `.json` de ses séries,
   ni clé TMDB, ni `config.ini`. La clé est saisie dans l'application et reste dans le téléphone.
3. **À chaque version publiée, changer `VERSION` dans `sw.js` ET dans `app.js`** (même valeur). Sinon le téléphone
   ne voit pas la mise à jour. Chaque version publiée est marquée par une étiquette Git (`v1.0.0`, `v1.1.0`…).
   La session de Claude ne peut pas envoyer d'étiquettes (refus 403 de la passerelle) : c'est Christian qui la crée
   sur GitHub (Releases › Create a new release, cible = l'enregistrement de la version). Claude le lui rappelle.
4. **Ne jamais perdre les données du téléphone.** Elles vivent dans IndexedDB, liées à l'adresse du site :
   l'adresse ne doit jamais changer. Tout changement de structure passe par la procédure « Schéma » ci-dessous.
5. **Les anciens fichiers d'export doivent rester importables** (conversion dans `migrerExport`).
6. Chemins toujours relatifs (le site est servi sous `/Lucarne/`).
7. **Le design est figé par `DESIGN.md`** (version 4.0.0, complétée depuis). Toute modification visuelle le respecte ; une exception se décide
   avec Christian et s'inscrit d'abord dans `DESIGN.md`.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html` | Coquille : bandeau de mise à jour, `#barre-app` (logo et nom), `#ecran` (onglets), `#fiche` (fiche plein écran), barre d'onglets |
| `app.css` | Styles. Depuis la 4.0 : style « catalogue » inspiré de la charte Renault (MIT) : noir, blanc, accent jaune `#F5C400` (texte noir dessus), angles droits (2 px), pilules seulement pour filtres et badges, titres Manrope 800 en capitales. Thème sombre par défaut, clair en option (`--trait`, `--jaune`, `--bande`, `--inv-bg` en plus des variables existantes) |
| `app.js` | Toute la logique, sans dépendance ni étape de compilation |
| `sw.js` | Service worker : cache de l'application (hors connexion), cache des images TMDB, mise à jour sur demande |
| `manifest.webmanifest`, `icons/` | Installation Android. Logo 4.0 « L plein » : L noir dessiné (pas de police) sur fond jaune `#F5C400` (`icons/logo.svg`, aussi affiché dans l'app via `LOGO`) |
| `fonts/` | Manrope (variable, licence OFL : `OFL-Manrope.txt`). `Manrope-E.ttf` : extrait qui dessine « É » comme « E » dans les textes en capitales (`--police-capitales`, voir `DESIGN.md` § 4) |

## Architecture de `app.js`

- **Stockage** : base IndexedDB `lucarne`, version 4 (schéma 4), magasins `series`, `archives`, `episodes`, `vus`, `casting`,
  `meta`, `acteurs`, `details_episodes`, `commentaires_episodes`, `films` (clés = `serie_<numéro TMDB>` ou `film_<numéro TMDB>`). Tout est chargé en mémoire au démarrage (`chargerTout`).
- **Données d'une série** (`series`) : champs TMDB (`num`, `k`, `titre`, `original`, `langue`, `pays`, `annee`,
  `premiere`, `derniere`, `statut_tmdb`, `format`, `genres[]`, `note_tmdb`, `votes`, `saisons`, `episodes`, `duree`,
  `createur`, `acteurs[]`, `chaine`, `production`, `synopsis`, `affiche`, `fond`, `lien`) et champs personnels
  (`statut`, `note`, `ambiance`, `theme`, `commentaire`). `theme` n'est plus affiché ni modifiable depuis la 5.1.0
  (les genres TMDB le remplacent), mais les valeurs déjà saisies restent en base et dans l'export : ne jamais les effacer. `s.vus` est calculé (nombre d'épisodes cochés), jamais stocké.
- **`episodes[k]`** : `{maj, statut, saisons: [{n, nom, date, episodes: [{e, titre, date, duree, resume, image, note, votes, type}]}], prochain}`
  (saison 0 exclue ; `resume`, `image` = still TMDB, `note`, `votes`, `type` (finale, mid_season) ajoutés en v3, remplis à la mise à jour TMDB).
- **`vus[k]`** : `{"saison-épisode": "AAAA-MM-JJ" | null}`. La date est celle du cochage, `null` si inconnue (reprise de l'ancien compteur).
  C'est la seule source de vérité de la progression.
- **`casting[k]`** : `[{id, nom, role, photo, ordre, episodes}]`. `indexActeurs` (en mémoire) relie chaque acteur à ses séries.
  Affichage (v2.1) : tri par nombre d'épisodes décroissant, puis `ordre` TMDB (ce champ seul ne reflète pas l'importance) ;
  groupes « Personnages principaux » (≥ moitié des épisodes de la série), « Récurrents » (≥ 3), « Invités » (repliés).
- **`acteurs`** (depuis la v2, clé = identifiant TMDB de la personne) : fiches chargées à la demande à l'ouverture
  `{id, nom, photo, bio, bio_langue, naissance, deces, lieu, metier, imdb, roles_tv: [{num, role, episodes}], maj}`,
  rafraîchies au-delà de 90 jours. Biographie française, sinon anglaise (`bio_langue: "en"`, affichée avec [EN]).
  Les rôles « dans ta collection » combinent le casting local et `roles_tv` (crédits TV TMDB) : `rolesDansCollection`.
- **`details_episodes`** (v3, clé `serie_X|saison-épisode`) : chargés à l'ouverture de la page épisode, gardés 90 jours :
  `{invites: [{id, nom, role, photo}], realisation: [], scenario: [], resume, resume_langue, image, note, votes, type, maj}`.
  Le résumé anglais (`resume_langue: "en"`) sert quand TMDB n'a pas de résumé français.
- **`commentaires_episodes`** (v3, même clé) : `{texte, maj}`, commentaire personnel de Christian sur un épisode.
  Donnée personnelle : jamais écrasée par TMDB, toujours exportée. Clé supprimée quand le commentaire est vidé.
- **`films`** (v5, schéma 4, clé `film_<numéro TMDB>` ; TMDB numérote films et séries séparément, un même numéro peut exister des deux côtés) :
  champs TMDB (`num`, `k`, `titre`, `original`, `langue`, `pays`, `annee`, `sortie`, `sortie_be`, `statut_tmdb`, `genres[]`, `note_tmdb`, `votes`,
  `duree`, `realisation[]`, `synopsis`, `affiche`, `fond`, `lien`, `maj`) et suivi personnel limité à l'essentiel par choix de Christian :
  `statut` (« À voir » ou « Vu »), `vu_le` (AAAA-MM-JJ ou `null`), `note`. Ni ambiance, ni thème, ni commentaire, ni revisionnages.
  `sortie` = sortie belge si TMDB la connaît (`sortie_be`), sinon date générale ; une ressortie belge de plus d'un an est ignorée (`dateSortie`).
  Le casting est dans `casting` (sans `episodes`, trié par `ordre`), les films archivés dans `archives`. `estFilm(x)` lit la clé ; `tous()` = séries et films.
  Affichage : mêlés aux séries dans « Ma liste », section « Films à voir » (5, puis dépliable) et « À venir » dans « À regarder ». Statistiques : onglet Films (v5.1).
- **`meta`** : `reglages` (`cle` TMDB, `theme`), `listes` (statuts, ambiances, thèmes), `schema`, `derniereMaj`, `journal`, `dernierExport`,
  `rappelReporte` (date du dernier « Plus tard »), `bilans`, `bilanVu` (dernière année ouverte une fois complète), `bilanReporte`. Rappel d'export dans « À regarder » au-delà de 30 jours, report de 7 jours (`texteRappelExport`) ;
  un import reprend la date du fichier (`exporte_le`) comme `dernierExport`.
- **Statistiques** (v5.1) : `#stats/activite` (défaut), `#stats/series` (toute la collection), `#stats/films`. Activité, Films et récapitulatifs ne comptent
  que les dates à partir de `DEBUT_STATS` (1er janvier 2027, choix de Christian), archives comprises : `visionnages(debut, fin)`. Une date `null` n'est jamais comptée ;
  la date est celle du cochage. Série délaissée : « En cours », reste à voir, plus de `DELAISSEE_J` (60) jours sans épisode.
- **Récapitulatif annuel** (v5.1, `#annee/<année>`, dans `#fiche` avec la classe `bilan`, charte : `DESIGN.md` § 9) : `calculerBilan` (chiffres), `pagesBilan` (pages, omises si vides),
  `ouvrirBilan`. Provisoire jusqu'au 31 décembre, annoncé dans « À regarder » du 31 décembre au 31 janvier (`anneeAAnnoncer`). Commencée = tous ses épisodes cochés ont une date,
  dans l'année ou après ; terminée = statut « Terminée » et dernier épisode coché dans l'année. Les statuts n'ayant pas de date, `figerBilan` note à chaque changement
  les séries en cours et terminées de l'année (`meta.bilans[année] = {en_cours: [k], terminees: [k]}`) : l'état du 31 décembre reste ainsi figé.
- **Navigation** par `location.hash` (le bouton retour d'Android fonctionne) : `#regarder`, `#liste`, `#ajouter`, `#profil`,
  `#stats`, `#archives`, `#acteurs` (liste), `#fiche/<k>`, `#acteur/<id>`, `#episode/<k>/<saison>/<épisode>` (dans le même conteneur `#fiche` ;
  précédent/suivant d'un épisode remplace l'entrée d'historique).
- **TMDB** : `tmdb()` (clé v3 ou jeton v4 `eyJ…`, reprise sur 429/5xx), `ficheSerie`, `recupererEpisodes`, `rechercherTmdb`,
  `ajouterSerie`, `ficheFilm`, `ajouterFilm`, `mettreAJour` (4 requêtes en parallèle, automatique au plus une fois par 24 h ;
  un film déjà vu n'est rafraîchi qu'au-delà de 30 jours). La recherche interroge séries et films, puis intercale les résultats.
- **Export/import** : JSON `{format: "lucarne", version: <SCHEMA>, series, films, archives, episodes, vus, casting, acteurs, details_episodes, commentaires_episodes, listes, bilans}`
  (`bilans` : facultatif, ajouté en 5.1.0 sans changer `SCHEMA`).
  Les exports version 1 à 3 sont convertis par `migrerExport` (`acteurs`, `details_episodes`, `commentaires_episodes` et `films` vides selon la version).
  La clé TMDB n'est jamais exportée. Le partage envoie un `.txt` (Chrome Android refuse le `.json`), le téléchargement un `.json` ; contenu identique.
  Si le partage échoue, le fichier va dans Téléchargements et l'application le dit.

## Schéma : changer la structure des données

1. Incrémenter `SCHEMA` dans `app.js`.
2. Nouveau magasin IndexedDB : incrémenter la version dans `indexedDB.open("lucarne", N)` et le créer dans `onupgradeneeded`
   (ne jamais supprimer ni vider un magasin existant). Ajouter son nom à `MAGASINS`, à l'export et à l'import.
3. Écrire la conversion dans `migrerBase` (données du téléphone) et dans `migrerExport` (anciens fichiers). `migrerBase`
   propose déjà un export de sécurité avant de convertir.
4. Tester : import d'un export version précédente, puis mise à jour d'une base existante sans perte.

## Mise à jour de l'application sur le téléphone

`sw.js` installe la nouvelle version en contournant le cache HTTP (`cache: "reload"`) puis attend : l'utilisateur
touche « Recharger ». Constaté en test : si l'ancienne version est occupée, l'activation peut ne pas se faire ;
l'application affiche alors de fermer puis rouvrir Lucarne, ce qui termine la mise à jour.

## Tester

Pas d'accès réseau à TMDB depuis l'environnement de Claude : tester avec Chrome sans écran (Playwright, fenêtre 390×844),
le site servi en local (`python3 -m http.server`) et les appels `api.themoviedb.org` simulés par interception.
L'interception fausse les rechargements de page une fois le service worker actif : tester le hors connexion sans interception.
Vérifier au minimum : import, cochage, export, ouverture hors connexion, apparition du bandeau « Recharger » après
changement de `VERSION`, absence d'erreur dans la console. Le vrai test TMDB se fait sur le GSM de Christian.

## Origine

Portage de Lucarne PC (Python + Excel, dossier `G:\lucarne` de Christian, non versionné ici). Le script qui a converti
les données PC en fichier d'import se trouve sur son PC dans `G:\lucarne\mobile\outils\convertir.py`.

## Méthode de travail attendue

Christian garde la conception et confie le développement. Poser les questions avant de coder, proposer la conception,
signaler tout obstacle tout de suite, montrer le raisonnement, ne rien affirmer sans l'avoir vérifié, demander l'accord
avant tout envoi sur GitHub.
