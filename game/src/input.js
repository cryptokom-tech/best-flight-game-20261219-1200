// Keyboard and mouse input for the stick, throttle, flaps, camera and menus.
// Held keys give a steering direction; one-shot presses (start, pause, flaps,
// camera, mute, sortie choice) are queued as bit flags and taken once by the
// loop, so a press between two frames is never lost and never counted twice.
// The mouse steers too: hold the left button and the stick follows the pointer.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_FLAPS = 4;
export const ACTION_CAMERA = 8;
export const ACTION_MUTE = 16;
export const ACTION_RESTART = 32;

const LEFT = new Set(['ArrowLeft', 'KeyA']);
const RIGHT = new Set(['ArrowRight', 'KeyD']);
const UP = new Set(['ArrowUp', 'KeyW']);
const DOWN = new Set(['ArrowDown', 'KeyS']);
const THROTTLE_UP = new Set(['ShiftLeft', 'ShiftRight']);
const THROTTLE_DOWN = new Set(['ControlLeft', 'ControlRight']);
const BRAKE = new Set(['Space']);
const CONFIRM = new Set(['Enter']);
const PAUSE = new Set(['KeyP', 'Escape']);
const FLAPS = new Set(['KeyF']);
const CAMERA = new Set(['KeyC']);
const MUTE = new Set(['KeyM']);
const RESTART = new Set(['KeyR']);
const SORTIE = new Set(['Digit1', 'Digit2', 'Digit3']);

export function createInput(target) {
  let left = false;
  let right = false;
  let up = false;
  let down = false;
  let throttleUp = false;
  let throttleDown = false;
  let brake = false;
  let actions = 0;
  let sortie = 0;
  // Mouse stick: -1..1 in each axis while the pointer is held down.
  let mouseDown = false;
  let mouseX = 0;
  let mouseY = 0;

  function keyDown(event) {
    if (LEFT.has(event.code)) left = true;
    else if (RIGHT.has(event.code)) right = true;
    else if (UP.has(event.code)) up = true;
    else if (DOWN.has(event.code)) down = true;
    else if (THROTTLE_UP.has(event.code)) throttleUp = true;
    else if (THROTTLE_DOWN.has(event.code)) throttleDown = true;
    else if (BRAKE.has(event.code)) brake = true;
    else if (CONFIRM.has(event.code)) { if (!event.repeat) actions |= ACTION_CONFIRM; }
    else if (PAUSE.has(event.code)) { if (!event.repeat) actions |= ACTION_PAUSE; }
    else if (FLAPS.has(event.code)) { if (!event.repeat) actions |= ACTION_FLAPS; }
    else if (CAMERA.has(event.code)) { if (!event.repeat) actions |= ACTION_CAMERA; }
    else if (MUTE.has(event.code)) { if (!event.repeat) actions |= ACTION_MUTE; }
    else if (RESTART.has(event.code)) { if (!event.repeat) actions |= ACTION_RESTART; }
    else if (SORTIE.has(event.code)) { if (!event.repeat) sortie = Number(event.code.slice(-1)); }
    else return;
    event.preventDefault();
  }

  function keyUp(event) {
    if (LEFT.has(event.code)) left = false;
    else if (RIGHT.has(event.code)) right = false;
    else if (UP.has(event.code)) up = false;
    else if (DOWN.has(event.code)) down = false;
    else if (THROTTLE_UP.has(event.code)) throttleUp = false;
    else if (THROTTLE_DOWN.has(event.code)) throttleDown = false;
    else if (BRAKE.has(event.code)) brake = false;
  }

  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  // A key released while the tab is hidden never sends keyup: let go of everything on blur.
  window.addEventListener('blur', () => {
    left = right = up = down = throttleUp = throttleDown = brake = false;
    mouseDown = false;
  });
  target.addEventListener('pointerdown', (event) => {
    mouseDown = true;
    mouseX = event.clientX;
    mouseY = event.clientY;
    actions |= ACTION_CONFIRM;
  });
  target.addEventListener('pointermove', (event) => {
    mouseX = event.clientX;
    mouseY = event.clientY;
  });
  target.addEventListener('pointerup', () => { mouseDown = false; });

  return {
    /** Stick deflection -1..1: roll from keys (or mouse), pitch from keys (or mouse). */
    stick() {
      let roll = (right ? 1 : 0) - (left ? 1 : 0);
      let pitch = (up ? 1 : 0) - (down ? 1 : 0);
      if (mouseDown) {
        const rect = target.getBoundingClientRect();
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        roll = Math.max(-1, Math.min(1, (mouseX - cx) / (rect.width * 0.28)));
        pitch = Math.max(-1, Math.min(1, (cy - mouseY) / (rect.height * 0.28)));
      }
      return { roll, pitch };
    },
    /** Throttle change -1..1 while held. */
    throttle() {
      return (throttleUp ? 1 : 0) - (throttleDown ? 1 : 0);
    },
    brake() { return brake; },
    /** The one-shot presses since the last call, as ACTION_* flags. */
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    /** A sortie number key (1-3) pressed since the last call, or 0. */
    takeSortie() {
      const taken = sortie;
      sortie = 0;
      return taken;
    },
  };
}
