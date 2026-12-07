<p align="center"><img src="public/larpify-icon.svg" width="112" alt="Larpify"></p>
<h1 align="center">larpify.</h1>
<p align="center"><b>Your music. Your rules.</b></p>
<p align="center">
  <a href="https://larpclient.github.io/larpify/">🌐 Strona główna & Demo</a> ·
  <a href="https://github.com/LarpClient/larpify/releases/latest">⬇ Pobierz na Windows</a>
</p>
<p align="center">
  <img src="site/media/home.png" width="49%" alt="Larpify Home" />
  <img src="site/media/cosmos-theme.png" width="49%" alt="Larpify Cosmos Fullscreen" />
</p>

Larpify to nowoczesny odtwarzacz muzyki z własnym interfejsem, biblioteką, playlistami, statystykami i synchronizowanymi tekstami. Katalog muzyczny pochodzi z YouTube Music, a odtwarzanie odbywa się **przez oficjalny osadzony odtwarzacz YouTube**. Larpify nie przechowuje plików audio i nie obchodzi reklam ani zabezpieczeń.

## Co działa

| Funkcja | Status | Wymaga |
|---|---|---|
| Wyszukiwarka (utwory, albumy, wykonawcy, playlisty, podpowiedzi) | ✅ | — |
| Strony albumów, wykonawców, pełna dyskografia, playlisty YT Music | ✅ | — |
| Odtwarzanie, kolejka, losowo/powtarzanie, głośność, klawisze multimedialne | ✅ | — |
| Autoodtwarzanie podobnych („radio”), rekomendacje na stronie głównej | ✅ | — |
| Popularne / nowości / na czasie (Explore) | ✅ | — |
| Synchronizowane teksty (LRCLIB), słowo-po-słowie gdy dostępne | ✅ | — |
| Biblioteka: polubione, playlisty (tworzenie/edycja/usuwanie), albumy, wykonawcy | ✅ lokalnie | — |
| Historia i statystyki słuchania | ✅ lokalnie | — |
| Miniodtwarzacz, odtwarzacz pełnoekranowy, panel kolejki/tekstów | ✅ | — |
| Tryb jasny/ciemny/systemowy, PL/EN, animowany ekran startowy | ✅ | — |
| Import: CSV (Exportify) i lista tekstowa | ✅ | — |
| Import ze Spotify (OAuth PKCE) | ✅ | `VITE_SPOTIFY_CLIENT_ID` |
| Konta + synchronizacja między urządzeniami | ✅ | projekt Supabase |
| Oficjalne YouTube Data API jako alternatywne źródło | ✅ | klucz API |
| Aplikacja desktopowa (Windows/macOS/Linux) | ✅ | Rust + Tauri CLI |

Ograniczenia (wynikające z regulaminu, nie z braku implementacji) — patrz [docs/INTEGRATION.md](docs/INTEGRATION.md): wideo YouTube jest zawsze widoczne (min. 200×200 px), YouTube może wyświetlać reklamy, część utworów ma zablokowane osadzanie (Larpify próbuje wtedy innej wersji), wizualizacja nie analizuje prawdziwego dźwięku.

