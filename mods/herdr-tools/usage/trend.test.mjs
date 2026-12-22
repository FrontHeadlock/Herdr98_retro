import test from "node:test";
import assert from "node:assert/strict";
import { usedPoints, usedBetween, slots, line, GAP } from "./trend.js";

const M = 60000, now = 1000 * 60 * M;

test("samples in % left become % used, sorted", () => {
  const p = usedPoints([[now, 20], [now - M, 30]], false, null);
  assert.deepEqual(p.map((x) => [x.t, x.u]), [[now - M, 70], [now, 80]]);
});

test("a sample later than now, from a clock that was ahead, is not drawn", () => {
  assert.deepEqual(usedPoints([[now - M, 30], [now + 60 * M, 90]], true, null, now).map((x) => x.t), [now - M]);
});

test("the window start adds a 0 % point unless a sample sits on it", () => {
  assert.equal(usedPoints([[now, 23]], false, now - 48 * M).length, 2);
  assert.equal(usedPoints([[now - 48 * M + 10, 0], [now, 23]], false, now - 48 * M).length, 2);
});

test("a burst before the first sample counts from the window start", () => {
  // 0 % at the start, 77 % used 48 minutes later, then 1 % a minute.
  const pts = usedPoints([[now - 2 * M, 23], [now - M, 22], [now, 21]], false, now - 50 * M);
  assert.equal(Math.round(usedBetween(pts, now - 60 * M, now)), 79);
  const s = slots(pts, now, 60 * M, 60);
  assert.equal(Math.round(s.reduce((a, x) => a + x.used, 0)), 79);
  assert.ok(s[20].est && !s[20].seen, "the gap's slots are estimated");
  assert.ok(!s[59].est && s[59].seen, "the last minute was recorded");
  assert.equal(s[5].used, 0, "nothing before the window started");
});

test("a reset is not negative use", () => {
  const pts = usedPoints([[now - 3 * M, 90], [now - 2 * M, 95], [now - M, 2], [now, 5]], true, null);
  assert.equal(usedBetween(pts, now - 10 * M, now), 8);
});

test("an edge-crossing pair counts pro rata", () => {
  const pts = usedPoints([[now - 10 * M, 0], [now, 10]], true, null);
  assert.equal(usedBetween(pts, now - 5 * M, now), 5);
});

test("the line starts at the range's edge and marks long gaps", () => {
  const pts = usedPoints([[now - 90 * M, 10], [now - 30 * M, 40], [now - 29 * M, 41]], true, null);
  const l = line(pts, now, 60 * M);
  assert.equal(l[0].x, 0);
  assert.equal(l[0].u, 25);
  assert.equal(l[1].gap, true);
  assert.equal(l[2].gap, false);
  assert.ok(GAP > 5 * M);
});

test("two sources that disagree do not count the same climb twice; a real reset starts over", () => {
  const u = [82, 90, 82, 90, 91, 10, 30];
  const p = u.map((x, i) => ({ t: now - (u.length - i) * M, u: x }));
  assert.equal(usedBetween(p, 0, now), 8 + 1 + 20);
  const s = slots(p, now, 10 * M, 10);
  assert.equal(Math.round(s.reduce((a, x) => a + x.used, 0)), 29);
});
