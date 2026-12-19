# Cakrawala — Archipelago Air Mail

[![make.fun](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/cryptokom-tech/best-flight-game-20261219-1200/rank.svg)](https://make.fun/c/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/cryptokom-tech/best-flight-game-20261219-1200/reward.svg)](https://make.fun/c/best-flight-game-20261219-1200)

A complete, original flight game for the make.fun
[best flight game bounty](https://make.fun/c/best-flight-game-20261219-1200).
You fly "Si Kancil Air", a small courier plane, carrying the mail between the
islands of a seeded archipelago: through the bay rings at dawn, a timed cargo
run to the lighthouse strip, and a dusk valley run past the volcano — minding
fuel, wind, gusts and the airframe on every landing.

## Play

The game is static files under `game/` with no network requests. Serve it
and open it in a desktop browser:

```sh
node serve.ts        # then open http://localhost:8080
```

Or hand the entry in exactly as the grader does:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Controls

- **Mouse / WASD / arrow keys** — stick: bank and pitch
- **Shift / Ctrl** — throttle up / down · **Space** — brake
- **F** — flaps · **C** — chase / cockpit camera · **P** — pause · **M** — sound
- **1 / 2 / 3** — choose a sortie · **Enter** — start / continue · **R** — retry

## The sorties

1. **Latihan Pagi** — take off from Pulau Induk, fly the four bay rings, land back home.
2. **Kargo Pelabuhan** — land at Pulau Pelabuhan, load the mail crates, deliver them to the lighthouse strip before the clock runs out.
3. **Senja Badai** — dusk run through the volcano valley: five rings, gusting wind, and a short-strip landing at Pulau Mercusuar.

Landing quality is scored (smooth / firm / hard), fuel burns with the throttle
and the ground crew refuels and patches the airframe while you are parked on a
strip. After the campaign, free flight keeps the rings coming.

## How it is built

Canvas 2D software renderer, no libraries, no network: a seeded heightfield
archipelago (seven islands, beaches, forest, a volcano), a sea with sun
glints, runway strips with edge lights, a lighthouse with a rotating beam,
trees, houses and boats, a high-wing courier plane with a spinning prop and
nav lights, and a lit six-gauge instrument panel in the cockpit. All sound is
synthesised with WebAudio (engine, wind, ring chime, landing thud). The
screenshots under `screenshots/` are real renders of the game's own code,
staged by `game/src/shots.js` (`?shot=cover|cockpit|landing|cargo`).
