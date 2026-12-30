# Shuffleboard i AR

Bordsshuffleboard för Meta Quest 3, byggt med TypeScript, Three.js, WebXR och Vite. Spelas i Quests webbläsare: ställ ett bord i rummet och möt Kim.

## Spela

| Kontroll | Gör |
| --- | --- |
| Peka på golvet + avtryckaren | Ställer ut bordet. Spak i sidled vrider, upp/ned ändrar längden |
| Håll in greppet eller avtryckaren vid en röd puck | Tar pucken. Den följer handen över bordet |
| Skjut fram handen och släpp | Skjuter. Farten är samma som handens, och vrids handleden får pucken snurr |
| Släpp stilla på bordet | Ställer ned pucken så att du kan sikta om |
| A / X | Meny: längd, fart, nivå, Kims sida, poäng, flytta bordet, avsluta |

Utan headset: håll ned musknappen, dra uppåt och släpp. M öppnar menyn.

## Köra lokalt

```sh
npm install
npm run dev
npm test
```

AR kräver ett headset och HTTPS (eller `localhost`). Varje push till `main` publicerar sidan (Settings → Pages → Source: GitHub Actions).

## Koden

| Mapp | Innehåll |
| --- | --- |
| `src/physics/` | Mått, glidning, krockar och fall. Se `docs/physics.md` |
| `src/game/` | Regler, spelloop, Kims skottval, kontroller, placering i rummet |
| `src/view/` | Bord, puckar, Kim, händer, tavla |
| `src/audio/` | Syntetiska ljud |
| `tools/`, `dev/` | Texturbygge och skript för provbilder |

## Licenser

Alla assets är CC0 eller egengjorda, utom typsnittet Barlow (SIL Open Font License). Se `docs/licenses/`.
