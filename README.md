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
| `fiches/` | les fiches de perso en PDF, que chaque joueur ouvre depuis son téléphone |

Les images apparaissent dans l'écran MJ au bout de quelques secondes, sans redémarrer. Ces dossiers sont ignorés par git.

## L'écran MJ

Le panneau de gauche a trois onglets :

- **Jouer** : l'écran TV (cadrage, rideau, image affichée), le chronomètre, les persos joueurs, les PNJ et les images à montrer sur la TV ;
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

Fiche PDF : dépose les fiches de perso dans le dossier `fiches/`, puis choisis la bonne dans la fiche du perso (menu « Fiche PDF », sous la vision ; « Ouvrir » te la montre). Le joueur trouve alors un bouton « Ouvrir ma fiche de perso (PDF) » en haut de sa Fiche, sur son téléphone. Le dossier n'est pas protégé : un joueur qui connaît le nom d'un fichier peut ouvrir la fiche d'un autre.

Un joueur qui s'est trompé de perso touche son portrait ou son nom, en haut de l'écran (icône ⇄), pour revenir au choix des persos. Le bouton « Retour » le ramène à son perso actuel s'il ne veut finalement pas en changer.

Clique sur un token pour changer son nom, son portrait, sa taille (Minuscule ¼ de case, Normal ½ case, Grand 1 case, Énorme 2×2 ou Gigantesque 3×3 ; un nouveau token est Normal), le cacher, le dupliquer ou le supprimer.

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
- **Bloquer les déplacements** : les joueurs voient toujours la carte, mais ne peuvent plus bouger leur token (pratique en combat, ou pendant une explication). Un bandeau le leur indique sur leur téléphone. Toi, tu déplaces tout normalement. Les portes et le ping restent utilisables. Le serveur refuse le déplacement même si un joueur bidouille son navigateur.

- **Chronomètre** (bloc « Chronomètre » de l'onglet Jouer) : un compte à rebours (tu fixes la durée) ou un chrono qui part de 0. Il s'affiche en haut à gauche de la TV, et seulement sur la TV et ton écran : les téléphones ne le reçoivent pas. Tu peux le mettre en pause, le remettre au début, ajouter ou retirer du temps à un compte à rebours, et le retirer de la TV. Dans les 10 dernières secondes, il passe en rouge et pulse ; à 0, la TV affiche « Temps écoulé ! » quelques secondes, puis le cadran reste sur 0:00 jusqu'à ce que tu le retires. Le bandeau en haut de ta carte affiche aussi le temps, avec un bouton pause, quel que soit l'onglet ouvert.

Le rideau et le blocage sont rappelés dans le bandeau en haut de ta carte, avec un bouton pour les annuler.

### Ping

Pour montrer un endroit de la carte à tout le monde, un joueur touche « Ping » en haut de son téléphone, puis l'endroit voulu (il peut encore déplacer la vue entre les deux). Des cercles de la couleur de son perso pulsent quelques secondes à cet endroit, sur la TV, sur ton écran et sur les autres téléphones. Toi, tu pingues avec Alt+clic ou l'outil Ping (P), sur la carte des joueurs.

### Postures

Chaque perso et chaque PNJ a une posture, Focus au départ :

| Posture | Effet |
|---|---|
| 🌀 Focus | +5 % aux jets ; ses sorts coûtent 1 psy de moins |
| 👊 Offensive | réussite critique de 1 à 10 au lieu de 1 à 5, sur tous ses jets ; dégâts complets sur les attaques |
| 🛡️ Défensive | peut riposter à une attaque |

L'appli applique elle-même les effets sur les dés : le +5 % du Focus et les critiques élargis de l'Offensive. Elle prend la posture au moment où les dés sont lancés. Le reste (coût des sorts, dégâts, riposte) est rappelé à l'écran, à toi de l'appliquer.

- **Persos** : le joueur choisit sa posture avec les trois boutons en bas de son téléphone, au-dessus de ses barres, ou dans sa Fiche. La carte d'un jet ne propose pas de la changer : il lance avec sa posture du moment. Toi, tu la changes dans la fiche du perso. Elle est toujours visible : sur son token (une pastille sur le côté), dans le bandeau du groupe sur la TV, et sous le résultat de ses jets.
- **PNJ** : tu choisis la posture dans la fiche d'un PNJ unique, ou dans celle de chaque token d'un PNJ générique (chaque gobelin la sienne). « Posture visible aux joueurs », cochée par défaut, affiche sa pastille sur son token pour les joueurs. Décochée, toi seul la vois, en pointillés.

### Jets de dés

Le jeu se joue au d100 : on réussit si on fait le % demandé ou moins. De 1 à 5, c'est une **réussite critique** (de 1 à 10 en posture Offensive), et de 96 à 100 un **échec critique**, quel que soit le %. En posture Focus, le % demandé gagne 5 points.

Dans l'onglet Dés :

1. Écris pour quoi est le jet (« Crocheter la serrure », facultatif), choisis le dé (« % » pour un jet de réussite, ou d4, d6, d8, d10, d12, d20 pour un simple nombre, des dégâts par exemple) et, pour un jet de %, le % de réussite. Décoche « % visible » pour que ni le joueur ni la TV ne le voient : ils ne verront que le nombre tiré et Réussite / Échec.
2. Choisis qui lance : un ou plusieurs persos (« Tout le groupe » les coche tous), puis « Demander le jet ». Chaque perso choisi reçoit son propre jet.
3. Sur son téléphone, le joueur voit le jet demandé et touche « Lancer les dés ». Deux d10 (dizaines et unités) roulent sur la TV et sur son téléphone, puis le résultat s'affiche en grand : Réussite, Échec, Réussite critique ou Échec critique. Si plusieurs joueurs lancent en même temps, la TV montre les résultats l'un après l'autre.

**Avantage et désavantage** : dans la fiche d'un perso, tu lui donnes un avantage et/ou un désavantage (au plus un de chaque). Ils sont marqués ✚ et ▬ dans ta liste et sur son téléphone.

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
