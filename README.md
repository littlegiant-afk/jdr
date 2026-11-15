# Table de JDR

Une carte partagée pour jouer autour d'une table. Ton PC sert de serveur, et chaque joueur déplace son token depuis son téléphone.

Il y a trois écrans :

- l'écran joueurs, à afficher sur une TV ou un deuxième écran, qui montre la carte en grand (ce que voit le groupe), cadrée sur les persos, avec leurs PV et leur psy en bas ;
- les téléphones, sur lesquels chaque joueur choisit son perso et déplace son token au doigt ;
- l'écran MJ, qui permet de tout voir et tout bouger, de gérer le brouillard, les murs, les PNJ et leurs PV, les notes secrètes, les cartes, et ce qu'affiche la TV.

## Lancer

```bash
./start.sh
```

Au premier lancement, le script installe ce qu'il faut (Python 3 requis). Le terminal affiche ensuite les adresses à ouvrir :

| Écran | Adresse |
|---|---|
| Joueurs (téléphones) | l'URL affichée, du style `http://192.168.1.49:8000/`, ou le QR code |
| Écran joueurs (TV) | http://localhost:8000/table (F11 pour le plein écran) |
| Écran MJ | http://localhost:8000/mj (uniquement depuis ce PC) |

Tout le monde doit être sur le même Wi-Fi. Si les téléphones n'arrivent pas à se connecter, c'est souvent le pare-feu du PC :

```bash
sudo ufw allow 8000/tcp
```

Pour changer de port : `./start.sh --port 8080`.

## Tes images

| Dossier | Contenu |
|---|---|
| `maps/` | les cartes (`.jpg`, `.png`, `.webp`) |
| `portraits/` | les portraits des persos joueurs |
| `portraits/pnj/` | les portraits des PNJ et des monstres |
| `images/` | ce que tu veux montrer sur la TV : lettre, objet, lieu, illustration... |
| `joueurs/json/` | les fiches des persos en JSON, qui remplissent leur fiche dans l'appli (voir plus bas) |
| `joueurs/fiches/` | les fiches des persos en PDF, que chaque joueur ouvre depuis son téléphone |

Les images apparaissent dans l'écran MJ au bout de quelques secondes, sans redémarrer. Ces dossiers sont ignorés par git.

## L'écran MJ

Le panneau de gauche a trois onglets :

- **Jouer** : l'écran TV (cadrage, rideau, image affichée), l'ambiance, les messages, les persos joueurs, les PNJ et les images à montrer sur la TV ;
- **Dés** : demander un jet aux joueurs, lancer un dé toi-même (sur la TV ou en secret), autoriser ou bloquer les lancers libres, voir les derniers résultats ;
- **Préparer** : les réglages de la carte affichée (nom sur la TV, taille de case, « Voir comme »), la liste des cartes et la connexion des joueurs (QR code).

