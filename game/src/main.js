// Boot and the one loop: input is read every frame, the world advances in fixed
// 1/60 s steps (several in a slow frame, none in a fast one), and the renderer
// paints what is there. The game moves between title, briefing, flying, paused
// and over. On the title screen an autopilot flies the first sortie's rings, so
// the backdrop is the game itself, flying.
//
// ?seed=N fixes the world. ?shot=cover|cockpit|landing|cargo (with &seed=N)
// stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, STEP } from './config.js';
import { createRandom } from './random.js';
import {
  createWorld, EVENT_CARGO, EVENT_CRASH, EVENT_LAND, EVENT_OVER, EVENT_RING,
} from './world.js';
import {
  ACTION_CAMERA, ACTION_CONFIRM, ACTION_FLAPS, ACTION_MUTE, ACTION_PAUSE,
  ACTION_RESTART, createInput,
} from './input.js';
import {
  createRenderer, SCREEN_BRIEFING, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY,
  SCREEN_TITLE,
} from './render.js';
import { createAudio } from './audio.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped, not replayed. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas, world);
const audio = createAudio();

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best score then lasts this visit only.
  }
}

// A debug hook for play-testing: the live screen, plane and run, nothing secret.
function expose(screen) {
  const p = world.state.plane;
  const run = world.state.run;
  const ring = world.nextRing();
  window.__cakrawala = {
    screen,
    plane: {
      x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z),
      heading: p.heading, pitch: p.pitch, roll: p.roll,
      speed: Math.round(p.speed * 10) / 10, throttle: p.throttle,
      flaps: p.flaps, airborne: p.airborne, fuel: Math.round(p.fuel),
    },
    nextRing: ring ? { x: ring.x, y: ring.y, z: ring.z } : null,
    run: {
      sortie: run.sortie, objectiveIndex: run.objectiveIndex, score: run.score,
      completed: run.completed, failed: run.failed, failReason: run.failReason,
      ringsPassed: run.ringsPassed, cargo: run.cargo, timer: Math.round(run.timer),
    },
    camera: world.state.camera,
    timeOfDay: world.state.timeOfDay,
  };
}

function runShot(name) {
  const scene = stageShot(name, world);
  expose(scene.screen);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

/** Autopilot for the title-screen backdrop: fly at the next ring, mind the ground. */
function attractInput() {
  const state = world.state;
  const p = state.plane;
  const ring = world.nextRing();
  const target = ring || { x: -550, y: 120, z: -500 };
  return {
    stick() {
      const desired = Math.atan2(target.x - p.x, -(target.z - p.z));
      let diff = desired - p.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const roll = Math.max(-1, Math.min(1, diff * 2));
      const ground = world.heightAt(p.x, p.z);
      const wantAlt = Math.max(target.y, ground + 90);
      const pitch = Math.max(-1, Math.min(1, (wantAlt - p.y) / 60));
      return { roll, pitch };
    },
    throttle() {
      if (p.speed < 48) return 1;
      if (p.speed > 54) return -1;
      return 0;
    },
    brake() { return false; },
  };
}

function runGame() {
  const input = createInput(canvas);
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let warnedStall = 0;

  // Screen readers (and anyone watching the page's text) hear the screen changes.
  function announce(message) {
    status.textContent = message;
  }

  function startSortie(index) {
    world.setSortie(index);
    screen = SCREEN_BRIEFING;
    announce(`${world.sorties[index].name}. ${world.sorties[index].brief}`);
  }

  function beginFlight() {
    screen = SCREEN_PLAY;
    announce('Flying.');
  }

  function endSortie() {
    screen = SCREEN_OVER;
    if (world.state.run.score > best) {
      best = world.state.run.score;
      saveBest(best);
    }
    const run = world.state.run;
    announce(run.completed
      ? `Sortie complete. Score ${run.score}. Best ${best}.`
      : `Sortie failed: ${run.failReason}. Score ${run.score}.`);
  }

  function handleActions() {
    const actions = input.takeActions();
    const sortieKey = input.takeSortie();
    if (sortieKey >= 1 && sortieKey <= 3 && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) {
      startSortie(sortieKey - 1);
      return;
    }
    if (actions & ACTION_MUTE) {
      audio.unlock();
      const muted = audio.toggleMute();
      announce(muted ? 'Sound off.' : 'Sound on.');
    }
    if (screen === SCREEN_TITLE) {
      if (actions & ACTION_CONFIRM) startSortie(world.state.run.sortie);
    } else if (screen === SCREEN_BRIEFING) {
      if (actions & ACTION_CONFIRM) beginFlight();
      else if (actions & ACTION_PAUSE) screen = SCREEN_TITLE;
    } else if (screen === SCREEN_PLAY) {
      if (actions & ACTION_PAUSE) {
        screen = SCREEN_PAUSED;
        announce('Paused.');
      } else if (actions & ACTION_CAMERA) {
        world.setCamera(world.state.camera === 'chase' ? 'cockpit' : 'chase');
      } else if (actions & ACTION_FLAPS) {
        world.state.plane.flaps = !world.state.plane.flaps;
        announce(world.state.plane.flaps ? 'Flaps down.' : 'Flaps up.');
      } else if (actions & ACTION_RESTART) {
        startSortie(world.state.run.sortie);
      }
    } else if (screen === SCREEN_PAUSED) {
      if (actions & (ACTION_PAUSE | ACTION_CONFIRM)) {
        screen = SCREEN_PLAY;
        announce('Flying.');
      }
    } else if (screen === SCREEN_OVER) {
      if (actions & ACTION_RESTART) startSortie(world.state.run.sortie);
      else if (actions & ACTION_CONFIRM) {
        const run = world.state.run;
        if (run.completed && run.sortie < world.sorties.length - 1) startSortie(run.sortie + 1);
        else {
          world.setSortie(0);
          screen = SCREEN_TITLE;
        }
      }
    }
  }

  function step() {
    const run = world.state.run;
    if (screen === SCREEN_TITLE) {
      // Attract mode: keep flying the rings; a crash just restarts the sortie.
      const events = world.step(STEP, attractInput(), true);
      if (events & EVENT_CRASH || run.completed) world.setSortie(run.sortie);
      return;
    }
    if (screen !== SCREEN_PLAY) return;
    const events = world.step(STEP, input, false);
    if (events & EVENT_RING) audio.ring();
    if (events & EVENT_LAND) audio.land();
    if (events & EVENT_CARGO) audio.cargo();
    if (events & EVENT_CRASH) {
      audio.crash();
      endSortie();
    } else if (events & EVENT_OVER) {
      endSortie();
    }
    // Stall warning beep, at most once every two seconds.
    const p = world.state.plane;
    const stall = p.flaps ? 19 : 24;
    if (p.airborne && p.speed < stall + 3 && world.state.elapsed - warnedStall > 2) {
      warnedStall = world.state.elapsed;
      audio.warn();
    }
    audio.update(p, p.airborne);
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best);
    expose(screen);
  }

  // Leaving the tab pauses a running game rather than letting it fly unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      announce('Paused.');
    }
  });
  document.addEventListener('pointerdown', () => audio.unlock(), { once: true });
  document.addEventListener('keydown', () => audio.unlock(), { once: true });

  announce('Cakrawala, Archipelago Air Mail. Press 1, 2 or 3 to choose a sortie.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
