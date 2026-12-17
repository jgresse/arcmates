/* ---------------------------------------------------------
   ALMANARC — le bilan annuel en story plein écran.
   Calculs dans data.js (computeAlmanarcGroupe/computeAlmanarcPersonne) ; ici
   le lecteur (#almanarc-modal), les slides et l'image à partager. Chargé
   après chart.js, dont il réutilise getCurrentPersonId(), closeDrawer() et
   REDUCED_MOTION.

   Les noms et titres viennent de la base, ouverte en écriture à qui a le
   lien : tout est posé en nœuds texte (cf. alNode), jamais via innerHTML.
--------------------------------------------------------- */

const ALMANARC_DURATION_MS = 10000;

const AL_MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

const AL_TYPE_WORDS = {
  "Fête / Anniversaire": ["fête", "fêtes"],
  "Rencontre / Retrouvaille": ["retrouvailles", "retrouvailles"],
  "Déménagement": ["déménagement", "déménagements"],
  "Voyage": ["voyage", "voyages"],
  "Concert": ["concert", "concerts"]
};

const AL_PROFILES = {
  pit: { name: "Le Pit", text: "Surtout des concerts. Les oreilles sifflent encore." },
  passeport: { name: "Le Passe­port", text: "Surtout des voyages. La valise n'est jamais vraiment défaite." },
  fete: { name: "Pilier de fête", text: "Surtout des fêtes. Quelqu'un doit bien fermer la piste." },
  retrouvailles: { name: "Les Retrou­vailles", text: "Surtout des retrouvailles. Le lien, c'est ici." },
  cartons: { name: "Les Cartons", text: "Surtout des déménagements. Le scotch n'a plus de secret." },
  comete: { name: "La Comète", text: "Un seul passage cette année, mais on l'a vu." },
  touche: { name: "Touche-à-tout", text: "Un peu de tout : aucun type ne résume cette année." }
};

// Fonds et encres des tuiles de la slide finale (reprises sur l'image).
const AL_TILE_COLORS = [
  ["#ff5a1f", "#0b1440"], ["#ff4d8d", "#2b0015"], ["#c8f53b", "#0c2a1e"],
  ["#fff4d6", "#1f3bff"], ["#ffd21f", "#2a0a4a"], ["#1f3bff", "#ffffff"]
];

const almanarcModal = document.getElementById("almanarc-modal");
const almanarcStory = document.getElementById("almanarc-story");
const almanarcStage = document.getElementById("almanarc-stage");
const almanarcBars = document.getElementById("almanarc-bars");
const almanarcCloseBtn = document.getElementById("almanarc-modal-close");
const almanarcPrevBtn = document.getElementById("almanarc-prev");
const almanarcNextBtn = document.getElementById("almanarc-next");
const almanarcOpenBtn = document.getElementById("almanarc-btn");

// Une slide est une fonction qui reconstruit son élément : réafficher une
// slide rejoue ses animations. `index` vaut -1 sur l'écran de couverture.
const almanarc = {
  year: new Date().getFullYear(),
  subjectId: null, // null = le groupe
  slides: [],
  index: -1,
  picking: false   // liste "quelqu'un d'autre" dépliée sur la couverture
};
let almanarcTimer = null;
let almanarcStartedAt = 0;
let almanarcRemaining = 0;

/* ---------- petits outils ---------- */

function alNode(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === "style") node.style.cssText = value;
    else if (key === "onclick") node.addEventListener("click", value);
    else node.setAttribute(key, value);
  }
  node.append(...children.flat().filter(c => c !== null && c !== undefined && c !== false));
  return node;
}

function alSvg(tag, attrs = {}, ...children) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  node.append(...children);
  return node;
}

// Texte animé à l'arrivée de la slide, `delay` en secondes.
function alIn(tag, className, delay, ...children) {
  return alNode(tag, { class: `${className} al-in`, style: `animation-delay:${delay}s` }, ...children);
}

function alSlide(kind, decos, ...body) {
  return alNode("section", { class: `al-slide al-s-${kind}` }, decos, alNode("div", { class: "al-body" }, ...body));
}

const alPlural = (count, one, many) => (count > 1 ? many : one);
const alDate = date => date.toLocaleDateString("fr-FR", { day: "numeric", month: "long" });

