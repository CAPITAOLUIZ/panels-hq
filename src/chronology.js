/* =========================================================================
   PANELS HQ — Canonical Comic Chronology & Reading Order Knowledge Base
   Helps automatically sort mixed comic folders (even when files have no year
   in their filename) into accurate chronological / reading order!
   ========================================================================= */

export function normalizeForMatch(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Curated canonical reading-order reference (PT-BR & EN).
 * Each entry provides:
 * - match: normalized substrings (longest match wins!)
 * - year, month, canonRank (sub-ordering within same year)
 * - publisher, era (human-readable reading phase)
 */
const CANONICAL_ARCS = [
  // ---------- DC COMICS & BATMAN / LIGA DA JUSTIÇA ----------
  { match: ['crise nas infinitas terras', 'crisis on infinite earths'], year: 1985, month: 4, canonRank: 10, publisher: 'DC Comics', era: 'DC: Crise nas Infinitas Terras' },
  { match: ['o cavaleiro das trevas', 'dark knight returns', 'batman cavaleiro das trevas'], year: 1986, month: 2, canonRank: 20, publisher: 'DC Comics', era: 'DC: Clássicos Anos 80' },
  { match: ['watchmen'], year: 1986, month: 9, canonRank: 30, publisher: 'DC Comics', era: 'DC: Clássicos Anos 80' },
  { match: ['batman ano um', 'batman year one', 'ano um'], year: 1987, month: 2, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Origens & Pós-Crise' },
  { match: ['o homem que ri', 'the man who laughs'], year: 1987, month: 8, canonRank: 20, publisher: 'DC Comics', era: 'Batman: Origens & Pós-Crise' },
  { match: ['a piada mortal', 'the killing joke', 'killing joke'], year: 1988, month: 3, canonRank: 30, publisher: 'DC Comics', era: 'Batman: Pós-Crise' },
  { match: ['morte em familia', 'death in the family'], year: 1988, month: 12, canonRank: 40, publisher: 'DC Comics', era: 'Batman: Pós-Crise' },
  { match: ['asilo arkham', 'arkham asylum'], year: 1989, month: 10, canonRank: 50, publisher: 'DC Comics', era: 'Batman: Pós-Crise' },
  { match: ['a morte do superman', 'death of superman'], year: 1992, month: 11, canonRank: 10, publisher: 'DC Comics', era: 'DC: Anos 90' },
  { match: ['a queda do morcego', 'knightfall'], year: 1993, month: 4, canonRank: 20, publisher: 'DC Comics', era: 'Batman: Anos 90' },
  { match: ['o longo dia das bruxas', 'long halloween'], year: 1996, month: 10, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Anos 90' },
  { match: ['o reino do amanha', 'kingdom come'], year: 1996, month: 5, canonRank: 20, publisher: 'DC Comics', era: 'DC: Clássicos' },
  { match: ['vitoria sombria', 'dark victory'], year: 1999, month: 11, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Anos 90' },
  { match: ['terra de ninguem', 'no man s land', 'no mans land'], year: 1999, month: 3, canonRank: 20, publisher: 'DC Comics', era: 'Batman: Anos 90' },
  { match: ['torre de babel', 'tower of babel'], year: 2000, month: 7, canonRank: 10, publisher: 'DC Comics', era: 'Liga da Justiça' },
  { match: ['batman silencio', 'batman hush', 'silencio'], year: 2002, month: 12, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Era Moderna' },
  { match: ['entre a foice e o martelo', 'red son'], year: 2003, month: 6, canonRank: 10, publisher: 'DC Comics', era: 'DC: Elseworlds' },
  { match: ['crise de identidade', 'identity crisis'], year: 2004, month: 6, canonRank: 10, publisher: 'DC Comics', era: 'DC: Rumo à Crise Infinita' },
  { match: ['sob o capuz vermelho', 'under the red hood', 'under the hood'], year: 2005, month: 2, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Era Moderna' },
  { match: ['grandes astros superman', 'all star superman'], year: 2005, month: 11, canonRank: 15, publisher: 'DC Comics', era: 'DC: Clássicos Modernos' },
  { match: ['crise infinita', 'infinite crisis'], year: 2005, month: 12, canonRank: 20, publisher: 'DC Comics', era: 'DC: Crise Infinita' },
  { match: ['batman e filho', 'batman and son'], year: 2006, month: 9, canonRank: 20, publisher: 'DC Comics', era: 'Batman: Fase Grant Morrison' },
  { match: ['a guerra dos aneis', 'sinestro corps war'], year: 2007, month: 6, canonRank: 10, publisher: 'DC Comics', era: 'Lanterna Verde: Geoff Johns' },
  { match: ['batman descanse em paz', 'batman rip', 'batman r i p'], year: 2008, month: 5, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Fase Grant Morrison' },
  { match: ['crise final', 'final crisis'], year: 2008, month: 7, canonRank: 20, publisher: 'DC Comics', era: 'DC: Crise Final' },
  { match: ['a batalha pelo manto', 'battle for the cowl'], year: 2009, month: 3, canonRank: 10, publisher: 'DC Comics', era: 'Batman: Pós-Crise Final' },
  { match: ['a noite mais densa', 'blackest night'], year: 2009, month: 7, canonRank: 20, publisher: 'DC Comics', era: 'Lanterna Verde: Geoff Johns' },
  { match: ['o dia mais claro', 'brightest day'], year: 2010, month: 4, canonRank: 10, publisher: 'DC Comics', era: 'DC: Pós-Noite Mais Densa' },
  { match: ['ponto de ignicao', 'flashpoint'], year: 2011, month: 5, canonRank: 10, publisher: 'DC Comics', era: 'DC: Ponto de Ignição' },
  { match: ['a corte das corujas', 'court of owls', 'noite das corujas'], year: 2011, month: 9, canonRank: 20, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['novos 52', 'new 52', 'os novos 52'], year: 2011, month: 9, canonRank: 25, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['a morte da familia', 'death of the family'], year: 2012, month: 10, canonRank: 20, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['injustica', 'injustice gods among us', 'injustice'], year: 2013, month: 1, canonRank: 10, publisher: 'DC Comics', era: 'DC: Injustiça' },
  { match: ['ano zero', 'zero year'], year: 2013, month: 6, canonRank: 15, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['guerra da trindade', 'trinity war'], year: 2013, month: 7, canonRank: 20, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['vilania eterna', 'forever evil'], year: 2013, month: 9, canonRank: 30, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['fim de jogo', 'batman endgame'], year: 2014, month: 10, canonRank: 20, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['guerra de darkseid', 'darkseid war'], year: 2015, month: 6, canonRank: 20, publisher: 'DC Comics', era: 'DC: Os Novos 52' },
  { match: ['dc renascimento', 'renascimento', 'dc rebirth', 'rebirth'], year: 2016, month: 5, canonRank: 10, publisher: 'DC Comics', era: 'DC: Renascimento' },
  { match: ['noites de trevas metal', 'dark nights metal'], year: 2017, month: 8, canonRank: 10, publisher: 'DC Comics', era: 'DC: Metal' },
  { match: ['cavaleiro branco', 'white knight'], year: 2017, month: 10, canonRank: 15, publisher: 'DC Comics', era: 'DC Black Label' },
  { match: ['relogio do juizo final', 'doomsday clock'], year: 2017, month: 11, canonRank: 20, publisher: 'DC Comics', era: 'DC: Renascimento' },
  { match: ['tres coringas', 'three jokers'], year: 2020, month: 8, canonRank: 10, publisher: 'DC Comics', era: 'DC Black Label' },
  { match: ['death metal', 'noites de trevas death metal'], year: 2020, month: 6, canonRank: 20, publisher: 'DC Comics', era: 'DC: Death Metal' },
  { match: ['crise sombria', 'dark crisis'], year: 2022, month: 6, canonRank: 10, publisher: 'DC Comics', era: 'DC: Fronteira Infinita' },
  { match: ['poder absoluto', 'absolute power'], year: 2024, month: 7, canonRank: 10, publisher: 'DC Comics', era: 'DC: Universo Absolute' },
  { match: ['absolute batman', 'absolute superman', 'absolute wonder woman'], year: 2024, month: 10, canonRank: 20, publisher: 'DC Comics', era: 'DC: Universo Absolute' },

  // ---------- MARVEL COMICS (VINGADORES, X-MEN, HOMEM-ARANHA, DEMOLIDOR) ----------
  { match: ['a saga da fenix negra', 'fenix negra', 'dark phoenix'], year: 1980, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Clássicos Anos 80' },
  { match: ['dias de um futuro esquecido', 'days of future past'], year: 1981, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Clássicos Anos 80' },
  { match: ['guerras secretas 1984', 'secret wars 1984', 'guerras secretas classica'], year: 1984, month: 5, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Clássicos Anos 80' },
  { match: ['a queda de murdock', 'born again'], year: 1986, month: 2, canonRank: 10, publisher: 'Marvel Comics', era: 'Demolidor: Frank Miller' },
  { match: ['a ultima cacada de kraven', 'kraven s last hunt', 'kravens last hunt'], year: 1987, month: 10, canonRank: 10, publisher: 'Marvel Comics', era: 'Homem-Aranha: Clássicos' },
  { match: ['desafio infinito', 'infinity gauntlet', 'manopla do infinito'], year: 1991, month: 7, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Saga do Infinito' },
  { match: ['guerra infinita 1992', 'infinity war 1992'], year: 1992, month: 6, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Saga do Infinito' },
  { match: ['o homem sem medo', 'man without fear'], year: 1993, month: 10, canonRank: 10, publisher: 'Marvel Comics', era: 'Demolidor: Origens' },
  { match: ['marvels'], year: 1994, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Clássicos Anos 90' },
  { match: ['a era do apocalipse', 'era do apocalipse', 'age of apocalypse'], year: 1995, month: 2, canonRank: 10, publisher: 'Marvel Comics', era: 'X-Men: Anos 90' },
  { match: ['ultimate homem aranha', 'ultimate spider man'], year: 2000, month: 10, canonRank: 10, publisher: 'Marvel Comics', era: 'Universo Ultimate' },
  { match: ['novos x men', 'new x men'], year: 2001, month: 7, canonRank: 10, publisher: 'Marvel Comics', era: 'X-Men: Fase Morrison' },
  { match: ['os supremos', 'the ultimates', 'ultimates'], year: 2002, month: 3, canonRank: 10, publisher: 'Marvel Comics', era: 'Universo Ultimate' },
  { match: ['surpreendentes x men', 'astonishing x men'], year: 2004, month: 5, canonRank: 10, publisher: 'Marvel Comics', era: 'X-Men: Era Moderna' },
  { match: ['guerra secreta', 'secret war'], year: 2004, month: 2, canonRank: 15, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['vingadores a queda', 'a queda', 'avengers disassembled'], year: 2004, month: 8, canonRank: 20, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['novos vingadores', 'new avengers'], year: 2005, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['dinastia m', 'house of m'], year: 2005, month: 6, canonRank: 20, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['aniquilacao', 'annihilation'], year: 2006, month: 3, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel Cósmica' },
  { match: ['planeta hulk', 'planet hulk'], year: 2006, month: 4, canonRank: 15, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['guerra civil ii', 'civil war ii', 'guerra civil 2'], year: 2016, month: 6, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Pós-Guerras Secretas' },
  { match: ['guerra civil', 'civil war'], year: 2006, month: 7, canonRank: 20, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['hulk contra o mundo', 'world war hulk'], year: 2007, month: 6, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['complexo de messias', 'messiah complex'], year: 2007, month: 10, canonRank: 20, publisher: 'Marvel Comics', era: 'X-Men: Trilogia Messias' },
  { match: ['invasao secreta', 'secret invasion'], year: 2008, month: 6, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['o velho logan', 'velho logan', 'old man logan'], year: 2008, month: 8, canonRank: 20, publisher: 'Marvel Comics', era: 'Wolverine: Clássicos' },
  { match: ['reinado sombrio', 'dark reign'], year: 2009, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['o cerco', 'siege'], year: 2010, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Bendis (2004–2010)' },
  { match: ['a essencia do medo', 'essencia do medo', 'fear itself'], year: 2011, month: 4, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Heroica' },
  { match: ['vingadores vs x men', 'avengers vs x men', 'avx'], year: 2012, month: 4, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Nova Marvel' },
  { match: ['homem aranha superior', 'superior spider man'], year: 2013, month: 1, canonRank: 10, publisher: 'Marvel Comics', era: 'Homem-Aranha: Era Moderna' },
  { match: ['era de ultron', 'age of ultron'], year: 2013, month: 3, canonRank: 15, publisher: 'Marvel Comics', era: 'Marvel: Nova Marvel' },
  { match: ['infinito', 'infinity'], year: 2013, month: 8, canonRank: 20, publisher: 'Marvel Comics', era: 'Marvel: Fase Hickman' },
  { match: ['pecado original', 'original sin'], year: 2014, month: 5, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Fase Hickman' },
  { match: ['aranhaverso', 'spider verse'], year: 2014, month: 11, canonRank: 20, publisher: 'Marvel Comics', era: 'Homem-Aranha: Era Moderna' },
  { match: ['guerras secretas', 'secret wars'], year: 2015, month: 5, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Fase Hickman' },
  { match: ['imperio secreto', 'secret empire'], year: 2017, month: 4, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Pós-Guerras Secretas' },
  { match: ['imortal hulk', 'immortal hulk'], year: 2018, month: 6, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Fresh Start' },
  { match: ['dinastia x', 'potencias de x', 'house of x', 'powers of x'], year: 2019, month: 7, canonRank: 10, publisher: 'Marvel Comics', era: 'X-Men: Era Krakoa' },
  { match: ['rei das trevas', 'king in black'], year: 2020, month: 12, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Venom / Simbiontes' },
  { match: ['dia do julgamento', 'judgment day'], year: 2022, month: 7, canonRank: 10, publisher: 'Marvel Comics', era: 'Marvel: Era Krakoa' },

  // ---------- VERTIGO / IMAGE / DARK HORSE / IDW / MANGÁ ----------
  { match: ['hellblazer', 'constantine'], year: 1988, month: 1, canonRank: 10, publisher: 'Vertigo', era: 'Vertigo: Clássicos' },
  { match: ['sandman'], year: 1989, month: 1, canonRank: 10, publisher: 'Vertigo', era: 'Vertigo: Clássicos' },
  { match: ['preacher'], year: 1995, month: 4, canonRank: 10, publisher: 'Vertigo', era: 'Vertigo: Clássicos' },
  { match: ['transmetropolitan'], year: 1997, month: 9, canonRank: 10, publisher: 'Vertigo', era: 'Vertigo: Clássicos' },
  { match: ['fabulas', 'fables'], year: 2002, month: 7, canonRank: 10, publisher: 'Vertigo', era: 'Vertigo: Anos 2000' },
  { match: ['y o ultimo homem', 'y the last man'], year: 2002, month: 9, canonRank: 20, publisher: 'Vertigo', era: 'Vertigo: Anos 2000' },
  { match: ['sin city'], year: 1991, month: 4, canonRank: 10, publisher: 'Dark Horse', era: 'Dark Horse: Clássicos' },
  { match: ['hellboy'], year: 1994, month: 3, canonRank: 10, publisher: 'Dark Horse', era: 'Mignolaverse' },
  { match: ['umbrella academy', 'academia umbrella'], year: 2007, month: 9, canonRank: 10, publisher: 'Dark Horse', era: 'Dark Horse: Modernos' },
  { match: ['spawn'], year: 1992, month: 5, canonRank: 10, publisher: 'Image Comics', era: 'Image: Fundação' },
  { match: ['invencivel', 'invincible'], year: 2003, month: 1, canonRank: 10, publisher: 'Image Comics', era: 'Image: Era Moderna' },
  { match: ['walking dead', 'os mortos vivos'], year: 2003, month: 10, canonRank: 20, publisher: 'Image Comics', era: 'Image: Era Moderna' },
  { match: ['kick ass'], year: 2008, month: 2, canonRank: 10, publisher: 'Image Comics', era: 'Image: Era Moderna' },
  { match: ['saga'], year: 2012, month: 3, canonRank: 10, publisher: 'Image Comics', era: 'Image: Era Moderna' },
  { match: ['locke key', 'locke and key'], year: 2008, month: 2, canonRank: 10, publisher: 'IDW Publishing', era: 'IDW: Clássicos' },
  { match: ['akira'], year: 1982, month: 12, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Clássicos' },
  { match: ['dragon ball'], year: 1984, month: 11, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Clássicos' },
  { match: ['berserk'], year: 1989, month: 8, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Seinen' },
  { match: ['one piece'], year: 1997, month: 7, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Shonen' },
  { match: ['vagabond'], year: 1998, month: 9, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Seinen' },
  { match: ['naruto'], year: 1999, month: 9, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Shonen' },
  { match: ['death note'], year: 2003, month: 12, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Suspense' },
  { match: ['attack on titan', 'shingeki no kyojin', 'ataque dos titas'], year: 2009, month: 9, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Moderno' },
  { match: ['jujutsu kaisen'], year: 2018, month: 3, canonRank: 10, publisher: 'Shueisha / Mangá', era: 'Mangá: Nova Geração' },
  { match: ['chainsaw man'], year: 2018, month: 12, canonRank: 20, publisher: 'Shueisha / Mangá', era: 'Mangá: Nova Geração' }
];

/**
 * Matches the longest/most specific canonical arc in the given text (filename + folder path).
 * Returns null if no known arc matches.
 */
export function lookupCanonicalArc(text) {
  const norm = ` ${normalizeForMatch(text)} `;
  let best = null;
  let bestLen = 0;

  for (const arc of CANONICAL_ARCS) {
    for (const kw of arc.match) {
      if (kw.length <= bestLen) continue;
      if (norm.includes(` ${kw} `)) {
        best = arc;
        bestLen = kw.length;
      }
    }
  }
  return best;
}
