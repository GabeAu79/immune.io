# Cell Tower Defense

A tower-defense game that teaches how the immune system fights viruses, bacteria and parasites. Written for high school / AP Biology.

Students place immune cells beside a blood vessel to stop viruses reaching the vital organs. Innate cells work from the start; stealth viruses can only be beaten by building the adaptive chain (dendritic cell → helper T-cell → B cells and killer T-cells) with each cell in range of the next; HIV attacks the helper T-cells that hold the chain together. Then come the bacteria (Staph, E. coli, Strep, TB and the plague), and with them antibiotics and antibiotic resistance. Last comes a parasitic worm, too big for any cell to swallow, which takes mast cells and eosinophils to bring down.

## Run it

Double-click `index.html`. It needs no install, no build and no internet connection.

To share it with a class, upload the whole folder to any static host (GitHub Pages, a school web server, an LMS file area) and give students the link to `index.html`.

- **Class Mode**: 30 scripted waves, about 50 minutes: viruses in waves 1–15, bacteria in waves 16–20, a parasitic worm from wave 21, an injury (a cut to be sealed with platelets) in wave 23, and cancer from wave 25 (a short cutscene, then a tumor that grows over the last waves) to the final wave. Briefing cards introduce each new idea and each new invader.
- **Freeplay**: endless generated waves with every cell unlocked.

Controls: click a cell in the shop, then click the tissue to place it (hold Shift to place several). Click a placed cell to upgrade or sell it. Space starts a wave or pauses; Esc cancels; 1–9 pick a cell. Touch screens work: tap instead of click.

Developer mode (every cell unlocked, unlimited ATP, and a panel that spawns any enemy, skips a wave, or switches "in wave" on without starting one): click the neutrophil on the start screen and enter the password. Click it again to turn it off.

On phones and small windows the game switches to a compact layout (playfield on top in portrait, on the left in landscape) so the text stays readable. The breakpoints and sizes are at the top of `fit()` in `js/main.js`; the styles are the `body.compact` rules at the end of `css/style.css`.

## Change the wording or the balance

| To change | Edit |
|---|---|
| Any text students read: descriptions, briefing cards, encyclopedia, report card | `js/data/text.js` |
| Cell prices, stats, upgrades, starting ATP, clinic prices, unlock waves | `js/data/towers.js` |
| How a cell's look changes as it is upgraded: at how many upgrades it gets its second look (the final one needs every upgrade at its maximum; a B cell's comes with the Plasma Cell upgrade), or which upgrades give which set of details (`forms` on each cell); the outfits themselves (`GEAR`). A look changes nothing but the drawing | `js/data/towers.js`, `js/render/draw.js` |
| Virus, bacteria and worm health, speed, detection chance, rewards; the worm's size and armor (how little ordinary attacks do to it); Staph toxin, E. coli division, Strep tunnelling, the plague's needle and cloud; how fast each species gains antibiotic resistance; Toxoplasma's speed, health and reward | `js/data/enemies.js` |
| Antibiotic strength and cooldown, resistance cap and decay, immune-cell health, tunnel timings, the most granules allowed on the vessel | `js/data/towers.js` (`CTD.RULES`) |
| Vessel wall cells: the wave viruses start infecting them and how often, how many viruses an infected one holds each wave, when it bursts, how long a gap lasts, how long a Strep takes to kill the wall cell at a tunnel mouth (`wallCapTime`). Toxoplasma: first wave, chance per wave, how many at most. (The wave-9 briefing card is in `text.js`; move it if you change `wallWave`.) | `js/data/towers.js` (`CTD.RULES`, the `wall...` and `toxo...` lines) |
| An injury: how big the cut is, the size of the first rush, how long the lull after it lasts, how fast the flood then doubles and toughens, how tough and what kinds the invaders are, the price of platelets and how long a plug holds, how much faster inflamed cells work and how near the cut they must be, the size and rush of each cut in a double injury (the `cut...`, `platelet...` and `inflame...` entries) | `js/data/towers.js` (`CTD.RULES`) |
| What arrives in each wave; which wave is the injury; how fast the waves after the last scripted one grow, how many bosses they have (`bosses`, `bossEvery`, `bossSure`), and how often one of them is an injury or a double injury (`injury`, `injuryDouble`), all in `AFTER`; the boss rule for menu Freeplay is in `generate` | `js/data/waves.js` |
| Cancer: the wave it starts and where; how many cells make each stage, how fast it divides, how tough its cells are; how likely a presenter is to find it; how often new clones and cells without MHC appear; the size and strength of its microenvironment; how many macrophages it turns and how hard they hit; metastasis (pieces, damage, damage per wave); the price of chemotherapy; how weak NK cells are against it (the `cancer...`, `tumor...`, `tam...`, `met...`, `chemo...` entries and `nkVsTumor`). CAR-T: price, waves in the lab, reactivation price, how far it keeps from the vessel when it walks (`car...`), and its stats, rail gun and upgrades (`cart` in `CTD.TOWERS`; the upgrade names and what each stands for in biology are in `js/data/text.js`) | `js/data/towers.js` |
| How often a tumor starts in generated waves (`cancer` in `AFTER`), and from which Freeplay wave (`cancerFreeplay`) | `js/data/waves.js` |
| The cancer rules themselves (who can attack what, detection, suppression, turned macrophages, the lab) | `js/sim/tumor.js` |
| The cancer cutscene: its scenes, timings and captions | `js/ui/cutscene.js`, `css/cutscene.css` |
| The shape of the blood vessel | `js/sim/path.js` (`CTD.MAP.points`) |

After changing numbers, run the balance check (needs Node.js):

```
node tools/sim.js        # add -v for a wave-by-wave log
```

It plays whole games with scripted builds and confirms the teaching rules still hold: innate cells alone lose to stealth viruses, a correctly placed adaptive chain wins, a chain placed out of range never activates, infected cells burst unless killed by NK or killer T-cells, HIV destroys exposed helper T-cells, a vaccine gives a head start, antibiotics hurt bacteria and never viruses, each dose works less well than the last, a worm survives everything except mast cells and eosinophils, and a tumor is untouched by innate cells at stage 1, found only by chance, held but not cured by NK cells, and destroyed by trained killer T-cells or a CAR-T (which cannot cross the vessel: it shoots pieces of tumor in the blood, and a tumor on the far side, from where it stands), immunity to one tumor is no use against the next, and an injury that opens across a tumor cuts out the cells in its way.

## Biology notes

The game simplifies on purpose. Every encyclopedia entry ends with a "Game vs. real life" box that says what was simplified, so the encyclopedia doubles as a discussion prompt.

## Credits

All artwork is drawn in code, except the photograph of the Sun in the cancer cutscene (`assets/sun.jpg`): courtesy of NASA/SDO and the AIA, EVE, and HMI science teams (public domain), cropped and shrunk. Text is set in Comic Sans where installed; elsewhere the bundled [Comic Neue](https://github.com/crozynski/comicneue) is used (SIL Open Font License, see `assets/fonts/COMIC-NEUE-LICENSE.txt`).