function alJoin(names) {
  return names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} et ${names.at(-1)}`;
}

function alTypeWords(type, count) {
  return AL_TYPE_WORDS[type] ? alPlural(count, ...AL_TYPE_WORDS[type]) : type;
}

/* ---------- morceaux de slides ---------- */

function alHistoryBars(history, year) {
  const max = Math.max(...history.map(h => h.count), 1);
  return [
    alNode("div", { class: "al-years", "aria-hidden": "true" },
      history.map(h => alNode("b", {
        class: h.year === year ? "current" : "",
        style: `height:${Math.max(1, h.count / max * 100)}%`
      }))),
    alNode("div", { class: "al-axis" }, alNode("span", {}, `${history[0].year}`), alNode("span", {}, `${year}`))
  ];
}

// Classement par paliers : les ex-aequo sont regroupés plutôt que départagés,
// et le rang suit la numérotation "compétition" (1, 2, 3, 3… puis 9).
function alPodium(entries, max, total) {
  const groups = [];
  for (const entry of entries) {
    const last = groups.at(-1);
    if (last && last.count === entry.count) last.people.push(entry.person);
    else groups.push({ count: entry.count, people: [entry.person] });
  }

  let above = 0;
  return groups.slice(0, 3).map((group, i) => {
    const rank = above + 1;
    above += group.people.length;
    const alone = group.people.length === 1;
    const extra = group.people.length - 8;
    return alIn("div", "al-rank", .3 + i * .2,
      alNode("span", { class: "al-n" }, `${rank}`),
      alNode("div", {},
        alNode("p", { class: "al-name", "data-fit": true },
          alone ? group.people[0].nom : `${group.people.length} ex æquo à ${group.count}`),
        alone
          ? alNode("div", { class: "al-bar", style: `width:${Math.max(18, group.count / max * 100)}%` },
              group.count === total ? `${group.count} / ${total}` : `${group.count}`)
          : alNode("div", { class: "al-tied" },
              group.people.slice(0, 8).map(p => alNode("span", { class: "al-chip" }, p.nom)),
              extra > 0 ? alNode("span", { class: "al-chip" }, `+${extra}`) : null)
      ));
  });
}

// Géométrie de la frise miniature, partagée entre le SVG et l'image partagée
// (repère de 400 de large, tronc à y = 100).
function alTimelineShapes(timeline) {
  const count = timeline.nodes.length;
  const step = count > 1 ? 360 / (count - 1) : 0;
  const x = i => (count > 1 ? 20 + i * step : 200);
  return {
    nodes: timeline.nodes.map((node, i) => ({
      x: x(i),
      r: Math.min(2 + Math.sqrt(node.size) * 3.6, count > 1 ? Math.max(3, step * .4) : 16)
    })),
    arcs: timeline.arcs.map(arc => {
      const above = arc.rank % 2 === 0;
      const level = Math.floor(arc.rank / 2) % 4;
      const rx = (x(arc.to) - x(arc.from)) / 2;
      return {
        personId: arc.personId,
        color: people.find(p => p.id === arc.personId)?.couleur || "#fff",
        from: x(arc.from),
        to: x(arc.to),
        rx,
        ry: Math.min(rx * (1.15 - level * .17), (above ? 86 : 66) - level * 9),
        above
      };
    })
  };
}

function alTimelineSvg(timeline) {
  const shapes = alTimelineShapes(timeline);
  return alSvg("svg", { class: "al-frise", viewBox: "0 10 400 162", role: "img", "aria-label": "Les évènements de l'année, reliés par un arc par personne" },
    ...shapes.arcs.map((a, i) => {
      const path = alSvg("path", {
        pathLength: 1,
        stroke: a.color,
        d: `M${a.from} 100 A${a.rx} ${a.ry} 0 0 ${a.above ? 1 : 0} ${a.to} 100`
      });
      path.style.animationDelay = `${.6 + Math.min(i, 30) * .08}s`;
      return path;
    }),
    ...shapes.nodes.map((n, i) => {
      const dot = alSvg("circle", { cx: n.x, cy: 100, r: n.r });
      dot.style.animationDelay = `${.5 + Math.min(i, 20) * .1}s`;
      return dot;
    }));
}

function alConfetti() {
  const colors = ["#d7ff3a", "#ff4d8d", "#ff5a1f", "#ffd21f", "#4dd8ff", "#fff"];
  return alNode("div", { class: "al-deco al-confetti", "aria-hidden": "true" },
    Array.from({ length: 44 }, (_, i) => alNode("i", {
      style: `left:${(i * 37) % 100}%;top:${(i * 61) % 100}%;background:${colors[i % colors.length]};` +
        `animation-duration:${4 + (i % 5)}s;animation-delay:${-(i % 9) * .7}s;` +
        (i % 3 === 0 ? "border-radius:50%;" : i % 3 === 1 ? "height:1cqw;" : "")
    })));
}

/* ---------- les slides ---------- */

function alCountSlide(stats) {
  const current = stats.year === new Date().getFullYear();
  const best = stats.bestOther;
  const before = `${stats.previousCount} en ${stats.year - 1}`;
  let foot;
  if (!best) foot = "La première année de la frise.";
  else if (stats.totalEvents > best.count) foot = `Record absolu de la frise. L'ancien était à ${best.count}, et ${before}.`;
  else if (stats.totalEvents === best.count) foot = `Record égalé, celui de ${best.year}. ${before}.`;
  else foot = `${before}. Le record reste à ${best.count}, en ${best.year}.`;

  return () => alSlide("count",
    alNode("div", { class: "al-deco al-rings" }),
    alIn("p", "al-kicker", 0, current ? "Cette année, le groupe a empilé" : `En ${stats.year}, le groupe a empilé`),
    alNode("p", { class: "al-display al-big al-pop", style: "animation-delay:.3s" }, `${stats.totalEvents}`),
    alIn("p", "al-display al-word", .6, alPlural(stats.totalEvents, "évènement", "évènements")),
    stats.history.length > 1 ? alHistoryBars(stats.history, stats.year) : null,
    alIn("p", "al-foot", 1.3, foot));
}

