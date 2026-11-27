'use strict';
// Uruchamianie skryptów PowerShell dla przebiegu Ustawień Windows: wspólny początek każdego skryptu (pomocnik Win32 w C#,
// automatyzacja interfejsu UI Automation, rejestr) i wywołanie z pliku .ps1 przez -File (bez kłopotów z cudzysłowami i bez
// limitu długości linii poleceń). Każdy skrypt kończy się jedną linią JSON na wyjściu; błąd to krótki komunikat na stderr i
// kod 1. Okno PowerShella ukryte, żeby nie zabierało fokusu oknu Ustawień.
const { execFile } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { promisify } = require('node:util');

/** Pomocnik Win32: okna, ramka okna z DWM, fokus, kursor, klik, rozdzielczość ekranu (C# 5, kompilator Windows PowerShell). */
const POMOCNIK_CS = String.raw`
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

public static class U {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int L, T, P, D; }
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)] public struct DM {
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmDeviceName;
    public short dmSpecVersion, dmDriverVersion, dmSize, dmDriverExtra;
    public int dmFields, dmPositionX, dmPositionY, dmDisplayOrientation, dmDisplayFixedOutput;
    public short dmColor, dmDuplex, dmYResolution, dmTTOption, dmCollate;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string dmFormName;
    public short dmLogPixels;
    public int dmBitsPerPel, dmPelsWidth, dmPelsHeight, dmDisplayFlags, dmDisplayFrequency, dmICMMethod, dmICMIntent,
      dmMediaType, dmDitherType, dmReserved1, dmReserved2, dmPanningWidth, dmPanningHeight;
  }
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int n);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int w, int hh, uint f);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out R r);
  [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr h, int a, out R r, int s);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
  [DllImport("user32.dll")] static extern bool AttachThreadInput(uint a, uint b, bool f);
  [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int x, int y, uint d, UIntPtr e);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool EnumDisplaySettings(string d, int i, ref DM m);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int ChangeDisplaySettings(ref DM m, int f);

  public static string Swiadomosc() {
    try { if (SetProcessDpiAwarenessContext(new IntPtr(-4))) return "per-monitor-v2"; } catch (EntryPointNotFoundException) { }
    return SetProcessDPIAware() ? "system" : "bez zmiany";
  }
  // Widoczna ramka okna (DWMWA_EXTENDED_FRAME_BOUNDS = 9), bez niewidocznej obwódki do zmiany rozmiaru i bez cienia.
  public static R Ramka(IntPtr h) { R r; if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(R))) != 0) GetWindowRect(h, out r); return r; }
  public static R Prostokat(IntPtr h) { R r; GetWindowRect(h, out r); return r; }
  public static string Tytul(IntPtr h) { StringBuilder s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString(); }
  public static uint Proces(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static bool Wierzch(IntPtr h) {
    IntPtr f = GetForegroundWindow(); uint p; uint a = GetWindowThreadProcessId(f, out p); uint b = GetCurrentThreadId();
    bool dolaczony = a != 0 && a != b && AttachThreadInput(b, a, true);
    BringWindowToTop(h); bool ok = SetForegroundWindow(h);
    if (dolaczony) AttachThreadInput(b, a, false);
    return ok;
  }
  // Okno w (x, y) z widoczną ramką s x w: najpierw rozmiar zewnętrzny, potem poprawka o niewidoczną obwódkę.
  public static R Rozmiar(IntPtr h, int x, int y, int s, int w) {
    if (IsZoomed(h)) { ShowWindow(h, 9); Thread.Sleep(500); }
    SetWindowPos(h, IntPtr.Zero, x, y, s, w, 0x0044); Thread.Sleep(500);
    R z = Prostokat(h); R v = Ramka(h);
    SetWindowPos(h, IntPtr.Zero, x - (v.L - z.L), y - (v.T - z.T), s + (z.P - z.L) - (v.P - v.L), w + (z.D - z.T) - (v.D - v.T), 0x0044);
    Thread.Sleep(800);
    return Ramka(h);
  }
  public static void Klik(int x, int y) { SetCursorPos(x, y); Thread.Sleep(150); mouse_event(2, 0, 0, 0, UIntPtr.Zero); Thread.Sleep(60); mouse_event(4, 0, 0, 0, UIntPtr.Zero); }
  static DM Nowy() { DM m = new DM(); m.dmDeviceName = ""; m.dmFormName = ""; m.dmSize = (short)Marshal.SizeOf(typeof(DM)); return m; }
  public static string Tryby() {
    List<string> l = new List<string>(); DM m = Nowy();
    for (int i = 0; i < 1000 && EnumDisplaySettings(null, i, ref m); i++) { string t = m.dmPelsWidth + "x" + m.dmPelsHeight; if (!l.Contains(t)) l.Add(t); }
    return string.Join(",", l.ToArray());
  }
  public static int Ekran(int s, int w) {
    DM m = Nowy(); if (!EnumDisplaySettings(null, -1, ref m)) return -100;
    m.dmPelsWidth = s; m.dmPelsHeight = w; m.dmFields = 0x80000 | 0x100000; return ChangeDisplaySettings(ref m, 0);
  }
}
`;

