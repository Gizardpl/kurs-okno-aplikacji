'use strict';
// Kroki przebiegu Ustawień Windows jako treści skryptów PowerShell (wykonuje je ps.js). Każdy krok kończy się obiektem
// `$wynik` z faktami: co było widać, w jakim stanie, ile trwało. Ścieżki plików nie trafiają do faktów.
const { uruchom, napis } = require('./ps');

/**
 * Fakty o systemie i przygotowanie: jasny motyw, wartości rejestru z obrazu (tryb dewelopera, zgoda administratora) i, gdy
 * ekran jest za mały na okna z planu, próba większej rozdzielczości z listy `ekrany`.
 */
const przygotuj = ({ ekrany, potrzebny }) => (String.raw`
$os = Get-CimInstance Win32_OperatingSystem
$cv = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion'
$wynik.system = [ordered]@{ nazwa = $os.Caption; wersja = $os.Version; kompilacja = $os.BuildNumber; ubr = $cv.UBR; wydanie = $cv.DisplayVersion; architektura = $env:PROCESSOR_ARCHITECTURE; jezykInterfejsu = (Get-UICulture).Name }
$wynik.administrator = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
$wynik.trybDeweloperaObrazu = Wartosc $KLUCZ_DEV 'AllowDevelopmentWithoutDevLicense'
$wynik.uacObrazu = [ordered]@{ EnableLUA = (Wartosc $KLUCZ_UAC 'EnableLUA'); ConsentPromptBehaviorAdmin = (Wartosc $KLUCZ_UAC 'ConsentPromptBehaviorAdmin'); PromptOnSecureDesktop = (Wartosc $KLUCZ_UAC 'PromptOnSecureDesktop') }
$wynik.motywObrazu = [ordered]@{ AppsUseLightTheme = (Wartosc $KLUCZ_MOTYW 'AppsUseLightTheme'); SystemUsesLightTheme = (Wartosc $KLUCZ_MOTYW 'SystemUsesLightTheme') }
Wpisz $KLUCZ_MOTYW 'AppsUseLightTheme' 1
Wpisz $KLUCZ_MOTYW 'SystemUsesLightTheme' 1
$wynik.motyw = 'jasny: AppsUseLightTheme=1, SystemUsesLightTheme=1'
$wynik.swiadomoscDpi = $SWIADOMOSC
$wynik.ekranPrzed = [ordered]@{ szer = [U]::GetSystemMetrics(0); wys = [U]::GetSystemMetrics(1) }
$tryby = [U]::Tryby()
$wynik.trybyEkranu = $tryby
$proby = @()
if ($wynik.ekranPrzed.szer -lt ${potrzebny.szer} -or $wynik.ekranPrzed.wys -lt ${potrzebny.wys}) {
  foreach ($c in @(${ekrany.map(napis).join(', ')})) {
    if ($tryby -and (@($tryby.Split(',')) -notcontains $c)) { continue }
    $p = $c.Split('x'); $kod = [U]::Ekran([int]$p[0], [int]$p[1]); $proby += ('{0}: {1}' -f $c, $kod)
    if ($kod -eq 0) { break }
  }
  Start-Sleep -Seconds 2
}
$wynik.probyEkranu = $proby
$wynik.ekran = [ordered]@{ szer = [U]::GetSystemMetrics(0); wys = [U]::GetSystemMetrics(1) }
Get-Process SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force
`);

/**
 * Otwarcie Ustawień na stronie dla deweloperów z wyłączonym trybem dewelopera (rejestr 0, jak na świeżym komputerze), okno
 * na środku ekranu z widoczną ramką `okno.szer` x `okno.wys`, czekanie na przełącznik Developer Mode. Bez przełącznika: opis
 * okna w pliku `opisBledu` i błąd kroku.
 */
