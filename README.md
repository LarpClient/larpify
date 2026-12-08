<div align="center">

<img src="public/larpify-icon.svg" width="120" alt="Larpify" />

# larpify.

### Twoja muzyka. Twoje zasady.

Błyskawiczny odtwarzacz muzyki na Windows zbudowany w **Rust + Tauri**.<br/>
**Spotify, YouTube, SoundCloud, Bandcamp i Twoje pliki FLAC w jednej playliście** — teksty na żywo, 21 motywów, edytor GUI na żywo, paleta <kbd>Ctrl</kbd>+<kbd>K</kbd>, Discord RPC i prywatne statystyki. Bez Electrona i bez zakładania konta.

<p>
  <a href="https://github.com/LarpClient/larpify/releases/latest"><img src="https://img.shields.io/github/v/release/LarpClient/larpify?style=for-the-badge&color=b5ff65&labelColor=0b0c0f&label=wersja" alt="Wersja" /></a>
  <a href="https://github.com/LarpClient/larpify/releases"><img src="https://img.shields.io/github/downloads/LarpClient/larpify/total?style=for-the-badge&color=7b3fe4&labelColor=0b0c0f&label=pobrania" alt="Pobrania" /></a>
  <img src="https://img.shields.io/badge/platforma-Windows%2010%2F11-00a4ef?style=for-the-badge&labelColor=0b0c0f" alt="Windows" />
  <img src="https://img.shields.io/badge/Rust%20%2B%20Tauri-~3.5%20MB-ff6b2c?style=for-the-badge&labelColor=0b0c0f" alt="Rust + Tauri" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/licencja-MIT-a1a8a0?style=for-the-badge&labelColor=0b0c0f" alt="Licencja MIT" /></a>
</p>

<h3>
  <a href="https://github.com/LarpClient/larpify/releases/latest">⬇️ Pobierz na Windows</a>
  &nbsp;·&nbsp;
  <a href="https://larpclient.github.io/larpify/">🌐 Strona i demo wideo</a>
</h3>

<a href="https://larpclient.github.io/larpify/#demo">
  <img src="site/media/poster.jpg" alt="Obejrzyj demo Larpify" width="100%" />
</a>
<sub>▶ Kliknij, żeby obejrzeć pełne demo na stronie</sub>

</div>

<br/>

## ✨ Nowości w v1.6

| | |
|---|---|
| 🔀 **Pięć źródeł, jedna playlista** | Spotify, YouTube, SoundCloud (remixy, leaki, sety), Bandcamp i pliki lokalne — mieszasz je dowolnie, a kolorowe odznaki pokazują źródło utworu |
| 🎛️ **Edytor GUI i HUD na żywo** | Pozycja i rozmiar paneli, pasek odtwarzacza na dole/górze, pełny lub pływający, kolejność sekcji, skala i rozmycie szkła. Presety *Domyślny · Pływający · Kompakt · Kinowy* i kody HUD do udostępniania |
| 🖼️ **Własne tło w motywie Lucid** | Tapeta, GIF albo wideo MP4/WebM pod szkłem interfejsu, z regulacją rozmycia i przyciemnienia |
| 📌 **Mini-player jak PiP** | Regulowana przezroczystość i przypinanie „zawsze na wierzchu” |
| 📁 **Foldery i narzędzia playlist** | Foldery, duplikowanie, usuwanie duplikatów, eksport, własne okładki; Polubione bez duplikatów i z ręczną kolejnością |
| 🔊 **Wyrównywanie głośności** | Jeden poziom dla wszystkich źródeł + własna ikona Larpify w mikserze Windows i EarTrumpet |
| ⚡ **Nowy instalator** | Natywny, minimalistyczny `Larpify-Setup.exe` napisany w Rust — gotowe w kilka sekund |

