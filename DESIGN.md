# DESIGN.md – Lucarne

Charte graphique de l'application Lucarne (suivi personnel de séries, PWA Android).
Elle fige le design adopté en version 4.0.0 (13 décembre 2026). Toute évolution visuelle doit la respecter ;
une exception se décide avec Christian et s'inscrit ici avant d'être codée.

Précisée le 28 décembre 2026 (version 4.0.2) : toast d'erreur, jaune sur fond clair, cases à cocher, pastilles de note.
Complétée le 28 décembre 2026 (version 4.1.1) : « É » affiché « E » dans les textes en capitales.
Complétée le 28 décembre 2026 (version 5.0.0) : badge « Film », filtres et fiche des films.
Complétée le 1er janvier 2027 (version 5.1.0) : onglets de Statistiques et récapitulatif annuel (§ 9, exception au jaune rare).

Source des valeurs : `app.css` et `icons/` de la version 4.0.0, corrigés par la 4.0.2. En cas d'écart entre ce document et le code,
le code est corrigé, pas la charte (sauf décision contraire de Christian).

Origine : style « catalogue » inspiré de la charte Renault du dépôt awesome-design-md (licence MIT).
Inspiration seulement : ni nom, ni losange, ni jaune `#FFED00` de la marque.

---

## 1. Ambiance

Un catalogue noir et blanc où les affiches des séries apportent la couleur. Deux surfaces franches :
la surface principale pour parcourir et cocher, le bandeau pour mettre une série en avant.
Un seul accent, le jaune, rare et réservé à l'action principale, aux badges et à la progression.
Angles droits, filets fins, aucune ombre, aucun dégradé décoratif. Les titres sont très gras et en capitales ;
le texte courant est léger. Le contraste entre les deux fait le style.

Mots-clés : contraste, discipline, angles droits, affiche d'abord.

---

## 2. Logo