/** Funkcje PowerShell wspólne dla kroków: rejestr, okno Ustawień, przełącznik Developer Mode, przycisk Yes, zdjęcie okna. */
const FUNKCJE_PS = String.raw`
$UA = [System.Windows.Automation.AutomationElement]
$DRZEWO = [System.Windows.Automation.TreeScope]
$KLUCZ_DEV = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\AppModelUnlock'
$KLUCZ_UAC = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\System'
$KLUCZ_MOTYW = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
function Wartosc($klucz, $nazwa) {
  $v = Get-ItemProperty -Path $klucz -Name $nazwa -ErrorAction SilentlyContinue
  if ($null -ne $v) { [int]$v.$nazwa } else { $null }
}
function Wpisz($klucz, $nazwa, [int]$wartosc) {
  if (-not (Test-Path $klucz)) { New-Item -Path $klucz -Force | Out-Null }
  Set-ItemProperty -Path $klucz -Name $nazwa -Value $wartosc -Type DWord
}
function Warunek($wlasnosc, $wartosc) { [System.Windows.Automation.PropertyCondition]::new($wlasnosc, $wartosc) }
function Prostokat($r) { [ordered]@{ x = $r.L; y = $r.T; szer = $r.P - $r.L; wys = $r.D - $r.T } }
function Uchwyt([int]$sekundy) {
  for ($i = 0; $i -lt ($sekundy * 5); $i++) {
    $h = [U]::FindWindow('ApplicationFrameWindow', 'Settings')
    if ($h -ne [IntPtr]::Zero) { return $h }
    Start-Sleep -Milliseconds 200
  }
  throw 'brak okna Ustawień (ApplicationFrameWindow „Settings”)'
}
# Okna czystej maszyny, które same wychodzą na wierzch (Windows 11 ARM: terminal WSL „must be updated”). Zamykamy tylko proces
# okna na wierzchu, gdy to terminal albo WSL (wzorzec okien wyboru), nie każdy terminal po nazwie: konsola joba może żyć w terminalu.
function Obce { $o = Get-Process -Id ([U]::Proces([U]::GetForegroundWindow())) -ErrorAction SilentlyContinue; if ($o -and @('wsl', 'wslhost', 'WindowsTerminal', 'OpenConsole') -contains $o.ProcessName) { $o | Stop-Process -Force -ErrorAction SilentlyContinue; Start-Sleep -Milliseconds 800 } }
function Procesy { @(Get-Process SystemSettings, ApplicationFrameHost -ErrorAction SilentlyContinue | ForEach-Object { [uint32]$_.Id }) }
function NaszeNaWierzchu($h) {
  $f = [U]::GetForegroundWindow()
  ($f -eq $h) -or ((Procesy) -contains [U]::Proces($f))
}
function NaWierzch($h) {
  for ($i = 0; $i -lt 12 -and -not (NaszeNaWierzchu $h); $i++) { Obce; $null = [U]::Wierzch($h); Start-Sleep -Milliseconds 300 }
  if (-not (NaszeNaWierzchu $h)) { throw ('na wierzchu inne okno: ' + [U]::Tytul([U]::GetForegroundWindow())) }
}
# Kursor poza oknem (bez stanu hover na zrzucie): po lewej albo po prawej od okna, nad nim, a gdy okno zajmuje cały
# ekran, na pustym pasku tytułu. Nie w rogach ekranu (podgląd pulpitu i widżety reagują tam na samo najechanie).
function Kursor($h) {
  $r = [U]::Ramka($h); $sx = [U]::GetSystemMetrics(0); $srodek = [int](($r.T + $r.D) / 2)
  if ($r.L -ge 40) { $x = [int]($r.L / 2); $y = $srodek }
  elseif (($sx - $r.P) -ge 40) { $x = [int](($r.P + $sx) / 2); $y = $srodek }
  elseif ($r.T -ge 20) { $x = [int](($r.L + $r.P) / 2); $y = [int]($r.T / 2) }
  else { $x = $r.L + 240; $y = $r.T + 8 }
  $null = [U]::SetCursorPos($x, $y)
}
function Stan($t) { $t.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Current.ToggleState.ToString() }
# Przełącznik Developer Mode: najpierw po dokładnym identyfikatorze, potem po dokładnej nazwie (nie po fragmencie: inne
# przełączniki strony mają podobne id, np. SystemSettings_Developer_Mode_Setting_Sudo_ToggleSwitch, „Enable sudo”), a gdy
# przełącznik nazywa się inaczej (np. „Off”), ten, którego najbliższy przodek zawiera napis „Developer Mode” (najpierw rodzic
# każdego przełącznika, potem dziadek, potem pradziadek).
function Przelacznik($h) {
  $wszystkie = @($UA::FromHandle($h).FindAll($DRZEWO::Descendants, (Warunek ($UA::IsTogglePatternAvailableProperty) $true)))
  foreach ($t in $wszystkie) { if ($t.Current.AutomationId -eq 'SystemSettings_Developer_Mode_ToggleSwitch') { return $t } }
  foreach ($t in $wszystkie) { if ($t.Current.Name -eq 'Developer Mode') { return $t } }
  $widz = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $poziom = $wszystkie.Clone()
  for ($k = 0; $k -lt 3; $k++) {
    for ($i = 0; $i -lt $wszystkie.Count; $i++) {
      if ($null -eq $poziom[$i]) { continue }
      $poziom[$i] = $widz.GetParent($poziom[$i])
      if ($null -ne $poziom[$i] -and $null -ne $poziom[$i].FindFirst($DRZEWO::Descendants, (Warunek ($UA::NameProperty) 'Developer Mode'))) { return $wszystkie[$i] }
    }
  }
  $null
}
function Rozwin($h) {
  foreach ($e in @($UA::FromHandle($h).FindAll($DRZEWO::Descendants, (Warunek ($UA::IsExpandCollapsePatternAvailableProperty) $true)))) {
    if ($e.Current.Name -match 'developers') {
      $w = $e.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern)
      if ($w.Current.ExpandCollapseState.ToString() -ne 'Expanded') { $w.Expand(); Start-Sleep -Milliseconds 800; return $true }
    }
  }
  $false
}
# Przycisk „Yes” okna potwierdzenia: w oknie Ustawień, a gdy go tam nie ma, w innych oknach procesów Ustawień.
function WarunekTak { [System.Windows.Automation.AndCondition]::new([System.Windows.Automation.Condition[]]@((Warunek ($UA::ControlTypeProperty) ([System.Windows.Automation.ControlType]::Button)), (Warunek ($UA::NameProperty) 'Yes'))) }
function TakWOknie($h) { $UA::FromHandle($h).FindFirst($DRZEWO::Descendants, (WarunekTak)) }
function PrzyciskTak($h) {
  $w = WarunekTak
  $b = TakWOknie $h
  if ($null -ne $b) { return $b }
  $nasze = Procesy
  foreach ($o in @($UA::RootElement.FindAll($DRZEWO::Children, [System.Windows.Automation.Condition]::TrueCondition))) {
    if (($nasze -contains ([uint32]($o.Current.ProcessId))) -and ($o.Current.NativeWindowHandle -ne ([int]$h))) {
      $b = $o.FindFirst($DRZEWO::Descendants, $w)
      if ($null -ne $b) { return $b }
    }
  }
  $null
}
function Zdjecie($r, $plik) {
  $s = $r.P - $r.L; $w = $r.D - $r.T
  $b = New-Object System.Drawing.Bitmap $s, $w
  $g = [System.Drawing.Graphics]::FromImage($b)
  $g.CopyFromScreen($r.L, $r.T, 0, 0, (New-Object System.Drawing.Size $s, $w))
  $g.Dispose(); $b.Save($plik, [System.Drawing.Imaging.ImageFormat]::Png); $b.Dispose()
}
# Tekst okna z drzewa dostępności: rodzaj, nazwa, identyfikator, położenie względem ramki okna, czy poza ekranem.
function Opis($el, $r, $plik) {
  $linie = New-Object System.Collections.Generic.List[string]
  $n = 0
  foreach ($e in @($el.FindAll($DRZEWO::Descendants, [System.Windows.Automation.Condition]::TrueCondition))) {
    if ($n -ge 1500) { break }
    $n++
    $c = $e.Current; $b = $c.BoundingRectangle
    $poz = if ($b.IsEmpty) { '-' } else { '{0},{1},{2},{3}' -f [int]($b.X - $r.L), [int]($b.Y - $r.T), [int]$b.Width, [int]$b.Height }
    $nazwa = ($c.Name -replace '\s+', ' ')
    $linie.Add((@($c.ControlType.ProgrammaticName.Replace('ControlType.', ''), $nazwa, $c.AutomationId, $poz, $c.IsOffscreen) -join [char]9))
  }
  [System.IO.File]::WriteAllLines($plik, $linie, (New-Object System.Text.UTF8Encoding $false))
  $n
}
`;

