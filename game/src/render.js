// Drawing only: the world's state and the current screen in, pixels out. The
// 1280x720 playfield is scaled to fit the window and centred, the margin filled
// with the backdrop colour. A Canvas 2D software renderer: sky, sea and a
// heightfield mesh projected from the aircraft's camera, then the rings, the
// strips, the trees and buildings, the aircraft (chase) or the lit instrument
// panel (cockpit), and the HUD with altitude, speed and heading.
import { FIELD, FONT, PALETTE, PLANE, RING } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_BRIEFING = 'briefing';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const F = 514; // focal length in logical pixels (about a 70 degree field of view)
const ROWS = 26;
const COLS = 44;
const DEPTH0 = 30;
const DEPTH_F = 1.22;

function hash01(x, z) {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/** Smooth value noise for organic patches (forest, brightness variation). */
function smoothNoise(x, z) {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx);
  const sz = fz * fz * (3 - 2 * fz);
  const a = hash01(ix, iz);
  const b = hash01(ix + 1, iz);
  const c = hash01(ix, iz + 1);
  const d = hash01(ix + 1, iz + 1);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

function mix(a, b, t) { return a + (b - a) * t; }

function hexRgb(hex) {
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function shadeRgb(hex, f) {
  const c = hexRgb(hex);
  return [
    Math.round(clamp(c[0] * f, 0, 255)),
    Math.round(clamp(c[1] * f, 0, 255)),
    Math.round(clamp(c[2] * f, 0, 255)),
  ];
}

function shade(hex, f) {
  const c = shadeRgb(hex, f);
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

function hazeColor(rgb, hazeHex, t) {
  const b = hexRgb(hazeHex);
  return `rgb(${Math.round(mix(rgb[0], b[0], t))},${Math.round(mix(rgb[1], b[1], t))},${Math.round(mix(rgb[2], b[2], t))})`;
}

function fmtInt(n) { return Math.round(n).toLocaleString('en-US'); }

export function createRenderer(canvas, world) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const fonts = new Map();

  // Fixed cloud puffs, placed once (deterministic, so screenshots repeat).
  const clouds = [];
  let cs = 1234567;
  const crand = () => {
    cs = (cs * 1103515245 + 12345) & 0x7fffffff;
    return cs / 0x7fffffff;
  };
  for (let i = 0; i < 16; i += 1) {
    clouds.push({
      x: (crand() - 0.5) * 6000,
      z: (crand() - 0.5) * 6000,
      y: 380 + crand() * 160,
      w: 160 + crand() * 220,
    });
  }

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / FIELD.width, height / FIELD.height);
    view.x = (width - FIELD.width * view.scale) / 2;
    view.y = (height - FIELD.height * view.scale) / 2;
  }

  function text(value, x, y, size, color, align, bold) {
    const key = `${size}${bold ? 'b' : ''}`;
    if (!fonts.has(key)) fonts.set(key, `${bold ? '700 ' : ''}${size}px ${FONT}`);
    context.font = fonts.get(key);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.fillText(value, x, y);
  }

  // --- camera ------------------------------------------------------------------
  function camera(state) {
    const p = state.plane;
    const h = p.heading;
    const pitch = state.camera === 'cockpit' ? p.pitch : p.pitch * 0.5 - 0.05;
    const fx = Math.sin(h) * Math.cos(pitch);
    const fy = Math.sin(pitch);
    const fz = -Math.cos(h) * Math.cos(pitch);
    const rx = Math.cos(h);
    const rz = Math.sin(h);
    const ux = -Math.sin(h) * Math.sin(pitch);
    const uy = Math.cos(pitch);
    const uz = Math.cos(h) * Math.sin(pitch);
    let cx;
    let cy;
    let cz;
    if (state.camera === 'cockpit') {
      cx = p.x + Math.sin(h) * 1.2;
      cy = p.y + 1.15;
      cz = p.z - Math.cos(h) * 1.2;
    } else {
      cx = p.x - Math.sin(h) * 15;
      cy = p.y + 4.2;
      cz = p.z + Math.cos(h) * 15;
    }
    const rollA = -p.roll * 0.35;
    const cosR = Math.cos(rollA);
    const sinR = Math.sin(rollA);
    return {
      x: cx, y: cy, z: cz, fx, fy, fz, rx, rz, ux, uy, uz, cosR, sinR,
      project(px, py, pz) {
        const dx = px - cx;
        const dy = py - cy;
        const dz = pz - cz;
        const czv = dx * fx + dy * fy + dz * fz;
        if (czv < 3) return null;
        let cxv = dx * rx + dz * rz;
        let cyv = dx * ux + dy * uy + dz * uz;
        const tx = cxv * cosR - cyv * sinR;
        const ty = cxv * sinR + cyv * cosR;
        return { x: FIELD.width / 2 + (tx / czv) * F, y: FIELD.height / 2 - (ty / czv) * F, d: czv };
      },
    };
  }

  function skyColors(tod) {
    if (tod === 'dusk') return PALETTE.skyDusk;
    if (tod === 'midday') return PALETTE.skyMidday;
    return PALETTE.skyMorning;
  }

  function sunDir(tod) {
    if (tod === 'dusk') return { x: -0.94, y: 0.14, z: 0.31 };
    if (tod === 'midday') return { x: 0.3, y: 0.86, z: 0.42 };
    return { x: 0.83, y: 0.5, z: -0.24 };
  }

  function drawSky(state, cam) {
    const colors = skyColors(state.timeOfDay);
    const grad = context.createLinearGradient(0, 0, 0, FIELD.height);
    grad.addColorStop(0, colors[0]);
    grad.addColorStop(0.55, colors[1]);
    grad.addColorStop(1, colors[2]);
    context.fillStyle = grad;
    context.fillRect(0, 0, FIELD.width, FIELD.height);
    // Sun with a warm glow.
    const sd = sunDir(state.timeOfDay);
    const sun = cam.project(cam.x + sd.x * 3000, cam.y + sd.y * 3000, cam.z + sd.z * 3000);
    let sunX = FIELD.width * 0.72;
    let sunY = state.timeOfDay === 'dusk' ? 300 : 130;
    if (sun) { sunX = sun.x; sunY = sun.y; }
    const sunColor = state.timeOfDay === 'dusk' ? PALETTE.sunDusk : PALETTE.sunMorning;
    const glow = context.createRadialGradient(sunX, sunY, 4, sunX, sunY, 150);
    glow.addColorStop(0, sunColor);
    glow.addColorStop(0.25, state.timeOfDay === 'dusk' ? 'rgba(255,154,60,0.45)' : 'rgba(255,243,196,0.5)');
    glow.addColorStop(1, 'rgba(255,154,60,0)');
    context.fillStyle = glow;
    context.fillRect(sunX - 150, sunY - 150, 300, 300);
    context.fillStyle = sunColor;
    context.beginPath();
    context.arc(sunX, sunY, state.timeOfDay === 'dusk' ? 26 : 20, 0, Math.PI * 2);
    context.fill();
    // Clouds as soft billboards.
    const tint = state.timeOfDay === 'dusk' ? 'rgba(255,214,170,0.38)' : 'rgba(255,255,255,0.42)';
    context.fillStyle = tint;
    for (let i = 0; i < clouds.length; i += 1) {
      const cl = clouds[i];
      const pt = cam.project(cl.x, cl.y, cl.z);
      if (!pt || pt.d > 4200) continue;
      const w = (cl.w * F) / pt.d;
      const h = w * 0.32;
      context.beginPath();
      context.ellipse(pt.x, pt.y, w / 2, h / 2, 0, 0, Math.PI * 2);
      context.fill();
    }
    return { sunX, sunY };
  }

  function drawSea(state, cam, sun) {
    // The horizon where the sea meets the sky, straight ahead at sea level.
    const far = cam.project(cam.x + cam.fx * 3000, 0, cam.z + cam.fz * 3000);
    const horizonY = far ? far.y : FIELD.height / 2;
    if (horizonY >= FIELD.height) return horizonY;
    const top = Math.max(0, horizonY);
    const grad = context.createLinearGradient(0, top, 0, FIELD.height);
    grad.addColorStop(0, PALETTE.seaDeep);
    grad.addColorStop(1, PALETTE.seaShallow);
    context.fillStyle = grad;
    context.fillRect(0, top, FIELD.width, FIELD.height - top);
    // Sun glints: a widening band of light streaks under the sun.
    context.fillStyle = PALETTE.seaGlint;
    for (let i = 0; i < 26; i += 1) {
      const t = hash01(i, 7);
      const y = top + 8 + t * (FIELD.height - top - 16);
      const spread = 30 + t * 260;
      const x = sun.sunX + (hash01(i, 13) - 0.5) * spread * 2;
      const w = 14 + t * 60;
      context.globalAlpha = 0.10 + 0.12 * (1 - t);
      context.fillRect(x - w / 2, y, w, 2);
    }
    context.globalAlpha = 1;
    return horizonY;
  }

  function terrainColor(x, z, h, slope) {
    let base;
    if (h < 3.5) base = PALETTE.sand;
    else if (h > 95) base = PALETTE.rock;
    else if (smoothNoise(x / 260, z / 260) > 0.60) base = PALETTE.forest;
    else base = PALETTE.grass;
    const v = 0.97 + smoothNoise(x / 300 + 40, z / 300 + 40) * 0.06;
    const s = clamp(1 - slope * 0.03, 0.9, 1.04);
    return shadeRgb(base, v * s);
  }

  function drawTerrain(state, cam) {
    const haze = skyColors(state.timeOfDay)[2];
    // Rows of the mesh, far to near; each row's screen points are kept for the quads.
    const rows = [];
    let d = DEPTH0;
    for (let r = 0; r < ROWS; r += 1) {
      const halfW = d * 0.84 + 60;
      const pts = [];
      for (let c = 0; c <= COLS; c += 1) {
        const t = (c / COLS) * 2 - 1;
        const wx = cam.x + cam.fx * d + cam.rx * t * halfW;
        const wz = cam.z + cam.fz * d + cam.rz * t * halfW;
        const h = world.heightAt(wx, wz);
        const pt = cam.project(wx, h, wz);
        pts.push({ h, pt, x: wx, z: wz });
      }
      rows.push({ d, pts });
      d *= DEPTH_F;
    }
    for (let r = ROWS - 1; r >= 1; r -= 1) {
      const far = rows[r];
      const near = rows[r - 1];
      const hazeT = clamp(far.d / 2800, 0, 0.55);
      for (let c = 0; c < COLS; c += 1) {
        const a = far.pts[c];
        const b = far.pts[c + 1];
        const e = near.pts[c];
        const f = near.pts[c + 1];
        if (!a.pt || !b.pt || !e.pt || !f.pt) continue;
        const avg = (a.h + b.h + e.h + f.h) / 4;
        if (avg <= 0) continue; // sea shows through
        const slope = (f.h - a.h) / Math.max(1, Math.abs(f.x - a.x) + Math.abs(f.z - a.z));
        const color = hazeColor(terrainColor(a.x, a.z, avg, slope), haze, hazeT);
        context.fillStyle = color;
        context.strokeStyle = color;
        context.lineWidth = 1;
        context.beginPath();
        context.moveTo(a.pt.x, a.pt.y);
        context.lineTo(b.pt.x, b.pt.y);
        context.lineTo(f.pt.x, f.pt.y);
        context.lineTo(e.pt.x, e.pt.y);
        context.closePath();
        context.fill();
        context.stroke();
      }
    }
  }

  function drawStrip(state, cam, strip) {
    const s = Math.sin(strip.heading);
    const c = Math.cos(strip.heading);
    const hl = strip.length / 2;
    const hw = strip.width / 2;
    const corner = (along, across) => cam.project(
      strip.x + along * s + across * c,
      strip.alt + 0.4,
      strip.z - along * c + across * s,
    );
    const p1 = corner(-hl, -hw);
    const p2 = corner(hl, -hw);
    const p3 = corner(hl, hw);
    const p4 = corner(-hl, hw);
    if (!p1 || !p2 || !p3 || !p4) return;
    const dist = Math.hypot(state.plane.x - strip.x, state.plane.z - strip.z);
    context.fillStyle = shade(PALETTE.runway, clamp(1.15 - dist / 4000, 0.6, 1));
    context.beginPath();
    context.moveTo(p1.x, p1.y);
    context.lineTo(p2.x, p2.y);
    context.lineTo(p3.x, p3.y);
    context.lineTo(p4.x, p4.y);
    context.closePath();
    context.fill();
    // Centreline dashes.
    context.strokeStyle = PALETTE.runwayLine;
    context.lineWidth = Math.max(1, 260 / dist);
    for (let along = -hl + 30; along < hl - 20; along += 60) {
      const a = corner(along, 0);
      const b = corner(along + 28, 0);
      if (!a || !b) continue;
      context.beginPath();
      context.moveTo(a.x, a.y);
      context.lineTo(b.x, b.y);
      context.stroke();
    }
    // Edge lights, brighter at dusk.
    const lit = state.timeOfDay === 'dusk';
    context.fillStyle = lit ? '#ffd27a' : '#fff6d8';
    for (let along = -hl; along <= hl; along += 55) {
      for (const across of [-hw - 2, hw + 2]) {
        const pt = corner(along, across);
        if (!pt) continue;
        const r = clamp(700 / dist, 1.2, 4);
        context.globalAlpha = lit ? 0.95 : 0.7;
        context.beginPath();
        context.arc(pt.x, pt.y, r, 0, Math.PI * 2);
        context.fill();
      }
    }
    context.globalAlpha = 1;
    // Strip name, floating above the far threshold.
    const label = corner(hl * 0.8, 0);
    if (label && dist < 1800) {
      text(strip.name, label.x, label.y - 14, 15, PALETTE.hud, 'center', true);
    }
  }

  function drawRing(state, cam, ring, isNext) {
    const dx = state.plane.x - ring.x;
    const dy = state.plane.y - ring.y;
    const dz = state.plane.z - ring.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist > 3200) return;
    // The ring faces the aircraft: its plane is spanned by world-up and the
    // horizontal direction across the line of sight.
    const len = Math.hypot(dx, dz) || 1;
    const rx = -dz / len;
    const rz = dx / len;
    const pts = [];
    for (let i = 0; i <= 20; i += 1) {
      const a = (i / 20) * Math.PI * 2;
      const pt = cam.project(
        ring.x + rx * Math.cos(a) * RING.radius,
        ring.y + Math.sin(a) * RING.radius,
        ring.z + rz * Math.cos(a) * RING.radius,
      );
      pts.push(pt);
    }
    if (pts.some((pt) => pt === null)) return;
    const pulse = isNext ? 1 + 0.18 * Math.sin(state.elapsed * 4) : 1;
    const width = clamp((900 / dist) * pulse, 2, 14);
    context.strokeStyle = ring.passed ? 'rgba(120,220,130,0.85)' : PALETTE.ringGlow;
    context.lineWidth = width * 2.4;
    context.beginPath();
    context.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) context.lineTo(pts[i].x, pts[i].y);
    context.stroke();
    context.strokeStyle = ring.passed ? '#7edc82' : PALETTE.ring;
    context.lineWidth = width;
    context.beginPath();
    context.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i += 1) context.lineTo(pts[i].x, pts[i].y);
    context.stroke();
  }

  function drawProps(state, cam) {
    const items = [];
    const px = state.plane.x;
    const pz = state.plane.z;
    for (let i = 0; i < state.trees.length; i += 1) {
      const t = state.trees[i];
      const dx = t.x - px;
      const dz = t.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 > 2500 * 2500) continue;
      items.push({ kind: 'tree', d: Math.sqrt(d2), ...t });
    }
    for (let i = 0; i < state.buildings.length; i += 1) {
      const b = state.buildings[i];
      const dx = b.x - px;
      const dz = b.z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 > 2500 * 2500) continue;
      items.push({ kind: 'building', d: Math.sqrt(d2), ...b });
    }
    const lh = state.lighthouse;
    items.push({ kind: 'lighthouse', d: Math.hypot(lh.x - px, lh.z - pz), ...lh });
    for (let i = 0; i < state.boats.length; i += 1) {
      const b = state.boats[i];
      items.push({ kind: 'boat', d: Math.hypot(b.x - px, b.z - pz), ...b });
    }
    items.sort((a, b) => b.d - a.d);
    const dusk = state.timeOfDay === 'dusk';
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      if (it.d < 12 || it.d > 2600) continue;
      const base = cam.project(it.x, it.h !== undefined ? it.h : 0, it.z);
      if (!base) continue;
      const scale = F / it.d;
      if (it.kind === 'tree') {
        const hPx = it.size * scale * 1.6;
        if (hPx < 2) continue;
        context.strokeStyle = '#5a3d24';
        context.lineWidth = Math.max(1, hPx * 0.08);
        context.beginPath();
        context.moveTo(base.x, base.y);
        context.lineTo(base.x, base.y - hPx * 0.55);
        context.stroke();
        context.fillStyle = it.palm ? '#3f7d3a' : '#2f6b34';
        context.beginPath();
        context.arc(base.x, base.y - hPx * 0.7, hPx * 0.32, 0, Math.PI * 2);
        context.fill();
        context.beginPath();
        context.arc(base.x - hPx * 0.2, base.y - hPx * 0.55, hPx * 0.24, 0, Math.PI * 2);
        context.fill();
      } else if (it.kind === 'building') {
        const wPx = it.w * scale;
        const hPx = it.ht * scale;
        if (hPx < 3) continue;
        context.fillStyle = '#e8dcc0';
        context.fillRect(base.x - wPx / 2, base.y - hPx, wPx, hPx);
        context.fillStyle = '#b0483a';
        context.beginPath();
        context.moveTo(base.x - wPx / 2, base.y - hPx);
        context.lineTo(base.x, base.y - hPx - hPx * 0.4);
        context.lineTo(base.x + wPx / 2, base.y - hPx);
        context.closePath();
        context.fill();
        if (dusk && wPx > 8) {
          context.fillStyle = '#ffd27a';
          context.fillRect(base.x - wPx * 0.25, base.y - hPx * 0.6, wPx * 0.14, hPx * 0.2);
          context.fillRect(base.x + wPx * 0.1, base.y - hPx * 0.6, wPx * 0.14, hPx * 0.2);
        }
      } else if (it.kind === 'lighthouse') {
        const hPx = 46 * scale;
        if (hPx < 4) continue;
        const wPx = Math.max(2, 9 * scale);
        context.fillStyle = '#f2ede2';
        context.fillRect(base.x - wPx / 2, base.y - hPx, wPx, hPx);
        context.fillStyle = '#c0392b';
        context.fillRect(base.x - wPx / 2, base.y - hPx * 0.72, wPx, hPx * 0.16);
        context.fillRect(base.x - wPx / 2, base.y - hPx * 0.36, wPx, hPx * 0.16);
        context.fillStyle = '#2c2f33';
        context.beginPath();
        context.arc(base.x, base.y - hPx - wPx * 0.4, wPx * 0.55, 0, Math.PI * 2);
        context.fill();
        // Rotating beam at dusk.
        if (dusk) {
          const a = state.elapsed * 0.9;
          const bx = base.x + Math.cos(a) * 130;
          const by = base.y - hPx - 6 + Math.sin(a) * 22;
          const grad = context.createLinearGradient(base.x, base.y - hPx, bx, by);
          grad.addColorStop(0, 'rgba(255,240,180,0.5)');
          grad.addColorStop(1, 'rgba(255,240,180,0)');
          context.fillStyle = grad;
          context.beginPath();
          context.moveTo(base.x, base.y - hPx - 4);
          context.lineTo(bx, by - 8);
          context.lineTo(bx, by + 8);
          context.closePath();
          context.fill();
          context.fillStyle = '#fff0b4';
          context.beginPath();
          context.arc(base.x, base.y - hPx - 4, 3, 0, Math.PI * 2);
          context.fill();
        }
      } else if (it.kind === 'boat') {
        const wPx = 16 * scale;
        if (wPx < 2) continue;
        context.fillStyle = '#f2f6f8';
        context.beginPath();
        context.moveTo(base.x - wPx / 2, base.y);
        context.lineTo(base.x + wPx / 2, base.y);
        context.lineTo(base.x + wPx * 0.32, base.y - wPx * 0.28);
        context.lineTo(base.x - wPx * 0.32, base.y - wPx * 0.28);
        context.closePath();
        context.fill();
      }
    }
  }

  function drawShadow(state, cam) {
    const p = state.plane;
    if (!p.airborne) return;
    const groundH = world.heightAt(p.x, p.z);
    const alt = p.y - groundH;
    if (alt > 500) return;
    const pt = cam.project(p.x, groundH + 0.5, p.z);
    if (!pt) return;
    const size = clamp(9000 / Math.max(20, alt), 8, 90);
    context.fillStyle = `rgba(10,20,25,${clamp(0.34 - alt / 1400, 0.05, 0.34)})`;
    context.beginPath();
    context.ellipse(pt.x, pt.y, size, size * 0.3, 0, 0, Math.PI * 2);
    context.fill();
  }

  function drawAircraft(state, cam) {
    const p = state.plane;
    const pt = cam.project(p.x, p.y, p.z);
    if (!pt) return;
    const cx = pt.x;
    const cy = pt.y;
    context.save();
    context.translate(cx, cy);
    context.rotate(p.roll * 0.65);
    // High wing, seen from behind and above: nose points up-screen.
    const W = 210;
    const H = 150;
    // Spinning prop disc at the nose (far end).
    context.fillStyle = 'rgba(200,210,220,0.35)';
    context.beginPath();
    context.ellipse(0, -H * 0.52, 34, 7, 0, 0, Math.PI * 2);
    context.fill();
    // Fuselage: tapered, tail (near) wide, nose (far) narrow.
    const fus = context.createLinearGradient(0, -H * 0.5, 0, H * 0.5);
    fus.addColorStop(0, '#f6efdd');
    fus.addColorStop(1, '#d9c9a8');
    context.fillStyle = fus;
    context.beginPath();
    context.moveTo(-13, -H * 0.52);
    context.quadraticCurveTo(-26, 0, -30, H * 0.42);
    context.quadraticCurveTo(0, H * 0.52, 30, H * 0.42);
    context.quadraticCurveTo(26, 0, 13, -H * 0.52);
    context.closePath();
    context.fill();
    // Teal cheatline along the fuselage.
    context.fillStyle = '#1f7a7a';
    context.beginPath();
    context.moveTo(-14, -H * 0.3);
    context.quadraticCurveTo(-24, 0.1 * H, -27, H * 0.36);
    context.lineTo(-19, H * 0.4);
    context.quadraticCurveTo(-17, 0.1 * H, -8, -H * 0.3);
    context.closePath();
    context.fill();
    context.beginPath();
    context.moveTo(14, -H * 0.3);
    context.quadraticCurveTo(24, 0.1 * H, 27, H * 0.36);
    context.lineTo(19, H * 0.4);
    context.quadraticCurveTo(17, 0.1 * H, 8, -H * 0.3);
    context.closePath();
    context.fill();
    // High wing across the middle.
    context.fillStyle = '#2a6f6f';
    context.beginPath();
    context.moveTo(-W / 2, -H * 0.08);
    context.quadraticCurveTo(0, -H * 0.2, W / 2, -H * 0.08);
    context.lineTo(W / 2, H * 0.04);
    context.quadraticCurveTo(0, -H * 0.06, -W / 2, H * 0.04);
    context.closePath();
    context.fill();
    // Tailplane and fin at the near end.
    context.fillStyle = '#2a6f6f';
    context.beginPath();
    context.moveTo(-64, H * 0.34);
    context.lineTo(64, H * 0.34);
    context.lineTo(52, H * 0.46);
    context.lineTo(-52, H * 0.46);
    context.closePath();
    context.fill();
    context.fillStyle = '#e07840';
    context.beginPath();
    context.moveTo(-7, H * 0.3);
    context.lineTo(7, H * 0.3);
    context.lineTo(4, H * 0.52);
    context.lineTo(-4, H * 0.52);
    context.closePath();
    context.fill();
    // Nav lights: red left, green right, white strobe at the tail.
    context.fillStyle = '#ff3b30';
    context.beginPath();
    context.arc(-W / 2 + 4, -H * 0.02, 4, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = '#35d461';
    context.beginPath();
    context.arc(W / 2 - 4, -H * 0.02, 4, 0, Math.PI * 2);
    context.fill();
    if (Math.floor(state.elapsed * 2) % 2 === 0) {
      context.fillStyle = '#ffffff';
      context.beginPath();
      context.arc(0, H * 0.52, 4, 0, Math.PI * 2);
      context.fill();
    }
    context.restore();
  }

  // --- cockpit panel -------------------------------------------------------------
  function drawGauge(cx, cy, r, label, value, min, max, format, warn) {
    context.save();
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.clip();
    const glow = context.createRadialGradient(cx, cy - r * 0.3, r * 0.1, cx, cy, r);
    glow.addColorStop(0, '#3a444d');
    glow.addColorStop(1, '#161c21');
    context.fillStyle = glow;
    context.fillRect(cx - r, cy - r, r * 2, r * 2);
    context.restore();
    context.strokeStyle = '#4a545e';
    context.lineWidth = 3;
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.stroke();
    // Ticks.
    context.strokeStyle = '#8fa3b0';
    context.lineWidth = 1.5;
    for (let i = 0; i <= 10; i += 1) {
      const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
      const x1 = cx + Math.cos(a) * (r - 4);
      const y1 = cy + Math.sin(a) * (r - 4);
      const x2 = cx + Math.cos(a) * (r - 11);
      const y2 = cy + Math.sin(a) * (r - 11);
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
    }
    const frac = clamp((value - min) / (max - min), 0, 1);
    const a = Math.PI * 0.75 + frac * Math.PI * 1.5;
    context.strokeStyle = warn ? PALETTE.hudRed : PALETTE.hudAmber;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(cx, cy);
    context.lineTo(cx + Math.cos(a) * (r - 14), cy + Math.sin(a) * (r - 14));
    context.stroke();
    context.fillStyle = '#cfe0ea';
    context.beginPath();
    context.arc(cx, cy, 4, 0, Math.PI * 2);
    context.fill();
    text(format(value), cx, cy + r * 0.52, 13, PALETTE.hud, 'center', true);
    text(label, cx, cy + r + 16, 12, PALETTE.muted, 'center');
  }

  function drawAttitudeGauge(cx, cy, r, state) {
    const p = state.plane;
    context.save();
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.clip();
    context.translate(cx, cy);
    context.rotate(-p.roll);
    const pitchPx = clamp(p.pitch, -0.6, 0.6) * r * 1.6;
    context.fillStyle = '#3f8fd2';
    context.fillRect(-r, -r + pitchPx, r * 2, r);
    context.fillStyle = '#7a5a34';
    context.fillRect(-r, pitchPx, r * 2, r);
    context.strokeStyle = '#e8f4ff';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(-r, pitchPx);
    context.lineTo(r, pitchPx);
    context.stroke();
    context.restore();
    context.strokeStyle = '#4a545e';
    context.lineWidth = 3;
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.stroke();
    // Fixed wings marker.
    context.strokeStyle = PALETTE.hudAmber;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(cx - r * 0.55, cy);
    context.lineTo(cx - r * 0.2, cy);
    context.moveTo(cx + r * 0.2, cy);
    context.lineTo(cx + r * 0.55, cy);
    context.stroke();
    context.fillStyle = '#cfe0ea';
    context.beginPath();
    context.arc(cx, cy, 4, 0, Math.PI * 2);
    context.fill();
    text('ATT', cx, cy + r + 16, 12, PALETTE.muted, 'center');
  }

  function drawCockpit(state) {
    const p = state.plane;
    // Nose cowl peeking over the panel.
    context.fillStyle = '#20262b';
    context.beginPath();
    context.moveTo(FIELD.width / 2 - 190, FIELD.height);
    context.quadraticCurveTo(FIELD.width / 2 - 150, 512, FIELD.width / 2, 500);
    context.quadraticCurveTo(FIELD.width / 2 + 150, 512, FIELD.width / 2 + 190, FIELD.height);
    context.closePath();
    context.fill();
    // Glareshield.
    context.fillStyle = '#14181c';
    context.fillRect(0, 508, FIELD.width, 26);
    // Instrument panel.
    const panel = context.createLinearGradient(0, 534, 0, FIELD.height);
    panel.addColorStop(0, PALETTE.panelLit);
    panel.addColorStop(1, '#12161a');
    context.fillStyle = panel;
    context.fillRect(0, 534, FIELD.width, FIELD.height - 534);
    context.fillStyle = 'rgba(255,176,46,0.10)';
    context.fillRect(0, 534, FIELD.width, 3);
    const knots = p.speed * 1.94384;
    const altFt = p.y * 3.28084;
    const hdg = ((p.heading * 180) / Math.PI % 360 + 360) % 360;
    const gy = 622;
    drawGauge(300, gy, 44, 'SPD kt', knots, 0, 160, (v) => fmtInt(v), knots < 40 && p.airborne);
    drawAttitudeGauge(470, gy, 44, state);
    drawGauge(640, gy, 44, 'ALT ft', altFt, 0, 3000, (v) => fmtInt(v), false);
    drawGauge(810, gy, 44, 'HDG', hdg, 0, 360, (v) => `${String(Math.round(v)).padStart(3, '0')}°`, false);
    drawGauge(980, gy, 44, 'VSI', p.vs * 196.85, -2000, 2000, (v) => fmtInt(v), false);
    // Fuel gauge, small, at the right end.
    drawGauge(1140, gy, 34, 'FUEL', p.fuel, 0, 100, (v) => `${Math.round(v)}%`, p.fuel < 15);
    // Flaps + throttle lamps, above the THR/FUEL bars.
    text(p.flaps ? 'FLAPS DOWN' : 'FLAPS UP', 60, 556, 14, p.flaps ? PALETTE.hudAmber : PALETTE.muted, 'left', true);
    text(`THR ${Math.round(p.throttle * 100)}%`, 60, 580, 14, PALETTE.hud, 'left', true);
    text(p.airborne ? 'AIRBORNE' : 'ON GROUND', 60, 604, 14, p.airborne ? '#7edc82' : PALETTE.muted, 'left', true);
    // Windshield pillars, slim.
    context.fillStyle = '#14181c';
    context.beginPath();
    context.moveTo(0, 508);
    context.lineTo(30, 0);
    context.lineTo(56, 0);
    context.lineTo(30, 508);
    context.closePath();
    context.fill();
    context.beginPath();
    context.moveTo(FIELD.width, 508);
    context.lineTo(FIELD.width - 30, 0);
    context.lineTo(FIELD.width - 56, 0);
    context.lineTo(FIELD.width - 30, 508);
    context.closePath();
    context.fill();
  }

  // --- HUD -----------------------------------------------------------------------
  function drawCompass(state) {
    const p = state.plane;
    const hdg = ((p.heading * 180) / Math.PI % 360 + 360) % 360;
    const cx = FIELD.width / 2;
    context.fillStyle = 'rgba(10,18,24,0.55)';
    context.fillRect(cx - 210, 12, 420, 34);
    context.strokeStyle = 'rgba(232,244,255,0.25)';
    context.strokeRect(cx - 210, 12, 420, 34);
    const cardinals = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
    for (let d = -60; d <= 60; d += 5) {
      let h = Math.round(hdg + d);
      h = ((h % 360) + 360) % 360;
      const x = cx + d * 3.2;
      const major = h % 15 === 0;
      context.strokeStyle = PALETTE.hud;
      context.lineWidth = major ? 2 : 1;
      context.beginPath();
      context.moveTo(x, 18);
      context.lineTo(x, major ? 30 : 25);
      context.stroke();
      if (cardinals[h] !== undefined) text(cardinals[h], x, 42, 13, PALETTE.hud, 'center', true);
      else if (h % 30 === 0) text(String(h).padStart(3, '0'), x, 42, 11, PALETTE.hudDim, 'center');
    }
    context.fillStyle = PALETTE.hudAmber;
    context.beginPath();
    context.moveTo(cx - 7, 12);
    context.lineTo(cx + 7, 12);
    context.lineTo(cx, 22);
    context.closePath();
    context.fill();
    text(`${String(Math.round(hdg)).padStart(3, '0')}°`, cx, 62, 14, PALETTE.hud, 'center', true);
  }

  function drawTape(x, value, unit, min, max, format, warn) {
    const cy = 300;
    const h = 260;
    context.fillStyle = 'rgba(10,18,24,0.55)';
    context.fillRect(x - 34, cy - h / 2, 68, h);
    const span = max - min;
    const pxPerUnit = h / span;
    const step = span > 1000 ? 500 : span > 200 ? 50 : 10;
    for (let v = Math.floor(min / step) * step; v <= max; v += step) {
      const y = cy - (v - value) * pxPerUnit;
      if (y < cy - h / 2 || y > cy + h / 2) continue;
      context.strokeStyle = 'rgba(232,244,255,0.5)';
      context.beginPath();
      context.moveTo(x - 30, y);
      context.lineTo(x - 20, y);
      context.stroke();
      text(format(v), x - 36, y + 4, 11, PALETTE.hudDim, 'right');
    }
    context.fillStyle = warn ? PALETTE.hudRed : 'rgba(232,244,255,0.9)';
    context.beginPath();
    context.moveTo(x - 34, cy - 12);
    context.lineTo(x - 44, cy);
    context.lineTo(x - 34, cy + 12);
    context.closePath();
    context.fill();
    context.fillStyle = 'rgba(10,18,24,0.8)';
    context.fillRect(x - 34, cy - 13, 68, 26);
    text(format(value), x, cy + 5, 15, warn ? PALETTE.hudRed : PALETTE.hud, 'center', true);
    text(unit, x, cy + h / 2 + 16, 12, PALETTE.muted, 'center');
  }

  function drawAttitudeBall(state) {
    const p = state.plane;
    const cx = FIELD.width / 2;
    const cy = 636;
    const r = 46;
    context.save();
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.clip();
    context.translate(cx, cy);
    context.rotate(-p.roll);
    const pitchPx = clamp(p.pitch, -0.6, 0.6) * r * 1.6;
    context.fillStyle = '#3f8fd2';
    context.fillRect(-r, -r + pitchPx, r * 2, r);
    context.fillStyle = '#7a5a34';
    context.fillRect(-r, pitchPx, r * 2, r);
    context.strokeStyle = '#e8f4ff';
    context.lineWidth = 2;
    context.beginPath();
    context.moveTo(-r, pitchPx);
    context.lineTo(r, pitchPx);
    context.stroke();
    context.restore();
    context.strokeStyle = 'rgba(232,244,255,0.7)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(cx, cy, r, 0, Math.PI * 2);
    context.stroke();
    context.strokeStyle = PALETTE.hudAmber;
    context.lineWidth = 3;
    context.beginPath();
    context.moveTo(cx - r * 0.55, cy);
    context.lineTo(cx - r * 0.2, cy);
    context.moveTo(cx + r * 0.2, cy);
    context.lineTo(cx + r * 0.55, cy);
    context.stroke();
  }

  function drawHud(state, screen) {
    const p = state.plane;
    const run = state.run;
    const knots = p.speed * 1.94384;
    const altFt = p.y * 3.28084;
    const stall = p.flaps ? PLANE.stallFlaps : PLANE.stallClean;
    drawCompass(state);
    drawTape(64, knots, 'KT', 0, 160, (v) => fmtInt(v), p.airborne && knots < stall * 1.94384 + 6);
    drawTape(FIELD.width - 64, altFt, 'FT', 0, 3000, (v) => fmtInt(v), false);
    if (state.camera === 'chase') drawAttitudeBall(state);
    // Throttle + fuel, bottom left.
    context.fillStyle = 'rgba(10,18,24,0.55)';
    context.fillRect(24, 640, 220, 56);
    text('THR', 34, 662, 12, PALETTE.muted, 'left', true);
    context.fillStyle = '#2a343c';
    context.fillRect(80, 650, 150, 10);
    context.fillStyle = PALETTE.hudAmber;
    context.fillRect(80, 650, 150 * p.throttle, 10);
    text('FUEL', 34, 686, 12, PALETTE.muted, 'left', true);
    context.fillStyle = '#2a343c';
    context.fillRect(80, 674, 150, 10);
    context.fillStyle = p.fuel < 15 ? PALETTE.hudRed : '#7edc82';
    context.fillRect(80, 674, 150 * (p.fuel / 100), 10);
    text(p.flaps ? 'FLAPS' : '', 240, 662, 12, PALETTE.hudAmber, 'left', true);
    text(run.cargo ? 'CARGO ABOARD' : '', 240, 686, 12, PALETTE.hudAmber, 'left', true);
    // Objective panel, top left.
    const sortie = world.sorties[run.sortie];
    context.fillStyle = 'rgba(10,18,24,0.55)';
    context.fillRect(24, 64, 330, 116);
    text(sortie.name, 36, 88, 16, PALETTE.hudAmber, 'left', true);
    const objective = run.objectives[run.objectiveIndex];
    text(objective ? objective.text : 'Sortie complete — free flight', 36, 112, 14, PALETTE.hud, 'left');
    // Distance to the current target.
    let target = null;
    let targetLabel = '';
    const ring = world.nextRing();
    if (objective && objective.id === 'ring' && ring) { target = ring; targetLabel = 'RING'; }
    else if (objective && (objective.id === 'land' || objective.id === 'deliver')) {
      const strip = world.stripById(sortie.landStrip);
      target = { x: strip.x, y: strip.alt, z: strip.z };
      targetLabel = strip.name.toUpperCase();
    } else if (objective && objective.id === 'cargo') {
      const strip = world.stripById(sortie.cargoStrip);
      target = { x: strip.x, y: strip.alt, z: strip.z };
      targetLabel = strip.name.toUpperCase();
    }
    if (target) {
      const d = Math.hypot(p.x - target.x, p.y - target.y, p.z - target.z);
      text(`${targetLabel}  ${fmtInt(d)} m`, 36, 136, 14, PALETTE.hudDim, 'left', true);
    }
    text(`SCORE ${fmtInt(run.score)}`, 36, 160, 14, PALETTE.hud, 'left', true);
    if (sortie.timeLimit && run.cargo && !run.completed) {
      const t = Math.max(0, run.timer);
      const mm = Math.floor(t / 60);
      const ss = Math.floor(t % 60);
      text(`TIME ${mm}:${String(ss).padStart(2, '0')}`, 330, 88, 16, t < 30 ? PALETTE.hudRed : PALETTE.hudAmber, 'right', true);
    }
    // Warnings, centre screen.
    const blink = Math.floor(state.elapsed * 3) % 2 === 0;
    let warnY = 170;
    if (p.airborne && p.speed < stall + 3 && blink) {
      text('STALL', FIELD.width / 2, warnY, 34, PALETTE.hudRed, 'center', true);
      warnY += 40;
    }
    if (p.airborne && p.vs < -2) {
      const aheadH = world.heightAt(p.x + Math.sin(p.heading) * 350, p.z - Math.cos(p.heading) * 350);
      if (p.y - aheadH < 45 && blink) {
        text('PULL UP', FIELD.width / 2, warnY, 34, PALETTE.hudRed, 'center', true);
        warnY += 40;
      }
    }
    if (p.fuel < 15 && blink) {
      text('LOW FUEL', FIELD.width / 2, warnY, 30, PALETTE.hudRed, 'center', true);
    }
    // Transient messages, below the objective panel so they never cover it,
    // on a dark pill so they read over sky, sea or land.
    context.textBaseline = 'alphabetic';
    for (let i = 0; i < state.messages.length; i += 1) {
      const m = state.messages[i];
      const remain = m.until - state.elapsed;
      context.globalAlpha = clamp(remain / 1.5, 0, 1);
      context.font = `700 19px ${FONT}`;
      const mw = context.measureText(m.text).width;
      context.fillStyle = 'rgba(10,18,24,0.6)';
      context.fillRect(FIELD.width / 2 - mw / 2 - 14, 188 + i * 26, mw + 28, 26);
      text(m.text, FIELD.width / 2, 208 + i * 26, 19, PALETTE.hud, 'center', true);
    }
    context.globalAlpha = 1;
    // Flight-path marker at screen centre.
    context.strokeStyle = 'rgba(232,244,255,0.8)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(FIELD.width / 2, FIELD.height / 2 - 20, 9, 0, Math.PI * 2);
    context.stroke();
    context.beginPath();
    context.moveTo(FIELD.width / 2 - 16, FIELD.height / 2 - 20);
    context.lineTo(FIELD.width / 2 - 24, FIELD.height / 2 - 20);
    context.moveTo(FIELD.width / 2 + 16, FIELD.height / 2 - 20);
    context.lineTo(FIELD.width / 2 + 24, FIELD.height / 2 - 20);
    context.stroke();
    if (screen === SCREEN_PLAY) {
      text('[C] camera  [F] flaps  [P] pause  [M] sound', FIELD.width - 24, FIELD.height - 16, 12, PALETTE.muted, 'right');
    }
  }

  function drawPanel(title, lines, prompt, accent) {
    const width = 640;
    const height = 150 + lines.length * 32 + 64;
    const x = (FIELD.width - width) / 2;
    const y = (FIELD.height - height) / 2;
    context.fillStyle = 'rgba(12,18,23,0.88)';
    context.fillRect(x, y, width, height);
    context.strokeStyle = accent || PALETTE.hudAmber;
    context.lineWidth = 2;
    context.strokeRect(x, y, width, height);
    context.textBaseline = 'alphabetic';
    text(title, FIELD.width / 2, y + 64, 44, PALETTE.text, 'center', true);
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], FIELD.width / 2, y + 116 + i * 32, 19, PALETTE.muted, 'center');
    }
    text(prompt, FIELD.width / 2, y + height - 30, 20, accent || PALETTE.hudAmber, 'center', true);
  }

  function drawScene(state) {
    const cam = camera(state);
    const sun = drawSky(state, cam);
    drawSea(state, cam, sun);
    drawTerrain(state, cam);
    for (let i = 0; i < state.strips.length; i += 1) drawStrip(state, cam, state.strips[i]);
    const next = world.nextRing();
    for (let i = 0; i < state.rings.length; i += 1) {
      if (state.rings[i].active) drawRing(state, cam, state.rings[i], state.rings[i] === next);
    }
    drawProps(state, cam);
    drawShadow(state, cam);
    if (state.camera === 'chase') drawAircraft(state, cam);
  }

  /** Paint one frame: the 3D scene, then the HUD or a panel for the screen the game is on. */
  function draw(state, screen, best) {
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = '#0b1013';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    context.textBaseline = 'alphabetic';
    drawScene(state);
    if (state.camera === 'cockpit' && screen !== SCREEN_TITLE) drawCockpit(state);
    if (screen === SCREEN_TITLE) {
      const sortie = world.sorties[state.run.sortie];
      drawPanel('CAKRAWALA', [
        'Archipelago Air Mail — fly the mail between the islands.',
        '',
        `1  ${world.sorties[0].name} — morning, four bay rings`,
        `2  ${world.sorties[1].name} — midday, cargo against the clock`,
        `3  ${world.sorties[2].name} — dusk, five rings through the volcano valley`,
        '',
        'Mouse / WASD / arrows — stick   Shift / Ctrl — throttle   Space — brake',
        'F — flaps   C — chase / cockpit   P — pause   M — sound',
        `Best score ${fmtInt(best)}`,
      ], `Press 1, 2 or 3 — or Enter for ${sortie.name}`);
      return;
    }
    if (screen === SCREEN_BRIEFING) {
      const sortie = world.sorties[state.run.sortie];
      drawPanel(sortie.name, [sortie.brief, '', `Rings: ${sortie.rings.length}   Fuel: full   Wind: ${sortie.wind} m/s`], 'Enter — fly   Esc — back to title');
      return;
    }
    drawHud(state, screen);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The islands will wait for you.'], 'Press P to resume');
    } else if (screen === SCREEN_OVER) {
      const run = state.run;
      if (run.completed) {
        drawPanel('Sortie Complete!', [
          `${world.sorties[run.sortie].name} — ${run.landedQuality || 'landed'}`,
          `Rings ${run.ringsPassed}   Score ${fmtInt(run.score)}   Best ${fmtInt(best)}`,
        ], 'Enter — next sortie   R — fly it again');
      } else {
        drawPanel('Sortie Failed', [
          run.failReason || 'The sortie ended.',
          `Score ${fmtInt(run.score)}   Best ${fmtInt(best)}`,
        ], 'R — retry   Enter — back to title');
      }
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}