En haut de la carte, le bandeau indique quelle carte tu regardes (le menu permet d'en changer, ● marque celle des joueurs) et si les joueurs la voient. Il rappelle aussi quand le rideau est baissé ou qu'une image est affichée sur la TV, avec un bouton pour l'enlever.

À gauche de la carte, la barre d'outils :

| Outil | Raccourci | |
|---|---|---|
| Déplacer | V | sélectionner et déplacer tokens, notes et murs |
| Brouillard | B | révéler ou cacher des zones ; ses options s'ouvrent à côté |
| Murs | M | tracer murs, portes, fenêtres et seuils ; ses options s'ouvrent à côté |
| Note MJ | N | poser une note que toi seul vois |
| Ping | P (ou Alt+clic) | montrer un endroit de la carte à tout le monde |

Pour naviguer : molette pour zoomer, glisser le fond ou clic droit pour se déplacer, double-clic pour revoir toute la carte. Suppr efface la sélection et Échap la désélectionne. Survole un bouton pour avoir son explication.

## Préparer une partie

1. Au lancement, l'écran MJ affiche tes parties. Ouvre-en une, ou crée-en une nouvelle en lui donnant un nom. Tant que tu n'as rien choisi, les joueurs voient « Le MJ prépare la partie ». Le bouton « Parties », en haut du panneau, te ramène à cette liste à tout moment.
2. Choisis une carte dans le menu du bandeau (ou dans l'onglet Préparer). Les joueurs ne la voient qu'après avoir cliqué sur « Montrer aux joueurs ».
3. Dans l'onglet Préparer, vérifie la « Taille de case » : c'est la taille d'une case de ta carte, en pixels de l'image. Elle sert d'unité pour la taille des tokens, le rayon de vision des persos et le pinceau du brouillard. Tu peux aussi changer le nom de la carte affiché sur la TV.
4. Dans l'onglet Jouer, crée un perso par joueur (« + Nouveau perso »), puis utilise « Placer » ou « Placer tous les persos ».
5. Crée tes PNJ (voir plus bas) et pose-les. Avec « Poser caché aux joueurs », un token reste invisible aux joueurs jusqu'à ce que tu décoches « Caché aux joueurs » dans sa fiche.
6. Une nouvelle carte est entièrement dans le brouillard. Avec l'outil Brouillard, choisis « Révéler » ou « Cacher », puis une forme : rectangle, triangle, cercle ou pinceau. Le rectangle et le triangle se tracent d'un coin à l'autre, le cercle du centre vers le bord. Une fois tracée, la forme reste modifiable : glisse-la pour la déplacer, tourne-la avec la poignée ronde (Maj pour tourner par crans de 15°), redimensionne-la avec la poignée carrée. Entrée ou un clic ailleurs la valide, Échap l'annule. Le champ « Orientation » tourne la forme en cours, et les suivantes partent avec le même angle, pratique pour une carte penchée. Ctrl+Z annule la forme en cours, ou sinon la dernière zone validée. Les joueurs ne peuvent pas emmener leur token dans le brouillard : il s'arrête au bord (c'est son centre qui compte). Un token que tu as posé dans le noir peut en sortir, mais pas y retourner. Toi, tu déplaces tout librement, et si tu désactives le brouillard, les joueurs aussi.
7. L'outil « Note MJ » pose sur la carte une note visible seulement par toi.

### Fiche des persos : PV, psy et inventaire

Chaque perso a une barre de PV et une barre de psy. C'est toi qui fixes leur maximum : clique sur le perso dans la liste (ou sur son token), puis tape le max dans le dernier champ de chaque barre. Une barre au max 0 n'est pas affichée. Quand tu définis une barre, elle part pleine.

Sur son téléphone, le joueur voit ses barres en bas de l'écran. Il les baisse ou les remonte avec − et +, ou touche la barre pour taper une valeur précise. Elles ne descendent jamais sous 0 et ne dépassent jamais le max. Les barres apparaissent aussi en petit au-dessus des tokens, sur tous les écrans.

Le bouton « Fiche » ouvre la liste de ce que possède le perso : le joueur ajoute des objets avec une quantité, les renomme, change la quantité ou les retire. Tu vois et modifies l'inventaire de chaque perso dans sa fiche. Un joueur ne voit que son propre inventaire.

### Fiches des persos : JSON et PDF

Chaque perso peut avoir une fiche dans le dossier `joueurs/`, faite de deux fichiers qui portent le même nom :

- `joueurs/json/dugrim.json` remplit sa fiche dans l'appli : nom, PV et psy max, Physique / Social / Mental, compétences, dons, langues, histoire, et met son équipement dans son inventaire ;
- `joueurs/fiches/dugrim.pdf` est la fiche à lire, que le joueur ouvre depuis son téléphone (« Ouvrir ma fiche de perso (PDF) »).

L'un ou l'autre suffit. Pour relier une fiche, choisis-la dans « + Nouveau perso » (« Depuis une fiche... » : le nom du perso vient de la fiche), ou dans la fiche d'un perso existant (menu « Fiche », sous la vision ; « PDF » ouvre le PDF). Le perso prend alors le nom, les PV, la psy et la posture de base de sa fiche.

Quand le fichier JSON change (montée de niveau, nouveau don...), l'appli le relit toute seule en quelques secondes. Le nom et les max des barres suivent la fiche ; les PV et la psy actuels sont gardés, ramenés sous le nouveau max si besoin, et la posture n'est pas touchée. Si le fichier a une erreur, elle s'affiche en rouge dans la fiche du perso, avec la ligne fautive, et l'appli garde la dernière version valide.

**Équipement** : chaque objet de l'équipement de la fiche arrive dans l'inventaire du perso, avec une quantité de 1 et sa description en petit dessous. Le joueur (ou toi) le gère comme les autres objets : − / + pour la quantité, × pour le retirer. Quand le JSON gagne un nouvel objet, il est ajouté à l'inventaire ; un objet retiré ne revient jamais tout seul, et les quantités ne sont jamais touchées. Un objet déjà dans l'inventaire sous le même nom n'est pas ajouté une deuxième fois.

Sur son téléphone, dans « Fiche », le joueur voit tout ce que dit sa fiche. Chaque don a un bouton **Utiliser** : son coût est retiré de ses barres et la TV l'annonce (« Durgrim utilise Tête la première, −2 psy »). Il faut assez de psy ; les PV, eux, peuvent descendre jusqu'à 0. Un don au coût « X » ouvre un choix : − / + pour régler X (jusqu'à la psy disponible), et la description se met à jour (« Soigne **3** PV pour **3** psy »). Un don de soin demande en plus qui soigner, lui-même ou un autre perso : les PV sont rendus tout seuls, sans dépasser le max, et la TV l'annonce (« Durgar +3 PV »). L'appli reconnaît un don de soin à sa description (« Soigne X PV... », « soigne 2 PV ») ou au champ `"soin"`. En posture Focus, tout don qui coûte de la psy en coûte 1 de moins : 3 psy → 2, 1 psy → gratuit, X psy → X − 1 (le choix de X va donc jusqu'à sa psy + 1). La fiche affiche le coût réduit, marqué « (Focus) ». Tu peux aussi utiliser un don à la place du joueur, depuis sa fiche sur ton écran.

**Effets des dons sur la TV** : quand un don est utilisé, un effet jaillit autour du token du perso sur la TV, pendant le bandeau qui l'annonce. Pour un soin, il apparaît autour de celui qui est soigné. Si le token n'est pas sur la carte affichée, l'effet apparaît au centre de l'écran. Plus le don coûte cher (X compris), plus l'effet est grand. Le téléphone du joueur vibre (sauf sur iPhone) et s'illumine un instant de la couleur de l'effet. Dans la fiche, l'icône devant le nom d'un don montre son effet.

| Effet | | Deviné d'après les mots |
|---|---|---|
| `feu` 🔥 | flammes qui montent, braises projetées | feu, flamme, brûle, enflamme, combustion, pyro... |
| `vent` 💨 | bourrasques qui tourbillonnent | vent, zéphyr, souffle, brise, air, tempête... |
| `fumee` 🌫️ | nuages gris qui gonflent | fumée, suie, brume, brouillard, nuage, cendre |
| `terre` 🪨 | onde de choc, éclats de roche, la carte tremble | pierre, roc, terre, mur, tête, charge, renverse, frappe... |
| `soin` 💚 | croix et étincelles vertes qui montent | soigne, soin, guérit, vitalité |
| `foudre` ⚡ | éclairs qui tombent sur le token, la carte tremble | foudre, éclair, électrique, orage |
| `glace` ❄️ | éclats de glace en étoile, anneau de givre | glace, givre, gel, froid |
| `magie` ✨ | étincelles violettes et dorées en spirale | tout le reste |

L'appli prend le champ `"effet"` du don s'il y est, sinon elle devine d'après le nom et la description (dans l'ordre du tableau, en commençant par le soin et la fumée : « Suie : déflagration de fumée » donne de la fumée, pas du feu). Un joueur ne reçoit que sa propre fiche, pas celle des autres.

