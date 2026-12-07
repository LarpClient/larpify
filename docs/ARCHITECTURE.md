# Larpify — architektura

## Struktura katalogów

```
larpify/
├─ src/
│  ├─ brand/            Logo, znak, wordmark (SVG + animacje)
│  ├─ core/types.ts     Model domenowy niezależny od dostawcy (Track, Album, Artist…)
│  ├─ providers/        Warstwa integracji muzycznej
│  │  ├─ types.ts       Kontrakt MusicProvider + ProviderError
│  │  ├─ registry.ts    Rejestr / fabryka dostawców
│  │  ├─ http.ts        fetch: proxy (web) / tauri-plugin-http (desktop)
│  │  ├─ ytmusic/       YouTube Music przez YouTube.js (+ mapery węzłów)
│  │  └─ youtubeData/   Oficjalne YouTube Data API v3
│  ├─ player/           PlaybackEngine, YouTubeEngine (IFrame), store odtwarzacza
│  ├─ lyrics/           Parser LRC (linie + słowa), klient LRCLIB
│  ├─ stores/           Zustand: settings, library (+ outbox synchronizacji), ui, auth
│  ├─ services/         supabase, sync, stats, import Spotify/CSV, kolor okładki
│  ├─ components/       Reużywalne komponenty UI
│  ├─ pages/            Ekrany (lazy-loaded)
│  ├─ i18n/             pl / en
│  └─ lib/              utils, cache/limiter/retry, kolejka (czysta logika), hooki
├─ server/ytProxy.ts    Proxy metadanych dla dev/preview (whitelista hostów)
├─ supabase/
│  ├─ migrations/       Schemat PostgreSQL + RLS
│  └─ functions/yt-proxy  Edge Function proxy dla produkcyjnej wersji web
├─ src-tauri/           Powłoka desktopowa (Windows/macOS/Linux; Android/iOS przez `tauri android|ios init`)
├─ tests/               Vitest: jednostkowe + integracyjne (LIVE=1)
└─ docs/
```

## Przepływy

**Wyszukiwanie** → `useProvider().search()` → `TtlCache` (10 min, deduplikacja zapytań w locie) → `RateLimiter` (8 req/s) → `withRetry` → YouTube.js → mapery → `SearchResults`.

**Odtwarzanie** → `usePlayer.playTracks()` → czysta logika kolejki (`lib/queue.ts`) → `YouTubeEngine.load()` → zdarzenia IFrame → stan w store. Zegar pozycji w osobnym store (`useClock`) aby nie renderować całej aplikacji 4×/s. Media Session API → klawisze multimedialne systemu.

**Autoodtwarzanie** → gdy zostają ≤2 utwory w kolejce i `repeat=off` → `provider.getRadio(bieżący)` → dopisanie unikalnych utworów.

**Historia/statystyki** → odsłuch zaliczany po ≥30 s lub ≥50% utworu → `library.addHistory` → statystyki liczone lokalnie (`services/stats.ts`); widoki SQL `listening_stats`/`top_tracks` po stronie Supabase.

**Synchronizacja** (local-first) → każda mutacja biblioteki dopisuje operację do `outbox` (persistowany) → `flushOutbox` po zalogowaniu/online/debounce → `pullRemote` przy logowaniu, focusie okna i zdarzeniach Realtime → scalanie: polubienia — suma (z poszanowaniem oczekujących „unlike”), playlisty — last-write-wins po `updated_at`, usunięcia — tombstone `deleted_at`. Ustawienia synchronizowane bez kluczy API.

## Bezpieczeństwo
- Supabase: RLS na każdej tabeli (`auth.uid() = user_id`), tylko klucz `anon` w froncie, sesja odświeżana automatycznie.
- Proxy metadanych: whitelista 3 hostów YouTube, tylko HTTPS, limit body 512 KB, brak przekazywania cookies, **nie** proxyuje `googlevideo.com` (strumieni).
- Tauri: `http:default` ograniczone do tych samych hostów; restrykcyjne CSP.
- Klucz YouTube Data API trzymany lokalnie (nie synchronizowany); zalecane ograniczenie po HTTP referrer.
- Token Spotify tylko w `sessionStorage`, PKCE bez sekretu.

## Wydajność
- Lazy loading wszystkich stron; osobne chunki dla YouTube.js, Supabase, framer-motion.
- Obrazy `loading="lazy"`, rozmiar dobierany przez parametry CDN (`=w120` vs `=w544`).
- Cache metadanych w pamięci z TTL (bez trwałego zapisu treści dostawcy).