**« L plein »** : un L majuscule noir, dessiné (ce n'est pas une police), sur un carré jaune aux coins arrondis.

| Élément | Valeur |
|---|---|
| Fichier de référence | `icons/logo.svg` (aussi `icons/icone.svg`) |
| Grille | 108 × 108 |
| Fond | `#F5C400`, rayon 24 |
| L | `M34 24h16v44h26v16H34z`, `#000000` (barres de 16 d'épaisseur, angles vifs) |
| Icône « maskable » | même L, fond jaune plein sans arrondi (`icons/maskable-512.png`) ; le L tient dans la zone sûre |
| Icônes PNG | `icon-192.png`, `icon-512.png`, `maskable-512.png`, générées depuis le SVG |

Règles :
- Le logo garde toujours ses couleurs (jaune et noir), quel que soit le thème. Il ne se recolore pas, ne se contourne pas.
- Placement : en haut à gauche des onglets principaux avec le mot **LUCARNE** (Manrope 800, 13 px, interlettrage 0,6 px) ;
  seul, 26 px, en haut à droite des fiches série, épisode et acteur (`LOGO` dans `app.js`).
- Taille minimale : 22 px.

---

## 3. Couleurs

Deux thèmes, mêmes rôles. Le thème **sombre** est celui par défaut ; le **clair** est proposé dans Profil.

### 3.1 Accent

| Rôle | Valeur | Règle |
|---|---|---|
| Jaune Lucarne (`--jaune`, `--btn`) | `#F5C400` | Bouton principal, coche faite, badges, barres de progression, bandeau de mise à jour |
| Jaune appuyé (`--btn-h`) | `#E0B300` | État pressé du bouton principal |
| Texte sur jaune | `#000000` | Toujours noir, jamais blanc |

Le jaune n'est **jamais** utilisé comme couleur de texte sur fond blanc (contraste insuffisant).
En thème clair, les liens, le soulignement des noms d'acteurs, la progression textuelle et l'accent (`--accent`) sont noirs ;
en thème sombre, `--accent` est jaune.

Barres de Statistiques (hors notes) : `--graph-1` et `--graph-2` sont noirs en clair ; en sombre, `--graph-1` est jaune
et `--graph-2` gris `#9A9A9A`.

### 3.2 Thème sombre

| Variable | Valeur | Rôle |
|---|---|---|
| `--bg`, `--surface` | `#0B0B0B` | Fond |
| `--surface-2` | `#161616` | Blocs, cartes, indicateurs |
| `--bande`, `--hover`, `--chip`, `--ph` | `#1C1C1C` | Bandeaux mis en avant, survol, emplacements d'image |
| `--border`, `--track` | `#2A2A2A` | Filets, pistes de progression |
| `--border-strong` | `#3A3A3A` | Contour des puces d'information |
| `--trait` | `#FFFFFF` | Contour des boutons secondaires, filtres, soulignement des champs |
| `--text` | `#FFFFFF` | Titres, texte principal |
| `--text-2` | `#CCCCCC` | Texte secondaire |
| `--text-3` | `#9A9A9A` | Texte tertiaire, dates |
| `--text-syn` | `#E6E6E6` | Synopsis, résumés |
| `--accent` | `#F5C400` | Liens, éléments actifs |
| `--inv-bg` / `--inv-txt` | `#FFFFFF` / `#000000` | Élément sélectionné (filtre actif, genres) |

### 3.3 Thème clair

| Variable | Valeur | Rôle |
|---|---|---|
| `--bg`, `--surface` | `#FFFFFF` | Fond |
| `--surface-2` | `#F7F7F7` | Blocs, cartes, indicateurs |
| `--bande` | `#000000` | Bandeaux mis en avant (texte blanc) |
| `--hover`, `--chip` | `#F2F2F2` | Survol, puces |
| `--ph`, `--border`, `--track` | `#E6E6E6` | Emplacements d'image, filets, pistes |
| `--border-strong` | `#CCCCCC` | Contour des puces d'information |
| `--trait` | `#000000` | Contour des boutons secondaires, filtres, soulignement des champs |
| `--text` | `#000000` | Titres, texte principal |
| `--text-2` | `#333333` | Texte secondaire |
| `--text-3` | `#666666` | Texte tertiaire, dates |
| `--text-syn` | `#222222` | Synopsis, résumés |
| `--accent` | `#000000` | Liens, éléments actifs |
| `--inv-bg` / `--inv-txt` | `#000000` / `#FFFFFF` | Élément sélectionné |

### 3.4 Couleurs fonctionnelles

| Rôle | Sombre | Clair |
|---|---|---|
| Succès (`--ok` / `--ok-bg`) | `#34D399` / `#16362E` | `#1F7A4D` / `#E6F2EA` |
| Avertissement (`--warn` / `--warn-bg`) | `#F5C400` / `#3A300A` | `#5C4600` / `#FFF3C4` |
| Danger (`--danger` / `--danger-bg`) | `#F87171` / `#382127` | `#B91C1C` / `#FBE6E6` |

### 3.5 Couleurs des notes personnelles

Cinq classes (`n0` sans note, `n1` à `n5` du plus bas au plus haut). Elles colorent les pastilles de note,
le liseré des affiches et les barres de statistiques. Ce sont les seules couleurs autorisées en dehors du noir, du blanc et du jaune.

| Classe | Liseré sombre | Liseré clair |
|---|---|---|
| n1 | `#E08C8C` | `#D46A6A` |
| n2 | `#E2A47A` | `#D98A55` |
| n3 | `#D9C27A` | `#CFAE45` |
| n4 | `#A8C98A` | `#8DB561` |
| n5 | `#7CCBA6` | `#4FA982` |

Fond et texte des pastilles de note :

| Classe | Fond sombre | Texte sombre | Fond clair | Texte clair |
|---|---|---|---|---|
| n0 | `#1C1C1C` | `#CCCCCC` | `#F2F2F2` | `#333333` |
| n1 | `#2E2229` | `#E08C8C` | `#F7EAEA` | `#9F3A3A` |
| n2 | `#2F2620` | `#E2A47A` | `#F8EEE5` | `#9A5524` |
| n3 | `#2F2B1F` | `#D9C27A` | `#F6F1E1` | `#7A6214` |
| n4 | `#242C22` | `#A8C98A` | `#EEF4E8` | `#4F6B2E` |
| n5 | `#1D2D29` | `#7CCBA6` | `#E5F2EC` | `#2F6B53` |

Couleurs système (`theme-color`, manifeste) : `#0B0B0B` en sombre, `#FFFFFF` en clair.

---

## 4. Typographie

Police unique : **Manrope** (variable, 200 à 800), embarquée dans `fonts/Manrope.ttf` (licence OFL, `fonts/OFL-Manrope.txt`).
Jamais chargée depuis Internet : l'application doit fonctionner hors connexion.

| Rôle | Taille | Graisse | Interligne | Particularités |
|---|---|---|---|---|
| Titre d'écran (`.entete-ecran h1`) | 34 px | 800 | 0,95 | Capitales, interlettrage −0,5 px |
| Titre de fiche, d'épisode, d'acteur | 26 px | 800 | 0,95 | Capitales, −0,3 px |
| Titre de série mise en avant | 24 px | 800 | 0,95 | Capitales, 3 lignes maximum |
| Titre de section | 20 px | 800 | 0,95 | Capitales |
| Titre de bloc | 17–18 px | 800 | 1 | Capitales |
| Texte courant | 15 px | 400 | 1,5 | |
| Synopsis | 14,5 px | 400 | 1,5 | `--text-syn` |
| Titre de ligne (série, épisode) | 14–15 px | 700–800 | | |
| Secondaire | 12,5–13,5 px | 400–600 | | `--text-2` |
| Étiquette de champ | 12 px | 700 | | Capitales, interlettrage 0,4 px |
| Onglets | 10,5 px | 700 (800 actif) | | Capitales |
| Badge | 10,5 px | 800 | | Capitales |

Règles : chiffres tabulaires pour les compteurs et statistiques ; pas de graisse 500 ; pas d'italique ; pas de seconde police.

**« É » en capitales** : dans tout texte affiché en capitales, « É » s'affiche « E » (« Épisodes » donne « EPISODES »).
Seul le « É » est concerné : « À », « È », « Ê », « Ç »… gardent leur accent. Hors capitales, rien ne change (« Épisodes vus »).
C'est un choix d'affichage : les textes, les données, la recherche et l'export gardent leurs accents.
Le moyen est `fonts/Manrope-E.ttf`, extrait de Manrope dont le seul caractère, « É », a le dessin du « E ».
Tout nouveau style en `text-transform: uppercase` doit donc aussi porter `font-family: var(--police-capitales)`.

---

## 5. Formes et espacements

| Élément | Valeur |
|---|---|
| Rayon des boutons, champs, pastilles, toast (`--radius`) | 2 px |
| Affiches, vignettes, cartes, blocs | angles droits (0) |
| Pilule (`--pilule`) | 46 px : **uniquement** filtres, badges, puces d'information, compteur d'acteur |
| Cercle | uniquement coches, photos de personnes, bouton de coche |
| Marge latérale d'écran | 16 px |
| Hauteur des boutons | 48 px (36 px dans les en-têtes de saison) |
| Zone tactile minimale | 44 px |
| Barre d'onglets | 64 px + zone sûre du bas |
| Filets | 1 px `--border` entre les lignes ; 1 px `--trait` pour la barre d'onglets et les saisons |

---

## 6. Profondeur

Aucune ombre portée, aucun flou décoratif. La hiérarchie vient des aplats :
fond (`--bg`) → bloc (`--surface-2`) → bandeau mis en avant (`--bande`).
Seule exception : le dégradé du bandeau de fiche vers le fond, pour lisibilité du titre sur l'image TMDB.

---

## 7. Composants

**Boutons**
- Principal : fond jaune, texte noir 700, sans bordure. Une seule action principale par écran ou par bloc.
- Secondaire : fond transparent, contour 1 px `--trait`, texte `--text`.
- Danger : contour et texte `--danger`.
- Lien : texte souligné, couleur `--accent`.

**Champs** : pas de cadre, seulement un soulignement 1 px `--trait` ; étiquette au-dessus en capitales 12 px.

**Filtres** : pilules à contour `--trait` ; filtre actif en `--inv-bg` / `--inv-txt`.

**Coche d'épisode** : cercle 48 px, contour 2 px `--accent` ; cochée = disque jaune, coche noire.
Sur un bandeau, contour et coche jaunes.

**Cases à cocher** : cases carrées natives d'Android, teintées en jaune (`accent-color`), coins légèrement arrondis par le système.
Exception admise à la coche ronde et aux angles droits : épisodes dans les saisons d'une fiche (22 px) et options de liste (20 px).
Le libellé d'une option est du texte secondaire (13,5 px, 400, `--text-2`), en minuscules, et non une étiquette de champ.

**Série mise en avant** (premier élément d'« À regarder ») : bandeau pleine largeur `--bande`, affiche 88 × 132,
titre 24 px en capitales, épisode en jaune, progression jaune.

**Lignes de liste** (à regarder, agenda, résultats, acteurs) : sans cadre, séparées par un filet `--border`.

**Affiches** : format 2/3, angles droits, liseré de 3 px en bas (2 px tout autour dans « À regarder ») à la couleur de la note.
Badge « nouveaux épisodes » jaune collé en haut à gauche.

**Blocs et indicateurs** (Profil, Statistiques, Fiche) : aplat `--surface-2`, angles droits ; indicateurs chiffrés en 26 px 800.

**Onglets de Statistiques** : trois pilules de filtre (Activité, Séries, Films) sous le titre. Heures par mois : douze colonnes `--graph-1`, valeur au-dessus,
initiale du mois en dessous, trait `--border-strong` pour un mois vide.

**Annonce du récapitulatif** (« À regarder », du 31 décembre au 31 janvier) : même bloc que le rappel d'export, avec un titre, placé au-dessus de lui.

**Rappel d'export** (« À regarder », au-dessus du titre, au-delà de 30 jours sans export) : bloc `--surface-2`, texte 13 px `--text`,
deux boutons secondaires « Exporter » et « Plus tard ». Jamais de jaune : l'action principale de l'écran reste la coche.

**Barres de progression** : 3 px (listes), 4 px (mise à jour), 6 px (fiche) ; piste `--track`, remplissage jaune
(noir en clair dans les listes) ; vert `--ok` quand la série est terminée.

**Badges** : pilule jaune, texte noir 800 en capitales.

**Badge « Film »** : même forme que les autres badges, mais en `--inv-bg` / `--inv-txt` (blanc en sombre, noir en clair), jamais en jaune :
il indique une nature, pas une nouveauté, et le jaune doit rester rare. Sur une affiche de « Ma liste », il se colle en haut à gauche,
à angles droits, comme « Nouveau » ; ailleurs (résultats, agenda, archives, acteurs), c'est une pilule après le titre.

**Films** : ils se mêlent aux séries dans « Ma liste » ; un film vu a sa barre remplie, comme une série terminée. Dans « À regarder »,
ils ont leur section et la même coche que les épisodes. La date de visionnage est un champ ordinaire (sélecteur natif d'Android).

**Genres** : étiquettes `--inv-bg` / `--inv-txt`, angles droits. **Puces d'information** (note TMDB, saisons…) : pilules à contour `--border-strong`.

**Onglets** : fond `--bg`, filet supérieur `--trait`, libellés en capitales ; onglet actif en `--text`, 800, avec trait de 3 px en haut.

**Bandeau de mise à jour** : fond jaune, texte noir, bouton « Recharger » noir à texte blanc.

**Toast** : fond `--toast`, texte `--bg`, rayon 2 px ; fond rouge `--danger` en cas d'erreur, avec le même texte `--bg`
(noir en sombre, blanc en clair).

**Icônes d'interface** (onglets, retour) : trait 2 à 2,6 px, extrémités carrées, angles vifs. Exception : la coche garde des extrémités arrondies.

---

## 8. À faire / à éviter

À faire :
- Partir des variables CSS existantes ; en ajouter une seulement si un rôle nouveau l'exige, dans les deux thèmes.
- Vérifier chaque écran dans les deux thèmes (fenêtre 390 × 844).
- Garder le jaune rare : une action principale, des badges, la progression.

À éviter :
- Coins arrondis sur les affiches, cartes ou blocs.
- Ombres, dégradés décoratifs, transparences de style « verre ».
- Texte jaune sur fond clair, texte blanc sur fond jaune.
- Nouvelle couleur d'accent, nouvelle police, police chargée depuis Internet.
- Recolorer ou déformer le logo.

---

## 9. Récapitulatif annuel « Ton année » (exception, version 5.1.0)

Écran à part, décidé avec Christian le 1er janvier 2027. Il déroge à trois règles, **ici seulement** : le jaune y est abondant,
les pages sont animées, et l'écran reste noir et jaune dans les deux thèmes. Le reste de la charte s'applique : Manrope 800 en capitales
(`--police-capitales`), angles droits, ni ombre ni dégradé, texte noir sur jaune, blanc sur noir, jamais de jaune sur blanc.

- **Principe** : une information par page, en très grand. Pages plein écran, changées par glissement vers le haut.
- **Rayon** : la lumière jaune `#F5C400` tombe de la lucarne de l'ouverture et traverse toutes les pages sans interruption : le bas du rayon
  d'une page est le haut du rayon de la suivante. Le texte est noir dans le rayon, blanc dehors, et change de couleur au bord exact.
  Le rayon se resserre sur la colonne du mois le plus chargé.
- **Fond** hors du rayon : `#0B0B0B` ; colonnes des mois `#2E2E2E`.
- **Affiches** : vraies affiches TMDB, en couleurs. Seule la page des films les laisse en gris sombre hors du rayon.
- **Calendrier** : une case par jour, une colonne par semaine (lundi en haut), trois blocs de quatre mois, sur fond noir même dans le rayon.
  Cinq teintes selon le nombre d'épisodes et de films du jour : `#242424` (0), `#5C4A06` (1), `#927506` (2), `#C59E03` (3-4), `#F5C400` (5 et plus).
- **Mouvement** : le texte monte de 36 px à la première arrivée sur la page (0,7 s), les colonnes poussent, le nombre d'heures défile.
  Aucune animation si Android demande de les réduire.
- **Fermer** : croix blanche sur carré noir de 44 px, en haut à droite ; le bouton retour d'Android ferme aussi.
- **Repères** : traits blancs à droite, le trait long indique la page en cours.
