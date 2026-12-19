// The screenshot scenes behind ?shot=cover|cockpit|landing|cargo. Each one
// stages a real world state — the aircraft placed in the air (or on final),
// then flown forward a short way by a simple autopilot that steers at the next
// ring or the runway — and returns the screen to draw over it. The frame is
// what a short game really looks like, and the same seed always gives the same
// frame. Painted twice by main.js, which then sets window.__shotReady.
import { STEP } from './config.js';
import { SCREEN_PLAY } from './render.js';

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/** An autopilot input: steer at a point, hold a target speed. */
function flyTo(world, target, speedTarget) {
  const state = world.state;
  return {
    stick() {
      const p = state.plane;
      const desired = Math.atan2(target.x - p.x, -(target.z - p.z));
      const diff = wrapAngle(desired - p.heading);
      const roll = Math.max(-1, Math.min(1, diff * 2.2));
      const dy = target.y - p.y;
      const pitch = Math.max(-1, Math.min(1, dy / 60));
      return { roll, pitch };
    },
    throttle() {
      const p = state.plane;
      if (p.speed < speedTarget - 2) return 1;
      if (p.speed > speedTarget + 2) return -1;
      return 0;
    },
    brake() { return false; },
  };
}

const NEUTRAL = {
  stick() { return { roll: 0, pitch: 0 }; },
  throttle() { return 0; },
  brake() { return false; },
};

function flyFor(world, input, seconds) {
  const steps = Math.round(seconds / STEP);
  for (let i = 0; i < steps; i += 1) world.step(STEP, input, false);
}

/**
 * Set `world` to the named scene (cover, cockpit, landing, cargo; any other
 * name is cover) and return the screen to draw over it and the best score.
 */
export function stageShot(name, world) {
  const state = world.state;
  if (name === 'cockpit') {
    // Morning, cockpit view, the first bay ring dead ahead over the harbour.
    world.setSortie(0);
    world.setCamera('cockpit');
    world.place({ x: -260, y: 165, z: -720, heading: 1.98, pitch: 0.02, roll: 0, speed: 50, throttle: 0.7, airborne: true });
    const ring = world.nextRing();
    flyFor(world, flyTo(world, ring, 50), 1.2);
    state.run.objectiveIndex = 1;
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'landing') {
    // Morning final approach to the home strip, flaps down, runway lights ahead.
    world.setSortie(0);
    world.setCamera('cockpit');
    const strip = world.stripById('home');
    world.place({
      x: strip.x - 460, y: strip.alt + 118, z: strip.z,
      heading: strip.heading, pitch: -0.04, roll: 0,
      speed: 32, throttle: 0.35, flaps: true, airborne: true,
    });
    flyFor(world, flyTo(world, { x: strip.x - 60, y: strip.alt + 95, z: strip.z }, 30), 1.2);
    world.place({ flaps: true });
    state.run.objectiveIndex = state.run.objectives.length - 1;
    return { screen: SCREEN_PLAY, best: 0 };
  }
  if (name === 'cargo') {
    // Midday cargo run: the mail is aboard, the clock is running, the next ring ahead.
    world.setSortie(1);
    world.setCamera('chase');
    for (let i = 0; i < 3; i += 1) state.rings[i].passed = true;
    state.run.ringsPassed = 3;
    state.run.cargo = true;
    state.run.timer = 182;
    state.run.objectiveIndex = 5;
    world.place({ x: 1150, y: 185, z: 60, heading: 2.64, pitch: 0.02, roll: -0.12, speed: 52, throttle: 0.72, airborne: true });
    flyFor(world, flyTo(world, { x: 1500, y: 160, z: 700 }, 52), 1.2);
    return { screen: SCREEN_PLAY, best: 0 };
  }
  // cover: dusk chase view, banking toward the amber ring over the coast.
  world.setSortie(2);
  world.setCamera('chase');
  world.place({ x: -820, y: 215, z: -1080, heading: 0.49, pitch: 0.05, roll: 0.4, speed: 56, throttle: 0.78, airborne: true });
  const ring = world.nextRing();
  flyFor(world, flyTo(world, ring, 56), 1.0);
  // Hold the bank for the frame: set it after the flying, without stepping.
  world.place({ roll: 0.52, pitch: 0.06 });
  state.run.objectiveIndex = 1;
  return { screen: SCREEN_PLAY, best: 0 };
}