function alPersonCountSlide(person, stats, self) {
  const max = stats.types[0].count;
  const busiest = stats.months.indexOf(Math.max(...stats.months));
  return () => alSlide("count",
    alNode("div", { class: "al-deco al-rings" }),
    alIn("p", "al-kicker", 0, self ? `Ton ${stats.year}, c'est` : `${person.nom}, en ${stats.year}, c'est`),
    alNode("p", { class: "al-display al-big al-pop", style: "animation-delay:.3s" }, `${stats.totalEvents}`),
    alIn("p", "al-display al-word", .6, alPlural(stats.totalEvents, "évènement", "évènements")),
    alIn("p", "al-center", .9, alNode("span", { class: "al-chip" },
      stats.rank === 1 ? "1re place du groupe" : `${stats.rank}e place du groupe`)),
    alNode("div", { class: "al-types" }, stats.types.map((t, i) =>
      alIn("div", "al-type", 1 + i * .15,
        alNode("span", {}, `${t.count} ${alTypeWords(t.type, t.count)}`),
        alNode("b", { style: `width:${t.count / max * 100}%` })))),
    stats.totalEvents > 1 && stats.months[busiest] > 1
      ? alIn("p", "al-foot", 1.5, `Mois le plus chargé : ${AL_MONTHS[busiest]}.`)
      : null);
}

function alBillSlide(stats, subtitle) {
  // Au-delà de 6 concerts, les 4 les plus suivis font les têtes d'affiche et
  // tous les autres restent listés en petit dessous, comme sur un festival.
  const all = stats.concerts;
  const headliners = all.length > 6
    ? [...all].sort((a, b) => b.count - a.count).slice(0, 4).sort((a, b) => a.date - b.date)
    : all;
  const others = all.filter(c => !headliners.includes(c));
  const venue = stats.topVenue;
  const band = venue ? `${venue.venue}, la salle de l'année ✦ ${venue.count} passages ✦\u00a0` : null;
  return () => alSlide("bill", null,
    alIn("p", "al-kicker", 0, `${all.length} ${alPlural(all.length, "concert", "concerts")}. Voici l'affiche.`),
    alIn("h2", "al-display", .15, subtitle, alNode("br"), `${stats.year}`),
    alNode("div", { class: "al-bill" },
      headliners.map((c, i) => alIn("div", "al-act", .3 + i * .15,
        alNode("strong", { "data-fit": true, style: `font-size:${c.artist.length > 16 ? 9 : 12}cqw` }, c.artist),
        alNode("small", {}, [c.venue, alDate(c.date)].filter(Boolean).join(" · ")))),
      others.length ? alIn("p", "al-others", 1, others.map(c => c.artist).join(" ✦ ")) : null),
    band ? alNode("div", { class: "al-marquee" }, alNode("div", {}, band), alNode("div", { "aria-hidden": "true" }, band)) : null);
}

function alTripSlide(stats, kicker) {
  const shown = stats.voyages.slice(0, 5);
  const hidden = stats.voyages.length - shown.length;
  const allDated = stats.voyages.every(v => v.days !== null);
  const total = stats.voyages.reduce((sum, v) => sum + (v.days || 0), 0);
  return () => alSlide("trip",
    alNode("div", { class: "al-deco al-orbit" }),
    alIn("p", "al-kicker", 0, kicker),
    alIn("h2", "al-display", .15, "Les valises"),
    shown.map((v, i) => alIn("div", "al-ticket", .35 + i * .18,
      alNode("strong", { "data-fit": true }, v.titre),
      alNode("small", {}, [alDate(v.date), v.days ? `${v.days} ${alPlural(v.days, "jour", "jours")}` : null].filter(Boolean).join(" · ")))),
    hidden > 0 ? alNode("p", { class: "al-kicker" }, `et ${hidden} autres`) : null,
    allDated ? alIn("p", "al-foot", 1.2, `${total} ${alPlural(total, "jour", "jours")} ailleurs.`) : null);
}