Le dossier `joueurs/fiches/` n'est pas protégé : un joueur qui connaît le nom d'un fichier peut ouvrir le PDF d'un autre. (L'ancien dossier `fiches/` est déplacé tout seul dans `joueurs/fiches/` au démarrage.)

**Format du JSON** (exemple : Durgrim). Tous les champs sont facultatifs ; les nombres peuvent aussi s'écrire en texte (`"75 %"`, `"+15 %"`) :

```json
{
  "nom": "Durgrim Casse-Roc",
  "race": "Nain des Profondeurs",
  "portrait": "durgrim.png",
  "niveau": 1,
  "vie": 7,
  "psy": 5,
  "physique": 75,
  "social": 55,
  "mental": 40,
  "posture": "offensive",
  "themes": "Force, Loyauté, Obstination",
  "style": "Frontal / Instinctif",
  "histoire": "Durgrim est le troisième fils d'un clan de forgerons...\nLe jour où des pillards...",
  "langues": ["Commun", "Nain des Profondeurs"],
  "competences": [
    { "nom": "Fracasse-Roc", "bonus": 15 },
    { "nom": "Encaisser les coups", "bonus": 10 }
  ],
  "dons": [
    { "nom": "Tête la première", "cout_psy": 2, "description": "Charge : +1D6 dégâts et renverse la cible" },
    { "nom": "Utilise ta tête !", "cout_psy": 2, "cout_pv": 4, "description": "..." },
    { "nom": "Injections de vitalité", "cout": "X psy", "description": "Soigne X PV pour X psy dépensés" },
    { "nom": "Feu d'enfer", "cout_psy": 3, "effet": "feu", "description": "1d8 + 3 de feu sur une zone" },
    { "nom": "Encaisser les coups", "passif": true, "description": "Réduit les dégâts subis de 1" }
  ],
  "equipement": [
    { "nom": "Hache de guerre de son frère", "description": "1D6 dégâts" }
  ]
}
```