/** Wspólny początek: błąd zatrzymuje skrypt, UTF-8 na wyjściu, pomocnik i automatyzacja interfejsu, świadomość DPI. */
const POCZATEK = [
  "$ErrorActionPreference = 'Stop'",
  // Bez pasków postępu (Get-CimInstance, ładowanie modułów): trafiłyby na stderr jako CLIXML i zasłoniły treść błędu.
  "$ProgressPreference = 'SilentlyContinue'",
  '[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false',
  'Add-Type -AssemblyName System.Drawing, UIAutomationClient, UIAutomationTypes',
  `Add-Type -TypeDefinition @'${POMOCNIK_CS}'@`,
  '$SWIADOMOSC = [U]::Swiadomosc()',
  FUNKCJE_PS,
].join('\n');

/** Napis PowerShell w apostrofach (bez rozwijania zmiennych). */
const napis = (s) => `'${String(s).replace(/'/g, "''")}'`;

/**
 * Pełny skrypt: początek, treść kroku, wynik `$wynik` jako jedna linia JSON. Błąd: komunikat z numerem linii na stderr
 * (bezpośrednio, bez CLIXML, którym PowerShell opakowuje strumień błędów) i kod 1.
 */
function skrypt(tresc) {
  return [
    'try {',
    POCZATEK,
    '$wynik = [ordered]@{}',
    tresc,
    '[Console]::Out.WriteLine(($wynik | ConvertTo-Json -Compress -Depth 6))',
    '} catch {',
    "  [Console]::Error.WriteLine('BŁĄD: ' + $_.Exception.Message + ' (linia ' + $_.InvocationInfo.ScriptLineNumber + ')')",
    '  exit 1',
    '}',
  ].join('\n');
}

