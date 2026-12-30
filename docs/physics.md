# Fysik och regler

Kod i `src/physics/`, tester i `world.test.ts`. Allt är egen kod.

## Mått
| Storhet | Värde | Status |
|---|---|---|
| Spelytans bredd och tjocklek | 508 mm, 76 mm | källa 1 |
| Trea, tvåa, foul-linje från änden | 152, 305, 1829 mm | källa 1 |
| Bordslängd 6,7 m, spelyta 6,3 m | 22 fot, 20 fot 8 tum | källa 1 |
| Kortare bord (2,7, 3,7 och 4,9 m) | foul-linjen på högst 42 % av längden | anpassat, reglerna gäller bara det långa |
| Ränna och sarg | 140 mm per sida | källa 1 |
| Rännans djup, spelytans höjd | 105 mm, 0,80 m | uppskattat; källa 2 anger 0,76 m |
| Puck | Ø 58,7 mm, höjd 19 mm, 340 g | källa 1 (310–355 g) |

## Rörelse
| Storhet | Värde | Status |
|---|---|---|
| Glidfriktion | 0,045 / 0,032 / 0,018 | **anpassat** till två klipp i källa 3, mätta bildruta för bildruta mot poängzonens 152 mm: cirka 0,037 för en puck som stannar efter en stöt, cirka 0,010 för ett skott med snurr. Osäkert, eftersom klippens uppspelningsfart kan vara ändrad |
| Studs stål mot stål | 0,88 | uppskattat |
| Kantfriktion | 0,12 | uppskattat |
| Skålning | 0,25 mm | uppskattat; bord ställs in svagt konkava |

- Friktionen summeras i tolv punkter längs puckens bärring. Snurr och glid delar på samma friktion, så en snurrande puck glider längre.
  Inbromsningen lägger mer tryck på framkanten, vilket ger en svag skruv.
- När tyngdpunkten passerar kanten tar en stel kropp över: pucken tippar, faller i rännan eller flyger ned på golvet.
- Tidssteg 1 ms. Handens fart i släppet blir puckens fart, 1:1.

## Regler (Knock-Off)
Fyra puckar var, varannan gång. Pucken ska helt passera foul-linjen. Bara den som ligger längst fram får poäng, för varje puck
framför motståndarens bästa: 1, 2, 3 eller 4 om den hänger över kortsidan. Den som får poäng börjar nästa omgång.

## Källor
1. Table Shuffleboard Tournament Rules, <https://shuffleboardfederation.com/shuffleboard-federation-official-table-shuffleboard-rules.html>
2. Bordsspecifikation, <https://www.shuffleboardfederation.com/20grchshta.html>
3. Skott och grepp, <https://www.mccluretables.com/pages/shuffleboard-shots>