| Champ | |
|---|---|
| `portrait` | une image du dossier `portraits/` (facultatif) |
| `vie`, `psy` | les max des barres de PV et de psy |
| `deplacement` | cases qu'il peut parcourir quand il a la main (6 si absent) |
| `physique`, `social`, `mental` | en %, de 0 à 100 : la base des jets sur une stat |
| `posture` | posture de base : `focus`, `offensive` ou `defensive` (accents et majuscules acceptés) |
| `langues` | une liste, ou un texte séparé par des virgules |
| `competences` | `nom` et `bonus` en % (ajouté au jet quand tu choisis la compétence), `description` facultative |
| `dons` | `nom`, `description`, et le coût : soit `cout` en texte comme sur la fiche (`"2 psy"`, `"X psy"`, `"2 psy / 4 pv"`, `"Passif"`), soit `cout_psy` et `cout_pv` (un nombre ou `"X"`). En plus, facultatifs : `passif: true` (pas de bouton Utiliser), `effet` (effet visuel sur la TV : `feu`, `vent`, `fumee`, `terre`, `soin`, `foudre`, `glace` ou `magie` ; deviné s'il manque), `soin` (PV rendus : un nombre ou `"X"`, si la description ne dit pas « Soigne ... PV ») |
| `equipement` | `nom` et `description` (ou juste un texte par objet) : chaque objet arrive dans l'inventaire du perso, quantité 1 |

Un joueur qui s'est trompé de perso touche son portrait ou son nom, en haut de l'écran (icône ⇄), pour revenir au choix des persos. Le bouton « Retour » le ramène à son perso actuel s'il ne veut finalement pas en changer.

Clique sur un token pour changer son nom, son portrait, sa taille (Minuscule ¼ de case, Normal ½ case, Grand 1 case, Énorme 2×2 ou Gigantesque 3×3 ; un nouveau token est Normal), le cacher, le dupliquer ou le supprimer. « Dupliquer » pose juste à côté une copie identique d'un PNJ générique ou d'un token libre : mêmes PV et psy (max et actuels), même posture, et pour un générique le numéro suivant (Gobelin 3).

### PNJ et monstres

Crée un PNJ avec « + Nouveau PNJ » : choisis son portrait (dossier `portraits/pnj/`), son nom (proposé d'après le portrait), et son type :

- **Générique** (gobelin, garde, loup...) : c'est un modèle. Chaque clic sur « Poser » ajoute un token numéroté (Gobelin 1, Gobelin 2...), qui part avec les PV et la psy max du modèle, barres pleines, puis a ses propres barres. Supprimer le modèle laisse les tokens déjà posés.
- **Unique** (Voss, la reine...) : un seul personnage, qui peut être posé une fois par carte. Ses PV, sa psy et ses notes le suivent d'une carte à l'autre. Le supprimer le retire de toutes les cartes.

Clique sur un PNJ dans la liste, ou sur son token, pour ouvrir sa fiche : barres (le dernier champ fixe le max), statistiques, notes, taille du token, « Montrer à la TV ». Les statistiques reprennent celles des fiches de perso : niveau, Physique, Social et Mental en %, et un champ libre pour les compétences, les dons et l'équipement. Pour un PNJ générique, ce sont celles du modèle : elles valent pour tous ses tokens, et tu les vois aussi en cliquant sur l'un d'eux. Les barres des PNJ apparaissent en petit au-dessus de leur token, mais uniquement sur ton écran : le serveur n'envoie jamais aux joueurs ni à la TV les PV, la psy, les statistiques ou les notes des PNJ.

### Pendant la partie : la TV et la table

La TV montre la carte des joueurs :

- **Cadrage** : « Suivre les persos » cadre le groupe et suit ses déplacements en douceur (la vue ne bouge que quand un perso approche du bord, ou quand le groupe s'est resserré). « Toute la carte » montre la carte entière.
- **Bandeau du groupe** : en bas, le portrait, les PV et la psy de chaque perso présent sur la carte.
- **Nom du lieu** : à chaque changement de carte, son nom s'affiche en grand quelques secondes (modifiable dans l'onglet Préparer).
- **Montrer une image** : clique sur une image de la section « Images pour la TV », ou sur le bouton « TV » d'un PNJ pour afficher son portrait en grand. Reclique (ou « Retirer ») pour revenir à la carte.
- **Rideau** : « Baisser le rideau » passe la TV et les téléphones au noir, avec le nom de la partie, le temps de préparer la suite. Les joueurs ne peuvent plus bouger leur token, mais gardent l'accès à leur fiche (bouton « Ma fiche »).
- **Bloquer les déplacements** : les joueurs voient toujours la carte, mais ne peuvent plus bouger leur token, même celui qui a la main (pendant une explication, par exemple). Un bandeau le leur indique sur leur téléphone. Toi, tu déplaces tout normalement. Les portes et le ping restent utilisables. Le serveur refuse le déplacement même si un joueur bidouille son navigateur.


Le rideau et le blocage sont rappelés dans le bandeau en haut de ta carte, avec un bouton pour les annuler.

### Ambiance, décors et effets

**Ambiance** (onglet Jouer, section « Ambiance ») : elle s'applique à la carte affichée sur ton écran, et chaque carte garde la sienne. Changer la carte des joueurs change donc l'ambiance toute seule.

- **Météo** : pluie, orage (avec des éclairs de temps en temps), neige, brume, vent (feuilles et bourrasques), cendres (avec des braises), lucioles. Avec trois forces : faible, moyenne, forte.
- **Lumière** : jour, crépuscule, nuit, souterrain (bords de l'écran très sombres).
- **Teinte** de toute la scène : rouge sang, vert poison, doré, bleu glacé. **Vacillante** : une lumière chaude qui tremble, comme à la lueur des torches.
- **Ambiances toutes prêtes**, d'un clic : Dégagé, Taverne, Crypte, Tempête en mer, Forêt de nuit, Volcan. « Enregistrer » garde l'ambiance de la carte sous un nom, pour la remettre ailleurs d'un clic ; × l'oublie.

La TV montre tout. Les téléphones aussi, avec bien moins de particules pour ménager les batteries. Ton écran montre la lumière atténuée, pour que tu voies toujours bien ta carte.

**Décors animés** (outil 🔥 à gauche de la carte, raccourci D) : choisis un décor et sa taille (son rayon en cases), puis clique sur la carte. Chaque clic en pose un. Au choix : feu de camp, torche, incendie (une zone de flammes), fumée, brume, portail, poison ou acide, runes, eau. Ils sont dessinés sous les tokens et sous le brouillard : les joueurs ne voient pas un décor tant que sa zone n'est pas révélée. Avec l'outil ✋, clique sur l'icône d'un décor pour le déplacer, changer son type ou sa taille, le dupliquer ou le cacher aux joueurs (« Poser caché aux joueurs » le pose directement caché : un portail qui s'ouvrira plus tard, par exemple).

**Effets sur la carte** (section « Ambiance ») : explosion, éboulement, éclair et apparition (un nuage de fumée) se déclenchent là où tu cliques sur la carte, après avoir choisi l'effet (Échap pour annuler). Flash et séisme couvrent tout l'écran, tout de suite. L'explosion, l'éboulement, l'éclair et le séisme font trembler la carte. Les joueurs ne voient pas un effet dans le brouillard. Pour une embuscade, la fiche d'un token caché a un bouton **« 💨 Révéler avec fumée »** : le monstre apparaît aux joueurs dans un « pouf » de fumée.

**Réactions automatiques** :

- un perso tombe à 0 PV : l'écran de la TV rougit un instant, et son token s'assombrit sur tous les écrans ;
- un perso (ou un PNJ, chez toi) à 25 % de ses PV ou moins : son token pulse en rouge ; sur le téléphone du joueur, les bords de l'écran pulsent en rouge tant qu'il est en danger (plus fort à 0 PV) ;
- réussite critique : une gerbe d'étincelles dorées jaillit du résultat, sur la TV et sur le téléphone ; échec critique : l'écran se fissure un instant.

### Tour de jeu : qui peut bouger

Un seul joueur bouge à la fois : celui à qui tu as donné la main. Personne d'autre ne peut déplacer son token (le serveur le refuse, même si un joueur bidouille son navigateur). Tes PNJ, tu les déplaces toujours librement.

- Dans la liste « Persos joueurs », **✋** donne la main à un perso. Il repart de sa position actuelle et peut s'en éloigner de son **déplacement** (6 cases par défaut), dans un cercle autour de ce point de départ. Il peut aller et venir dans ce cercle, mais pas en sortir. Les murs et le brouillard l'arrêtent comme d'habitude. Re-cliquer ✋ sur lui (ou « Reprendre la main ») : plus personne ne bouge.
- Le cadre au-dessus de la liste rappelle qui joue, et le champ « cases » change son rayon pour ce tour seulement (ralenti, sprint...).
- Le déplacement de chaque perso se règle dans sa fiche (« Déplacement en cases »), ou avec un champ `"deplacement"` dans son JSON.
- Le cercle s'affiche sur la carte, sur tous les écrans. La TV annonce « ✋ Au tour de Durgrim » en haut à gauche, et met sa carte en avant dans le bandeau du groupe. Le téléphone du joueur vibre et affiche « À toi de jouer ! ». Les autres voient « Au tour de Durgrim », et un message s'ils touchent leur token.
- Quand tu montres une autre carte aux joueurs, personne n'a plus la main. Si le perso qui a la main n'est pas encore sur la carte, son tour commence là où tu poses son token.

### Messages secrets

Dans l'onglet Jouer, section « Messages secrets » : choisis un perso, écris, « Envoyer » (ou Ctrl+Entrée). Seul le téléphone de ce joueur le reçoit : il vibre, et le message s'affiche par-dessus la carte. « Répondre » permet au joueur de t'écrire en secret ; sa réponse s'affiche en bas de ta carte, et un compteur ✉ apparaît sur l'onglet Jouer et sur le nom du joueur tant que tu ne l'as pas lue. Le bouton « ✉ Messages » du téléphone garde toute la conversation, avec un compteur des messages non lus. Un joueur absent au moment de l'envoi trouve le message en se connectant. Les messages sont gardés dans la sauvegarde (les 500 derniers).

### Ping

Pour montrer un endroit de la carte à tout le monde, un joueur touche « Ping » en haut de son téléphone, puis l'endroit voulu (il peut encore déplacer la vue entre les deux). Des cercles de la couleur de son perso pulsent quelques secondes à cet endroit, sur la TV, sur ton écran et sur les autres téléphones. Toi, tu pingues avec Alt+clic ou l'outil Ping (P), sur la carte des joueurs.

### Postures

Chaque perso et chaque PNJ a une posture, Focus au départ :

| Posture | Effet |
|---|---|
| 🌀 Focus | +5 % aux jets ; ses dons coûtent 1 psy de moins |
| 👊 Offensive | réussite critique de 1 à 10 au lieu de 1 à 5, sur tous ses jets ; dégâts complets sur les attaques |
| 🛡️ Défensive | peut riposter à une attaque |

L'appli applique elle-même les effets sur les dés : le +5 % du Focus et les critiques élargis de l'Offensive. Elle prend la posture au moment où les dés sont lancés. Elle retire aussi 1 psy au coût des dons utilisés en Focus depuis la fiche. Le reste (dégâts, riposte) est rappelé à l'écran, à toi de l'appliquer.

- **Persos** : le joueur choisit sa posture avec les trois boutons en bas de son téléphone, au-dessus de ses barres, ou dans sa Fiche. La carte d'un jet ne propose pas de la changer : il lance avec sa posture du moment. Toi, tu la changes dans la fiche du perso. Elle est toujours visible : sur son token (une pastille sur le côté), dans le bandeau du groupe sur la TV, et sous le résultat de ses jets.
- **PNJ** : tu choisis la posture dans la fiche d'un PNJ unique, ou dans celle de chaque token d'un PNJ générique (chaque gobelin la sienne). « Posture visible aux joueurs », cochée par défaut, affiche sa pastille sur son token pour les joueurs. Décochée, toi seul la vois, en pointillés.

### Jets de dés

Le jeu se joue au d100 : on réussit si on fait le % demandé ou moins. De 1 à 5, c'est une **réussite critique** (de 1 à 10 en posture Offensive), et de 96 à 100 un **échec critique**, quel que soit le %. En posture Focus, le % demandé gagne 5 points.

Dans l'onglet Dés :

1. Écris pour quoi est le jet (« Crocheter la serrure », facultatif), choisis le dé (« % » pour un jet de réussite, ou d4, d6, d8, d10, d12, d20 pour un simple nombre, des dégâts par exemple) et, pour un jet de %, sur quoi il porte :
   - **% fixe** : tu tapes le % de réussite ;
   - **Physique, Social ou Mental** : le % vient de la fiche JSON de chaque perso. Choisis si tu veux une compétence (son bonus s'ajoute pour les persos qui l'ont) et un malus (négatif) ou un bonus. L'aperçu montre le calcul pour chacun : « Durgrim : Physique 75 % + 15 % Fracasse-Roc − 10 % = 80 % ». Un perso sans cette stat sur sa fiche ne reçoit pas le jet. Le joueur voit le même calcul sur la carte du jet, puis la posture, l'avantage et le désavantage s'ajoutent comme d'habitude.

   Décoche « % visible » pour que ni le joueur ni la TV ne voient le % (ni son calcul) : ils ne verront que le nombre tiré et Réussite / Échec.
2. Choisis qui lance : un ou plusieurs persos (« Tout le groupe » les coche tous), puis « Demander le jet ». Chaque perso choisi reçoit son propre jet.
3. Sur son téléphone, le joueur voit le jet demandé et touche « Lancer les dés ». Deux d10 (dizaines et unités) roulent sur la TV et sur son téléphone, puis le résultat s'affiche en grand : Réussite, Échec, Réussite critique ou Échec critique. Si plusieurs joueurs lancent en même temps, la TV montre les résultats l'un après l'autre.

**Avantage et désavantage** : dans la fiche d'un perso, tu lui donnes un avantage et/ou un désavantage (au plus un de chaque). Ils sont marqués ✚ et ▬ dans ta liste, sur son téléphone, et sur son token pour tout le monde (une pastille verte en haut à gauche, rouge en bas à gauche). La pastille apparaît avec un petit rebond et éclate quand elle sert sur un jet.

- L'avantage, c'est le joueur qui choisit de l'utiliser : la carte du jet lui propose « Utiliser mon avantage (+10 %) ».
- Le désavantage, c'est toi : en demandant un jet de % à un perso qui en a un, coche « Appliquer le désavantage (−10 %) ».
- Celui qui a servi disparaît une fois les dés lancés (pas si tu annules le jet). Ils ne comptent que pour les jets de %.

Tant qu'un jet attend, la TV affiche « Lannogh doit lancer les dés » en haut de l'écran, et l'onglet Dés le liste dans « En attente » : « Lancer » le lance à la place du joueur (s'il n'a pas son téléphone), × l'annule. Le résultat de chaque jet s'affiche aussi en bas de ta carte, et dans « Derniers jets ».

**Lancer un dé toi-même** : choisis le dé, puis « Sur la TV » (tout le monde le voit rouler) ou « En secret » (ton écran seulement).

**Lancers libres** : les joueurs ont un bouton « 🎲 Dés » en bas de leur téléphone pour lancer le dé qu'ils veulent ; il roule sur la TV. Un joueur ne peut pas relancer avant 5 secondes. « Lancers libres des joueurs : Bloqués », dans l'onglet Dés, retire le bouton des téléphones (le serveur refuse aussi les lancers).

Les dés sont tirés par le serveur : personne ne peut tricher depuis son téléphone. La liste des derniers jets est gardée tant que le serveur tourne, mais pas dans la sauvegarde.

### Murs et vision des persos

Sur une carte, tu peux tracer des murs qui limitent ce que chaque joueur voit sur son téléphone.

1. Avec l'outil Murs (M), choisis ce que tu traces (Mur, Porte, Fenêtre ou Seuil) dans ses options, puis clique point par point le long des murs de ta carte. Un double-clic termine le tracé. Cliquer sur le premier point ferme la pièce et termine aussi le tracé. Une porte se trace en deux clics, d'un montant à l'autre. Échap abandonne le tracé en cours, et Ctrl+Z retire le dernier point posé (ou, s'il n'y a pas de tracé en cours, le dernier mur). Les points s'aimantent aux extrémités des murs existants, pour que les pièces soient bien fermées (Alt pour l'ignorer).
2. Coche « Actifs sur cette carte » dans les options de l'outil.
3. Chaque perso a un rayon de vision : 8 cases à sa création, à changer dans sa fiche (0 = il voit jusqu'aux murs, sans limite de distance).

Sur son téléphone, un joueur ne voit alors que ce que voit son perso : les monstres, les PNJ et aussi ses coéquipiers n'apparaissent que s'ils sont dans son champ de vision. Un coéquipier parti dans une autre pièce disparaît de son écran, et réapparaît quand il revient en vue. La TV, elle, montre toujours tout le groupe.

Il y a quatre sortes de traits :

| | Bloque la vue | Bloque les tokens | Réduit la vue au-delà |
|---|---|---|---|
| Mur | oui | oui | |
| Porte fermée | oui | oui | |
| Porte ouverte | non | non | oui |
| Fenêtre | non | oui | oui |
| Seuil | non | non | oui |

Au-delà d'une porte ouverte, d'une fenêtre ou d'un seuil, la distance de vue qui reste au perso est divisée par trois. Par exemple, un perso qui voit à 8 cases et se tient à 2 cases d'une porte ouverte voit encore 2 cases derrière elle (le tiers des 6 qui lui restaient). Chaque ouverture traversée divise à nouveau. Ça évite qu'un perso voie très loin dans la pièce voisine selon l'angle. Les persos à vision illimitée (0) ne sont pas concernés. Le seuil est un trait invisible pour les joueurs : pose-le en travers des ouvertures sans porte (arche, couloir, brèche) pour qu'elles réduisent aussi la vue.

Pour ouvrir ou fermer une porte, clique sur son icône. Sur son téléphone, un joueur voit l'icône des portes que son perso voit, et la touche pour ouvrir ou fermer la porte quand son perso est juste à côté (à une case environ). Dans la fiche d'une porte (clique sur son icône ou sur le trait), coche « Verrouillée » pour que les joueurs ne puissent plus l'ouvrir ni la fermer. Toi, tu le peux toujours.

Quand c'est actif :

- Sur son téléphone, le joueur ne voit que ce que son perso voit, c'est-à-dire ce qui est à la fois dans sa ligne de vue (tout autour de lui, jusqu'au prochain mur, dans son rayon) et révélé par ton brouillard. Le reste est noir.
- Un monstre ou un PNJ hors de sa vue n'apparaît pas sur son téléphone : le serveur ne le lui envoie même pas. Les tokens des autres persos restent toujours visibles.
- Les joueurs ne peuvent pas faire traverser un mur à leur token. Toi, tu déplaces tout librement.
- La TV montre ce que voit le groupe : tout ce qu'au moins un perso voit. Un monstre qu'aucun perso ne voit n'y apparaît pas.

Les murs sont visibles uniquement sur ton écran : les murs en orange, les portes en jaune (vert pointillé quand elles sont ouvertes, rouge quand elles sont verrouillées), les fenêtres en pointillés bleus, les seuils en pointillés violets. Tout est en pointillés atténués quand les murs ne sont pas actifs sur la carte. Avec l'outil « Déplacer », clique sur un mur pour le sélectionner, puis Suppr pour l'effacer. Le menu « Voir comme » (onglet Préparer) assombrit ta carte comme sur le téléphone d'un perso, ou comme sur la TV (« Le groupe »), pour vérifier que tes murs sont bien placés.

## Sauvegarde

Chaque partie est sauvegardée automatiquement dans son propre fichier, dans `data/saves/` (persos, PNJ, positions, brouillard, murs et notes, carte par carte). Tu peux donc mener plusieurs campagnes en parallèle et reprendre chacune là où tu l'avais laissée. Les images de `maps/`, `portraits/` et `images/` sont communes à toutes les parties.

Une partie supprimée depuis l'écran MJ n'est pas effacée : elle est déplacée dans `data/corbeille/`. Pour la récupérer, arrête le serveur et remets son fichier dans `data/saves/`. On ne peut pas supprimer la partie ouverte : ouvre d'abord une autre partie.

Pour tout effacer, arrête le serveur et supprime le dossier `data/`.

## Limites

Un joueur qui bidouille son navigateur peut télécharger l'image complète de la carte, puisque le brouillard est dessiné par-dessus. Pour la même raison, quand la vision est active, il peut aussi récupérer le tracé des murs. En revanche, les tokens cachés, les monstres et coéquipiers hors de vue de son perso, les fiches et les PV des PNJ et les notes MJ ne sont jamais envoyés aux joueurs.

Il n'y a pas de mot de passe côté joueurs : n'importe qui sur ton Wi-Fi peut choisir un perso.
