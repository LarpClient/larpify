# Larpify — analiza integracji muzycznej

> Stan na grudzień 2026. Decyzje mogą wymagać rewizji, jeśli YouTube zmieni regulamin lub API.

## Porównanie rozwiązań

| | **YouTube Data API v3** | **YouTube IFrame Player API** | **YouTube.js** (LuanRT) | **ytmusicapi** (sigma67) |
|---|---|---|---|---|
| Typ | Oficjalne REST API | Oficjalny osadzany odtwarzacz | Nieoficjalny klient InnerTube (JS/TS) | Nieoficjalny klient InnerTube (Python) |
| Klucz / konto | Klucz API (Google Cloud) | Brak | Brak | Brak (opcjonalnie cookies) |
| Limity | 10 000 jedn./dzień; `search.list` = 100 jedn. → ~100 wyszukiwań dziennie | Brak limitów zapytań | Brak oficjalnych; YouTube może dławić (429) | j.w. |
| Katalog YT Music (albumy, dyskografie, „radio”) | ❌ (tylko filmy, kanały, playlisty; `relatedToVideoId` usunięte w 2023) | — | ✅ | ✅ |
| Odtwarzanie | ❌ | ✅ (wideo widoczne, reklamy YouTube) | Technicznie potrafi deszyfrować strumienie — **w Larpify wyłączone** | Nie odtwarza |
| Regulamin | Pokryte YouTube API Services ToS | Pokryte (wymaga min. 200×200 px, bez ukrywania, bez blokowania reklam) | Poza ToS — automatyczny dostęp do prywatnego API | Poza ToS |
| Działa w przeglądarce | ✅ (CORS OK) | ✅ | Wymaga proxy (CORS) lub natywnego HTTP (Tauri) | ❌ (Python — wymagałby backendu) |
| Stabilność | Wysoka, wersjonowane | Wysoka | Średnia — zmiany po stronie YouTube psują parsery, projekt aktywnie utrzymywany | Średnia, j.w. |
| Licencja | — | — | MIT | MIT |

### Projekty referencyjne
- **Metrolist** (Android, Kotlin, GPL-3.0) i **SimpMusic** (KMP, GPL-3.0) — korzystają z InnerTube do katalogu i **odtwarzają strumienie audio bezpośrednio** (z pominięciem reklam). Tej części celowo nie przenosimy. Inspiracja: struktura ekranu głównego, „radio” z `next`, synchronizowane teksty, cache. **Nie kopiujemy kodu** (GPL byłby zaraźliwy dla Larpify).
- **Liner** — webowy klient z własnym UI nad katalogiem YouTube Music; pokazuje, że model „własny interfejs + katalog YT” jest wykonalny.
- **ytmusicapi** — świetna dokumentacja struktur odpowiedzi InnerTube; posłużyła jako referencja nazw pól. Nieużyta bezpośrednio (Python).

## Wybrana integracja

```
┌────────────── Larpify UI (React) ──────────────┐
│  stores (Zustand) ── MusicProvider interface    │
└─────────┬──────────────────────┬────────────────┘
          │ metadane             │ odtwarzanie
  ┌───────▼────────┐    ┌────────▼─────────────┐
  │ YtMusicProvider│    │ YouTubeEngine        │
  │ (YouTube.js,   │    │ (oficjalny IFrame    │
  │ retrieve_player│    │  Player API, widoczny│
  │ = false)       │    │  ≥200×200, reklamy YT)│
  └───────┬────────┘    └──────────────────────┘
          │ web: /api/yt proxy │ desktop: tauri-plugin-http
  ┌───────▼────────┐
  │YouTubeData     │  ← alternatywa w 100% oficjalna (klucz API)
  │Provider        │
  └────────────────┘
```