/**
 * Uruchamia krok (treść skryptu) i zwraca obiekt `$wynik`. Skrypt idzie z pliku .ps1 przez -File, nie przez -EncodedCommand:
 * sam pomocnik C# z funkcjami ma ok. 12 tys. znaków, a base64 z UTF-16LE mnoży długość ok. 2,7 raza, co przekraczało limit linii
 * poleceń Windows (32 767 znaków, CreateProcessW). Plik w UTF-8 z BOM (Windows PowerShell 5.1 czyta plik bez BOM jako ANSI, a w
 * skrypcie są polskie litery), usuwany po kroku także przy błędzie. Limit czasu: zawieszenie kończy się błędem, nie zawiesza joba.
 * `exec` i `katalog` wstrzykują testy.
 */
async function uruchom(tresc, limitMs = 90000, { exec = promisify(execFile), katalog = os.tmpdir() } = {}) {
  const plik = path.join(katalog, `ustawienia-${process.pid}-${crypto.randomUUID()}.ps1`);
  fs.writeFileSync(plik, `﻿${skrypt(tresc)}`, 'utf8');
  try {
    const { stdout } = await exec('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-OutputFormat', 'Text', '-File', plik],
    { timeout: limitMs, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    const linia = stdout.trim().split(/\r?\n/).pop();
    return JSON.parse(linia);
  } finally {
    fs.rmSync(plik, { force: true });
  }
}

module.exports = { uruchom, skrypt, napis, POMOCNIK_CS };
