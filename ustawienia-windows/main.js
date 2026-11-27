'use strict';
// Ustawienia Windows, strona dla deweloperów (ms-settings:developers; od Windows 11 25H2 System > Advanced, sekcja For
// developers): przy każdej szerokości z planu zrzut samego okna z wyłączonym Developer Mode, z oknem potwierdzenia „Use
// developer features” i po „Yes” z włączonym trybem. Na końcu etap z domyślną zgodą administratora (tylko fakty i zrzut
// okna zgody). Bez sieci i bez danych; fakty w fakty-win32.json, werdykt w wynik-win32.json, kod wyjścia 1 przy porażce
// (wtedy rusza obraz zapasowy). Kroki systemu są wstrzykiwane: testy podają atrapę.
const fs = require('node:fs');
const path = require('node:path');
const { ROZMIARY, STANY, ZGODA, EKRANY, PASEK_ZADAN, ODSTEP, rozmiarOkna, nazwaZrzutu, nazwaOpisu, werdykt } = require('./plan');

// Koniec komunikatu (treść błędu ze skryptu), nie początek (sama komenda).
const blad = (e) => `błąd: ${String(e && e.message).trim().slice(-600)}`;

/**
 * Krok: wynik albo null; błąd trafia do listy `bledy` z nazwą kroku. Z etykietą `diagnostyka`: przy pierwszym błędzie o tej
 * etykiecie jeden zrzut całego ekranu (co zasłoniło okno, co się pokazało).
 */
function wykonawca({ kroki, wyjscie }) {
  const zrobione = new Set();
  return async function krok(bledy, nazwa, f, diagnostyka) {
    try {
      return await f();
    } catch (e) {
      bledy.push(`${nazwa}: ${blad(e)}`);
      if (diagnostyka && !zrobione.has(diagnostyka)) {
        zrobione.add(diagnostyka);
        try { await kroki.ekran({ plik: path.join(wyjscie, `diagnostyka-${diagnostyka}-${nazwa}.png`) }); } catch { /* zostaje sam błąd kroku */ }
      }
      return null;
    }
  };
}

/** Jedna szerokość: otwarcie z wyłączonym trybem, trzy zrzuty, przełączenie i „Yes”. */
async function szerokosc({ kroki, wyjscie, krok, rozmiar, ekran }) {
  const p = { okno: rozmiarOkna(rozmiar, ekran), bledy: [] };
  const plik = (stan) => path.join(wyjscie, nazwaZrzutu(rozmiar.szer, stan));
  const opis = (stan) => path.join(wyjscie, nazwaOpisu(rozmiar.szer, stan));
  const opisBledu = path.join(wyjscie, `diagnostyka-${rozmiar.szer}-okno.txt`);
  p.otwarcie = await krok(p.bledy, 'otwarcie', () => kroki.otworz({ okno: p.okno, opisBledu }), rozmiar.szer);
  if (p.otwarcie && p.otwarcie.przelacznik && p.otwarcie.przelacznik.stan === 'On') {
    // Ustawienia pokazały tryb włączony mimo rejestru 0: wyłączenie przełącznikiem i otwarcie od nowa.
    p.wylaczenie = await krok(p.bledy, 'wyłączenie', () => kroki.wylacz());
    await krok(p.bledy, 'zamknięcie', () => kroki.zamknij());
    p.otwarcieDrugie = await krok(p.bledy, 'otwarcie drugie', () => kroki.otworz({ okno: p.okno, opisBledu }), rozmiar.szer);
  }
  const otwarte = p.otwarcieDrugie || p.otwarcie;
  if (!otwarte) return p;
  p.przedPrzelaczeniem = otwarte.przelacznik.stan;
  p.zrzuty = {};
  p.zrzuty[STANY[0]] = await krok(p.bledy, `zrzut ${STANY[0]}`, () => kroki.zrzut({ plik: plik(STANY[0]), opis: opis(STANY[0]) }), rozmiar.szer);
  p.przelaczenie = await krok(p.bledy, 'przełączenie', () => kroki.przelacz({ opisBledu }), rozmiar.szer);
  if (p.przelaczenie && p.przelaczenie.dialog) {
    p.zrzuty[STANY[1]] = await krok(p.bledy, `zrzut ${STANY[1]}`, () => kroki.zrzut({ plik: plik(STANY[1]), opis: opis(STANY[1]) }), rozmiar.szer);
    p.poTak = await krok(p.bledy, 'Yes', () => kroki.tak(), rozmiar.szer);
    p.zrzuty[STANY[2]] = await krok(p.bledy, `zrzut ${STANY[2]}`, () => kroki.zrzut({ plik: plik(STANY[2]), opis: opis(STANY[2]) }), rozmiar.szer);
  }
  await krok(p.bledy, 'zamknięcie', () => kroki.zamknij());
  return p;
}