Pełna lista zmian: [Wydania](https://github.com/LarpClient/larpify/releases) · [strona → Co nowego](https://larpclient.github.io/larpify/#new)

## 📸 Podgląd

<table>
<tr>
<td width="50%"><img src="site/media/home.jpg" alt="Ekran główny" /><p align="center"><b>Ekran główny</b> — rekomendacje z tego, czego słuchasz</p></td>
<td width="50%"><img src="site/media/lyrics.jpg" alt="Teksty i pełny ekran" /><p align="center"><b>Pełny ekran</b> — teksty płynące z muzyką</p></td>
</tr>
<tr>
<td width="50%"><img src="site/media/command-palette.jpg" alt="Paleta Ctrl+K" /><p align="center"><b>Ctrl + K</b> — biblioteka, katalog i komendy</p></td>
<td width="50%"><img src="site/media/stats.jpg" alt="Statystyki" /><p align="center"><b>Statystyki</b> — w 100% lokalnie</p></td>
</tr>
<tr>
<td width="50%"><img src="site/media/wrapped.jpg" alt="Larpify Wrapped" /><p align="center"><b>Larpify Wrapped</b> — Twój miesiąc i rok w muzyce</p></td>
<td width="50%"><img src="site/media/artist.jpg" alt="Strony wykonawców" /><p align="center"><b>Wykonawcy</b> — dyskografia i Twoje polubione</p></td>
</tr>
</table>

<div align="center">
  <img src="site/media/themes.gif" alt="Motywy Larpify" width="80%" />
  <p><b>21 motywów i 5 układów</b> — 11 motywów Larpify oraz 10 społecznościowych w stylu Spicetify (Lucid, Fluent, Bloom Neon, Midnight Dark, Neko, Dracula, Blossom, Catppuccin, Rosé Pine, Everforest)</p>
</div>

## 🚀 Wszystkie funkcje

| | |
|---|---|
| 🎧 **Źródła muzyki** | Spotify (oficjalny odtwarzacz, wymaga Premium), YouTube / YouTube Music, SoundCloud, Bandcamp i pliki lokalne — w jednej bibliotece i jednej kolejce |
| 🔎 **Wyszukiwanie** | Jedno pole, wyniki ze wszystkich źródeł, filtry Spotify / YouTube / SoundCloud / Bandcamp, pełne wyszukiwanie wideo YouTube, wklejanie linków |
| 🎤 **Teksty 60 FPS** | Synchronizowane z LRCLIB, linia po linii i słowo po słowie, klik = przewijanie, offset ±0.5 s per utwór, karta tekstu w panelu „Teraz odtwarzane” |
| ⌨️ **Paleta Ctrl+K** | Jedno okno do biblioteki, katalogu na żywo i komend (<kbd>Shift</kbd>+<kbd>Enter</kbd> następny, <kbd>Alt</kbd>+<kbd>Enter</kbd> do kolejki) |
| 🎛️ **Priority Queue** | Ręcznie dodane utwory grają przed playlistą (FIFO), środkowy klik = zagraj jako następny, historia kolejki, autoodtwarzanie „radio” |
| 📁 **Biblioteka** | Foldery playlist, duplikowanie, usuwanie duplikatów, eksport, własne okładki, polub wiele utworów naraz, polubione utwory wykonawcy |
| 🎮 **Discord Rich Presence** | Okładka, pasek postępu, przyciski + scrobbling Last.fm i ListenBrainz |
| 💿 **Pliki lokalne** | FLAC 24-bit, WAV, MP3, OGG — lossless, edycja tagów, automatyczne skanowanie folderów przy starcie |
| 📊 **Statystyki i Wrapped** | Czas słuchania, top artyści, zapisane tygodnie, miesięczne i roczne Wrapped — wszystko liczone lokalnie |
| 🎨 **Personalizacja** | 21 motywów, 5 układów, edytor GUI/HUD, własne tło (obraz/GIF/wideo), gradient z okładki, tryb jasny/ciemny, PL/EN |
| 🖥️ **Desktop** | Mini-player PiP, konfigurowalne globalne skróty, przycisk multi-tap (1× pauza, 2× następny, 3× poprzedni), autostart, tray, automatyczne aktualizacje |
| 🔊 **Dźwięk** | Wyrównywanie głośności między źródłami, timer snu, prędkość odtwarzania, ikona w mikserze Windows |
| 📥 **Import** | Spotify jednym kliknięciem (playlisty z okładkami + Polubione), linki SoundCloud i Bandcamp, CSV (Exportify), lista tekstowa |
| ☁️ **Synchronizacja** | Opcjonalne konta Supabase — biblioteka na wielu urządzeniach |

## ℹ️ Informacja o integracjach

Larpify to niezależny projekt. Nie jest powiązany ze Spotify, YouTube, SoundCloud ani Bandcampem. Nazwy serwisów wskazują źródła muzyki i obsługiwane integracje.

Larpify nie hostuje plików audio. Aplikacja odtwarza muzykę ze źródeł zewnętrznych oraz pliki lokalne użytkownika. Korzystając z danej integracji, użytkownik odpowiada za przestrzeganie regulaminu tego serwisu.

Larpify jest darmowy i nie ma subskrypcji, płatnych funkcji ani własnych reklam. Zewnętrzni dostawcy mogą wyświetlać swoje reklamy. Opcjonalne odtwarzanie przez Spotify wymaga konta Spotify Premium.

[Szczegóły integracji i ich ograniczenia](docs/INTEGRATION.md).

## ⌨️ Skróty klawiszowe

| Akcja | Skrót | Akcja | Skrót |
|---|---|---|---|
| Odtwórz / pauza | <kbd>Spacja</kbd> | Paleta poleceń | <kbd>Ctrl</kbd>+<kbd>K</kbd> |
| Następny / poprzedni | <kbd>Shift</kbd>+<kbd>→</kbd> / <kbd>←</kbd> | Przewiń ±10 s | <kbd>Ctrl</kbd>+<kbd>→</kbd> / <kbd>←</kbd> |
| Głośność | <kbd>Ctrl</kbd>+<kbd>↑</kbd> / <kbd>↓</kbd> | Wycisz | <kbd>M</kbd> |
| Losowo / powtarzanie | <kbd>S</kbd> / <kbd>R</kbd> | Tekst / kolejka | <kbd>L</kbd> / <kbd>Q</kbd> |
| Pełny ekran | <kbd>F</kbd> | Lista skrótów | <kbd>?</kbd> |

## 🛠️ Dla deweloperów

<details>
<summary><b>Uruchomienie (web)</b></summary>

Wymagania: Node.js ≥ 20, npm.

```powershell
npm install
```

```powershell
npm run dev
```

Otwórz http://127.0.0.1:5173. Bez żadnej konfiguracji działa katalog, odtwarzanie, teksty i lokalna biblioteka.

</details>

<details>
<summary><b>Aplikacja desktopowa (Tauri)</b></summary>

Wymagania: Rust (stable) + [zależności systemowe Tauri](https://v2.tauri.app/start/prerequisites/) (Windows: WebView2 + MSVC Build Tools).

```powershell
npm run desktop:dev
```

```powershell
npm run desktop:build
```

Instalatory trafiają do `src-tauri/target/release/bundle/` (MSI/NSIS na Windows, DMG na macOS, AppImage/deb na Linux). Wersja desktopowa nie potrzebuje proxy — korzysta z natywnego HTTP ograniczonego do hostów YouTube.

</details>

<details>
<summary><b>Konfiguracja opcjonalna (Supabase, Spotify, YouTube Data API)</b></summary>

Skopiuj `.env.example` do `.env`:

```powershell
Copy-Item .env.example .env
```

**Supabase (konta + synchronizacja)**
1. Utwórz projekt na https://supabase.com.
2. Wykonaj migrację `supabase/migrations/20261207000000_larpify_init.sql` (SQL Editor albo `supabase link` + `supabase db push`).
3. W *Authentication → URL Configuration* dodaj `http://127.0.0.1:5173` (i adres produkcyjny) do Redirect URLs.
4. W `.env`: `VITE_SUPABASE_URL` i `VITE_SUPABASE_ANON_KEY` (**nigdy** klucza `service_role`).

**Spotify (import playlist)**
1. https://developer.spotify.com/dashboard → *Create app* → Web API.
2. Redirect URI: `http://127.0.0.1:5173/import` (Spotify nie akceptuje `localhost`). W aplikacji desktopowej użyj importu CSV.
3. W `.env`: `VITE_SPOTIFY_CLIENT_ID`.

**YouTube Data API (oficjalna alternatywa)**
Google Cloud Console → *YouTube Data API v3* → klucz ograniczony do Twoich domen. Wpisz w `.env` (`VITE_YOUTUBE_API_KEY`) lub w *Ustawienia → Źródło muzyki*.

</details>

<details>
<summary><b>Testy i build produkcyjny (web)</b></summary>

```powershell
npm test
```

```powershell
npm run typecheck
```

Testy integracyjne na żywo (YouTube Music + LRCLIB, wymagają internetu):

```powershell
$env:LIVE=1; npm test; Remove-Item Env:LIVE
```

```powershell
npm run build
```

Wynik w `dist/` (statyczny SPA — skonfiguruj fallback na `index.html`). Przeglądarka nie może bezpośrednio odpytywać InnerTube (CORS), więc wdroż proxy metadanych:

```powershell
supabase functions deploy yt-proxy --no-verify-jwt
```

i ustaw `VITE_YT_PROXY_URL=https://<projekt>.supabase.co/functions/v1/yt-proxy` przed buildem.

</details>

<details>
<summary><b>Dokumentacja i licencje zależności</b></summary>

- [docs/INTEGRATION.md](docs/INTEGRATION.md) — YouTube Data API, IFrame API, YouTube.js, regulamin i decyzje
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — struktura, przepływy danych, bezpieczeństwo, wydajność
- [docs/BRAND.md](docs/BRAND.md) — identyfikacja wizualna

YouTube.js (MIT), React (MIT), Zustand (MIT), Framer Motion (MIT), Lucide (ISC), Tailwind CSS (MIT), Supabase JS (MIT), Tauri (MIT/Apache-2.0), fonty Inter i Space Grotesk (OFL). Kod Metrolist/SimpMusic (GPL-3.0) **nie** został skopiowany.

</details>

## Licencja

Kod Larpify jest dostępny na [licencji MIT](LICENSE). Zewnętrzne zależności i materiały innych autorów podlegają własnym warunkom licencyjnym.

<br/>

<div align="center">
  <img src="public/larpify-icon.svg" width="40" alt="" />
  <br/>
  <sub><b>larpify.</b> — Your music. Your rules.</sub>
</div>