1. **Odtwarzanie: wyłącznie oficjalny YouTube IFrame Player API.** Odtwarzacz jest zawsze widoczny (panel „Teraz odtwarzane”, pełny ekran albo pływające okno ≥200×200 px), nie blokujemy reklam, nie wydzielamy ścieżki audio, nie pobieramy plików. To oznacza:
   - YouTube może wyświetlać reklamy — to cena legalnego, darmowego odtwarzania.
   - Odtwarzanie w tle przy zminimalizowanej aplikacji zależy od przeglądarki/systemu (na iOS/Android webview zwykle wstrzymuje). Nie obchodzimy tego.
   - Niektórzy wydawcy blokują osadzanie (błędy 101/150). Larpify wtedy szuka **innej, legalnie osadzalnej wersji** tego samego utworu (np. teledysk), a gdy jej brak — pomija utwór z komunikatem.
   - Wizualizacje nie mogą analizować prawdziwego sygnału (iframe jest cross-origin) — są **proceduralne**, reagują na stan odtwarzania.
2. **Metadane: YouTube.js (domyślnie)** — jedyna droga do pełnego katalogu YT Music (albumy, dyskografie, rekomendacje, wykresy) bez klucza. `retrieve_player: false` → biblioteka nie pobiera playera JS, więc deszyfrowanie strumieni jest niemożliwe z założenia. **Ryzyko**: InnerTube nie jest objęte ToS API; YouTube może to zablokować lub zmienić. Dlatego:
3. **Alternatywa oficjalna: YouTube Data API v3** — przełączana w Ustawieniach. Mniej funkcji (brak albumów/dyskografii, „radio” przybliżane wyszukiwaniem po wykonawcy), limit ok. 100 wyszukiwań dziennie, ale w pełni zgodna z regulaminem.
4. **Modularność**: każde źródło implementuje `MusicProvider` (`src/providers/types.ts`) z flagami `capabilities`; UI chowa niedostępne funkcje. Odtwarzanie jest oddzielone (`PlaybackEngine`). Dodanie np. licencjonowanego katalogu B2B lub Jamendo/Audius = nowy adapter + ewentualnie nowy silnik dla innego `PlaybackSource.kind`.

### Prawa autorskie
- Larpify nie hostuje, nie pobiera i nie cache’uje audio.
- W bazie przechowujemy tylko identyfikatory utworów i minimalne metadane do wyświetlenia (tytuł, wykonawcy, okładka-URL, czas).
- Teksty pochodzą z LRCLIB (licencja treści zależna od posiadaczy praw; LRCLIB udostępnia je publicznie) — nie są zapisywane w bazie, tylko krótko cache’owane w pamięci.
- Okładki są wyświetlane bezpośrednio z CDN Google (hotlink), nie kopiowane.

## Teksty: LRCLIB
- `GET /api/get` (dopasowanie po tytule, wykonawcy, albumie i czasie) → fallback `GET /api/search` z własnym scoringiem (podobieństwo tytułu/wykonawcy, różnica czasu).
- Synchronizacja słowo-po-słowie działa, gdy rekord zawiera rozszerzone LRC (`<mm:ss.xx>`). Większość rekordów LRCLIB jest synchronizowana liniami — wtedy pokazujemy linie (bez udawania synchronizacji słów).
- Fallback: niesynchronizowany tekst z YouTube Music (LyricFind) przez YouTube.js.

## Import ze Spotify
- **Spotify Web API (PKCE, bez sekretu)** — wymaga darmowej aplikacji w Spotify for Developers (`VITE_SPOTIFY_CLIENT_ID`) i dodania Redirect URI. W trybie deweloperskim Spotify ogranicza aplikację do zaproszonych użytkowników; Spotify w ostatnich latach zawęził dostęp do części endpointów dla nowych aplikacji — odczyt własnych playlist (`/me/playlists`, `/playlists/{id}/tracks`) jest dostępny, ale może wymagać, by użytkownik był właścicielem/współtwórcą playlisty.
- **CSV z Exportify** i **wklejona lista „Wykonawca - Tytuł”** — działają bez żadnych kluczy.
- Dopasowanie: wyszukiwanie w katalogu, ocena kandydatów (podobieństwo tytułu 60%, wykonawcy 40%, bonus/kara za czas trwania, kara za karaoke/cover/live), próg 0,55; 3 równoległe zapytania z limiterem.