/**
 * Etap dodatkowy (bez wpływu na werdykt): zgoda administratora w ustawieniu domyślnym Windows, na zwykłym pulpicie, żeby
 * dało się sfotografować samo okno zgody. Ostatni, bo okna zgody nikt nie zatwierdza.
 */
async function etapZgody({ kroki, wyjscie, krok, ekran }) {
  const z = { bledy: [], okno: rozmiarOkna(ROZMIARY.find((r) => r.szer === ZGODA.szer), ekran) };
  z.ustawienie = await krok(z.bledy, 'zgoda domyślna', () => kroki.zgodaDomyslna());
  if (!z.ustawienie) return z;
  z.otwarcie = await krok(z.bledy, 'otwarcie', () => kroki.otworz({ okno: z.okno, opisBledu: path.join(wyjscie, 'diagnostyka-zgoda-okno.txt') }));
  if (!z.otwarcie || z.otwarcie.przelacznik.stan !== 'Off') return z;
  z.przelaczenie = await krok(z.bledy, 'przełączenie', () => kroki.przelacz({ opisBledu: path.join(wyjscie, 'diagnostyka-zgoda-okno.txt') }));
  if (!(z.przelaczenie && z.przelaczenie.dialog)) return z;
  z.poTak = await krok(z.bledy, 'Yes', () => kroki.tak({
    plikZgody: path.join(wyjscie, nazwaZrzutu(ZGODA.szer, ZGODA.stan)), opisZgody: path.join(wyjscie, nazwaOpisu(ZGODA.szer, ZGODA.stan)),
  }));
  return z;
}

/** Cały przebieg; zwraca kod wyjścia. Fakty i werdykt zawsze trafiają do plików (także przy błędach kroków). */
async function przebieg({ kroki, wyjscie }) {
  fs.mkdirSync(wyjscie, { recursive: true });
  const krok = wykonawca({ kroki, wyjscie });
  const fakty = { bledy: [], przebiegi: {} };
  const potrzebny = {
    szer: Math.max(...ROZMIARY.map((r) => r.szer)) + 2 * ODSTEP,
    wys: Math.max(...ROZMIARY.map((r) => r.wys)) + PASEK_ZADAN + 2 * ODSTEP,
  };
  fakty.przygotowanie = await krok(fakty.bledy, 'przygotowanie', () => kroki.przygotuj({ ekrany: EKRANY, potrzebny }), 'start');
  const ekran = (fakty.przygotowanie && fakty.przygotowanie.ekran) || { szer: 1024, wys: 768 };
  for (const rozmiar of ROZMIARY) fakty.przebiegi[rozmiar.szer] = await szerokosc({ kroki, wyjscie, krok, rozmiar, ekran });
  fakty.zgodaAdministratora = await etapZgody({ kroki, wyjscie, krok, ekran });
  const rozmiarPliku = (nazwa) => { try { return fs.statSync(path.join(wyjscie, nazwa)).size; } catch { return 0; } };
  const w = werdykt(fakty, rozmiarPliku);
  fs.writeFileSync(path.join(wyjscie, 'fakty-win32.json'), `${JSON.stringify(fakty, null, 2)}\n`);
  fs.writeFileSync(path.join(wyjscie, 'wynik-win32.json'), `${JSON.stringify(w, null, 2)}\n`);
  for (const u of w.uwagi) console.log(`UWAGA: ${u}`);
  for (const p of w.powody) console.error(`NIEUDANY: ${p}`);
  return w.kod;
}

/**
 * Przebieg zmienia system na stałe (motyw, rejestr trybu dewelopera i zgody administratora, rozdzielczość, zamyka okno terminala
 * na wierzchu), więc rusza tylko na Windows w runnerze GitHuba, nigdy na komputerze dewelopera ani na runnerze na własnej maszynie.
 */
const wolnoUruchomic = (env, platforma) => platforma === 'win32' && env.GITHUB_ACTIONS === 'true' && env.RUNNER_ENVIRONMENT === 'github-hosted';

if (require.main === module) {
  if (!wolnoUruchomic(process.env, process.platform)) {
    console.error('Przebieg Ustawień Windows działa tylko w runnerze GitHuba na Windows (zmienia rejestr, motyw i rozdzielczość).');
    process.exitCode = 1;
  } else {
    const wyjscie = process.env.USTAWIENIA_WYJSCIE || path.join(process.cwd(), 'ustawienia');
    przebieg({ kroki: require('./kroki'), wyjscie }).then((kod) => { process.exitCode = kod; }, (e) => { console.error(blad(e)); process.exitCode = 1; });
  }
}

module.exports = { przebieg, wolnoUruchomic };
