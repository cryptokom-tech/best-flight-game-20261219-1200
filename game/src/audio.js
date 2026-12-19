// Synthesised sound, no audio files: an engine hum that follows the throttle,
// wind noise that follows the airspeed, a chime for a ring, a thud for a
// landing and a beep for a warning. Everything is built with WebAudio, so the
// game loads nothing over the network. Created lazily on the first gesture,
// because browsers will not start audio before one.
export function createAudio() {
  let ctx = null;
  let master = null;
  let engineOsc = null;
  let engineOsc2 = null;
  let engineGain = null;
  let windSrc = null;
  let windGain = null;
  let windFilter = null;
  let muted = false;
  let started = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.5;
      master.connect(ctx.destination);
      // Engine: two detuned saws through a low-pass, pitch and level follow throttle.
      engineOsc = ctx.createOscillator();
      engineOsc.type = 'sawtooth';
      engineOsc.frequency.value = 55;
      engineOsc2 = ctx.createOscillator();
      engineOsc2.type = 'sawtooth';
      engineOsc2.frequency.value = 55.7;
      const engineFilter = ctx.createBiquadFilter();
      engineFilter.type = 'lowpass';
      engineFilter.frequency.value = 420;
      engineGain = ctx.createGain();
      engineGain.gain.value = 0;
      engineOsc.connect(engineFilter);
      engineOsc2.connect(engineFilter);
      engineFilter.connect(engineGain);
      engineGain.connect(master);
      engineOsc.start();
      engineOsc2.start();
      // Wind: looped noise through a band-pass, level follows airspeed.
      const len = ctx.sampleRate * 2;
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
      windSrc = ctx.createBufferSource();
      windSrc.buffer = buffer;
      windSrc.loop = true;
      windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 600;
      windFilter.Q.value = 0.6;
      windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();
      started = true;
      return true;
    } catch {
      return false;
    }
  }

  function tone(freq, dur, type, level, when) {
    if (!ctx || muted) return;
    const t0 = ctx.currentTime + (when || 0);
    const osc = ctx.createOscillator();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t0);
    gain.gain.linearRampToValueAtTime(level || 0.2, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  return {
    /** Call from any user gesture; safe to call repeatedly. */
    unlock() {
      if (ensure() && ctx.state === 'suspended') ctx.resume().catch(() => {});
    },
    /** Continuous engine + wind, from the live flight state. */
    update(plane, airborne) {
      if (!ctx || muted) return;
      const t = ctx.currentTime;
      const rpm = 50 + plane.throttle * 70 + plane.speed * 0.35;
      engineOsc.frequency.setTargetAtTime(rpm, t, 0.08);
      engineOsc2.frequency.setTargetAtTime(rpm * 1.012 + 0.7, t, 0.08);
      const level = plane.throttle > 0.02 ? 0.05 + plane.throttle * 0.075 : 0;
      engineGain.gain.setTargetAtTime(muted ? 0 : level, t, 0.1);
      const wind = airborne ? Math.min(0.16, plane.speed * 0.0022) : 0;
      windGain.gain.setTargetAtTime(muted ? 0 : wind, t, 0.15);
      windFilter.frequency.setTargetAtTime(400 + plane.speed * 14, t, 0.15);
    },
    ring() {
      tone(660, 0.16, 'sine', 0.22, 0);
      tone(880, 0.2, 'sine', 0.22, 0.09);
      tone(1320, 0.28, 'sine', 0.18, 0.18);
    },
    land() {
      tone(90, 0.25, 'sine', 0.4, 0);
      tone(140, 0.18, 'triangle', 0.2, 0.02);
    },
    crash() {
      tone(70, 0.7, 'sawtooth', 0.3, 0);
      tone(48, 0.9, 'sine', 0.35, 0.05);
    },
    cargo() {
      tone(520, 0.14, 'triangle', 0.2, 0);
      tone(780, 0.2, 'triangle', 0.2, 0.1);
    },
    warn() {
      tone(880, 0.12, 'square', 0.08, 0);
      tone(880, 0.12, 'square', 0.08, 0.18);
    },
    toggleMute() {
      muted = !muted;
      if (master) master.gain.value = muted ? 0 : 0.5;
      return muted;
    },
    get muted() { return muted; },
    get ready() { return started; },
  };
}
