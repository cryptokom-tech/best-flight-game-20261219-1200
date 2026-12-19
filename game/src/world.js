// The game's rules and state, with no drawing and no browser in it: the archipelago,
// the aircraft and its flight model, the rings, the strips and the three sorties.
// step() advances one fixed step and returns what happened as bit flags, so the
// caller can react (sound, announcements) without the world knowing about screens.
// Coordinates: x east, z south, y up, all in metres; heading 0 is north (-z),
// clockwise. Nothing here allocates after createWorld returns.
import { CARGO, PLANE, RING, STEP, WORLD } from './config.js';

export const EVENT_RING = 1;
export const EVENT_LAND = 2;
export const EVENT_CRASH = 4;
export const EVENT_OVER = 8;
export const EVENT_CARGO = 16;
export const EVENT_REFUEL = 32;

const G = 9.81;
const GEAR = 1.2; // height of the fuselage above the ground when parked

// --- seeded value noise -------------------------------------------------------
// A hash of integer lattice points, smoothed into rolling terrain.
function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 974634211) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth(t) { return t * t * (3 - 2 * t); }

function valueNoise(x, z, seed) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = smooth(x - ix);
  const fz = smooth(z - iz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
}

function fbm(x, z, seed) {
  return valueNoise(x, z, seed) * 0.55
    + valueNoise(x * 2.13 + 7.7, z * 2.13 + 3.1, seed + 5) * 0.3
    + valueNoise(x * 4.31 + 13.7, z * 4.31 + 9.4, seed + 11) * 0.15;
}

// --- the archipelago ----------------------------------------------------------
const ISLANDS = [
  { name: 'Pulau Induk', x: -900, z: -700, r: 950, h: 95 },
  { name: 'Pulau Pelabuhan', x: 700, z: -900, r: 700, h: 72 },
  { name: 'Pulau Mercusuar', x: 1500, z: 900, r: 650, h: 82 },
  { name: 'Pulau Kelapa', x: -1800, z: 1200, r: 500, h: 58 },
  { name: 'Pulau Karang', x: 200, z: 1600, r: 420, h: 44 },
  { name: 'Gunung Api', x: -400, z: -2200, r: 620, h: 150 },
  { name: 'Pulau Timur', x: 2200, z: -1600, r: 450, h: 56 },
];

// Runway strips: flat benches with lights, windsock and a few buildings.
export const STRIPS = [
  {
    id: 'home', name: 'Pulau Induk', x: -550, z: -500, heading: Math.PI / 2,
    length: 700, width: 26, alt: WORLD.homeStripAlt,
  },
  {
    id: 'harbor', name: 'Pulau Pelabuhan', x: 700, z: -900, heading: Math.PI / 2,
    length: 560, width: 24, alt: 9,
  },
  {
    id: 'light', name: 'Pulau Mercusuar', x: 1500, z: 700, heading: 0,
    length: 520, width: 22, alt: WORLD.lightStripAlt,
  },
];

const SORTIES = [
  {
    name: 'Latihan Pagi', tod: 'morning', wind: 2,
    brief: 'Take off from Pulau Induk, thread the four bay rings, and land back home.',
    rings: [
      { x: -100, y: 150, z: -650 },
      { x: 350, y: 170, z: -850 },
      { x: 650, y: 160, z: -450 },
      { x: 100, y: 150, z: -250 },
    ],
    landStrip: 'home',
  },
  {
    name: 'Kargo Pelabuhan', tod: 'midday', wind: 3,
    brief: 'Land at Pulau Pelabuhan, load the mail crates, and deliver them to the lighthouse strip before the clock runs out.',
    rings: [
      { x: 1150, y: 160, z: -350 },
      { x: 1450, y: 180, z: 250 },
      { x: 1500, y: 150, z: 650 },
    ],
    landStrip: 'light',
    cargoStrip: 'harbor',
    timeLimit: CARGO.timeLimit,
  },
  {
    name: 'Senja Badai', tod: 'dusk', wind: 6,
    brief: 'Dusk run through the volcano valley: five rings, gusting wind, and a short-strip landing at the lighthouse.',
    rings: [
      { x: -650, y: 190, z: -1400 },
      { x: -400, y: 230, z: -1900 },
      { x: 100, y: 200, z: -1700 },
      { x: 700, y: 180, z: -1100 },
      { x: 1300, y: 170, z: -200 },
    ],
    landStrip: 'light',
  },
];