function alCrowdSlide(stats) {
  const { event, count } = stats.biggest;
  const present = people.filter(p => event.personnesTaguees.includes(p.id));
  const fresh = new Set(stats.newcomers.map(p => p.id));
  const shown = present.slice(0, 14);
  const size = event.titre.length <= 12 ? 29 : event.titre.length <= 24 ? 19 : 13;
  const news = stats.newcomers.length > 4
    ? `${stats.newcomers.length} nouvelles têtes sur la frise`
    : stats.newcomers.length
      ? `${alJoin(stats.newcomers.map(p => p.nom))} : ${alPlural(stats.newcomers.length, "nouvelle tête", "nouvelles têtes")} sur la frise`
      : null;
  return () => alSlide("crowd",
    alNode("div", { class: "al-deco al-sun" }),
    alIn("p", "al-display al-q", 0, "Votre plus gros rassemblement, c'était…"),
    alIn("div", "al-answer", 1.6,
      alNode("h2", { class: "al-display", "data-fit": true, style: `font-size:${size}cqw` }, event.titre),
      alNode("p", { class: "al-kicker" }, `${alDate(event.date)} · ${count} personnes`)),
    alNode("div", { class: "al-crowd" },
      shown.map((p, i) => alNode("span", { class: "al-chip al-pop", style: `animation-delay:${2 + i * .1}s` },
        fresh.has(p.id) ? `${p.nom} ✦` : p.nom)),
      present.length > shown.length ? alNode("span", { class: "al-chip" }, `+${present.length - shown.length}`) : null),
    news ? alIn("p", "al-foot", 3.4, `✦ ${news}`) : null);
}

function alWaves() {
  return alSvg("svg", { class: "al-deco al-waves", viewBox: "0 0 400 160", preserveAspectRatio: "none", "aria-hidden": "true" },
    alSvg("path", { fill: "#ff4d8d", d: "M0 70 Q50 20 100 70 T200 70 T300 70 T400 70 V160 H0Z" }),
    alSvg("path", { fill: "#d7ff3a", d: "M0 115 Q50 75 100 115 T200 115 T300 115 T400 115 V160 H0Z" }));
}

function alRankSlide(stats) {
  return () => alSlide("rank", alWaves(),
    alIn("p", "al-kicker", 0, `${stats.ranking.length} personnes sur ${stats.peopleCount} ont fait ${stats.year}.`),
    alIn("h2", "al-display", .15, "Les plus", alNode("br"), "présents"),
    alPodium(stats.ranking, stats.ranking[0].count, stats.totalEvents));
}

function alMatesSlide(person, stats, self) {
  return () => alSlide("rank", alWaves(),
    alIn("p", "al-kicker", 0, self ? "Ceux et celles que tu as le plus croisés." : `Avec qui ${person.nom} a passé l'année.`),
    alIn("h2", "al-display", .15, self ? "Tes mates" : "Ses mates"),
    alPodium(stats.topMates, stats.totalEvents, stats.totalEvents));
}

function alProfileSlide(person, stats, self) {
  const profile = AL_PROFILES[stats.profile];
  const mate = stats.topMates[0];
  const stat = (value, label) => alNode("div", {}, alNode("b", {}, value), label);
  return () => alSlide("profile", null,
    alIn("p", "al-kicker", 0, self ? `Ton profil ${stats.year} :` : `${person.nom}, profil ${stats.year} :`),
    alIn("h2", "al-display", .2, profile.name),
    alNode("div", { class: "al-shape al-pop", style: "animation-delay:.6s" },
      alSvg("svg", { viewBox: "-100 -100 200 200", "aria-hidden": "true" },
        alSvg("circle", { r: 96, fill: "#ff4d8d" }),
        alSvg("path", { fill: "#4b1df2", d: "M0 -92 L80 46 L-80 46Z" }),
        alSvg("rect", { x: -40, y: -40, width: 80, height: 80, fill: "#c8f53b", transform: "rotate(45)" }),
        alSvg("circle", { r: 24, fill: "#2a0a4a" }))),
    alIn("p", "al-kicker", .9, profile.text),
    alIn("div", "al-stats", 1.1,
      stat(`${stats.totalEvents}`, alPlural(stats.totalEvents, "évènement", "évènements")),
      stat(stats.rank === 1 ? "1re" : `${stats.rank}e`, "place du groupe"),
      mate ? stat(`${mate.count}/${stats.totalEvents}`, `avec ${mate.person.nom}`) : null));
}

