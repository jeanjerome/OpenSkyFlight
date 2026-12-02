# Montage du film 2.1

Document de travail pour le prochain montage du film de démonstration. Chaque
plan a son identifiant (celui de `shots.js`), sa place actuelle dans le film,
ce qu'il montre, ses défauts et une proposition. La ligne **Cible** est la
décision retenue : c'est elle qui sert à réécrire `shots.js`. Une ligne Cible
laissée vide vaut accord avec la proposition.

Repères : la musique est à 131 BPM, une mesure dure 1,83 s, la mesure 0 est le
premier drop (0:14). « mes. » = mesures.

Propositions possibles : garder, allonger, raccourcir, corriger (garder une
fois le défaut corrigé), déplacer, supprimer, ajouter.

## Corrections transverses

Elles touchent plusieurs plans et passent avant tout nouvel enregistrement. La
correction de la neige verte est un préalable à toute nouvelle génération de
vidéo, quel que soit le plan.

### Neige verte

- **Constat :** la neige de l'imagerie Esri a moins de bleu que de vert (202/211/196 sur le glacier du Géant) et une partie de la mosaïque du massif vient d'une prise de vue aux ombres noires et à la neige vert pâle. Le soleil, légèrement chaud, et la saturation +8 % de l'étalonnage accentuent la dominante (163/173/153 à l'image dans f7).
- **Proposition :** neutraliser la couleur des texels clairs et peu saturés dans le shader du terrain, avant l'éclairage, et juger sur des images avant/après : les pires cas (a6, f7, a8, supprimés du montage mais utiles pour juger) et les plans gardés où la neige se voit (i2, f3, f12, g1), en surveillant les prairies claires et les villes. Ramener la saturation de l'étalonnage à 1,0.
- **Réalisé (à valider) :**
  - Correction dans `js/terrain/SnowColour.js`, réglée par `SNOW_COLOUR` dans `js/constants/terrain.js` et appliquée à l'imagerie satellite de toutes les tuiles avant l'éclairage. Elle se coupe avec `snowColour=false` dans l'URL, pour comparer.
  - La couleur seule ne suffit pas : la neige verte à l'ombre (46/67/56) a la couleur d'une forêt (42/65/43). La correction prend donc l'altitude en compte. Au-dessus de la limite des arbres (calculée selon la latitude : 2 100 m dans les Alpes, 3 000 m à Yosemite, 4 000 m dans l'Himalaya), toute dominante verte ou cyan est retirée. En dessous, seulement sur les surfaces claires et presque grises, comme les langues glaciaires.
  - Seuls le vert en excès et le cyan sont touchés, et le bleu remonte seulement sur ces surfaces-là : prairies, forêts, villes, sable et calcaire chauds gardent leur couleur.
  - Saturation de l'étalonnage du montage ramenée à 1,0 (`edit.js`).
  - Avant / après, à gauche sans correction, à droite avec : a6, f7 (deux images), a8, i2, g1, puis deux contrôles qui ne doivent pas changer, a2 (prairies et forêts) et c10 (Grand Canyon). Planche : [snow-before-after.jpg](../../demo/montage/snow-before-after.jpg). Mesures : le glacier de a6 passe de 136/148/141 à 145/146/146 ; a2 et c10 ne changent pas à 0,5 niveau près.
  - Les prairies d'altitude de Bérard gardent leur vert, à peine adouci sur les pentes les plus hautes.
- **Cible :**

### Avion sur la tranche