function stripLocal(strip, x, z) {
  // Coordinates along / across the strip, metres from its centre.
  const dx = x - strip.x;
  const dz = z - strip.z;
  const s = Math.sin(strip.heading);
  const c = Math.cos(strip.heading);
  return { along: dx * s - dz * c, across: dx * c + dz * s };
}

export function createWorld(random) {
  const seed = Math.floor(random() * 100000) | 0;

  function islandBump(x, z) {
    let sum = 0;
    for (let i = 0; i < ISLANDS.length; i += 1) {
      const isl = ISLANDS[i];
      const dx = x - isl.x;
      const dz = z - isl.z;
      const d2 = dx * dx + dz * dz;
      const sigma = isl.r / 2.1;
      sum += isl.h * Math.exp(-d2 / (2 * sigma * sigma));
    }
    return sum;
  }

  function heightAt(x, z) {
    const base = islandBump(x, z);
    const land = Math.max(0, Math.min(1, base / 30));
    let h = base + (fbm(x / 170, z / 170, seed) - 0.5) * 26 * land - 8;
    // Flatten a bench under each strip so the runway sits level.
    for (let i = 0; i < STRIPS.length; i += 1) {
      const strip = STRIPS[i];
      const local = stripLocal(strip, x, z);
      const halfL = strip.length / 2;
      const halfW = strip.width / 2 + 40;
      if (Math.abs(local.along) < halfL + 70 && Math.abs(local.across) < halfW + 70) {
        const ax = Math.max(0, Math.min(1, (halfL + 70 - Math.abs(local.along)) / 70));
        const az = Math.max(0, Math.min(1, (halfW + 70 - Math.abs(local.across)) / 70));
        const w = Math.min(ax, az);
        h = h * (1 - w) + strip.alt * w;
      }
    }
    return h;
  }

  // Trees, buildings, boats and the lighthouse, placed once from the seed.
  const trees = [];
  for (let i = 0; i < ISLANDS.length; i += 1) {
    const isl = ISLANDS[i];
    const count = Math.floor(isl.r / 14);
    for (let n = 0; n < count; n += 1) {
      const a = random() * Math.PI * 2;
      const d = Math.sqrt(random()) * isl.r * 0.92;
      const x = isl.x + Math.cos(a) * d;
      const z = isl.z + Math.sin(a) * d;
      const h = heightAt(x, z);
      if (h > 4) trees.push({ x, z, h, size: 6 + random() * 9, palm: random() < 0.4 });
    }
  }
  const buildings = [];
  for (let i = 0; i < STRIPS.length; i += 1) {
    const strip = STRIPS[i];
    for (let n = 0; n < 5; n += 1) {
      const along = (random() - 0.5) * strip.length * 0.7;
      const side = random() < 0.5 ? -1 : 1;
      const across = side * (strip.width / 2 + 26 + random() * 30);
      const s = Math.sin(strip.heading);
      const c = Math.cos(strip.heading);
      const x = strip.x + along * s + across * c;
      const z = strip.z - along * c + across * s;
      buildings.push({ x, z, h: heightAt(x, z), w: 14 + random() * 12, dep: 10 + random() * 8, ht: 7 + random() * 6 });
    }
  }
  const lighthouse = { x: 1500, z: 1150, h: heightAt(1500, 1150) };
  const boats = [];
  for (let n = 0; n < 6; n += 1) {
    const a = random() * Math.PI * 2;
    boats.push({ x: 700 + Math.cos(a) * (520 + random() * 200), z: -900 + Math.sin(a) * (520 + random() * 200), heading: random() * Math.PI * 2 });
  }

  const plane = {
    x: 0, y: 0, z: 0, heading: 0, pitch: 0, roll: 0,
    speed: 0, vs: 0, throttle: 0, flaps: false,
    airborne: false, fuel: PLANE.fuelMax, damage: 0,
  };
  const run = {
    sortie: 0, objectives: [], objectiveIndex: 0, score: 0,
    timer: 0, cargo: false, completed: false, failed: false,
    failReason: '', landedQuality: '', ringsPassed: 0, refuelHold: 0, loadHold: 0,
  };
  const rings = [];
  for (let i = 0; i < 5; i += 1) rings.push({ x: 0, y: 0, z: 0, passed: false, active: false });
  const messages = [];
  let lastTakeoffAt = -100;
  const state = {
    plane, run, rings, strips: STRIPS, islands: ISLANDS, trees, buildings,
    lighthouse, boats, messages, camera: 'chase', timeOfDay: 'morning',
    wind: 2, elapsed: 0, seed,
  };

  function stripById(id) {
    for (let i = 0; i < STRIPS.length; i += 1) if (STRIPS[i].id === id) return STRIPS[i];
    return STRIPS[0];
  }

  function message(text, seconds) {
    messages.push({ text, until: state.elapsed + (seconds || 4) });
    if (messages.length > 4) messages.shift();
  }

  function buildObjectives() {
    const sortie = SORTIES[state.run.sortie];
    const list = [{ id: 'takeoff', text: `Take off from ${stripById('home').name}` }];
    // The cargo run loads the mail first, then flies the rings on the way out.
    if (sortie.cargoStrip) {
      list.push({ id: 'cargo', text: `Land at ${stripById(sortie.cargoStrip).name} and load the mail` });
    }
    for (let i = 0; i < sortie.rings.length; i += 1) {
      list.push({ id: 'ring', text: `Fly through ring ${i + 1} of ${sortie.rings.length}` });
    }
    if (sortie.cargoStrip) {
      list.push({ id: 'deliver', text: `Deliver the mail to ${stripById(sortie.landStrip).name}` });
    } else {
      list.push({ id: 'land', text: `Land at ${stripById(sortie.landStrip).name}` });
    }
    return list;
  }

  function reset(sortieIndex) {
    const sortie = SORTIES[sortieIndex || 0];
    state.run.sortie = sortieIndex || 0;
    state.timeOfDay = sortie.tod;
    state.wind = sortie.wind;
    state.camera = 'chase';
    state.elapsed = 0;
    state.messages.length = 0;
    const home = stripById('home');
    const s = Math.sin(home.heading);
    const c = Math.cos(home.heading);
    // Parked at the west end of the home strip, facing down it.
    plane.x = home.x - s * (home.length / 2 - 60);
    plane.z = home.z + c * (home.length / 2 - 60);
    plane.y = home.alt + GEAR;
    plane.heading = home.heading;
    plane.pitch = 0;
    plane.roll = 0;
    plane.speed = 0;
    plane.vs = 0;
    plane.throttle = 0;
    plane.flaps = false;
    plane.airborne = false;
    plane.fuel = PLANE.fuelMax;
    plane.damage = 0;
    run.objectives = buildObjectives();
    run.objectiveIndex = 0;
    run.score = 0;
    run.timer = sortie.timeLimit || 0;
    run.cargo = false;
    run.completed = false;
    run.failed = false;
    run.failReason = '';
    run.landedQuality = '';
    run.ringsPassed = 0;
    run.refuelHold = 0;
    run.loadHold = 0;
    for (let i = 0; i < rings.length; i += 1) {
      const def = sortie.rings[i];
      rings[i].active = !!def;
      rings[i].passed = false;
      if (def) { rings[i].x = def.x; rings[i].y = def.y; rings[i].z = def.z; }
    }
    message(`${sortie.name} — ${sortie.brief}`, 6);
  }

  function currentObjective() {
    return run.objectives[run.objectiveIndex] || null;
  }

  function nextRing() {
    for (let i = 0; i < rings.length; i += 1) {
      if (rings[i].active && !rings[i].passed) return rings[i];
    }
    return null;
  }

  function onStrip(strip) {
    const local = stripLocal(strip, plane.x, plane.z);
    // The flat bench beside the asphalt counts: landing on the grass next to
    // the strip is still a landing there, just not a pretty one.
    return Math.abs(local.along) < strip.length / 2 && Math.abs(local.across) < strip.width / 2 + 14;
  }

  function stripAligned(strip) {
    let diff = Math.abs(plane.heading - strip.heading) % Math.PI;
    if (diff > Math.PI / 2) diff = Math.PI - diff;
    return diff < 0.35;
  }

  /** Place the aircraft exactly (screenshot staging, recovery after a crash). */
  function place(pose) {
    if (pose.x !== undefined) plane.x = pose.x;
    if (pose.y !== undefined) plane.y = pose.y;
    if (pose.z !== undefined) plane.z = pose.z;
    if (pose.heading !== undefined) plane.heading = pose.heading;
    if (pose.pitch !== undefined) plane.pitch = pose.pitch;
    if (pose.roll !== undefined) plane.roll = pose.roll;
    if (pose.speed !== undefined) plane.speed = pose.speed;
    if (pose.throttle !== undefined) plane.throttle = pose.throttle;
    if (pose.flaps !== undefined) plane.flaps = pose.flaps;
    if (pose.airborne !== undefined) plane.airborne = pose.airborne;
    if (pose.fuel !== undefined) plane.fuel = pose.fuel;
  }

  function step(dt, input, harmless) {
    let events = 0;
    state.elapsed += dt;
    const sortie = SORTIES[state.run.sortie];
    const objective = currentObjective();

    // --- controls ------------------------------------------------------------
    const stick = input.stick();
    const throttleDelta = input.throttle();
    plane.throttle = Math.max(0, Math.min(1, plane.throttle + throttleDelta * 0.45 * dt));
    const stall = plane.flaps ? PLANE.stallFlaps : PLANE.stallClean;

    // Bank follows the stick; pitch follows it too, but only in the air.
    const targetBank = stick.roll * PLANE.maxBank;
    const bankStep = PLANE.bankRate * dt;
    plane.roll += Math.max(-bankStep, Math.min(bankStep, targetBank - plane.roll));
    const targetPitch = plane.airborne
      ? (stick.pitch >= 0 ? stick.pitch * PLANE.maxPitchUp : stick.pitch * -PLANE.maxPitchDown)
      : (plane.speed > PLANE.rotation && stick.pitch > 0 ? 0.14 : 0);
    const pitchStep = PLANE.pitchRate * dt;
    plane.pitch += Math.max(-pitchStep, Math.min(pitchStep, targetPitch - plane.pitch));

    // --- speed ---------------------------------------------------------------
    const engineOut = plane.fuel <= 0;
    const thrust = engineOut ? 0 : plane.throttle * PLANE.thrust * (1 - (plane.speed / PLANE.max) * 0.4);
    const drag = PLANE.drag * plane.speed * plane.speed + (plane.airborne ? 0 : plane.speed * 0.25);
    let accel = thrust - drag - G * Math.sin(plane.pitch) * 0.55;
    if (!plane.airborne && input.brake()) accel -= 9;
    plane.speed = Math.max(0, plane.speed + accel * dt);

    // --- turning and vertical motion -----------------------------------------
    const windGust = state.timeOfDay === 'dusk'
      ? Math.sin(state.elapsed * 0.7) * 1.5 + Math.sin(state.elapsed * 1.9) * 0.8
      : 0;
    const windX = state.wind + windGust;
    if (plane.airborne) {
      plane.heading += Math.tan(plane.roll) * (G / Math.max(plane.speed, 12)) * dt;
      const liftFactor = Math.max(0, Math.min(1.15, plane.speed / stall));
      const climb = plane.speed * Math.sin(plane.pitch) * liftFactor;
      const sink = plane.speed < stall ? (stall - plane.speed) * 1.4 : 0;
      plane.vs = climb - sink;
    } else {
      // Taxi steering: a little heading authority from the stick at speed.
      plane.heading += stick.roll * 0.35 * Math.min(1, plane.speed / 20) * dt;
      plane.vs = 0;
      plane.y = heightAt(plane.x, plane.z) + GEAR;
    }
    const groundSpeed = plane.speed * Math.cos(plane.pitch);
    plane.x += Math.sin(plane.heading) * groundSpeed * dt + windX * dt * 0.12;
    plane.z += -Math.cos(plane.heading) * groundSpeed * dt;
    plane.y += plane.vs * dt;

    // --- fuel ------------------------------------------------------------------
    if (plane.throttle > 0 && !engineOut) {
      plane.fuel = Math.max(0, plane.fuel - PLANE.burnPerSec * (0.25 + plane.throttle) * dt);
    }
    if (plane.fuel <= 0 && !run.failed) message('OUT OF FUEL — glide to a strip!', 3);

    // --- ground contact --------------------------------------------------------
    const groundH = heightAt(plane.x, plane.z);
    if (!plane.airborne && plane.speed > PLANE.rotation && plane.pitch > 0.1 && plane.speed > stall * 0.9) {
      plane.airborne = true;
      lastTakeoffAt = state.elapsed;
      if (objective && objective.id === 'takeoff') {
        run.objectiveIndex += 1;
        message('Airborne!', 3);
      }
    }
    if (plane.airborne && plane.y <= groundH + GEAR) {
      if (plane.vs > 0.5) {
        // Rotating off the runway and still climbing: stay on the ground line, no touchdown.
        plane.y = groundH + GEAR;
      } else {
        const touchdownVs = plane.vs;
      plane.airborne = false;
      plane.vs = 0;
      if (groundH <= 0.5) {
        // Ditched in the sea.
        run.failed = true;
        run.failReason = 'Ditched in the sea';
        events |= EVENT_CRASH;
      } else if (Math.abs(touchdownVs) > 4.5 || plane.speed > 48) {
        run.failed = true;
        run.failReason = Math.abs(touchdownVs) > 4.5 ? 'Crashed on landing — too hard' : 'Crashed on landing — too fast';
        events |= EVENT_CRASH;
      } else {
        // A landing. Quality by vertical speed, and only on a strip counts for the sortie.
        // No farming: a hop straight back down after takeoff scores nothing.
        const earns = state.elapsed - lastTakeoffAt > 4;
        run.landedQuality = touchdownVs >= PLANE.smoothVs ? 'Smooth landing' : touchdownVs >= PLANE.firmVs ? 'Firm landing' : 'Hard landing';
        const bonus = !earns ? 0 : touchdownVs >= PLANE.smoothVs ? 300 : touchdownVs >= PLANE.firmVs ? 150 : 50;
        run.score += bonus;
        events |= EVENT_LAND;
        if (earns) message(`${run.landedQuality} +${bonus}`, 4);
        if (objective && (objective.id === 'land' || objective.id === 'deliver')) {
          const want = stripById(sortie.landStrip);
          if (onStrip(want) && stripAligned(want)) {
            run.objectiveIndex += 1;
            run.completed = true;
            events |= EVENT_OVER;
            message('Sortie complete!', 5);
          }
        }
      }
      }
    }

    // --- rings -------------------------------------------------------------------
    const ring = nextRing();
    if (ring && plane.airborne && !harmless) {
      const dx = plane.x - ring.x;
      const dy = plane.y - ring.y;
      const dz = plane.z - ring.z;
      if (dx * dx + dy * dy + dz * dz < RING.radius * RING.radius) {
        ring.passed = true;
        run.ringsPassed += 1;
        run.score += RING.score;
        events |= EVENT_RING;
        message(`Ring ${run.ringsPassed} of ${sortie.rings.length}  +${RING.score}`, 3);
        if (objective && objective.id === 'ring') run.objectiveIndex += 1;
      }
    }

    // --- cargo loading / refuel on a strip ---------------------------------------
    if (!plane.airborne && plane.speed < 2) {
      const cargoStrip = sortie.cargoStrip ? stripById(sortie.cargoStrip) : null;
      if (cargoStrip && onStrip(cargoStrip) && objective && objective.id === 'cargo') {
        run.loadHold += dt;
        if (run.loadHold > 3) {
          run.cargo = true;
          run.objectiveIndex += 1;
          run.score += CARGO.score;
          events |= EVENT_CARGO;
          message(`Mail loaded  +${CARGO.score} — deliver it before the clock runs out!`, 5);
        }
      } else {
        run.loadHold = 0;
      }
      // Parked on any strip: the ground crew refuels and patches the airframe.
      let parked = false;
      for (let i = 0; i < STRIPS.length; i += 1) if (onStrip(STRIPS[i])) parked = true;
      if (parked && plane.fuel < PLANE.fuelMax) {
        run.refuelHold += dt;
        if (run.refuelHold > 2) {
          plane.fuel = Math.min(PLANE.fuelMax, plane.fuel + 25 * dt);
          if (plane.fuel >= PLANE.fuelMax) {
            events |= EVENT_REFUEL;
            message('Tank full — terima kasih, ground crew!', 3);
          }
        }
      } else {
        run.refuelHold = 0;
      }
    } else {
      run.loadHold = 0;
      run.refuelHold = 0;
    }

    // --- cargo timer -------------------------------------------------------------
    // The clock runs on the delivery leg only: it starts when the mail is loaded.
    if (sortie.timeLimit && run.cargo && !run.completed && !run.failed) {
      run.timer -= dt;
      if (run.timer <= 0) {
        run.failed = true;
        run.failReason = 'Out of time — the mail missed the boat';
        events |= EVENT_CRASH;
      }
    }

    // --- world bounds --------------------------------------------------------------
    const half = WORLD.size / 2;
    if (Math.abs(plane.x) > half || Math.abs(plane.z) > half) {
      run.failed = true;
      run.failReason = 'Flew out of the charted islands — turn back!';
      events |= EVENT_CRASH;
    }

    // Expire old messages.
    while (messages.length > 0 && messages[0].until < state.elapsed) messages.shift();
    return events;
  }

  reset(0);
  return {
    state, reset, step, heightAt, place, nextRing, stripById, onStrip,
    sorties: SORTIES, currentObjective,
    setCamera(mode) { state.camera = mode; },
    setTimeOfDay(tod) { state.timeOfDay = tod; },
    setSortie(index) { reset(index); },
  };
}