// Contenu de la slide finale, commun à l'écran et à l'image partagée.
function alFinale(stats, person) {
  const best = stats.bestOther;
  const record = !person && best && stats.totalEvents > best.count;
  const current = stats.year === new Date().getFullYear();
  const tiles = [];
  const add = (value, label) => tiles.push({ value, label });
  const concerts = stats.concerts.length;
  const concertTile = () => concerts && add(`${concerts}`, alPlural(concerts, "concert", "concerts"));
  const voyageTile = () => stats.voyages.length && add(`${stats.voyages.length}`, alPlural(stats.voyages.length, "voyage", "voyages"));

  if (person) {
    concertTile();
    voyageTile();
    if (stats.topMates[0]) add(`×${stats.topMates[0].count}`, `avec ${stats.topMates[0].person.nom}`);
    add(stats.rank === 1 ? "1re" : `${stats.rank}e`, "place du groupe");
    if (stats.topVenue) add(`×${stats.topVenue.count}`, stats.topVenue.venue);
    add(`${stats.topMates.length}`, alPlural(stats.topMates.length, "mate croisé", "mates croisés"));
  } else {
    const [first, second, third] = stats.ranking;
    if (stats.biggest) add(`${stats.biggest.count}`, stats.biggest.event.titre);
    concertTile();
    if (stats.topVenue) add(`×${stats.topVenue.count}`, stats.topVenue.venue);
    if (first && first.count > (second?.count || 0)) add(`${first.count}/${stats.totalEvents}`, first.person.nom);
    if (second && first.count > second.count && second.count > (third?.count || 0)) add("n°2", second.person.nom);
    if (stats.newcomers.length) {
      add(`+${stats.newcomers.length}`, stats.newcomers.length > 2 ? "nouvelles têtes" : alJoin(stats.newcomers.map(p => p.nom)));
    }
    voyageTile();
    add(`${stats.ranking.length}/${stats.peopleCount}`, "personnes présentes");
  }

  let caption = person ? `L'année de ${person.nom} en arcs.` : "Votre année en arcs.";
  if (!person && stats.biggest) caption = `Votre année en arcs. Le gros point : ${stats.biggest.event.titre}.`;

  return {
    year: stats.year,
    subtitle: person ? person.nom : null,
    total: stats.totalEvents,
    ring: record ? "RECORD DE LA FRISE ✦ RECORD ✦" : `ÉVÈNEMENTS ✦ EN ${stats.year} ✦`,
    band: current ? `Rendez-vous en ${stats.year + 1}` : `Souvenirs de ${stats.year}`,
    caption,
    tiles: tiles.slice(0, 6),
    timeline: stats.timeline
  };
}

function alFinalSlide(finale) {
  const band = `${finale.band} ✦ `;
  return () => {
    const share = alNode("button", { type: "button", class: "al-share" }, "Partager l'image");
    share.addEventListener("click", () => shareAlmanarc(finale, share));
    return alSlide("final",
      [alNode("div", { class: "al-deco al-burst" }), alConfetti()],
      alNode("h2", { class: "al-display al-pop" }, "Almanarc"),
      alNode("div", { class: "al-yearline" },
        alIn("p", "al-display", .2, `${finale.year}`),
        alNode("div", { class: "al-sticker al-pop", style: "animation-delay:.6s" },
          alSvg("svg", { viewBox: "-60 -60 120 120", "aria-hidden": "true" },
            alSvg("circle", { r: 58, fill: "#ffd21f" }),
            alSvg("circle", { r: 35, fill: "#fff" }),
            alSvg("path", { id: "al-ring", fill: "none", d: "M0 -43 A43 43 0 1 1 -0.1 -43" }),
            alSvg("text", { "font-weight": 700, "font-size": 11.5, fill: "#24067a" },
              alSvg("textPath", { href: "#al-ring", textLength: 266 }, finale.ring))),
          alNode("b", {}, `${finale.total}`))),
      finale.subtitle ? alNode("p", { class: "al-display al-who", "data-fit": true }, finale.subtitle) : null,
      alTimelineSvg(finale.timeline),
      alIn("p", "al-caption", 1.2, finale.caption),
      alNode("div", { class: "al-tiles" }, finale.tiles.map((tile, i) => {
        const [bg, fg] = AL_TILE_COLORS[i];
        const tilt = [-3, 2, -2, 2, -2, 3][i];
        return alNode("div", { class: "al-pop", style: `--tilt:${tilt}deg;background:${bg};color:${fg};animation-delay:${1.3 + i * .15}s` },
          alNode("b", {}, tile.value), tile.label);
      })),
      alNode("div", { class: "al-tape" }, alNode("div", {}, band.repeat(2)), alNode("div", { "aria-hidden": "true" }, band.repeat(2))),
      share);
  };
}

function alEmptySlide(message) {
  return () => alSlide("empty", null, alNode("p", { class: "al-display al-q" }, message));
}

