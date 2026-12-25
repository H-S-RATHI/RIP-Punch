import { test } from "node:test";
import assert from "node:assert/strict";
import { covered, measure, tapped, type Sample } from "../src/lib/pulse.ts";

/* a fingertip on a camera: a beat with its small echo, slow drift from breathing and pressing, uneven frames, noise */
function finger(bpm: number, { lamp = false, noise = 0.25, fps = 27, secs = 9 } = {}): Sample[] {
  let seed = bpm; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  const out: Sample[] = [];
  for (let t = 0; t < secs * 1000; t += 1000 / fps + rnd() * 9) {
    const p = ((t / 60000) * bpm) % 1, beat = Math.exp(-(((p - 0.15) / 0.09) ** 2)) + 0.38 * Math.exp(-(((p - 0.5) / 0.12) ** 2));
    const drift = 5 * Math.sin(t / 2600) + t / 1500;
    out.push({ t, r: lamp ? 254.8 : 96 + drift - beat * 1.6 + rnd() * noise, g: 22 + drift * 0.4 - beat * 1.1 + rnd() * noise, b: 14 + rnd() * noise });
  }
  return out;
}

test("finds the heartbeat under a fingertip", () => {
  for (const lamp of [false, true]) for (const bpm of [46, 58, 72, 88, 110, 145, 176]) {
    const m = measure(finger(bpm, { lamp }));
    assert.ok(m && Math.abs(m.bpm - bpm) <= 3 && m.sure > 0.6, `${bpm} bpm, lamp ${lamp}: got ${m?.bpm} (${m?.sure.toFixed(2)})`);
  }
  assert.ok(covered(finger(70)[0]));
  assert.ok(!covered({ t: 0, r: 120, g: 118, b: 110 }), "a room isn't a finger");
  assert.equal(measure(finger(70, { secs: 2 })), null, "too early to say");
});

test("doesn't invent a heartbeat", () => {
  let seed = 9; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
  let sure = 0;
  for (let k = 0; k < 20; k++) sure = Math.max(sure, measure(Array.from({ length: 260 }, (_, i) => ({ t: i * 34, r: 90 + rnd() * 2, g: 20 + rnd() * 2, b: 9 })))!.sure);
  assert.ok(sure < 0.6, `noise looked like a heartbeat (${sure.toFixed(2)})`);
});

test("tapping along", () => {
  assert.equal(tapped([0, 800, 1610, 2390, 3200, 4010, 4790]), 75);
  assert.equal(tapped([0, 800, 1600]), null, "not enough taps yet");
  assert.equal(tapped([0, 800, 1600, 1700, 2400, 3200, 4000, 4800]), 75, "one double tap doesn't matter");
});
