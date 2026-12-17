# Plan — Almanarc v2 (plus « Wrapped », moins vide)

> Implémenté le 2026-12-17 (lots 1 à 3), sauf « Depuis toujours » et les tops
> de duos. Les chiffres ci-dessous datent de la proposition.
>
> Maquette du look (données 2026 recopiées à la main) :
> [`maquettes/almanarc-v2.html`](maquettes/almanarc-v2.html).

## Constat sur la version actuelle

- Une petite carte dans une modale : titre, sélecteur d'année et onglets
  prennent le haut, grandes marges noires sur mobile.
- Même composition à chaque slide (emoji, valeur, légende, halo sombre).
- 5 slides en groupe, 3 par personne, et uniquement des « gagnants » : on ne
  voit ni classement, ni évènements, ni évolution.

## 1. Direction artistique

On reprend le langage visuel d'un Wrapped, sans logo ni élément Spotify.

| Aujourd'hui | v2 |
|---|---|
| Modale 380px | **Plein écran** (format story 9:16 centré sur desktop) |
| Fond sombre + halo | **Aplats saturés**, une palette différente par slide (violet/citron, rose/rouge, vert/noir, orange/bleu nuit) |
| Texte 32px | **Typo géante** (display très grasse, chiffres sur la moitié de l'écran, texte qui déborde ou défile) |
| Emoji + paillettes | **Formes animées** en CSS/SVG : bandes, cercles concentriques, vagues, et les **arcs** d'Arcmates comme motif signature |
| Une seule entrée d'animation | Révélation en deux temps (« Ton concert le plus peuplé… » puis la réponse) |
| Sélecteur + onglets visibles en permanence | **Écran de couverture** : année + « Le groupe » / « Moi » / une autre personne, puis plus aucun contrôle à part la progression et ✕ |

En plus : maintien du doigt = pause, et `prefers-reduced-motion` respecté.

## 2. Plus d'informations

Tout se calcule sur les données déjà en base. Exemples réels pour 2026.

### Groupe

| Slide | Exemple 2026 |
|---|---|
| Ouverture | 7 évènements, 16 personnes sur 22 |
| Record / évolution | Année la plus chargée de la frise (l'ancien record était 4) ; 3 en 2025 |
| Répartition par type | 5 concerts, 1 voyage, 1 fête (barres géantes) |
| La bande-son | Linkin Park, Rock en Seine, Placebo, Slift, Papa Roach, en affiche de festival |
| Ta salle | LDLC Arena, 2 fois |
| Le plus gros rassemblement | Bali Party 2026, 12 personnes |
| Top 5 des présences | Dirty 7, Fabz 3, puis des ex-aequo à 2 |
| Top 3 des duos | |
| Nouvelles têtes | Laeti et Fira apparaissent sur la frise |
| Le calendrier | 12 mois en grille ; premier évènement le 16 juin |
| Récap final | Une affiche qui résume tout |

### Par personne

Nombre d'évènements et rang dans le groupe, répartition par type, mois le plus
chargé, premier et dernier évènement de l'année, ses concerts et voyages, top 3
des mates, jours passés en voyage, puis :

- **Profil de l'année**, façon « personnalité d'écoute » : Le Pit (surtout des
  concerts), Le Passeport (voyages), Le Pilier de fête, La Comète (un seul
  évènement), Le Touche-à-tout. Noms à choisir par le groupe.
- **Carte finale** personnelle.

### « Depuis toujours »

Une option en plus des années : premier évènement de chacun, total de concerts,
pays et voyages, mate historique, année record. C'est le filet pour les
personnes qui n'ont qu'un ou zéro évènement sur une année (Greg en a un seul en
2026).

## 3. Points de vigilance

- **Dirty est sur 44 des 45 évènements.** « Le plus actif » et « duo du
  moment » tombent donc toujours sur Dirty. D'où les tops 3/5 plutôt qu'un
  seul gagnant, et un « meilleur duo sans Dirty ».
- **Peu de volume** : une slide n'apparaît que si elle a quelque chose à dire
  (au moins 2 salles identiques, au moins un voyage, etc.).
- **Artistes et salles** sont déduits du titre `Artiste @ Lieu`. Un titre sans
  `@` reste affiché tel quel, sans salle.
- **Pays et villes** : pas fiables sans le champ `lieu`
  ([`lieu.md`](lieu.md)). La v2 n'en dépend pas et se limite aux titres des
  voyages.

## 4. Technique

- `data.js` : étendre les deux fonctions `computeAlmanarc*` (classements,
  comparaison, calendrier, artistes et salles, profil, période « toujours »),
  avec tests dans `tests/data.test.js`.
- Sortir le rendu de `chart.js` (déjà 75 Ko) vers `almanarc.js` et
  `almanarc.css`. Chaque type de slide a sa fonction de rendu au lieu du format
  unique `{emoji, value, label, color}`. Mettre `CLAUDE.md` à jour.
- Police display via Google Fonts (CDN, comme D3), avec repli système.
- Pas de migration SQL, pas de build.

## 5. Découpage

1. **Look** : plein écran, couverture, typo, palettes, formes, sur les slides
   existantes. C'est là qu'on valide le style.
2. **Contenu** : nouvelles stats et slides, « Depuis toujours », tests.
3. **Partage** : carte récap en image (canvas) et partage natif du téléphone,
   pratique pour l'envoyer sur WhatsApp.

## À décider

| Question | Proposition |
|---|---|
| Partage en image dans la v2 ? | Oui, en lot 3 |
| Profils de l'année ? | Oui, noms à valider |
| Police externe ? | Oui |