const otworz = ({ okno, opisBledu }) => (String.raw`
Wpisz $KLUCZ_DEV 'AllowDevelopmentWithoutDevLicense' 0
Get-Process SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force
# Stare okno Ustawień musi zniknąć, zanim ruszy nowe (inaczej Uchwyt złapałby zamykające się okno).
for ($i = 0; $i -lt 25 -and [U]::FindWindow('ApplicationFrameWindow', 'Settings') -ne [IntPtr]::Zero; $i++) { Start-Sleep -Milliseconds 200 }
$wynik.stareOknoZostalo = [U]::FindWindow('ApplicationFrameWindow', 'Settings') -ne [IntPtr]::Zero
Start-Sleep -Milliseconds 500
Obce
Start-Process 'ms-settings:developers'
$h = Uchwyt 30
$wynik.rejestrPrzed = Wartosc $KLUCZ_DEV 'AllowDevelopmentWithoutDevLicense'
$wynik.tytul = [U]::Tytul($h)
try { NaWierzch $h; $wynik.naWierzchu = $true } catch { $wynik.naWierzchu = $_.Exception.Message }
$wynik.zmaksymalizowanePoOtwarciu = [U]::IsZoomed($h)
$wynik.okno = Prostokat ([U]::Rozmiar($h, ${okno.x}, ${okno.y}, ${okno.szer}, ${okno.wys}))
$wynik.dpi = [U]::GetDpiForWindow($h)
$t = $null; $rozwiniete = $false
for ($i = 0; $i -lt 60 -and $null -eq $t; $i++) {
  $t = Przelacznik $h
  if ($null -eq $t) {
    if (-not $rozwiniete -and $i -ge 12) { $rozwiniete = Rozwin $h }
    Start-Sleep -Milliseconds 250
  }
}
$wynik.rozwinietoSekcje = $rozwiniete
if ($null -eq $t) {
  $null = Opis ($UA::FromHandle($h)) ([U]::Ramka($h)) ${napis(opisBledu)}
  throw 'nie ma przełącznika Developer Mode w oknie Ustawień (opis okna w pliku obok zrzutów)'
}
$wynik.przewinieto = $false
if ($t.Current.IsOffscreen) {
  try { $t.GetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern).ScrollIntoView(); $wynik.przewinieto = $true; Start-Sleep -Milliseconds 800 } catch { $wynik.przewinieto = 'błąd: ' + $_.Exception.Message }
}
$wynik.przelacznik = [ordered]@{ nazwa = $t.Current.Name; id = $t.Current.AutomationId; rodzaj = $t.Current.ControlType.ProgrammaticName; stan = (Stan $t); pozaEkranem = $t.Current.IsOffscreen }
Start-Sleep -Seconds 2
`);

/** Zdjęcie samego okna Ustawień (widoczna ramka z DWM) z kursorem poza oknem i opis okna z drzewa dostępności. */
const zrzut = ({ plik, opis }) => (String.raw`
$h = Uchwyt 5
NaWierzch $h
Kursor $h
Start-Sleep -Milliseconds 700
$r = [U]::Ramka($h)
Zdjecie $r ${napis(plik)}
$wynik.okno = Prostokat $r
$wynik.naWierzchu = [U]::Tytul([U]::GetForegroundWindow())
$wynik.elementy = Opis ($UA::FromHandle($h)) $r ${napis(opis)}
`);

/**
 * Przełączenie Developer Mode: najpierw wzorzec Toggle (bez ruchu myszy, więc bez stanu hover), a gdy po 10 s nie ma okna
 * potwierdzenia i stan się nie zmienił, klik w środek przełącznika. Wynik: sposób, czy jest okno potwierdzenia, stany.
 */
const przelacz = ({ opisBledu }) => (String.raw`
$h = Uchwyt 5
$t = Przelacznik $h
if ($null -eq $t) { throw 'brak przełącznika Developer Mode' }
$wynik.stanPrzed = Stan $t
$wynik.sposob = 'toggle'
$t.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle()
$tak = $null
for ($i = 0; $i -lt 40 -and $null -eq $tak; $i++) { Start-Sleep -Milliseconds 250; $tak = PrzyciskTak $h }
if ($null -eq $tak -and (Stan $t) -eq $wynik.stanPrzed) {
  $b = $t.Current.BoundingRectangle
  [U]::Klik([int]($b.X + $b.Width / 2), [int]($b.Y + $b.Height / 2))
  $wynik.sposob = 'klik'
  for ($i = 0; $i -lt 40 -and $null -eq $tak; $i++) { Start-Sleep -Milliseconds 250; $tak = PrzyciskTak $h }
  Kursor $h
}
$wynik.dialog = $null -ne $tak
try { $wynik.stanPo = Stan $t } catch { $wynik.stanPo = 'nieczytelny: ' + $_.Exception.Message }
if ($wynik.dialog) {
  $wynik.dialogWOknieUstawien = $null -ne (TakWOknie $h)
  $bt = $tak.Current.BoundingRectangle; $rh = [U]::Ramka($h)
  $wynik.przyciskTakWzgledemOkna = [ordered]@{ x = [int]($bt.X - $rh.L); y = [int]($bt.Y - $rh.T); szer = [int]$bt.Width; wys = [int]$bt.Height }
  Start-Sleep -Milliseconds 1200
} else {
  $null = Opis ($UA::FromHandle($h)) ([U]::Ramka($h)) ${napis(opisBledu)}
}
`);

/**
 * „Yes” w oknie potwierdzenia (wzorzec Invoke), potem do 15 s czekania na tryb dewelopera w rejestrze; po drodze notuje,
 * czy pojawiła się zgoda administratora (proces consent). Z `plikZgody`: gdy pojawi się okno zgody administratora, jego
 * zdjęcie (samo okno) i opis; okna zgody nie zatwierdza, tylko notuje fakty.
 */