function alBuildSlides() {
  const { year, subjectId } = almanarc;
  const person = people.find(p => p.id === subjectId);

  if (!person) {
    const stats = computeAlmanarcGroupe(year);
    if (stats.totalEvents === 0) return [alEmptySlide(`Rien à raconter pour ${year}.`)];
    return [
      alCountSlide(stats),
      stats.concerts.length ? alBillSlide(stats, "La bande-son") : null,
      stats.voyages.length > 1 ? alTripSlide(stats, "Le groupe a pris le large.") : null,
      stats.biggest && stats.biggest.count >= 3 ? alCrowdSlide(stats) : null,
      stats.ranking.length > 1 ? alRankSlide(stats) : null,
      alFinalSlide(alFinale(stats, null))
    ].filter(Boolean);
  }

  const self = person.id === getCurrentPersonId();
  const stats = computeAlmanarcPersonne(person.id, year);
  if (stats.totalEvents === 0) return [alEmptySlide(`Rien à raconter pour ${person.nom} en ${year}.`)];
  return [
    alPersonCountSlide(person, stats, self),
    stats.concerts.length ? alBillSlide(stats, self ? "Ta bande-son" : "Sa bande-son") : null,
    stats.voyages.length ? alTripSlide(stats, self ? "Tu as pris le large." : `${person.nom} a pris le large.`) : null,
    stats.topMates.length ? alMatesSlide(person, stats, self) : null,
    alProfileSlide(person, stats, self),
    alFinalSlide(alFinale(stats, person))
  ].filter(Boolean);
}

/* ---------- couverture ---------- */

function alCoverSlide() {
  const years = [...new Set([...availableYears(), new Date().getFullYear()])].sort((a, b) => a - b);
  const at = years.indexOf(almanarc.year);
  const me = people.find(p => p.id === getCurrentPersonId());

  const yearButton = (step, label, text) => alNode("button", {
    type: "button", class: "al-year-step", "aria-label": label,
    disabled: years[at + step] === undefined,
    onclick: () => { almanarc.year = years[at + step]; alShowCover(); }
  }, text);
  const choice = (label, subjectId, primary) => alNode("button", {
    type: "button", class: `al-choice${primary ? " on" : ""}`,
    onclick: () => alStart(subjectId)
  }, label);

  const choices = almanarc.picking
    ? alNode("div", { class: "al-people" },
        people.map(p => alNode("button", { type: "button", class: "al-chip", onclick: () => alStart(p.id) }, `${p.avatar} ${p.nom}`)),
        alNode("button", { type: "button", class: "al-chip al-back", onclick: () => { almanarc.picking = false; alShowCover(); } }, "← Retour"))
    : alNode("div", { class: "al-choices al-in", style: "animation-delay:.5s" },
        choice("Le groupe", null, true),
        me ? choice(`Moi (${me.nom})`, me.id) : null,
        alNode("button", { type: "button", class: "al-choice", onclick: () => { almanarc.picking = true; alShowCover(); } }, "Quelqu'un d'autre"));

  const arc = (color, d, delay) => alSvg("path", { pathLength: 1, stroke: color, d, style: `animation-delay:${delay}s` });
  return alSlide("cover",
    alSvg("svg", { class: "al-deco al-arcs", viewBox: "0 0 200 400", "aria-hidden": "true" },
      arc("#ff4d8d", "M180 20 A90 90 0 0 0 180 200", 0),
      arc("#d7ff3a", "M180 80 A120 120 0 0 0 180 320", .3),
      arc("#ff5a1f", "M180 160 A60 60 0 0 0 180 280", .6)),
    alIn("p", "al-kicker", 0, "Arcmates présente"),
    alIn("h1", "al-display", .1, "Alma", alNode("br"), "narc"),
    alNode("div", { class: "al-year-row al-pop", style: "animation-delay:.3s" },
      yearButton(-1, "Année précédente", "‹"),
      alNode("p", { class: "al-display al-year" }, `${almanarc.year}`),
      yearButton(1, "Année suivante", "›")),
    choices);
}

/* ---------- lecteur ---------- */

function alStopTimer() {
  clearTimeout(almanarcTimer);
  almanarcTimer = null;
}

// Pas d'avance automatique si le système demande de réduire les animations,
// ni sur la dernière slide.
function alSchedule(ms) {
  alStopTimer();
  almanarcRemaining = ms;
  almanarcStartedAt = performance.now();
  if (REDUCED_MOTION || almanarc.index < 0 || almanarc.index >= almanarc.slides.length - 1) return;
  almanarcTimer = setTimeout(() => alShow(almanarc.index + 1), ms);
}

