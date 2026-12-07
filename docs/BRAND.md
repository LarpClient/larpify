# Larpify — identyfikacja wizualna

- **Nazwa:** Larpify · **zapis marketingowy:** `larpify.` (kropka zawsze w limonce)
- **Slogan:** Your music. Your rules.
- **Charakter:** nowoczesny, minimalistyczny, technologiczny, premium.

## Znak
Trzy rosnące słupki korektora (muzyka + wzrost) objęte orbitą (ruch, odtwarzanie w pętli), z wyciętym trójkątem „play” w najwyższym słupku i czteroramienną iskrą (premium, odkrywanie). Znak nawiązuje do rodziny marki Larp (słupki, orbita, gwiazdka), zastępując symbol waluty przyciskiem play.

Pliki: `public/larpify-icon.svg` (ikona aplikacji), `src/brand/Logo.tsx` (`LogoMark`, `Wordmark`, `Logo`; wersja animowana na ekranie startowym). Ikony platformowe generuje `npx tauri icon public/larpify-icon.svg`.

## Kolory
| Token | Ciemny | Jasny | Użycie |
|---|---|---|---|
| `--accent` | `#B5FF65` | `#B5FF65` | neonowa limonka — przyciski główne, aktywne stany |
| `--accent-strong` | `#C9FF8A` | `#5E9E10` | tekst akcentu (kontrast w jasnym motywie) |
| `--bg` | `#07080A` | `#F4F5F1` | głęboka czerń / tło |
| `--surface` | `#14171B` | `#FFFFFF` | grafit — karty |
| `--surface-2` | `#1B1F24` | `#EEF0EA` | pola, chipy |
| `--fg` | `#F3F5F0` | `#0B0C0E` | tekst |

## Typografia
- **Space Grotesk** — nagłówki, wordmark (geometryczny, techniczny charakter)
- **Inter** — interfejs i tekst

## Zasady
- Limonka jako akcent, nie tło dużych powierzchni (wyjątek: okładka „Polubione”).
- Gradienty dynamiczne generowane z dominującego koloru okładki, przyciemniane dla czytelności.
- Subtelny glassmorphism tylko na warstwach pływających (menu, toasty, pełny ekran).
