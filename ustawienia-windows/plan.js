'use strict';
// Plan przebiegu Ustawień Windows (strona dla deweloperów, Developer Mode) i jego werdykt. Bez wywołań systemu: rozmiary
// okna, nazwy plików i ocena faktów zebranych na runnerze, testowane na każdym komputerze.

/** Szerokości okna, przy których robimy zrzuty (widoczna ramka okna, bez niewidocznej obwódki i cienia). */
const ROZMIARY = Object.freeze([Object.freeze({ szer: 1280, wys: 800 }), Object.freeze({ szer: 1600, wys: 1000 })]);

/** Stany okna przy każdej szerokości, w kolejności przebiegu. */
const STANY = Object.freeze(['01-wylaczony', '02-potwierdzenie', '03-wlaczony']);

/** Dodatkowy etap: domyślna zgoda administratora (UAC), tylko fakty i zrzut okna zgody, bez wpływu na werdykt. */
const ZGODA = Object.freeze({ szer: 1280, stan: '04-zgoda-administratora' });

/**
 * Rozdzielczości ekranu do próby, gdy ekran runnera jest za wąski na okno 1600 px (na obrazach Windows bywa 1024 x 768).
 * Pierwsza obsługiwana przez kartę ekranu wygrywa.
 */
const EKRANY = Object.freeze(['1920x1080', '1920x1200', '2560x1440', '1680x1050', '1600x1200', '1600x900']);

/** Wysokość paska zadań Windows 11 przy 100% i odstęp okna od krawędzi. */
const PASEK_ZADAN = 48;
const ODSTEP = 16;

/**
 * Położenie i rozmiar okna na ekranie `ekran` ({ szer, wys } w pikselach): okno na środku nad paskiem zadań; gdy ekran
 * jest mniejszy niż żądany rozmiar, okno jest przycięte do ekranu, a pole `przyciete` mówi o tym wprost.
 */
function rozmiarOkna({ szer, wys }, ekran) {
  const dostepnaWys = Math.max(1, ekran.wys - PASEK_ZADAN - 2 * ODSTEP);
  const s = Math.min(szer, ekran.szer);
  const w = Math.min(wys, dostepnaWys);
  return {
    zadane: { szer, wys },
    szer: s,
    wys: w,
    x: Math.max(0, Math.floor((ekran.szer - s) / 2)),
    y: Math.max(0, Math.floor((ekran.wys - PASEK_ZADAN - w) / 2)),
    przyciete: s !== szer || w !== wys,
  };
}

const nazwaZrzutu = (szer, stan) => `ustawienia-${szer}-${stan}.png`;
/** Tekst okna z drzewa dostępności (rodzaj, nazwa, identyfikator, położenie względem okna) obok zrzutu. */
const nazwaOpisu = (szer, stan) => `ustawienia-${szer}-${stan}.txt`;

/**
 * Werdykt: sukces tylko wtedy, gdy przy każdej szerokości przełącznik był wyłączony przed kliknięciem, pokazało się okno
 * potwierdzenia, po „Yes” tryb jest włączony w rejestrze i na przełączniku, okno ma szerokość z planu, a wszystkie trzy
 * zrzuty mają treść.
 * @param fakty fakty z main.js (przebiegi według szerokości)
 * @param rozmiarPliku (nazwa) => liczba bajtów albo 0, gdy pliku nie ma
 * @returns {{ kod: 0 | 1, powody: string[], uwagi: string[] }}
 */
function werdykt(fakty, rozmiarPliku) {
  const powody = [];
  const uwagi = [];
  if (!fakty || !fakty.przygotowanie) powody.push('brak przygotowania systemu');
  for (const { szer } of ROZMIARY) {
    const p = fakty && fakty.przebiegi && fakty.przebiegi[szer];
    if (!p) { powody.push(`${szer}: brak przebiegu`); continue; }
    for (const b of p.bledy || []) powody.push(`${szer}: ${b}`);
    if (p.przedPrzelaczeniem !== 'Off') powody.push(`${szer}: przed kliknięciem przełącznik w stanie ${p.przedPrzelaczeniem || 'nieznanym'}, nie Off`);
    if (!(p.przelaczenie && p.przelaczenie.dialog)) powody.push(`${szer}: nie pokazało się okno potwierdzenia`);
    const po = p.poTak || {};
    if (po.rejestr !== 1) powody.push(`${szer}: po „Yes” rejestr trybu dewelopera to ${po.rejestr ?? 'brak'}, nie 1`);
    if (po.przelacznik !== 'On') powody.push(`${szer}: po „Yes” przełącznik w stanie ${po.przelacznik || 'nieznanym'}, nie On`);
    for (const stan of STANY) if (!(rozmiarPliku(nazwaZrzutu(szer, stan)) > 0)) powody.push(`${szer}: brak zrzutu ${stan}`);
    // Szerokość jest w nazwie pliku: węższe okno to porażka (rusza obraz zapasowy); sama niższa wysokość to uwaga.
    if (p.okno && p.okno.szer !== undefined && p.okno.szer !== szer) powody.push(`${szer}: okno ma ${p.okno.szer} px szerokości zamiast ${szer} (ekran za mały)`);
    else if (p.okno && p.okno.przyciete) uwagi.push(`${szer}: okno przycięte do ekranu (${p.okno.szer} x ${p.okno.wys})`);
    const zmierzone = (p.otwarcieDrugie || p.otwarcie || {}).okno;
    if (zmierzone && Math.abs(zmierzone.szer - szer) > 2) powody.push(`${szer}: zmierzona ramka okna ma ${zmierzone.szer} px szerokości`);
  }
  return { kod: powody.length ? 1 : 0, powody, uwagi };
}

module.exports = { ROZMIARY, STANY, ZGODA, EKRANY, PASEK_ZADAN, ODSTEP, rozmiarOkna, nazwaZrzutu, nazwaOpisu, werdykt };