// Réduit ce qui déborde : d'abord les mots trop larges, puis la slide entière
// si elle est trop haute. Animations coupées le temps de la mesure (leurs
// translations fausseraient les hauteurs).
function alFit(slide) {
  slide.classList.add("al-measuring");
  for (const el of slide.querySelectorAll("[data-fit]")) {
    el.style.fontSize = el.dataset.size ?? el.style.fontSize;
    el.dataset.size = el.style.fontSize;
    let size = parseFloat(getComputedStyle(el).fontSize);
    while (el.scrollWidth > el.clientWidth + 1 && size > 10) {
      size *= .92;
      el.style.fontSize = `${size}px`;
    }
  }
  const body = slide.querySelector(".al-body");
  body.style.cssText = "";
  if (body.scrollHeight > body.clientHeight + 6) {
    const height = body.scrollHeight;
    const scale = body.clientHeight / height;
    body.style.cssText = `flex:none;height:${height}px;transform:scale(${scale});transform-origin:top center`;
  }
  slide.classList.remove("al-measuring");
}

function alMount(slide) {
  almanarcStage.replaceChildren(slide);
  alFit(slide);
}

function alRenderBars() {
  almanarcBars.replaceChildren(...(almanarc.index < 0 ? [] : almanarc.slides.map((_, i) =>
    alNode("span", { class: i < almanarc.index ? "done" : i === almanarc.index ? "current" : "" }, alNode("i")))));
}

function alShowCover() {
  alStopTimer();
  almanarc.index = -1;
  almanarcStory.classList.remove("al-paused");
  alRenderBars();
  alMount(alCoverSlide());
  almanarcPrevBtn.disabled = true;
  almanarcNextBtn.disabled = false;
}

// Aller avant la première slide ramène à la couverture.
function alShow(index) {
  if (index < 0) return alShowCover();
  if (index >= almanarc.slides.length) return;
  almanarc.index = index;
  almanarcStory.classList.remove("al-paused");
  alRenderBars();
  alMount(almanarc.slides[index]());
  almanarcPrevBtn.disabled = false;
  almanarcNextBtn.disabled = index === almanarc.slides.length - 1;
  alSchedule(ALMANARC_DURATION_MS);
}

function alStart(subjectId) {
  almanarc.subjectId = subjectId;
  almanarc.picking = false;
  almanarc.slides = alBuildSlides();
  alShow(0);
  almanarcCloseBtn.focus();
}

function alNext() {
  if (almanarc.index < 0) alStart(null);
  else alShow(almanarc.index + 1);
}

function alPrev() {
  if (almanarc.index >= 0) alShow(almanarc.index - 1);
}

// `year` vient d'un lien direct ; une année sans rien à montrer est ignorée.
function openAlmanarc(year) {
  closeDrawer();
  const current = new Date().getFullYear();
  almanarc.year = availableYears().includes(year) ? year : current;
  almanarc.picking = false;
  almanarcModal.classList.remove("hidden");
  alShowCover();
  almanarcCloseBtn.focus();
  // Les mesures de alFit() dépendent de la police : on recale à son arrivée.
  document.fonts?.load("400 40px Anton").then(() => {
    const slide = almanarcStage.firstElementChild;
    if (slide) alFit(slide);
  }).catch(() => {});
}

function closeAlmanarc() {
  alStopTimer();
  almanarcModal.classList.add("hidden");
  almanarcStage.replaceChildren();
  // Sinon un rechargement de la page rouvrirait l'Almanarc.
  if (parseAlmanarcHash(location.hash)) history.replaceState(null, "", location.pathname + location.search);
}

function openAlmanarcFromHash() {
  const link = parseAlmanarcHash(location.hash);
  if (link && people.length) openAlmanarc(link.year);
}

/* ---------- gestes et clavier ---------- */

// Maintenir = pause ; glisser ou toucher = naviguer (le tiers gauche recule).
// Sur la couverture, seuls les boutons agissent.
let almanarcPointer = null;

almanarcStage.addEventListener("pointerdown", event => {
  if (event.target.closest("button") || almanarc.index < 0) return;
  almanarcPointer = { x: event.clientX, y: event.clientY, at: performance.now() };
  almanarcRemaining -= almanarcPointer.at - almanarcStartedAt;
  alStopTimer();
  almanarcStory.classList.add("al-paused");
});

function alResume() {
  almanarcStory.classList.remove("al-paused");
  alSchedule(Math.max(almanarcRemaining, 0));
}

almanarcStage.addEventListener("pointerup", event => {
  if (!almanarcPointer) return;
  const { x, y, at } = almanarcPointer;
  almanarcPointer = null;
  const dx = event.clientX - x;
  if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(event.clientY - y)) {
    alResume();
    dx < 0 ? alNext() : alPrev();
    return;
  }
  if (performance.now() - at > 250) return alResume();
  alResume();
  const box = almanarcStage.getBoundingClientRect();
  event.clientX - box.left < box.width / 3 ? alPrev() : alNext();
});

almanarcStage.addEventListener("pointercancel", () => {
  if (!almanarcPointer) return;
  almanarcPointer = null;
  alResume();
});

document.addEventListener("keydown", event => {
  if (almanarcModal.classList.contains("hidden")) return;
  if (event.key === "ArrowRight") alNext();
  else if (event.key === "ArrowLeft") alPrev();
  else if (event.key === "Escape") closeAlmanarc();
});

