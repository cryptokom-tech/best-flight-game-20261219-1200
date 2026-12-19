// Cakrawala — Archipelago Air Mail. Every tuning number and colour in one place.
// The playfield is a fixed 1280x720 logical area; the renderer scales it to the
// window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720 };

// The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate.
export const STEP = 1 / 60;

// World units are metres. Sea level is y = 0; the archipelago spans about 6 km.
export const WORLD = {
  size: 6400,
  seaLevel: 0,
  // Runway elevations (m above sea level).
  homeStripAlt: 8,
  lightStripAlt: 10,
};

// The aircraft: a small high-wing courier plane ("Si Kancil Air", the mouse-deer of the sky).
export const PLANE = {
  // Speeds in m/s. Note the flight model's top level speed at full throttle
  // is ~43 m/s (thrust meets drag there), so any cruise target above ~40
  // just pins the throttle at 1.0 and burns the tank for nothing.
  stallClean: 24,
  stallFlaps: 19,
  cruise: 55,
  max: 78,
  rotation: 26,
  // How fast the stick moves bank and pitch targets (rad/s).
  bankRate: 1.5,
  pitchRate: 0.9,
  maxBank: 0.95,
  maxPitchUp: 0.42,
  maxPitchDown: -0.38,
  // Thrust / drag.
  thrust: 26,
  drag: 0.011,
  // Fuel in arbitrary units. A sortie flown at full throttle burns about
  // 0.63/s, so a full tank lasts ~350 s — enough for any sortie plus a
  // go-around or two, with the 240 s cargo clock still the binding limit.
  // Running dry is still possible if you dawdle: the tank is a budget,
  // not a decoration. (Was 100: at full throttle that emptied after ~145 s,
  // mid-approach, so no sortie could ever be finished.)
  fuelMax: 220,
  burnPerSec: 0.5,
  // Landing quality bands: vertical speed at touchdown (m/s).
  smoothVs: -1.6,
  firmVs: -3.2,
};

export const RING = { radius: 20, score: 100 };
export const CARGO = { score: 200, timeLimit: 240 };

// Golden-hour palette: amber sun, teal sea, green islands.
export const PALETTE = {
  // Sky gradients per time of day: [top, mid, horizon].
  skyMorning: ['#2f6fb4', '#7fb2dd', '#cfe6f2'],
  skyMidday: ['#1e63a8', '#5ea3d8', '#bfe0f0'],
  skyDusk: ['#2c2a55', '#c65f3c', '#f7b267'],
  sunMorning: '#fff3c4',
  sunDusk: '#ff9a3c',
  seaDeep: '#0d5e75',
  seaShallow: '#2fa8a0',
  seaGlint: '#ffd98a',
  sand: '#e8d29a',
  grass: '#5da24a',
  forest: '#2f6b34',
  rock: '#8a7f72',
  runway: '#3a3f46',
  runwayLine: '#f5f0dc',
  ring: '#ffb02e',
  ringGlow: 'rgba(255,176,46,0.35)',
  hud: '#e8f4ff',
  hudDim: '#9fc3dd',
  hudAmber: '#ffb02e',
  hudRed: '#ff5a4e',
  panel: '#1c2126',
  panelLit: '#2a3138',
  text: '#f2f6f8',
  muted: '#9fb2bf',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best score is kept between visits (this browser only). */
export const BEST_KEY = 'cakrawala.best';
