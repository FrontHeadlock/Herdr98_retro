import test from "node:test";
import assert from "node:assert/strict";
import { thin, parse, prune, serialize, BUDGET, DETAIL_MS, KEEP_MS } from "./history.js";

const HOUR = 3600 * 1000, NOW = Date.UTC(2026, 11, 22);
// One sample a minute for `days`, ending now.
const minutes = (days, value = 42.5) => {
  const out = [];
  for (let t = NOW - days * 24 * HOUR; t <= NOW; t += 60 * 1000) out.push([t, value]);
  return out;
};

test("parse takes what is a history and starts over with anything else", () => {
  const empty = { version: 1, at: 0, series: {} };
  for (const text of [null, "", "hello", '{"version":1,"series":{"a":[[1,', "null", "[]", '{"series":"x"}']) assert.deepEqual(parse(text), empty, String(text));
  assert.deepEqual(parse('{"version":1,"at":7,"series":{"a":[[5,1]],"b":null,"c":"x"}}'), { version: 1, at: 7, series: { a: [[5, 1]] } });
});

test("thin keeps every sample of the last 48 h, one an hour before that, nothing past 30 days", () => {
  const out = thin(minutes(40), NOW);
  assert.ok(out.every((p) => NOW - p[0] <= KEEP_MS));
  assert.equal(out.filter((p) => NOW - p[0] <= DETAIL_MS).length, 48 * 60 + 1);
  const old = out.filter((p) => NOW - p[0] > DETAIL_MS);
  assert.equal(old.length, 28 * 24);
  assert.ok(old.every((p, i) => i === 0 || p[0] - old[i - 1][0] === HOUR), "one an hour");
  assert.ok(old.every((p) => new Date(p[0]).getUTCMinutes() === 59), "the hour's last sample");
  assert.deepEqual(out, [...out].sort((a, b) => a[0] - b[0]));
});

test("thin is stable: thinning again changes nothing", () => {
  const once = thin(minutes(10), NOW);
  assert.deepEqual(thin(once, NOW), once);
});

test("prune drops a series with nothing left and keeps the others", () => {
  const h = { version: 1, at: NOW, series: { gone: [[NOW - 40 * 24 * HOUR, 1]], kept: [[NOW - HOUR, 2]] } };
  prune(h, NOW);
  assert.deepEqual(h.series, { kept: [[NOW - HOUR, 2]] });
});

test("serialize leaves a history that fits as it is: 48 h of detail", () => {
  const h = { version: 1, at: NOW, series: { a: minutes(3), b: minutes(3) } };
  const text = serialize(h, NOW);
  assert.ok(text.length < BUDGET);
  assert.equal(JSON.parse(text).series.a.filter((p) => NOW - p[0] <= DETAIL_MS).length, 48 * 60 + 1);
});

test("serialize keeps 20 always-on series under the budget by shortening the detail, the last hour untouched", () => {
  const h = { version: 1, at: NOW, series: {} };
  for (let i = 0; i < 20; i++) h.series[`claude|account-${i}@example.com|5h`] = minutes(30);
  assert.ok(JSON.stringify(prune(structuredClone(h), NOW)).length > 1024 * 1024, "as it was kept before, this is past 1 MiB");
  const text = serialize(h, NOW), back = JSON.parse(text);
  assert.ok(text.length <= BUDGET, `${text.length} characters`);
  assert.equal(Object.keys(back.series).length, 20);
  for (const points of Object.values(back.series)) {
    assert.equal(points.filter((p) => NOW - p[0] <= HOUR).length, 61, "the last hour, minute by minute");
    assert.ok(NOW - points[0][0] > 29 * 24 * HOUR, "still 30 days back, hourly");
  }
});

test("serialize always answers, even when nothing fits: an hour of detail and a week of hours", () => {
  const h = { version: 1, at: NOW, series: {} };
  for (let i = 0; i < 6; i++) h.series[`s${i}`] = minutes(30);
  const back = JSON.parse(serialize(h, NOW, 1000));
  assert.ok(Object.values(back.series).every((points) => NOW - points[0][0] <= 7 * 24 * HOUR));
});