const tak = ({ plikZgody = null, opisZgody = null } = {}) => (String.raw`
$h = Uchwyt 5
$tak = PrzyciskTak $h
if ($null -eq $tak) { throw 'brak przycisku Yes' }
$start = Get-Date
$tak.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
$wynik.zgodaAdministratora = $false
$rej = $null
$plikZgody = ${plikZgody ? napis(plikZgody) : '$null'}
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Milliseconds 250
  if (Get-Process consent -ErrorAction SilentlyContinue) { $wynik.zgodaAdministratora = $true }
  $rej = Wartosc $KLUCZ_DEV 'AllowDevelopmentWithoutDevLicense'
  if ($rej -eq 1) { break }
  if ($wynik.zgodaAdministratora -and $plikZgody) {
    $z = [IntPtr]::Zero
    for ($k = 0; $k -lt 40 -and $z -eq [IntPtr]::Zero; $k++) { $z = [U]::FindWindow('Credential Dialog Xaml Host', [NullString]::Value); if ($z -eq [IntPtr]::Zero) { Start-Sleep -Milliseconds 250 } }
    $wynik.oknoZgody = $z -ne [IntPtr]::Zero
    if ($wynik.oknoZgody) {
      Start-Sleep -Milliseconds 1500
      $rz = [U]::Ramka($z)
      Zdjecie $rz $plikZgody
      $wynik.oknoZgodyProstokat = Prostokat $rz
      try { $wynik.oknoZgodyElementy = Opis ($UA::FromHandle($z)) $rz ${opisZgody ? napis(opisZgody) : "''"} } catch { $wynik.oknoZgodyElementy = 'nieczytelne: ' + $_.Exception.Message }
    }
    break
  }
}
$wynik.rejestr = $rej
$wynik.czasS = [math]::Round(((Get-Date) - $start).TotalSeconds, 1)
Start-Sleep -Seconds 3
$t = Przelacznik $h
$wynik.przelacznik = if ($null -ne $t) { Stan $t } else { $null }
$wynik.dialogZostal = $null -ne (PrzyciskTak $h)
`);

/** Wyłączenie trybu dewelopera przełącznikiem, gdy Ustawienia pokazały go jako włączony mimo rejestru 0. */
const wylacz = () => (String.raw`
$h = Uchwyt 5
$t = Przelacznik $h
if ($null -eq $t) { throw 'brak przełącznika Developer Mode' }
$t.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle()
Start-Sleep -Seconds 3
$tak = PrzyciskTak $h
if ($null -ne $tak) { $tak.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke(); Start-Sleep -Seconds 3 }
$wynik.stan = Stan $t
$wynik.rejestr = Wartosc $KLUCZ_DEV 'AllowDevelopmentWithoutDevLicense'
`);

/** Domyślna zgoda administratora Windows (pytanie o Yes) na zwykłym pulpicie, żeby okno zgody dało się sfotografować. */
const zgodaDomyslna = () => (String.raw`
$wynik.przed = [ordered]@{ ConsentPromptBehaviorAdmin = (Wartosc $KLUCZ_UAC 'ConsentPromptBehaviorAdmin'); PromptOnSecureDesktop = (Wartosc $KLUCZ_UAC 'PromptOnSecureDesktop') }
Wpisz $KLUCZ_UAC 'ConsentPromptBehaviorAdmin' 5
Wpisz $KLUCZ_UAC 'PromptOnSecureDesktop' 0
$wynik.po = [ordered]@{ ConsentPromptBehaviorAdmin = 5; PromptOnSecureDesktop = 0 }
`);

/** Cały ekran (tylko diagnostyka po błędzie kroku). */
const ekran = ({ plik }) => (String.raw`
$r = @{ L = 0; T = 0; P = [U]::GetSystemMetrics(0); D = [U]::GetSystemMetrics(1) }
Zdjecie $r ${napis(plik)}
$wynik.ekran = Prostokat $r
`);

const zamknij = () => (String.raw`
Get-Process SystemSettings -ErrorAction SilentlyContinue | Stop-Process -Force
$wynik.zamkniete = $true
`);

/** Treści skryptów (do testów: każda musi dać poprawny skrypt dla przykładowych argumentów). */
const TRESCI = Object.freeze({ przygotuj, otworz, zrzut, przelacz, tak, wylacz, zgodaDomyslna, ekran, zamknij });

/** Kroki do wykonania: treść skryptu uruchomiona w PowerShellu, wynik to obiekt `$wynik`. */
const kroki = Object.fromEntries(Object.entries(TRESCI).map(([nazwa, tresc]) => [nazwa, (o = {}) => uruchom(tresc(o))]));

module.exports = { ...kroki, TRESCI };