window.addEventListener("resize", () => {
  const slide = almanarcStage.firstElementChild;
  if (slide) alFit(slide);
});

almanarcOpenBtn.addEventListener("click", () => openAlmanarc());
// Lien direct, à l'arrivée sur la page ou collé dans un onglet déjà ouvert.
booted.then(openAlmanarcFromHash);
window.addEventListener("hashchange", openAlmanarcFromHash);
almanarcCloseBtn.addEventListener("click", closeAlmanarc);
almanarcPrevBtn.addEventListener("click", alPrev);
almanarcNextBtn.addEventListener("click", alNext);

/* ---------- image à partager ---------- */

function alDrawImage(finale) {
  const width = 1080, height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  const display = size => `400 ${size}px Anton, Impact, sans-serif`;
  const body = size => `700 ${size}px "Space Grotesk", system-ui, sans-serif`;

  // Texte centré, réduit s'il dépasse `max`.
  const text = (value, x, y, font, size, color, max = width - 100) => {
    ctx.font = font(size);
    const measured = ctx.measureText(value).width;
    if (measured > max) ctx.font = font(size * max / measured);
    ctx.fillStyle = color;
    ctx.fillText(value, x, y);
  };
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = "#24067a";
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = "rgba(255,255,255,.07)";
  for (let angle = 0; angle < 360; angle += 15) {
    ctx.beginPath();
    ctx.moveTo(width / 2, 700);
    ctx.arc(width / 2, 700, 1900, angle * Math.PI / 180, (angle + 7) * Math.PI / 180);
    ctx.fill();
  }

  [["#ff5a1f", 18], ["#ff4d8d", 9], ["#d7ff3a", 0]].forEach(([color, offset]) =>
    text("ALMANARC", width / 2 + offset, 250 + offset, display, 250, color, 960));
  text(`${finale.year}`, 420, 560, display, 320, "#fff", 620);

  ctx.fillStyle = "#ffd21f";
  ctx.beginPath();
  ctx.arc(880, 440, 135, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#24067a";
  text(`${finale.total}`, 880, 495, display, 160, "#24067a", 200);
  if (finale.subtitle) text(finale.subtitle.toUpperCase(), width / 2, 680, display, 100, "#ffd21f");

  const shapes = alTimelineShapes(finale.timeline);
  const scale = 2.4, originX = (width - 400 * scale) / 2, trunkY = 920;
  ctx.lineWidth = 9;
  ctx.lineCap = "round";
  for (const a of shapes.arcs) {
    ctx.strokeStyle = a.color;
    ctx.beginPath();
    ctx.ellipse(originX + (a.from + a.rx) * scale, trunkY, a.rx * scale, a.ry * scale, 0,
      Math.PI, Math.PI * 2, !a.above);
    ctx.stroke();
  }
  ctx.fillStyle = "#fff";
  for (const n of shapes.nodes) {
    ctx.beginPath();
    ctx.arc(originX + n.x * scale, trunkY, n.r * scale, 0, Math.PI * 2);
    ctx.fill();
  }
  text(finale.caption, width / 2, 1170, body, 38, "#fff");

  finale.tiles.forEach((tile, i) => {
    const [bg, fg] = AL_TILE_COLORS[i];
    const x = 60 + (i % 3) * 330;
    const y = 1230 + Math.floor(i / 3) * 220;
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, 300, 190);
    text(tile.value.toUpperCase(), x + 150, y + 108, display, 100, fg, 270);
    text(tile.label, x + 150, y + 160, body, 34, fg, 270);
  });

  ctx.fillStyle = "#d7ff3a";
  ctx.fillRect(0, 1710, width, 120);
  text(`${finale.band} ✦`.toUpperCase(), width / 2, 1794, display, 76, "#24067a");
  text("Arcmates", width / 2, 1890, body, 36, "#fff");
  return canvas;
}

// Partage natif quand le navigateur accepte les fichiers (téléphone), sinon
// téléchargement de l'image.
async function shareAlmanarc(finale, button) {
  button.disabled = true;
  try {
    await Promise.all(["400 100px Anton", '700 40px "Space Grotesk"']
      .map(font => document.fonts?.load(font).catch(() => {})));
    const blob = await new Promise(resolve => alDrawImage(finale).toBlob(resolve, "image/png"));
    const name = `almanarc-${finale.year}${finale.subtitle ? `-${finale.subtitle}` : ""}.png`;
    const file = new File([blob], name, { type: "image/png" });

    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (err) {
        if (err.name === "AbortError") return; // partage annulé
      }
    }
    const url = URL.createObjectURL(blob);
    alNode("a", { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    console.error(err);
    button.textContent = "L'image n'a pas pu être créée";
  } finally {
    button.disabled = false;
  }
}