- **Constat :** sur un passage de crête, la portance verticale est bridée à 0,3 g et le moindre virage fait basculer l'avion vers 70° ; dans le canyon et à Yosemite, les tracés en zigzag à 240 m/s demandent de vrais virages à 2 g que la caméra ne montre pas. Mesure sur a2 : le virage ne demande que 0,3 g latéral (17°), mais quand la trajectoire plonge vers le sol en fin de plan (jusqu'à −2,5 g, à 20 m du sol), l'inclinaison saute de 10° à 50° avec des pointes de roulis à 424°/s. C'est la saccade visible à l'image.
- **Proposition :** inclinaison d'un virage en palier (tan φ = a latérale / max(g + a verticale, g)), plafond par défaut de 35 à 45° réglable par plan, vitesse de roulis limitée à ~90°/s ; lisser davantage les tracés du canyon. Les tonneaux voulus (`aircraft.roll`) ne changent pas. Sur le même tracé de a2, cette formule donne 3 à 20° et 16°/s de roulis au plus. Elle ne suffit pas quand le tracé lui-même tourne trop court : `FlightPath` doit aussi limiter la courbure du tracé (virages à ~2 g au plus, profil vertical entre −1 g et +5 g), voir la note sous a5.
- **Réalisé (à valider) :**
  - Tracés (`FlightPath`) : les virages sont lissés jusqu'à ne pas demander plus de 2 g latéraux (`turnLimit`). Le profil vertical garde un facteur de charge entre −1,5 et +6 (`minLoad`, `maxLoad`) : relevé au-dessus des crêtes, arrondi au fond des ressources. Il ne bouge pas là où il était déjà doux. Le tracé donne ses charges dans le journal d'enregistrement.
  - Inclinaison (`js/cinematic/BankProfile.js`) : calculée une fois par plan sur tout le tracé. Formule du virage en palier, plafond `maxBank` (65° par défaut, juste au-dessus des 63° d'un virage à 2 g), roulis limité par `rollRate` (90°/s par défaut) et amorcé avant les virages, lissage final. Avec `invert`, renversement quand la plongée demande moins de −0,5 g, roulis aller et retour dans le même sens.
  - Mesures sur les tracés du film : a2 passe de −50°/424°/s à −15°/37°/s au plus, c5 de ~70° à 24°. Le tracé d'essai de Bérard (sans renversement) passe de ±87°/577°/s à −54°…12°/68°/s.
  - Ancien / nouveau côte à côte (1080p) : [a2](../../demo/montage/bank-a2-valley-chase.mp4), [c5](../../demo/montage/bank-c5-yosemite-chase.mp4), [a4](../../demo/montage/bank-a4-brevent-dive.mp4).
  - Conséquence : un plan qui plonge franchement derrière une crête doit le déclarer, avec `minLoad` plus bas ou le renversement (`invert`). Sinon, l'avion passe au-dessus. C'est ce qui arrive à a4, qui ne plonge plus vers Chamonix : il sera remplacé par la séquence de Bérard, avec renversement.
- **Cible :**

### Éclairage aligné sur le soleil des photos

- **Constat :** l'imagerie de la vallée de Chamonix a été prise en automne avec le soleil au sud-sud-est (azimut ~155°, ombres portées vers le nord-ouest), assez bas. Les plans de la vallée sont éclairés depuis 248° (`DAY_LOW`, 14 h 48) : nos versants éclairés sont ceux que la photo montre à l'ombre, d'où les blocs noirs.
- **Proposition :** éclairer les plans de la vallée avec le soleil des photos (jour 260, 10 h 48 : azimut 155°, hauteur 44°). Les ombres du relief tombent alors là où la photo a les siennes. Prévisualisation faite sur a1 et a3 : le versant sombre de a1 se lit comme un versant à l'ombre au lieu d'un bloc noir. Mesurer de la même façon le soleil des photos des autres régions avant de fixer leurs heures. La mesure se fait en cherchant la direction de soleil dont l'ombrage du relief ressemble le plus à la luminosité de l'imagerie : Chamonix donne 130–155°, Yosemite 145–170° (jour 300, 10 h 48, voir c6), Grand Canyon 160–170° (jour 320, 11 h 24, voir c10), Everest 130–160° à environ 30° de hauteur (jour 320, 9 h 42 : azimut 140°, hauteur 33°).
- **Cible :**

### Ordre des travaux

1. Neige verte, jugée sur des images avant/après.
2. Inclinaison de l'avion.
3. Éclairage des régions sur le soleil des photos.
4. Seulement ensuite, réécriture de `shots.js` et nouveaux enregistrements.

## Plans actuels

### Intro — mesures −8 à 0 (0:00)

#### i0-orbit-view

- **Place :** mesure −8, 3 mes. (5,5 s), 0:00
- **Vidéo :** [plan enregistré](../../demo/clips/i0-orbit-view.mp4) · [dans le film, 0:00](https://youtu.be/VKYvO-whgE0?t=0)
- **Description :** depuis l'orbite (38 000 m), descente lente vers les Alpes sous une couverture de petits cumulus, courbure de la Terre et bleu de l'espace en haut de l'image.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :**

#### i1-sunrise-pan

- **Place :** mesure −5, 2 mes. (3,7 s), 0:05
- **Vidéo :** [plan enregistré](../../demo/clips/i1-sunrise-pan.mp4) · [dans le film, 0:05](https://youtu.be/VKYvO-whgE0?t=5)
- **Description :** panoramique lent à 4 300 m face au soleil levant, le Mont Blanc au centre, mer de nuages et cirrus, sans avion.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :**

#### i2-sunrise-approach

- **Place :** mesure −3, 3 mes. (5,5 s), 0:09
- **Vidéo :** [plan enregistré](../../demo/clips/i2-sunrise-approach.mp4) · [dans le film, 0:09](https://youtu.be/VKYvO-whgE0?t=9)
- **Description :** caméra fixe au-dessus des nuages dans la lumière rasante du matin ; le Rafale arrive de loin entre les crêtes, la caméra le suit au zoom jusqu'à son passage.
- **Défauts :** neige verte sur le plateau en fin de plan.
- **Proposition :** corriger (neige verte + aberration dans le relief sur les dernières images), garder.
- **Cible :**

### Drop A — mesures 0 à 16 (0:14), vallée de Chamonix

#### a1-valley-flyby

- **Place :** mesure 0, 2 mes. (3,7 s), 0:14
- **Vidéo :** [plan enregistré](../../demo/clips/a1-valley-flyby.mp4) · [dans le film, 0:14](https://youtu.be/VKYvO-whgE0?t=14)
- **Description :** caméra fixe sur le versant de la vallée de Chamonix, juste au-dessus du sol ; le Rafale passe très bas avec la postcombustion, la caméra le suit au zoom, glaciers du massif en fond.
- **Défauts :** aucun.
- **Proposition :** allonger à 3 mes.
- **Cible :**

#### a2-valley-chase

- **Place :** mesure 2, 2 mes. (3,7 s), 0:18
- **Vidéo :** [plan enregistré](../../demo/clips/a2-valley-chase.mp4) · [dans le film, 0:18](https://youtu.be/VKYvO-whgE0?t=18)
- **Description :** poursuite arrière dans la vallée à 60 m du sol, rivière et villages dessous, Aiguilles de Chamonix en fond.
- **Défauts :** l'avion bascule vers 80° en fin de plan sans virage visible.
- **Proposition :** corriger (inclinaison), garder.
- **Cible :**

#### a3-valley-front

- **Place :** mesure 4, 2 mes. (3,7 s), 0:22
- **Vidéo :** [plan enregistré](../../demo/clips/a3-valley-front.mp4) · [dans le film, 0:22](https://youtu.be/VKYvO-whgE0?t=22)
- **Description :** caméra devant l'avion qui vole vers elle au-dessus de Chamonix, la ville et le versant du Brévent derrière.
- **Défauts :** doublon des vues de face c9 et f9, même vallée que a2.
- **Proposition :** garder, avec a1 et a2 (voir la note ci-dessous).
- **Cible :**

=> Ces 3 séquences a1-valley-flyby, a2-valley-chase, a3-valley-front sont intéressantes et elles se répondent bien. Ce qui ne va pas est la vallée de Chamonix qui contient des tiles bien visibles de blocs de montagnes cuites à l'ombre et ils ressortent noirs. De plus, on se rapporche de paroies ou du sol dont les tiles ne sont pas assez détaillées. Le mouvement de l'avion qui effectue une courbe est saccadé à moment. ON devrait voir une belle courbe, homogène pour accentuer l'impression de puissance de l'avion. Il faut peut-être déterminer un autre endroit pour effectuer cette capture (sans les artéfacts des tiles) ou bien changer l'eclairage des tiles noires pour qu'elles sont placées dans l'ombre (comme lors de leur prise de vue).

**Analyse et proposition pour le trio a1, a2, a3**

- **Blocs noirs :** ta seconde piste est la bonne. Les photos de la vallée ont été prises soleil au sud-sud-est (~155°) et nous éclairons depuis 248°. Proposition : le soleil des photos (voir « Éclairage aligné sur le soleil des photos »), en gardant Chamonix. Les trois plans se répondent et la vallée a l'imagerie la plus fine (z18 en cache). On ne cherche un autre lieu que si les prévisualisations restent mauvaises après les corrections. Comparaisons (à gauche l'éclairage actuel, à droite le soleil des photos) : [a1-photo-sun.jpg](../../demo/montage/a1-photo-sun.jpg), [a3-photo-sun.jpg](../../demo/montage/a3-photo-sun.jpg).
- **Parois et sol pas assez détaillés :** ce n'est ni un défaut de chargement ni l'anti-crénelage temporel (rendre chaque image six fois ne change rien). C'est la limite des données : une photo à 0,4 m par pixel posée sur un relief à 30 m, sans arbres en volume, ne tient pas à quelques dizaines de mètres. Proposition : éloigner l'avion et la caméra du terrain. Voler à 120–150 m au-dessus du fond de vallée au lieu de 60 m. Garder la caméra à plus de 300 m des versants et du sol. Rester dans l'axe de la vallée plutôt que le long d'un versant. Allonger un peu les focales.
- **Courbe saccadée :** même cause que l'avion sur la tranche. Le tracé `VALLEY` suit le relief à 60 m, plonge en fin de plan, et l'inclinaison s'emballe (de 10 à 50°, roulis jusqu'à 424°/s). Proposition : la correction de l'inclinaison, plus un tracé dessiné pour la courbe. Un seul grand virage régulier dans le coude de la vallée (Les Praz – Argentière), de rayon constant, avec une entrée et une sortie en roulis progressives. Le profil vertical serait lissé sur 800 m pour ne plus plonger. À 240 m/s, un rayon de 3 km donne 2 g et environ 63° d'inclinaison tenus pendant tout le virage : une inclinaison forte, mais justifiée par la courbe qu'on voit, ce qui donne l'impression de puissance.
- **Lumière du matin :** le soleil passe du sud-ouest au sud-sud-est, donc les côtés éclairés de l'avion et des versants changent dans les trois plans. Les cadrages seront à revoir en prévisualisation une fois les tracés refaits.

**Remplacement par le glacier d'Aletsch (1er décembre, à valider)**

- **Pourquoi :** même corrigés, a1–a3 montrent trop les limites des tuiles (forêt étirée sur les pentes, ville plate, versant du Brévent sans détail). Les premiers plans doivent être irréprochables. Règle : neige, glace ou roche nue ; terrain à plus de 400 m de la caméra ; avion grand dans l'image.
- **Lieu :** Konkordiaplatz (46,50 N, 8,03 E, glace à 2 750 m), sous la Jungfrau. Imagerie nette, sans nuages ni neige verte ; crevasses et moraines tiennent en 4K (texels ~0,9 px).
- **Lumière :** soleil des photos mesuré à 130–145° et 30–40° de hauteur. Retenu : jour 260 à 8 h 15 (azimut ~113°, 24°), plus rasant que 9 h 45, qui écrasait tout en blanc.
- **À éviter :** la ligne de crête Jungfrau–Mönch–Eiger vue du sud. Le relief arrondit les sommets, et l'imagerie des faces nord (parois de 1 000 m en longues traînées grises) s'y plaque en « mur rayé ».
- **Vol :** arrivée par l'Aletschfirn à ~450 m au-dessus de la glace, 230 m/s. Virage à droite de 60° à rayon constant (1 450 m, ~3,9 g, 75° d'inclinaison) au Konkordiaplatz, puis descente du grand glacier en post-combustion.
- **a1 :** tour rapide autour de l'avion, de face vers son flanc gauche puis l'arrière (−175° → −50°) ; le glacier et la face ombrée de l'Aletschhorn défilent derrière.
- **a2 :** caméra au-dessus, à l'intérieur du virage : le dos de l'avion incliné à 75° sur la glace crevassée, sans horizon.
- **a3 :** poursuite haute pendant la sortie du virage, dans l'axe du glacier, les Alpes valaisannes au loin.
- **Essai sur la musique (1080p) :** [dropA-aletsch-a1-a3.mp4](../../demo/montage/aletsch/dropA-aletsch-a1-a3.mp4), de la fin de i2 au début de a4. Plans d'essai : `demo/tools/aletsch-shots.js`.
- **Titre proposé :** « ALETSCH GLACIER », Switzerland, à la place de « MONT BLANC MASSIF ».
- **Variante avec piqué (demande de l'utilisateur, à valider) :** a1 devient un piqué à 82° depuis ~4 000 m vers l'Aletschfirn, puis une ressource sur 674 m de rayon (~9 g) jusqu'au palier, à ~380 m au-dessus de la glace, post-combustion allumée pendant la ressource, et mise en virage en fin de plan. Caméra du jeu (nouveau type `game` du directeur : `ChaseCameraController.updateAttached`, perche 30 m derrière et 8 m au-dessus, suivi amorti sur les trois axes, champ de 70°) : elle pique avec l'avion, l'horizon arrive pendant la ressource, puis elle roule avec lui dans le virage, soleil dans le champ. a1 dure 4 mesures (piqué et ressource : ~5 s). Drop A : a1 (4, 0), a2 (2, 4), a3 (2, 6), Bérard (8, 8) ; f10 (vallée verte) est retiré, et la montée verticale de a7 enchaîne sur b1. Essai : [dropA-aletsch-dive.mp4](../../demo/montage/aletsch/dropA-aletsch-dive.mp4).
- **Bascule soudaine (2 décembre, à valider) :** court palier (~0,6 s) à 4 070 m, 200 m/s, puis demi-tonneau (250°/s, `invert`), ressource sur le dos sur 450 m de rayon jusqu'à 82° de piqué, retour à l'endroit dans le piqué, ressource sur 450 m jusqu'au palier à 3 150 m, et virage à droite (rayon 1 000 m, ~4,2 g, 76°) dès la sortie de ressource. a1 coupe pendant la fin de la ressource, que a2 reprend (caméra montée à 48° au début pour cacher l'horizon nord) ; a3 finit sur la sortie de virage.
- **Virage plus dynamique (2 décembre, à valider) :** piqué sans demi-tonneau, avion à l'endroit ([version poussée](../../demo/montage/aletsch/dropA-aletsch-dive-push.mp4), [version sur le dos](../../demo/montage/aletsch/dropA-aletsch-dive-inverted.mp4)). Le virage mou (1 000 m, 11°/s) devient un virage serré : 456 m de rayon, ~9 g, 84° d'inclinaison, ~25°/s, palier abaissé à ~250 m de la glace (3 000 m), virage presque dès la sortie de ressource. a2 saute les 0,6 dernières secondes de la ressource et s'ouvre sur la mise en virage, post-combustion. Deux caméras pour a2 : poursuite qui roule avec l'avion ([essai](../../demo/montage/aletsch/dropA-aletsch-chase.mp4)) ou caméra qui tourne autour de l'avion, de l'intérieur vers l'arrière ([essai](../../demo/montage/aletsch/dropA-aletsch-orbit.mp4)).

#### a4-brevent-dive

- **Place :** mesure 6, 2 mes. (3,7 s), 0:25
- **Vidéo :** [plan enregistré](../../demo/clips/a4-brevent-dive.mp4) · [dans le film, 0:25](https://youtu.be/VKYvO-whgE0?t=25)
- **Description :** poursuite qui passe la crête du Brévent et plonge vers Chamonix, la vallée et le glacier des Bossons en face.
- **Défauts :** l'avion se met sur la tranche au passage de la crête.
- **Proposition :** fusionner avec a5 en une seule séquence (voir la note sous a5).
- **Cible :** séquence unique avec a5 au vallon de Bérard, crête passée en renversement (B).

#### a5-bossons-climb

- **Place :** mesure 8, 2 mes. (3,7 s), 0:29
- **Vidéo :** [plan enregistré](../../demo/clips/a5-bossons-climb.mp4) · [dans le film, 0:29](https://youtu.be/VKYvO-whgE0?t=29)
- **Description :** poursuite qui remonte le glacier des Bossons avec la postcombustion.
- **Défauts :** relief en basse résolution, neige vert d'eau, avion à la verticale sur le flanc.
- **Proposition :** fusionner avec a4 en une seule séquence (voir la note ci-dessous).
- **Cible :** séquence unique avec a4 au vallon de Bérard, crête passée en renversement (B).

=> Ces deux séquences a4-brevent-dive et a5-bossons-climb ont un certain effet que je voulais. On passe un col et on plonge dans une vallée, puis on remonte la vallée d'en face. Ce peut être une seule et même séquence. Là encore, l'avion ne doit pas osciller dans son inclinaison, il doit garder une trajectoire homogène et puissante. On pourra allumer la post-combustion pour la pousser de la remontée. La caméra de suivi devrait donner de belles angles de vues. Attention à l'orientation du soleil pour ne pas avoir de  blocs noirs dans le relief. Il y a des vallées un peu après Chamonix qui contiennet des tranchées creusées par des torrents ou l'érosion. On pourrait s'en servir pour remonter dans l'une dans elle.

**Analyse et proposition pour la séquence a4 + a5**

- **Lieu : le vallon de Bérard, au-dessus de Vallorcine** (10 km après Chamonix). C'est la tranchée de torrent que tu décris. Tracé plein ouest :
  - passage de la crête à l'est de Vallorcine (2 100 m) ;
  - plongée de 750 m sur 1,3 km jusqu'au Buet (le hameau, 1 340 m) ;
  - remontée du vallon de Bérard, dont le fond monte de 1 340 à 2 000 m sur 5 km (1,1 à 1,7 km de large à 300 m au-dessus du fond) ;
  - ressource à la verticale devant le Mont Buet (3 096 m), postcombustion allumée.
- **Prévisualisation faite** avec un tracé d'essai et le soleil des photos (jour 260, 10 h 48). Images fixes, une toutes les 4,75 s sur 38 s de vol :
  - poursuite : [berard-chase.jpg](../../demo/montage/berard-chase.jpg) ;
  - caméra haute : [berard-high.jpg](../../demo/montage/berard-high.jpg).

  Pas de blocs noirs, pas de glacier (donc pas de neige verte), les Aiguilles Rouges et le massif du Mont-Blanc en fond au passage de la crête, la tranchée bien lisible dans la remontée. Le flou de la forêt reste dès que l'avion descend sous 120 m.
- **Trajectoire : la correction de la formule ne suffira pas.** Sur le tracé d'essai, les virages demandent jusqu'à 10 g latéraux, et le passage de la crête −4,7 g verticaux. L'inclinaison va de −87° à 84°, avec un roulis jusqu'à 577°/s. Avec la formule corrigée, on reste à ±82° et 213°/s : ce sont les points du tracé qui zigzaguent, à 230 m/s. Proposition : limiter la courbure du tracé lui-même. `FlightPath` lisserait le tracé horizontal jusqu'à ce que les virages ne demandent pas plus de ~2 g (63° d'inclinaison au plus), en restant dans le couloir de la tranchée. Le profil vertical serait limité entre −1 g et +5 g. La vitesse serait réduite à la crête (~200 m/s) puis remontée avec la postcombustion (~260 m/s) : moins de vitesse au passage de la crête, c'est moins de g pour plonger.
- **Le passage de la crête, deux façons de faire :**
  - A, poussée douce : on aborde la crête en biais pour allonger la plongée, et l'avion reste à plat.
  - B, renversement : l'avion passe la crête sur le dos, tire vers le fond de la vallée puis se remet à plat. C'est la façon dont les pilotes franchissent une crête sans passer en g négatifs, et le seul cas où il roule franchement, mais pour une raison qu'on voit.
  - **Retenu : B.** Mise en œuvre : la portance suit l'accélération du tracé sans plancher. Quand la plongée demande plus de −1 g, la portance pointe vers le bas et l'avion se retrouve sur le dos en tirant (g positifs pour le pilote). Le plancher actuel à 0,3 g, qui fait basculer l'avion sur la tranche, disparaît. Le roulis vers le dos puis le retour à plat sont limités en vitesse (~150°/s), toujours dans le même sens, et commencent avant la crête pour que l'avion soit déjà sur le dos en la passant. Le renversement est une option du plan (`invert`) : sans elle, la mise en palier reste au-dessus de 0 g et l'avion reste à plat (voir la traversée des nuages).
- **Découpage** : le vol complet dure ~40 s ; pour le faire tenir en 8 mesures (14,7 s), quatre plans de 2 mesures sur le même vol continu, avec des angles différents :
  1. caméra haute qui suit l'avion au passage de la crête, le massif du Mont-Blanc derrière ;
  2. caméra de côté ou de face pendant la plongée sur Vallorcine ;
  3. poursuite basse dans la tranchée, postcombustion allumée ;
  4. caméra sous l'avion pendant la ressource à la verticale devant le Mont Buet.

  La séquence remplace a4 et a5. Le drop A se remplit (a1, a2, a3, puis ces 8 mesures) : la place de a9, a10, f9 et f10 sera à revoir dans l'ordre général.

#### a6-bossons-orbit

- **Place :** mesure 10, 2 mes. (3,7 s), 0:33
- **Vidéo :** [plan enregistré](../../demo/clips/a6-bossons-orbit.mp4) · [dans le film, 0:33](https://youtu.be/VKYvO-whgE0?t=33)
- **Description :** orbite de la caméra autour de l'avion qui remonte le glacier des Bossons vers le Mont Blanc.
- **Défauts :** glacier entièrement vert d'eau ; une des 8 orbites du film.
- **Proposition :** supprimer.
- **Cible :**

#### a7-midi-orbit

- **Place :** mesure 12, 2 mes. (3,7 s), 0:36
- **Vidéo :** [plan enregistré](../../demo/clips/a7-midi-orbit.mp4) · [dans le film, 0:36](https://youtu.be/VKYvO-whgE0?t=36)
- **Description :** orbite autour de l'avion en virage au-dessus de la Vallée Blanche, à 4 500 m, Alpes à l'horizon.
- **Défauts :** neige verte sur les pentes à l'ombre ; orbite de plus.
- **Proposition :** supprimer.
- **Cible :** supprimer.

#### a8-mer-de-glace-dive

- **Place :** mesure 14, 2 mes. (3,7 s), 0:40
- **Vidéo :** [plan enregistré](../../demo/clips/a8-mer-de-glace-dive.mp4) · [dans le film, 0:40](https://youtu.be/VKYvO-whgE0?t=40)
- **Description :** caméra haute derrière l'avion qui descend la Mer de Glace, vue presque verticale sur le glacier.
- **Défauts :** plaques vertes et ombres noires écrasées de l'imagerie ; vu du dessus, le glacier paraît plat.
- **Proposition :** supprimer.
- **Cible :** supprimer.

### Break A — mesures 16 à 24 (0:44)

#### b1-stratosphere

- **Place :** mesure 16, 4 mes. (7,3 s), 0:44
- **Vidéo :** [plan enregistré](../../demo/clips/b1-stratosphere.mp4) · [dans le film, 0:44](https://youtu.be/VKYvO-whgE0?t=44)
- **Description :** le Rafale en croisière à 17 000 m, vu de profil par une orbite lente, ciel bleu nuit et Alpes très loin dessous.
- **Défauts :** aucun.
- **Proposition :** garder, raccourcir à 3 mes. pour faire place à la traversée des nuages.
- **Cible :** garder, 3 mesures (16 à 19).

#### b2-tunnel-view

- **Place :** mesure 20, 4 mes. (7,3 s), 0:51
- **Vidéo :** [plan enregistré](../../demo/clips/b2-tunnel-view.mp4) · [dans le film, 0:51](https://youtu.be/VKYvO-whgE0?t=51)
- **Description :** poursuite lente dans la vallée de Yosemite depuis l'ouest, El Capitan et Half Dome en fond, lumière de fin d'après-midi.
- **Défauts :** falaises étirées en stries verticales, versant flou au premier plan.
- **Proposition :** supprimer (remplacé par le début de la traversée des nuages).
- **Cible :** supprimer.

### Drop B — mesures 24 à 48 (0:58), nuages, Yosemite, Grand Canyon

#### c1-cloud-punch

- **Place :** mesure 24, 2 mes. (3,7 s), 0:58
- **Vidéo :** [plan enregistré](../../demo/clips/c1-cloud-punch.mp4) · [dans le film, 0:58](https://youtu.be/VKYvO-whgE0?t=58)
- **Description :** poursuite qui monte à 35° à travers une couche de nuages fermée et en sort dans le ciel bleu, soleil au-dessus.
- **Défauts :** traversée trop courte pour être lue.
- **Proposition :** supprimer, remplacé par la séquence b3, b4, c13.
- **Cible :** supprimer (remplacé par b3, b4, c13).

#### c2-clouds-into-sun

- **Place :** mesure 26, 2 mes. (3,7 s), 1:02
- **Vidéo :** [plan enregistré](../../demo/clips/c2-clouds-into-sun.mp4) · [dans le film, 1:02](https://youtu.be/VKYvO-whgE0?t=62)
- **Description :** poursuite au-dessus de la mer de nuages, plein ouest face au soleil, le Mont Blanc devant.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :**

#### c3-aileron-roll

- **Place :** mesure 28, 2 mes. (3,7 s), 1:05
- **Vidéo :** [plan enregistré](../../demo/clips/c3-aileron-roll.mp4) · [dans le film, 1:05](https://youtu.be/VKYvO-whgE0?t=65)
- **Description :** le Rafale de profil, au-dessus des nuages et des sommets, fait un tonneau complet.
- **Défauts :** aucun (tonneau voulu ; c'est l'image de la vignette actuelle).
- **Proposition :** garder.
- **Cible :**

=> Le roll est pas mal mais il ne fait pas du tout naturel : il devrait être plus lent, on doit bien voir les ailerons et canards qui bougent et on peut ajouter une phase de stabilisation à la fin du tonneau.

**Analyse et proposition pour c3**

- **Constat :**
  - Le tonneau fait 360° en 1,6 s, soit 225°/s en moyenne et plus de 330°/s au milieu, l'interpolation accélérant puis freinant.
  - La commande de roulis des gouvernes est proportionnelle à la vitesse de roulis et sature dès 164°/s : les élevons restent braqués à fond pendant tout le tonneau, sans mouvement visible.
  - Les canards ne suivent que le tangage, et l'avion vole en palier : ils ne bougent pas.
  - La caméra, de profil à hauteur d'aile, voit les bords de fuite par la tranche.
- **Tonneau plus lent, sur 3 mesures (5,5 s) au lieu de 2 :**
  1. 0 à 0,8 s : légère ressource avant le tonneau, le nez monte de ~5°, comme le fait un pilote pour ne pas perdre d'altitude.
  2. 0,8 à 3,6 s : le tonneau, 360° en 2,8 s (130°/s en moyenne, ~190°/s au plus).
  3. 3,6 à 4,4 s : stabilisation, l'avion dépasse de ~6°, revient, puis tient les ailes à plat avec une petite correction de tangage.
- **Gouvernes qui bougent de façon naturelle :**
  - La commande de roulis anticipe la vitesse de roulis (δ ∝ p + τ·dp/dt, τ ≈ 0,25 s) : les élevons braquent avant que l'avion commence à tourner, reviennent au neutre puis contrent légèrement avant qu'il s'arrête. Ils bougent ainsi au début, à la fin et pendant la stabilisation, au lieu de rester saturés.
  - Pour les canards, je ne suis pas sûr que ceux du Rafale braquent en différentiel au roulis ; je ne l'invente pas. On les voit bouger avec la ressource d'entrée et les corrections de tangage de la stabilisation, élevons et canards ensemble. Aujourd'hui, la commande de tangage donne moins de 1° de braquage pour 1,3 g, ce qui est invisible. Proposition : une commande de tangage plus réaliste, de quelques degrés pour ces manœuvres, et, si besoin, des braquages imposés par le plan (`aircraft.surfaces`, valeurs clés dans le temps).
- **Caméra :** trois quarts arrière, un peu au-dessus de l'avion (environ [−10, 4, 16]), objectif 40–45°, sans suivre l'inclinaison. Les bords de fuite des élevons et les canards sont alors visibles, et l'extrados apparaît pendant le tonneau.
- **Place :** une mesure de plus dans le drop B, à prendre dans l'ordre général.

#### c4-cloud-dive

- **Place :** mesure 30, 2 mes. (3,7 s), 1:09
- **Vidéo :** [plan enregistré](../../demo/clips/c4-cloud-dive.mp4) · [dans le film, 1:09](https://youtu.be/VKYvO-whgE0?t=69)
- **Description :** caméra au-dessus de l'avion qui plonge dans la couche de nuages, le sol apparaît dans les trous.
- **Défauts :** sens inverse de la traversée voulue, doublon de c1.
- **Proposition :** supprimer.
- **Cible :**

#### c5-yosemite-chase

- **Place :** mesure 32, 2 mes. (3,7 s), 1:13
- **Vidéo :** [plan enregistré](../../demo/clips/c5-yosemite-chase.mp4) · [dans le film, 1:13](https://youtu.be/VKYvO-whgE0?t=73)
- **Description :** poursuite basse dans la vallée de Yosemite, El Capitan à gauche.
- **Défauts :** avion sur la tranche à ~70° sans raison, falaises étirées.
- **Proposition :** supprimer.
- **Cible :**

#### c6-half-dome

- **Place :** mesure 34, 2 mes. (3,7 s), 1:16
- **Vidéo :** [plan enregistré](../../demo/clips/c6-half-dome.mp4) · [dans le film, 1:16](https://youtu.be/VKYvO-whgE0?t=76)
- **Description :** le Rafale de profil, postcombustion allumée, passe dans la vallée sous la paroi de Half Dome et son ombre portée.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :**

=> La paroi est noire à cause des tuiles cuites par son exposition lors de la prise de vue. Voir si l'on peut modifier l'orientation de la lumière du jour pour masquer ces tuiles.

**Analyse et proposition pour c6**

- **Soleil des photos à Yosemite :** azimut 145 à 170° (sud-sud-est), un soleil de fin de matinée et assez bas. Je l'ai mesuré en cherchant la direction de soleil dont l'ombrage du relief ressemble le plus à la luminosité de l'imagerie, tuile par tuile. Le plan est éclairé aujourd'hui depuis 275° (jour 200, 16 h 36) : à l'opposé. La paroi, à l'ombre sur la photo, reçoit notre soleil, et l'ombre cuite y fait un bloc noir.
- **Essai enregistré** (1080p, même caméra, même tracé) avec le soleil des photos, jour 300 à 10 h 48 (azimut 158°, hauteur 37°). La paroi passe entièrement à l'ombre et le bloc noir disparaît dedans. Son ombre portée tombe sur le fond de la vallée comme sur la photo, et l'avion, éclairé, se détache sur la paroi sombre en contre-jour. Comparaison (en haut l'éclairage actuel, en bas le soleil des photos) : [c6-photo-sun.jpg](../../demo/montage/c6-photo-sun.jpg).
- **Ce qu'on ne peut pas avoir :** une paroi de Half Dome éclairée. Elle est à l'ombre sur la photo. Tourner la caméra vers les parois au soleil (rive nord, El Capitan) montre du granite éclairé mais étiré en stries verticales, parce que la photo est prise d'en haut et ne contient presque rien des parois verticales.
- **Proposition :** soleil des photos (jour 300, 10 h 48) pour c6 et pour tous les plans de Yosemite ; garder la caméra et le tracé.

#### c7-canyon-tracking

- **Place :** mesure 36, 2 mes. (3,7 s), 1:20
- **Vidéo :** [plan enregistré](../../demo/clips/c7-canyon-tracking.mp4) · [dans le film, 1:20](https://youtu.be/VKYvO-whgE0?t=80)
- **Description :** travelling latéral au téléobjectif : l'avion longe une falaise du Grand Canyon dans la lumière dorée, les étages de roche rouge derrière.
- **Défauts :** aucun.
- **Proposition :** allonger à 4 mes.
- **Cible :**

#### c8-canyon-chase

- **Place :** mesure 38, 2 mes. (3,7 s), 1:24
- **Vidéo :** [plan enregistré](../../demo/clips/c8-canyon-chase.mp4) · [dans le film, 1:24](https://youtu.be/VKYvO-whgE0?t=84)
- **Description :** poursuite dans le Grand Canyon sous les rebords, soleil devant.
- **Défauts :** avion sur la tranche à ~70° ; doublon de c10.
- **Proposition :** supprimer.
- **Cible :**

#### c9-canyon-front

- **Place :** mesure 40, 2 mes. (3,7 s), 1:27
- **Vidéo :** [plan enregistré](../../demo/clips/c9-canyon-front.mp4) · [dans le film, 1:27](https://youtu.be/VKYvO-whgE0?t=87)
- **Description :** caméra devant l'avion qui vient vers elle dans le canyon, postcombustion, falaises de part et d'autre.
- **Défauts :** inclinaison à vérifier.
- **Proposition :** corriger (inclinaison), garder.
- **Cible :**

#### c10-canyon-plunge

- **Place :** mesure 42, 2 mes. (3,7 s), 1:31
- **Vidéo :** [plan enregistré](../../demo/clips/c10-canyon-plunge.mp4) · [dans le film, 1:31](https://youtu.be/VKYvO-whgE0?t=91)
- **Description :** caméra haute derrière l'avion, vue plongeante sur le Colorado au fond des gorges.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :**

=> La paroi est noire à cause des tuiles cuites par son exposition lors de la prise de vue. Voir si l'on peut modifier l'orientation de la lumière du jour pour masquer ces tuiles. Certaines tuiles ne semblent pas être à leur détail maximal non plus.

**Analyse et proposition pour c10**

- **Soleil des photos au Grand Canyon :** azimut 160 à 170°, hauteur 35 à 40° environ, un soleil de fin de matinée d'hiver. C'est la mesure la plus nette des trois régions : l'ombrage du relief explique les trois quarts des variations de luminosité de l'imagerie. Les plans du canyon (`CANYON_GOLD`, jour 200 à 17 h 18) sont éclairés depuis 282°, à 20° de hauteur : à l'opposé encore.
- **Essai enregistré** (1080p, même caméra, même tracé) avec le soleil des photos, jour 320 à 11 h 24 (azimut 170°, hauteur 35°). Les blocs noirs disparaissent : les parois à l'ombre sur la photo le sont aussi au rendu, et se lisent comme des ombres. Comparaison (en haut l'éclairage actuel, au milieu le soleil des photos, en bas le soleil des photos avec des tuiles plus fines) : [c10-photo-sun.jpg](../../demo/montage/c10-photo-sun.jpg).
- **Le manque de détail venait surtout de l'éclairage.** Les tuiles z18 sont toutes en cache. Avec l'éclairage actuel, l'ombrage de la photo et celui du relief se contredisent, et les parois paraissent lisses et pâteuses. Avec le soleil des photos, ils se renforcent : on lit les strates, les ravines et les couleurs de la roche. J'ai aussi essayé des tuiles plus fines (`lodBoost` 2 au lieu de 1,25) : aucune différence visible, pour 70 % de temps de rendu en plus. Je ne le retiens pas. Gros plans comparés : [c10-crops.jpg](../../demo/montage/c10-crops.jpg).
- **Ce qui reste :** les parois les plus raides restent étirées en stries, car la photo, prise d'en haut, n'en contient presque rien.
- **Conséquence pour le Grand Canyon :** le soleil des photos est un soleil de fin de matinée, pas une lumière dorée. Proposition : tous les plans dans le canyon (c7, c9, c10, c12, c15) passent au soleil des photos. La lumière du soir reste pour d1, le coucher de soleil face à la caméra, où l'on voit le relief en contre-jour et de loin. La journée suit alors le montage : le canyon en fin de matinée, puis le coucher de soleil sur le break B.

#### c11-canyon-orbit

- **Place :** mesure 44, 2 mes. (3,7 s), 1:35
- **Vidéo :** [plan enregistré](../../demo/clips/c11-canyon-orbit.mp4) · [dans le film, 1:35](https://youtu.be/VKYvO-whgE0?t=95)
- **Description :** orbite autour de l'avion qui tourne au-dessus du Grand Canyon.
- **Défauts :** falaise étirée en fin de plan ; orbite de plus.
- **Proposition :** supprimer.
- **Cible :**

#### c12-canyon-pull-up

- **Place :** mesure 46, 2 mes. (3,7 s), 1:38
- **Vidéo :** [plan enregistré](../../demo/clips/c12-canyon-pull-up.mp4) · [dans le film, 1:38](https://youtu.be/VKYvO-whgE0?t=98)
- **Description :** l'avion sort du canyon en montée verticale vers le soleil, caméra derrière et en dessous.
- **Défauts :** inclinaison à revoir.
- **Proposition :** corriger (inclinaison), garder ; il amène le coucher de soleil.
- **Cible :**

### Break B — mesures 48 à 56 (1:42), coucher de soleil

#### d1-sunset-crossing

- **Place :** mesure 48, 4 mes. (7,3 s), 1:42
- **Vidéo :** [plan enregistré](../../demo/clips/d1-sunset-crossing.mp4) · [dans le film, 1:42](https://youtu.be/VKYvO-whgE0?t=102)
- **Description :** caméra fixe sur Hopi Point au téléobjectif face au soleil couchant ; le Rafale en silhouette traverse le disque du soleil, avec les reflets de l'objectif.
- **Défauts :** aucun.
- **Proposition :** allonger à 5 mes.
- **Cible :**

=> L'avion pourrait passer en postcombustion une fois le soleil dépassé, et on verrait son accélération le faire quitter le cadre par la droite. Le mouvement de la caméra est très bien.

**Analyse et proposition pour d1**

- **Essai enregistré** (1080p, 5 mesures) :
  - la postcombustion s'allume 0,2 s après le passage devant le soleil ;
  - l'avion accélère de 200 à 240 m/s en 4 s, soit environ 1 g, ce qu'un Rafale peut faire à cette vitesse ;
  - la caméra lâche l'avion : elle vise de plus en plus loin derrière lui.

  Images toutes les 0,8 s : [d1-afterburner.jpg](../../demo/montage/d1-afterburner.jpg).
- **Ce qui marche :** la flamme est visible en contre-jour juste après le soleil, et l'avion sort par la droite environ 1,6 s après le passage.
- **Ce qui ne va pas :**
  - Après la sortie, la caméra continue de tourner sur le canyon.
  - L'avion revient dans le cadre à la fin : en s'éloignant, l'écart entre l'avion et le point visé se voit sous un angle de plus en plus petit.
  - Avec les réglages actuels (`lead` en valeurs clés), on ne peut pas faire mieux : chaque valeur clé ralentit puis relance le panoramique, ce qui le ferait saccader.
- **Proposition :** une option de la caméra fixe, `release`. À partir d'un instant donné, la caméra cesse de suivre l'avion : son panoramique ralentit en douceur et s'arrête en ~1 s, pendant que l'avion, qui accélère, sort par la droite et ne revient plus. Le mouvement de la caméra jusqu'au soleil ne change pas. Réglages :
  - postcombustion à 4,6–5,1 s ;
  - accélération de 200 à 240 m/s ;
  - `release` à 4,8 s ;
  - sortie du cadre vers 6 s.

  Il reste alors environ 3 s de canyon au soleil couchant avant le fondu vers e1 : on garde 5 mesures si ce temps calme convient, sinon on revient à 4.

#### d2-canyon-golden

- **Place :** mesure 52, 4 mes. (7,3 s), 1:49
- **Vidéo :** [plan enregistré](../../demo/clips/d2-canyon-golden.mp4) · [dans le film, 1:49](https://youtu.be/VKYvO-whgE0?t=109)
- **Description :** orbite lente autour de l'avion au-dessus du Grand Canyon dans la lumière dorée du soir.
- **Défauts :** orbite de plus, même lieu que les huit plans précédents.
- **Proposition :** supprimer (e1 prend la place).
- **Cible :** ok

### Build — mesures 56 à 64 (1:57), lueur et heure bleue

#### e1-afterglow-orbit

- **Place :** mesure 56, 2 mes. (3,7 s), 1:57
- **Vidéo :** [plan enregistré](../../demo/clips/e1-afterglow-orbit.mp4) · [dans le film, 1:57](https://youtu.be/VKYvO-whgE0?t=117)
- **Description :** juste après le coucher, au-dessus de la mer de nuages des Alpes : l'avion en vol lent, nuages roses, le soleil vient de passer l'horizon.
- **Défauts :** aucun.
- **Proposition :** allonger à 3 mes., déplacer dans le break B après d1.
- **Cible :** ok

#### e2-lights-afar

- **Place :** mesure 58, 2 mes. (3,7 s), 2:00
- **Vidéo :** [plan enregistré](../../demo/clips/e2-lights-afar.mp4) · [dans le film, 2:00](https://youtu.be/VKYvO-whgE0?t=120)
- **Description :** poursuite à l'heure bleue vers Genève, dont les lumières sont censées apparaître au loin.
- **Défauts :** sol sombre et plat, lumières des villes pas au niveau.
- **Proposition :** supprimer.
- **Cible :** ok

#### e3-afterburner

- **Place :** mesure 60, 2 mes. (3,7 s), 2:04
- **Vidéo :** [plan enregistré](../../demo/clips/e3-afterburner.mp4) · [dans le film, 2:04](https://youtu.be/VKYvO-whgE0?t=124)
- **Description :** caméra basse derrière l'avion, postcombustion et diamants de choc en gros plan, Mont Blanc et ciel violet devant.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :** ok

#### e4-strobe-side

- **Place :** mesure 62, 1 mes. (1,8 s), 2:08
- **Vidéo :** [plan enregistré](../../demo/clips/e4-strobe-side.mp4) · [dans le film, 2:08](https://youtu.be/VKYvO-whgE0?t=128)
- **Description :** l'avion de profil à l'heure bleue, feux de navigation et strobes, postcombustion.
- **Défauts :** aucun.
- **Proposition :** garder (ou réenregistrer sous la pleine lune).
- **Cible :** garder avec pleine lune et étoiles.

#### e5-strobe-front

- **Place :** mesure 63, 1 mes. (1,8 s), 2:10
- **Vidéo :** [plan enregistré](../../demo/clips/e5-strobe-front.mp4) · [dans le film, 2:10](https://youtu.be/VKYvO-whgE0?t=130)
- **Description :** l'avion de face, feux allumés, premières étoiles au-dessus des nuages.
- **Défauts :** aucun.
- **Proposition :** garder (ou réenregistrer sous la pleine lune).
- **Cible :** ok

### Drop C — mesures 64 à 88 (2:11), lever du soleil, Everest, Mont Blanc

#### f1-sunrise-climb

- **Place :** mesure 64, 2 mes. (3,7 s), 2:11
- **Vidéo :** [plan enregistré](../../demo/clips/f1-sunrise-climb.mp4) · [dans le film, 2:11](https://youtu.be/VKYvO-whgE0?t=131)
- **Description :** poursuite qui sort de la mer de nuages et monte vers le soleil levant, reflets de l'objectif.
- **Défauts :** aucun.
- **Proposition :** garder, allonger à 3 mes.
- **Cible :** garder mais montrer la sortie des nuages et garder le même cap sur toute la scène.

#### f2-everest-pass

- **Place :** mesure 66, 2 mes. (3,7 s), 2:15
- **Vidéo :** [plan enregistré](../../demo/clips/f2-everest-pass.mp4) · [dans le film, 2:15](https://youtu.be/VKYvO-whgE0?t=135)
- **Description :** orbite autour de l'avion à 9 300 m au-dessus de l'Himalaya enneigé, panorama jusqu'au plateau tibétain.
- **Défauts :** orbite, mais lieu unique.
- **Proposition :** garder.
- **Cible :** ok

#### f3-everest-summit

- **Place :** mesure 68, 2 mes. (3,7 s), 2:19
- **Vidéo :** [plan enregistré](../../demo/clips/f3-everest-summit.mp4) · [dans le film, 2:19](https://youtu.be/VKYvO-whgE0?t=139)
- **Description :** poursuite qui passe juste au-dessus du sommet de l'Everest, postcombustion.
- **Défauts :** aucun.
- **Proposition :** allonger à 3 mes.
- **Cible :** ok

#### f4-khumbu-chase

- **Place :** mesure 70, 2 mes. (3,7 s), 2:22
- **Vidéo :** [plan enregistré](../../demo/clips/f4-khumbu-chase.mp4) · [dans le film, 2:22](https://youtu.be/VKYvO-whgE0?t=142)
- **Description :** poursuite basse qui remonte le glacier du Khumbu vers la cascade de glace.
- **Défauts :** neige lissée en basse résolution, bascule sur la tranche en fin.
- **Proposition :** supprimer.
- **Cible :** ok

#### f5-bossons-descent

- **Place :** mesure 72, 2 mes. (3,7 s), 2:26
- **Vidéo :** [plan enregistré](../../demo/clips/f5-bossons-descent.mp4) · [dans le film, 2:26](https://youtu.be/VKYvO-whgE0?t=146)
- **Description :** poursuite qui descend du sommet du Mont Blanc par le glacier des Bossons, vallée de Chamonix en fond.
- **Défauts :** neige vert-de-gris dans toutes les ombres.
- **Proposition :** supprimer.
- **Cible :** ok

#### f6-valley-tracking

- **Place :** mesure 74, 2 mes. (3,7 s), 2:30
- **Vidéo :** [plan enregistré](../../demo/clips/f6-valley-tracking.mp4) · [dans le film, 2:30](https://youtu.be/VKYvO-whgE0?t=150)
- **Description :** travelling latéral au téléobjectif sur l'avion au-dessus de Chamonix, la ville et le versant boisé derrière.
- **Défauts :** ville floue au premier plan ; doublon de c7.
- **Proposition :** supprimer.
- **Cible :** ok

#### f7-geant-knife-edge

- **Place :** mesure 76, 2 mes. (3,7 s), 2:33
- **Vidéo :** [plan enregistré](../../demo/clips/f7-geant-knife-edge.mp4) · [dans le film, 2:33](https://youtu.be/VKYvO-whgE0?t=153)
- **Description :** orbite autour de l'avion en virage serré au-dessus du glacier du Géant.
- **Défauts :** la neige la plus verte du film ; avion sur la tranche.
- **Proposition :** supprimer.
- **Cible :** ok

#### f8-mer-de-glace-low

- **Place :** mesure 78, 2 mes. (3,7 s), 2:37
- **Vidéo :** [plan enregistré](../../demo/clips/f8-mer-de-glace-low.mp4) · [dans le film, 2:37](https://youtu.be/VKYvO-whgE0?t=157)
- **Description :** l'avion de trois quarts arrière, très bas sur la Mer de Glace, postcombustion.
- **Défauts :** glacier en basse résolution ; doublon de a8.
- **Proposition :** supprimer.
- **Cible :** ok

#### f9-roll-front

- **Place :** mesure 80, 2 mes. (3,7 s), 2:41
- **Vidéo :** [plan enregistré](../../demo/clips/f9-roll-front.mp4) · [dans le film, 2:41](https://youtu.be/VKYvO-whgE0?t=161)
- **Description :** caméra devant l'avion qui descend la vallée de Chamonix vers elle et fait un tonneau.
- **Défauts :** aucun.
- **Proposition :** garder, déplacer dans le drop A.
- **Cible :** supprimer

#### f10-heat-haze

- **Place :** mesure 82, 2 mes. (3,7 s), 2:44
- **Vidéo :** [plan enregistré](../../demo/clips/f10-heat-haze.mp4) · [dans le film, 2:44](https://youtu.be/VKYvO-whgE0?t=164)
- **Description :** caméra fixe au bord de la vallée ; l'avion passe tout près et s'éloigne, l'air tremble dans le jet des réacteurs.
- **Défauts :** aucun.
- **Proposition :** garder, déplacer dans le drop A.
- **Cible :** ok

#### f11-summit-approach

- **Place :** mesure 84, 2 mes. (3,7 s), 2:48
- **Vidéo :** [plan enregistré](../../demo/clips/f11-summit-approach.mp4) · [dans le film, 2:48](https://youtu.be/VKYvO-whgE0?t=168)
- **Description :** poursuite qui approche le sommet du Mont Blanc et commence à monter.
- **Défauts :** avion sur la tranche.
- **Proposition :** corriger (inclinaison), garder.
- **Cible :** ok

#### f12-summit-vertical

- **Place :** mesure 86, 2 mes. (3,7 s), 2:52
- **Vidéo :** [plan enregistré](../../demo/clips/f12-summit-vertical.mp4) · [dans le film, 2:52](https://youtu.be/VKYvO-whgE0?t=172)
- **Description :** montée verticale au-dessus du Mont Blanc, caméra en dessous, la courbure des Alpes à l'horizon.
- **Défauts :** aucun.
- **Proposition :** allonger à 4 mes. ; il amène la sortie.
- **Cible :** ok mais trajectoire plus fluide et logique.

### Outro — mesures 88 à 99 (2:55)

#### g1-departure

- **Place :** mesure 88, 4 mes. (7,3 s), 2:55
- **Vidéo :** [plan enregistré](../../demo/clips/g1-departure.mp4) · [dans le film, 2:55](https://youtu.be/VKYvO-whgE0?t=175)
- **Description :** la caméra recule pendant que l'avion s'éloigne au-dessus des nuages du matin, Mont Blanc et cirrus.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :** ok

=> Revoir l'angle de l'éclairage. À mi-course, on peut allumer la postcombustion. Puis : la postcombustion plus tôt, pour qu'on voie son allumage.

**Analyse et proposition pour g1**

- **Éclairage :**
  - Aujourd'hui, soleil de 7 h 12 (azimut 87°, hauteur 27°) : l'avion vole vers lui, et le massif est vu en contre-jour, plat et bleuté.
  - Essai enregistré avec le soleil des photos de Chamonix (jour 260, 10 h 48, azimut 155°, hauteur 44°), qui éclaire le massif de côté : faces éclairées et faces à l'ombre lui rendent son relief. La neige y paraît vert pâle par endroits : la correction de la neige verte est nécessaire avant d'enregistrer.
  - Comparaison (en haut l'éclairage actuel, en bas le soleil des photos, une image toutes les 2 s) : [g1-photo-sun.jpg](../../demo/montage/g1-photo-sun.jpg).
  - Les nuages restent ceux du matin (base 2 200 m, couverture 0,55).
- **Postcombustion :** à mi-course (3,4 s), la caméra a déjà reculé à plus de 100 m et l'avion n'est plus qu'un point : l'allumage ne se voit pas. Deuxième essai avec l'allumage entre 1,2 et 1,6 s, la caméra encore à ~40 m derrière l'avion. On voit les tuyères froides, puis la lueur qui monte, puis la flamme, avant que la caméra ne s'éloigne. Images à 0,6, 1,1, 1,4, 1,7, 2,0 et 2,6 s, recadrées sur l'avion : [g1-afterburner.jpg](../../demo/montage/g1-afterburner.jpg).
- **Proposition :** soleil des photos (jour 260, 10 h 48) ; postcombustion et plein régime entre 1,2 et 1,6 s ; tracé et mouvement de caméra inchangés.

#### g2-back-to-orbit

- **Place :** mesure 92, 6 mes. (11 s), 3:03
- **Vidéo :** [plan enregistré](../../demo/clips/g2-back-to-orbit.mp4) · [dans le film, 3:03](https://youtu.be/VKYvO-whgE0?t=183)
- **Description :** la caméra remonte jusqu'à l'orbite en gardant le Mont Blanc au centre ; boucle avec l'ouverture.
- **Défauts :** aucun.
- **Proposition :** garder.
- **Cible :**

## Plans à ajouter

Les identifiants suivent les sections où ils sont proposés ; la numérotation
sera refaite avec la cible.

### Traversée des nuages

Une seule montée, du palier sous les nuages jusqu'au panorama au-dessus, dont
la sortie tombe sur le drop de la mesure 24. Prévisualisée sur un tracé
d'essai (tracé, ciel et caméras ci-dessous).

- **Lieu :** la vallée de l'Arve, de Sallanches vers Passy et Le Fayet, cap à l'est-sud-est. On vole vers le soleil du matin et vers le massif du Mont-Blanc, qui sort de la mer de nuages à l'arrivée. Le fond de vallée est à 550 m, ce qui laisse 2 000 m sous le plafond.
- **Ciel :** couche fermée (`cloudCover` 1), base à 2 600 m, soleil de 7 h 45 (azimut 93°, hauteur 33°), reflets d'objectif. La couche réunit deux étages : les cumulus de 2 600 à 3 250 m et un étage moyen irrégulier jusqu'à 4 050 m. Sur le tracé, l'avion sort vers 3 200–3 300 m. Ailleurs, le sommet des nuages monte plus haut, d'où l'importance de placer la caméra de la sortie là où l'avion sort.
- **Tracé :**
  - palier à 250 m sous le plafond ;
  - ressource à 40° de 900 à 2 500 m ;
  - montée douce (~17°) dans la couche de 2 500 à 3 300 m, pour rester environ 8 s dans les nuages (à 40°, on les traversait en moins de 4 s) ;
  - fin de montée à 3 700–4 100 m.
- **Inclinaison :** au sommet de la montée, quand l'avion revient en palier, il roule sur le côté (même défaut que l'avion sur la tranche). Ici, il doit rester à plat. Le renversement retenu pour la crête de Bérard doit donc être une option du plan (`invert`), pas le comportement par défaut. Sans elle, la mise en palier reste au-dessus de 0 g.
- **Prévisualisations :**
  - poursuite le long de la montée, de la ressource sous le plafond jusqu'au panorama : [clouds-chase.jpg](../../demo/montage/clouds-chase.jpg) ;
  - caméras fixes de la sortie : [clouds-breakout-fixed.jpg](../../demo/montage/clouds-breakout-fixed.jpg).

#### b3-under-deck

- **Place proposée :** break A, mesures 19 à 22, 3 mes. (5,5 s), après un long fondu depuis b1.
- **Description :** poursuite un peu sous l'avion, en palier à 250 m sous le plafond gris, au-dessus de l'autoroute et du lac de Passy. L'avion cabre à la fin du plan et monte vers la base des nuages. Lumière grise et diffuse, montagnes coupées par la couche.
- **Prévisualisation :** le palier et la ressource fonctionnent tels quels.
- **Proposition :** ajouter.
- **Cible :**

#### b4-in-deck

- **Place proposée :** break A, mesures 22 à 24, 2 mes. (3,7 s).
- **Description :** poursuite serrée. L'avion entre dans la base, puis le voile devient uniforme, et le disque du soleil perce à travers la brume juste avant la sortie.
- **Prévisualisation :** la traversée dure ~8 s de vol pour 3,7 s de film. Dans la couche, l'image est d'un gris uniforme qui ne donne aucune sensation de vitesse : il ne faut pas s'y attarder.
- **Proposition :** ajouter, en accélérant le temps (×2, réglage `speed` du plan) pour tenir l'entrée dans la base et le soleil qui perce dans les 2 mesures.
- **Cible :**

#### c13-cloud-breakout

- **Place proposée :** drop B, mesures 24 à 28, 4 mes. (7,3 s), en deux plans de 2 mesures.
- **Description :**
  - c13a, sur le drop : caméra fixe juste au-dessus du sommet des nuages ; l'avion jaillit de la couche, postcombustion allumée.
  - c13b : poursuite qui monte vers le soleil, avec la mer de nuages et le Mont Blanc devant.
- **Prévisualisation :**
  - c13b fonctionne tel quel (les trois dernières images de la poursuite).
  - Pour c13a, la mer de nuages vue d'en haut et le panorama sont très beaux, mais l'avion est minuscule : la caméra était à 300 m de la sortie, objectif à 50°. À régler : caméra à environ 100 m du point de sortie, juste au-dessus du sommet des nuages (~3 400 m), objectif à 25–30°. Avec une caméra placée trop haut (3 900–4 400 m), on se retrouve dans l'étage moyen ou on ne voit que du gris au téléobjectif.
- **Proposition :** ajouter.
- **Cible :**

### Caméras fixes

Caméra immobile en l'air, jamais posée sur le sol ou la neige, qui suit l'avion
au zoom pendant son passage.

#### a9-midi-fixed

- **Place proposée :** drop A, 3 mes.
- **Description :** caméra près de l'Aiguille du Midi ; l'avion passe dessous dans la Vallée Blanche.
- **Proposition :** ajouter.
- **Cible :**

#### a10-chamonix-fixed

- **Place proposée :** drop A, 2 mes.
- **Description :** caméra au-dessus de Chamonix, passage bas dans l'axe de la vallée.
- **Proposition :** ajouter.
- **Cible :**

#### c14-half-dome-fixed

- **Place proposée :** drop B, après c6, 2 mes.
- **Description :** caméra face à la paroi de Half Dome, l'avion passe devant.
- **Proposition :** ajouter.
- **Cible :**

#### c15-canyon-fixed

- **Place proposée :** drop B, après c9, 2 mes.
- **Description :** caméra sous le rebord du Grand Canyon, l'avion passe avec la postcombustion.
- **Proposition :** ajouter.
- **Cible :**

#### f13-everest-sunrise

- **Place proposée :** drop C, après f1, 4 mes.
- **Description :** caméra fixe au téléobjectif face au soleil levant derrière l'Everest ; l'avion traverse le disque, sur le principe de d1.
- **Proposition :** ajouter.
- **Cible :**

#### f14-ama-dablam-orbit

- **Place :** drop C, mesure 76, 2 mes.
- **Description :** orbite courte autour de l'avion, qui passe vers le nord à 4,5 km à l'ouest-nord-ouest d'Ama Dablam, à 5 300 m. La caméra (40 m, fov 42) passe de l'avant gauche (−140°) au flanc gauche (−100°) : la pyramide, dans son ombre, glisse derrière l'avion de gauche à droite. f2 tourne par la droite, celui-ci par la gauche.
- **Relief :** bon vu du nord-ouest (côté Tengboche) ; mou vu de l'ouest-sud-ouest ; caméra dans la pente au sud. Soleil des photos mesuré : 160°, 30° de hauteur, proche de `HIMALAYA` (140°).
- **Cible :**

#### f15-matterhorn-overtake

- **Place :** drop C, mesure 78, 2 mes.
- **Description :** dépassement. La caméra file vers le Cervin depuis le nord-est (au-dessus de Zermatt, 3 800 m, 150 m/s, visée sur le sommet, fov 40) ; l'avion (240 m/s) la double par la droite, remplit le cadre puis rapetisse vers la pyramide. Il monte juste assez (5,5 m/s) pour filer vers le sommet vu de la caméra et finir devant la face est à l'ombre, au lieu de se perdre sur les névés sous l'horizon.
- **Relief :** bon vu du nord-est et du nord (arête du Hörnli), plus plat de l'est et du sud. Soleil des photos mesuré : 165°, 40° de hauteur ; `MATTERHORN_PHOTO` (jour 260, 11 h 12).
- **Cible :**

#### f16-mont-blanc-escort

- **Place :** drop C, mesure 80, 2 mes.
- **Description :** début du vol unique f16 → f11 → f12. Caméra au téléobjectif (fov 14) qui vole à côté de l'avion à la même vitesse, 450 m à sa droite et 145 m au-dessus ; l'avion passe à 600 m à l'est du sommet, à 4 950 m, et le dôme défile derrière lui.
- **Côté :** à l'est. Vu de l'ouest, la face nord-ouest du sommet est dans l'ombre des photos et fait une masse grise sans texture, sous le soleil des photos comme sous `DAY`.
- **Cible :**

#### f11-summit-pull-up et f12-summit-vertical

- **Tracé :** `SUMMIT_CLIMB`, cap 20° constant : palier, puis ressource sur un rayon de 1 250 m (environ 5,7 g) jusqu'à une montée à 60°, 650 m après le travers du sommet. f11 (poursuite par l'arrière) prend la suite de f16 et montre le début de la ressource ; f12 la suite, jusqu'à la montée à 60°.
- **f12 :** caméra derrière et sous l'avion, visée à 12° au-dessus de l'horizon : l'avion haut dans l'image, l'horizon des Alpes en bas, comme dans la version validée. À 75° de montée, il ne restait que du ciel dans l'image.
- **Lumière :** `CHAMONIX_PHOTO` pour les trois plans, au lieu de `DAY`.
- **Profil d'altitude :** le solveur borne la courbure de l'altitude en fonction de la distance sur la carte, qui croît en 1/cos³ de la pente : il prenait la fin de l'arc pour une surcharge et commençait la montée bien avant le sommet. Le tracé l'arrondit lui-même (`smoothing: 40`, `maxLoad: 100`).
- **Cible :**

### Nuit de pleine lune

Pleine lune de 2026 (fin juillet, autour du jour 210). Il faut une option du
plan pour couper les lumières des villes, qui n'existe pas encore.

#### e6-moonrise

- **Place proposée :** build, après e5, 2 mes.
- **Description :** caméra fixe au-dessus de la mer de nuages, la lune basse sur l'horizon ; l'avion passe devant son disque.
- **Proposition :** ajouter.
- **Cible :**

#### e7-moonlight

- **Place proposée :** build, avant le drop C, 2 mes.
- **Description :** le Rafale feux allumés, Mont Blanc enneigé au clair de lune bleuté.
- **Proposition :** ajouter.
- **Cible :**

## La musique

*Audio Hertz — World War Outerspace* dure 3 min 19,7 s. Son volume, mesuré
mesure par mesure (131 BPM, mesure 0 à 14,7 s), confirme les sections du
montage, sans dérive du tempo jusqu'à la fin :

| Mesures | Temps | Musique | Section |
|---|---|---|---|
| −8 à −1 | 0:00–0:14 | calme, montée sur la mesure −1 | Intro |
| 0 à 15 | 0:14–0:44 | fort, phrases de 4 mesures | Drop A |
| 16 à 23 | 0:44–0:58 | calme, montée sur la mesure 23 | Break A |
| 24 à 47 | 0:58–1:42 | fort | Drop B |
| 48 à 55 | 1:42–1:57 | calme | Break B |
| 56 à 63 | 1:57–2:11 | moyen, qui monte | Build |
| 64 à 87 | 2:11–2:56 | fort | Drop C |
| 88 à 95 | 2:56–3:10 | moyen | Outro |
| 96 à 98 | 3:10–3:16 | la musique s'éteint | fin, titre de fin |

Le film peut donc être reconstruit sur la même musique, avec les mêmes 106
mesures (de −8 à 98), à condition que chaque section garde exactement son
nombre de mesures. Dans les drops, la musique avance par phrases de 4 mesures :
les coupes tombent mieux sur des mesures paires, et les moments forts (sortie
des nuages, lever du soleil) sur un début de phrase.

## Ordre proposé

Mis à jour avec les décisions et les notes ci-dessus. Les sections tombent
juste : chaque total est égal à la longueur de sa section. Entre parenthèses :
le nombre de mesures, puis la mesure de début.

- **Intro (8 mes.) :** i0 (3, −8), i1 (2, −5), i2 (3, −3).
- **Drop A (16 mes.) :** a1-aletsch-dive (4, 0), a2-aletsch-break (2, 4), a3-aletsch-glacier (2, 6), séquence de Bérard en quatre plans (8, 8 : crête 8, plongée 10, tranchée 12, ressource 14). f10 est retiré.
- **Break A (8 mes.) :** b1 (3, 16), b3 (3, 19), b4 (2, 22).
- **Drop B (24 mes.) :** c13a (2, 24), c13b (2, 26), c2 (2, 28), c3 (3, 30), c6 (3, 33), c7 (4, 36), c9 (2, 40), c15 (2, 42), c10 (2, 44), c12 (2, 46).
- **Break B (8 mes.) :** d1 (5, 48), e1 (3, 53).
- **Build (8 mes.) :** e3 (2, 56), e6 (2, 58), e4 (1, 60), e5 (1, 61), e7 (2, 62).
- **Drop C (24 mes.) :** f1 (4, 64), f13 (4, 68), f2 (2, 72), f3 (2, 74), f14 (2, 76), f15 (2, 78), f16 (2, 80), f11 (2, 82), f12 (4, 84). f16, f11 et f12 sont un seul vol.
- **Outro (10 mes.) :** g1 (4, 88), g2 (6, 92), titre de fin de 93 à 98,6.

42 plans. Écarts avec les propositions plan par plan, pour que les sections
tombent juste :

- **Drop A :** a1 reste à 2 mesures (au lieu de 3), et a9 et a10 n'y entrent plus : a1, a2, a3, la séquence de Bérard et f10 remplissent les 16 mesures.
- **Drop B :** c14 est retiré, car la paroi de Half Dome est à l'ombre sous le soleil des photos (voir c6). c6 passe à 3 mesures. c7 retombe ainsi sur la mesure 36, comme aujourd'hui.
- **Build :** l'ordre suit la nuit : heure bleue (e3), lever de la lune (e6), puis les feux sous la lune (e4, e5, e7).
- **Drop C :** f1 passe à 4 mesures pour montrer la sortie des nuages, et f3 reste à 2 mesures. Si Ama Dablam ou le Cervin (f14, f15) ne passent pas la prévisualisation, leurs mesures vont à f13 ou à f12.

Conséquences pour `edit.js` :

- **Transitions :** à refaire avec les nouveaux noms de plans.
- **Bandes noires :** les plages restent les mêmes (−8 à 0, 16 à 24, 48 à 64, 88 à 99).
- **Titres à déplacer :** « Yosemite Valley » sur c6 (33,3–35,8), « Mount Everest » sur f13 (68,3–71,8), « Mont Blanc » sur f16 (80,3–83,5).
- **Titres possibles :** Vallorcine ou Aiguilles Rouges pour la séquence de Bérard, Ama Dablam, Matterhorn.

## Ce qu'il faut développer avant d'enregistrer

1. Neige verte : couleur de la neige neutralisée dans le shader du terrain, saturation de l'étalonnage à 1,0. Fait, à valider (voir « Neige verte »).
2. Trajectoire :
   - inclinaison d'un virage en palier, plafond d'inclinaison par plan, vitesse de roulis limitée ;
   - limite de courbure du tracé dans `FlightPath` ;
   - option `invert` pour le renversement.

   Fait, à valider (voir « Avion sur la tranche »).
3. Gouvernes : commande de roulis qui anticipe, commande de tangage plus réaliste, braquages imposés par plan (`aircraft.surfaces`).

   Fait, à valider : commande de roulis δ ∝ p + 0,25·dp/dt (pleine commande à 300°/s), tangage 0,15 par g avec 0,3 s d'avance sur la charge, canards qui suivent l'écoulement et prennent 0,8 du tangage, becs avec l'incidence ; `aircraft.surfaces` ajoute des braquages en valeurs clés ; `aircraft.pitch` (angle de montée en plus, en valeurs clés) donne la ressource. c3 réglé sur 3 mesures selon la proposition ([essai 1080p](../../demo/montage/surfaces-c3-aileron-roll.mp4)) ; sa place dans le drop B reste à reporter dans `shots.js` avec le reste du nouvel ordre.
4. Caméra fixe : option `release` (d1).

   Fait, à valider : à partir de `release`, la caméra ne garde plus qu'une part `follow` du mouvement angulaire de l'avion, atteinte en `releaseTime` s ; elle continue de le suivre mais prend du retard, et l'écart ne fait que croître (avec `follow: 0` elle s'arrête). d1 passe à 5 mesures, accélère de 200 à 240 m/s, postcombustion de 4,6 à 5,1 s ; `release` à 4,8 s sur 1,5 s, `follow` 0,82 : l'avion glisse vers la droite, atteint le bord vers 8,5 s et sort vers 9 s, à la fin des 5 mesures ([essai 1080p](../../demo/montage/release-d1-sunset-crossing.mp4)).
5. Option du plan pour couper les lumières des villes (nuit de pleine lune).

   Fait, à valider : réglage `cityLights` (vrai par défaut), à mettre à `false` dans l'`env` du plan (ou `cityLights=false` dans l'URL). Chaque plan le remet à vrai avant d'appliquer son `env`. Coupées, les lumières ne comptent plus non plus dans l'adaptation de l'œil. Chamonix à 23 h au jour 210, allumées puis coupées : [city-lights-on-off.jpg](../../demo/montage/city-lights-on-off.jpg).
6. Soleil des photos de l'Everest à mesurer.

   Fait, à valider. Mesure : ombrage du relief (Terrarium) corrélé à la luminosité de l'imagerie (Esri), les deux débarrassés de leurs variations lentes pour que l'albédo ne compte pas, azimut tous les 5° et hauteur de 20 à 70°. La même mesure retrouve Chamonix à 150–170°.
   - Sommet de l'Everest : 125–155° au zoom 12 (au mieux 140°), 120–150° au zoom 13 (au mieux 135°), à 30–40° de hauteur.
   - Khumbu, au sud-ouest : 145–165°, à 20–30° de hauteur.
   - Soleil actuel des plans de l'Everest (`HIMALAYA`, jour 300, 15 h 18) : azimut 237°, à ~100° du soleil des photos.
   - Retenu, `HIMALAYA` passé au soleil des photos : jour 320, 9 h 42 (azimut 140°, hauteur 33°), le jour du Grand Canyon. f2 et f3 sous les deux soleils : [everest-photo-sun.jpg](../../demo/montage/everest-photo-sun.jpg) (à gauche l'actuel, à droite celui des photos). f13 garde son lever de soleil.

Le reste existe déjà :
- le temps accéléré d'un plan (`speed`, pour b4) ;
- `lead`, `reheat`, `core` et la vitesse en valeurs clés ;
- `lodBoost`.

## Réécriture de shots.js : état

- **Fait et validé :** ordre de la 2.1, durées, soleils des photos et nuit au jour 210 sur les plans gardés ; drop A (a1–a3 sur un seul virage de 2 g à 130 m, a1 tourné vers le Brévent ; a4–a7, le vol de Bérard avec renversement) ; traversée des nuages (b3, b4, c13a, c13b) ; drop B (c6 et c7 allongés à 3 et 4 mesures, c15 caméra au sud à 1 330 m) ; e6 (lever de la lune à côté du sommet du Mont Blanc, l'avion traverse le disque) ; e7 (l'avion s'éloigne vers les faces italiennes au clair de lune) ; f1 (sortie d'une couche fermée dans le soleil rasant, 4 h 36, cap constant) ; f13 (le soleil pointe au sommet de l'Everest à 6 h 58,8 au moment où l'avion le passe). Essais : [vallée](../../demo/montage/dropA-valley-a1-a3.mp4), [Bérard](../../demo/montage/dropA-berard-a4-a7.mp4), [nuages](../../demo/montage/clouds-b3-c13b.mp4), [drop B sur la musique](../../demo/montage/dropB-c13a-c12.mp4), [e6](../../demo/montage/e6-moonrise.mp4), [e7](../../demo/montage/e7-moonlight.mp4), [f1](../../demo/montage/f1-sunrise-climb.mp4), [f13](../../demo/montage/f13-everest-sunrise.mp4).
- **Fait et validé (1er décembre) :** f14 (orbite, Ama Dablam), f15 (dépassement, Cervin), f16 → f11 → f12 (un seul vol au Mont Blanc), tous en caméra mobile. Voir « Caméras fixes » ci-dessus. Essai sur la musique : [drop C, f14 à f12](../../demo/montage/dropC-f14-f12.mp4).
- **`edit.js` :** transitions refaites pour l'ordre de la 2.1 (fondus longs depuis les plans à longue fin : i0, i1, b1, c12, d1, f12, g1 ; blanc sur les drops a1, c13a, f1 ; changement de lieu c3 → c6 en blanc, c6 → c7 en glissé, f1 → f13 en fondu court ; coupes sèches ailleurs). Titres : Yosemite sur c6, Everest sur f13, Ama Dablam sur f14, Matterhorn sur f15, Mont Blanc sur f16 ; pas de titre pour Bérard, dans le massif déjà nommé sur a1.
- **Fait (1er décembre) :** 42 prises 4K60 dans `demo/clips-2.1`, brouillon 1080p validé (`demo/montage/draft-2.1-1080p.mp4`), montage 4K `demo/montage/openskyflight-2.1-4k.mp4` (3 min 14 s).
- **Ouverture d'Aletsch (2 décembre) :** a1–a3 de la vallée de Chamonix remplacés par a1-aletsch-dive (piqué à l'endroit, caméra du jeu), a2-aletsch-break (virage serré, poursuite qui roule avec l'avion) et a3-aletsch-glacier, choisis par l'utilisateur ; f10 retiré, Bérard décalé de 2 mesures ; titre « ALETSCH GLACIER » sur a1. Nouveau type de caméra `game` dans `CinematicDirector`. Enregistrement 4K et montage `demo/montage/openskyflight-2.1-4k-aletsch.mp4` en cours.
- **À faire :** miniatures, textes YouTube, publication.
- **Trop de plans fixes :** l'utilisateur ne veut plus de caméras fixes ; f14, f15 et f16 sont refaits avec une caméra mobile (orbite courte, dépassement, escorte au téléobjectif), choix validés par l'utilisateur.
- **Chargement des tuiles :** réglé (chargement en parallèle, niveau de détail selon la résolution, imagerie au zoom 18). Les trous à 0 m de c15 venaient du worker des altitudes : chaque tuile source passait par un `Blob`, et au bout d'environ 100 000 téléchargements la mémoire des blobs de Chrome était pleine ; toutes les tuiles calculées ensuite étaient plates. Elles sont maintenant décodées sans `Blob`.
- **Outils de mise au point :** `demo/tools/` (voir son README).

## Décisions

1. **Grand Canyon :** la contrainte est de ne voir aucune tuile noire issue de la prise de vue d'origine.
   - Tous les plans dans le canyon (c7, c9, c15, c10, c12) passent au soleil des photos : jour 320, 11 h 24, azimut 170°, hauteur 35°.
   - c7 perd sa lumière dorée, mais garde son travelling au téléobjectif.
   - d1 garde le soleil couchant. La caméra y regarde vers le soleil : les faces du canyon qu'elle voit sont à l'ombre au rendu, et une ombre posée sur une face claire de la photo ne fait pas de bloc noir. L'essai de d1 n'en montre pas.
2. **Sorties des nuages :** f1 au vrai lever du soleil, orange et rasant ; c13 dans la lumière blanche du matin.
3. **f12 :** f11 et f12 sur un seul tracé : approche du sommet, puis ressource continue jusqu'à la verticale, sans changement de cap.
4. **La nuit :** e4 et e5 réenregistrés sous la pleine lune. Toute la nuit (e1 à e7) passe au jour 210, la pleine lune de 2026.
5. **Cibles :** une ligne Cible laissée vide vaut accord avec la proposition. C'est aussi le cas de a6, c4, c5, c8 et c11 (supprimés), de a9 et a10 (retirés faute de place) et de c14 (retiré).
6. **Neige verte :** sa correction est un préalable à toute nouvelle génération de vidéo, quel que soit le plan.

- **Cible (durée, musique, ordre) :**