## Wymagania
- Node.js ≥ 20 (testowane na 26), npm
- Dla wersji desktopowej: Rust (stable) + [zależności systemowe Tauri](https://v2.tauri.app/start/prerequisites/) (Windows: WebView2 + MSVC Build Tools)

## Instalacja i uruchomienie (web)

```powershell
npm install
```

```powershell
npm run dev
```

Otwórz http://127.0.0.1:5173. Bez żadnej konfiguracji działa katalog, odtwarzanie, teksty i lokalna biblioteka.

## Konfiguracja (opcjonalna)

Skopiuj `.env.example` do `.env` i uzupełnij potrzebne wartości:

```powershell
Copy-Item .env.example .env
```

### Supabase (konta + synchronizacja)
1. Utwórz projekt na https://supabase.com.
2. Wykonaj migrację: w SQL Editor wklej `supabase/migrations/20261207000000_larpify_init.sql` albo użyj CLI: `supabase link` + `supabase db push`.
3. W *Authentication → URL Configuration* dodaj `http://127.0.0.1:5173` (i adres produkcyjny) do Redirect URLs.
4. W `.env`: `VITE_SUPABASE_URL` i `VITE_SUPABASE_ANON_KEY` (**nigdy** klucza `service_role`).

### Spotify (import playlist)
1. https://developer.spotify.com/dashboard → *Create app* → Web API.
2. Redirect URI: `http://127.0.0.1:5173/import` (Spotify nie akceptuje `localhost`). Dla produkcji: `https://twoja-domena/import`. W aplikacji desktopowej logowanie Spotify nie jest dostępne (Spotify wymaga HTTPS lub adresu loopback) — użyj importu CSV.
3. W `.env`: `VITE_SPOTIFY_CLIENT_ID`. Aplikacja w trybie deweloperskim działa dla użytkowników dodanych w panelu Spotify.

### YouTube Data API (oficjalna alternatywa)
Google Cloud Console → włącz *YouTube Data API v3* → utwórz klucz, ogranicz go do swoich domen (HTTP referrers). Wpisz w `.env` (`VITE_YOUTUBE_API_KEY`) lub w *Ustawienia → Źródło muzyki*.

## Testy

```powershell
npm test
```

Testy integracyjne na żywo (YouTube Music + LRCLIB, wymagają internetu):

```powershell
$env:LIVE=1; npm test; Remove-Item Env:LIVE
```

```powershell
npm run typecheck
```

## Build produkcyjny (web)

```powershell
npm run build
```

Wynik w `dist/` (statyczny SPA — skonfiguruj fallback na `index.html`). Przeglądarka nie może bezpośrednio odpytywać InnerTube (CORS), więc wdroż proxy metadanych:

```powershell
supabase functions deploy yt-proxy --no-verify-jwt
```

i ustaw `VITE_YT_PROXY_URL=https://<projekt>.supabase.co/functions/v1/yt-proxy` przed buildem (opcjonalnie `LARPIFY_ALLOWED_ORIGINS` w sekretach funkcji). `npm run preview` ma proxy wbudowane.

## Aplikacja desktopowa (Tauri)

```powershell
npm run desktop:dev
```

```powershell
npm run desktop:build
```

Instalatory trafiają do `src-tauri/target/release/bundle/` (MSI/NSIS na Windows, DMG na macOS, AppImage/deb na Linux). Wersja desktopowa nie potrzebuje proxy — korzysta z natywnego HTTP ograniczonego do hostów YouTube.

Android/iOS: `npx tauri android init` / `npx tauri ios init` (wymaga Android Studio / Xcode). Uwaga: osadzony odtwarzacz YouTube na urządzeniach mobilnych nie gra w tle po zablokowaniu ekranu.

## Skróty klawiszowe
`Spacja` odtwórz/pauza · `Shift+→/←` następny/poprzedni · `Ctrl+→/←` ±10 s · `Ctrl+↑/↓` głośność · `M` wycisz · `S` losowo · `R` powtarzanie · `L` tekst · `Q` kolejka · `F` pełny ekran

## Dokumentacja
- [docs/INTEGRATION.md](docs/INTEGRATION.md) — analiza YouTube Data API, IFrame API, YouTube.js, ytmusicapi; regulamin, prawa autorskie, decyzje
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — struktura, przepływy danych, bezpieczeństwo, wydajność
- [docs/BRAND.md](docs/BRAND.md) — identyfikacja wizualna

## Licencje zależności
YouTube.js (MIT), React (MIT), Zustand (MIT), Framer Motion (MIT), Lucide (ISC), Tailwind CSS (MIT), Supabase JS (MIT), Tauri (MIT/Apache-2.0), fonty Inter i Space Grotesk (OFL). Kod Metrolist/SimpMusic (GPL-3.0) **nie** został skopiowany.
