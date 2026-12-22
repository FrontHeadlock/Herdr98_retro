// Run with: node --test mods/herdr-tools/usage/model.test.js. Fake data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  HOST_ICON_OVERRIDES, quotaWindowRows, emptyTitle, clock, tilde, sourceText, ago,
  groupAccounts, groupName, accountTitle, hint, percentWord, shareLine, accountShareLines, apiWindowParts, apiModelsText,
  noDataText, metaText, calloutParts, compactName, compactPlaceholder, lowCacheText, emptyStateTitle, quotaPolicyTitle,
  footerText, missingUsagebar, hostIconSpec, GENERIC_USAGE_ICON, refusedText,
} from "./model.js";

const HOME = "/home/user-1";
const row = (over = {}) => ({
  providerId: "claude", family: "claude", label: "Claude", profileLabel: "", accountLabel: "", groupLabel: "",
  identity: "", home: "", planType: null, status: "ok", windows: [], source: "claude statusLine cache",
  fetchedAtMs: 0, ...over,
});

test("emptyTitle strips the parentheses and capitalises", () => {
  assert.equal(emptyTitle("(no agent panes open)"), "No agent panes open");
  assert.equal(emptyTitle("already plain"), "Already plain");
});

test("tilde and sourceText shorten the home dir", () => {
  assert.equal(tilde(`${HOME}/.claude`, HOME), "~/.claude");
  assert.equal(tilde("/etc/x", HOME), "/etc/x");
  assert.equal(tilde(undefined, HOME), "");
  assert.equal(tilde("/a", ""), "/a");
  assert.equal(sourceText("none", HOME), "no source");
  assert.equal(sourceText("", HOME), "no source");
  assert.equal(sourceText(`${HOME}/x.json`, HOME), "~/x.json");
});

test("ago words", () => {
  const now = 10_000_000_000;
  assert.equal(ago(now - 20_000, now), "just now");
  assert.equal(ago(now - 5 * 60_000, now), "5m ago");
  assert.equal(ago(now - 3 * 3_600_000, now), "3h ago");
  assert.equal(ago(now - 30 * 3_600_000, now), "30h ago");
  assert.equal(ago(now - 50 * 3_600_000, now), "2d ago");
  assert.equal(ago(now + 60_000, now), "just now");
});

test("clock is HH:MM", () => {
  assert.match(clock(0), /^\d\d:\d\d$/);
});

test("groupAccounts hides unused entries, folds shared accounts and groups by family", () => {
  const report = {
    providers: [
      row({ providerId: "claude", profileLabel: "personal" }),
      row({ providerId: "claude-2", profileLabel: "second", sameAccountAs: "claude" }),
      row({ providerId: "claude-3", profileLabel: "work" }),
      row({ providerId: "codex", family: "codex", label: "Codex" }),
      row({ providerId: "grok", family: "grok", label: "Grok", inUse: false }),
    ],
  };
  const groups = groupAccounts(report);
  assert.deepEqual(groups.map((g) => [g.family, g.members.map((m) => m.providerId)]), [
    ["claude", ["claude", "claude-3"]],
    ["codex", ["codex"]],
  ]);
  assert.deepEqual(groups[0].members[0].alsoIn, ["second"]);
  assert.deepEqual(groups[0].members[1].alsoIn, []);
  assert.equal(groups[0].members[0].alsoInIndices, undefined);
  assert.deepEqual(groupAccounts(null), []);
});

test("displayGroups keeps supplied order and folded profile labels", () => {
  const providers = [
    row({ providerId: "codex", family: "codex", label: "personal", profileLabel: "personal" }),
    row({ providerId: "codex-2", family: "codex", label: "work", profileLabel: "work", inUse: false }),
    row({ providerId: "zzz", family: "zzz", label: "Zed", profileLabel: "desk" }),
  ];
  const report = {
    providers,
    displayGroups: [
      { family: "zzz", label: "Zed", members: [{ index: 2, alsoIn: [] }] },
      { family: "codex", label: "Codex", members: [{ index: 0, alsoIn: ["work"] }] },
    ],
  };
  const groups = groupAccounts(report);
  assert.deepEqual(groups.map((g) => [g.family, g.label, g.members.map((m) => m.providerId)]), [
    ["zzz", "Zed", ["zzz"]],
    ["codex", "Codex", ["codex"]],
  ]);
  assert.equal(groups[1].members[0].profileLabel, "personal");
  assert.deepEqual(groups[1].members[0].alsoIn, ["work"]);
  assert.equal(groups[1].members[0].alsoInIndices, undefined);
  assert.equal(groups[1].members[0].familyTitle, "Codex");
  assert.equal(groupName(groups[0]), "Zed");
  assert.equal(groupName(groups[1]), "Codex");
  assert.deepEqual(groupAccounts({ providers, displayGroups: [] }), []);
});

test("alsoInIndices addresses providers and replaces legacy alias labels", () => {
  const providers = [
    row({ providerId: "codex", family: "codex", profileLabel: "personal", identity: "user@example" }),
    row({ providerId: "codex-2", family: "codex", profileLabel: "", accountLabel: "work" }),
    row({ providerId: "codex-3", family: "codex", profileLabel: "", accountLabel: "", label: "" }),
  ];
  const member = groupAccounts({
    providers,
    displayGroups: [{
      family: "codex",
      label: "Codex",
      members: [{ index: 0, alsoIn: ["stale"], alsoInIndices: [1, 2, 9] }],
    }],
  })[0].members[0];
  assert.deepEqual(member.alsoInIndices, [1, 2, 9]);
  assert.deepEqual(member.alsoIn, ["stale"]);
  assert.equal(hint(member, HOME, providers), "user@example · also work");
  const emptyIndices = groupAccounts({
    providers,
    displayGroups: [{ family: "codex", label: "Codex", members: [{ index: 0, alsoIn: ["work"], alsoInIndices: [] }] }],
  })[0].members[0];
  assert.equal(emptyIndices.alsoInIndices, undefined);
  assert.equal(hint(emptyIndices, HOME, providers), "user@example · also work");
});

test("groupName uses the report heading, including a supplied family title", () => {
  const lone = { family: "codex", members: [row({ family: "codex", label: "personal" })] };
  assert.equal(groupName(lone), "personal");
  assert.equal(groupName({ ...lone, label: "Codex" }), "Codex");
  const grouped = { family: "codex", members: [row({ family: "codex", groupLabel: "Codex" }), row({ family: "codex" })] };
  assert.equal(groupName(grouped), "Codex");
  const unlabeled = { family: "claude", members: [row({ groupLabel: "" }), row()] };
  assert.equal(groupName(unlabeled), "Claude");
  const unknown = { family: "zzz", members: [row({ family: "zzz", label: "Zed" })] };
  assert.equal(groupName(unknown), "Zed");
});

test("accountTitle prefers the profile, then account, then label", () => {
  assert.equal(accountTitle(row({ profileLabel: "a", accountLabel: "b" })), "a");
  assert.equal(accountTitle(row({ accountLabel: "b" })), "b");
  assert.equal(accountTitle(row()), "Claude");
});

test("hint shows the login or a shortened home plus shared dirs", () => {
  assert.equal(hint(row({ identity: "user-1@example", alsoIn: ["second"] }), HOME), "user-1@example · also second");
  assert.equal(hint(row({ family: "codex", identity: `${HOME}/.codex`, alsoIn: [] }), HOME), "~/.codex");
  assert.equal(hint(row({ family: "claude", identity: `${HOME}/.claude`, alsoIn: [] }), HOME), "~/.claude");
  assert.equal(hint(row({ family: "codex", identity: "", alsoIn: [] }), HOME), "");
});

test("percentWord follows limitPercent", () => {
  assert.equal(percentWord({ limitPercent: "used" }), "used");
  assert.equal(percentWord({ limitPercent: "remaining" }), "left");
  assert.equal(percentWord(null), "left");
});

test("shareLine is null unless enabled and non-empty", () => {
  const p = row({ paneActivity: { tag: "5h", panes: [{ label: "api", sharePercent: 70.6 }, { label: "web", sharePercent: 29.4 }] } });
  assert.equal(shareLine(p, false), null);
  assert.equal(shareLine(row(), true), null);
  assert.deepEqual(shareLine(p, true), { tag: "5h share", text: "api 70.6% · web 29.4%" });
  const fractional = row({ paneActivity: { tag: "5h", panes: [{ label: "api", shareText: "33.3", sharePercent: 33.333 }] } });
  assert.deepEqual(shareLine(fractional, true), { tag: "5h share", text: "api 33.3%" });
  const raw = row({ paneActivity: { tag: "24h", panes: [{ label: "web", sharePercent: 33.3 }] } });
  assert.deepEqual(shareLine(raw, true), { tag: "24h share", text: "web 33.3%" });
});

test("accountShareLines keeps the primary line and one unmodified line per indexed profile", () => {
  const third = 1 / 3;
  const twoThirds = 2 / 3;
  const providers = [
    row({
      paneActivity: { tag: "5h", panes: [{ label: "api", shareText: "33.3", sharePercent: 33.333 }, { label: "web", sharePercent: 10 }] },
    }),
    row({ profileLabel: "", accountLabel: "work", paneActivity: { tag: "24h", panes: [{ label: "cli", sharePercent: twoThirds }] } }),
    row({ profileLabel: "", accountLabel: "", label: "", paneActivity: { tag: "7d", panes: [{ label: "ide", sharePercent: third }] } }),
    row({ profileLabel: "quiet" }),
  ];
  const member = { ...providers[0], alsoIn: ["stale"], alsoInIndices: [1, 2, 3, 9, -1, 1.5] };
  assert.deepEqual(accountShareLines(providers, member, false), []);
  const lines = accountShareLines(providers, member, true);
  assert.deepEqual(lines[0], shareLine(providers[0], true));
  assert.deepEqual(lines[1], { tag: "24h share · work", text: `cli ${twoThirds}%` });
  assert.deepEqual(lines[2], { tag: "7d share", text: `ide ${third}%` });
  assert.equal(lines.length, 3);
  assert.equal(lines.some((line) => line.text.includes("33.3") && line.text.includes(String(twoThirds))), false);
  assert.deepEqual(accountShareLines(providers, providers[0], true), [shareLine(providers[0], true)]);
});

test("api window text uses formatted fields and hides cost unless hasCost", () => {
  const priced = { tag: "24h", tokensText: "332k", tokens: 332000, costText: "$0.02", costUsd: 0.02 };
  assert.deepEqual(apiWindowParts(priced, true), { tag: "24h", tokens: "332k", cost: "$0.02" });
  assert.deepEqual(apiWindowParts(priced, false), { tag: "24h", tokens: "332k", cost: "" });
  assert.deepEqual(apiWindowParts({ tag: "24h", tokens: 332000, costUsd: 0.02 }, true), { tag: "24h", tokens: "332000", cost: "0.02" });
  assert.equal(apiModelsText([{ modelId: "deepseek-chat", tokensText: "332k", tokens: 332000 }]), "deepseek-chat 332k");
  assert.equal(apiModelsText([{ modelId: "old", tokens: 12 }]), "old 12");
});

test("host icon overrides fall back without reading inherited names", () => {
  assert.equal(hostIconSpec("claude").icon, HOST_ICON_OVERRIDES.claude.icon);
  assert.equal(hostIconSpec("claude").tint, false);
  assert.equal(hostIconSpec("zzz").icon, GENERIC_USAGE_ICON);
  assert.equal(hostIconSpec("kilo").icon, GENERIC_USAGE_ICON);
  assert.equal(hostIconSpec("devin").icon, GENERIC_USAGE_ICON);
  assert.equal(hostIconSpec("constructor").icon, GENERIC_USAGE_ICON);
  assert.equal(hostIconSpec("__proto__").icon, GENERIC_USAGE_ICON);
  assert.equal(hostIconSpec("constructor").tint, true);
  assert.equal(hostIconSpec(undefined).icon, GENERIC_USAGE_ICON);
});

test("noDataText says where the data will appear", () => {
  assert.equal(noDataText(row({ label: "Codex", home: `${HOME}/.codex` }), HOME), "No usage yet · updates when Codex runs in ~/.codex");
  assert.equal(noDataText(row({ label: "personal", familyTitle: "Codex", home: `${HOME}/.codex` }), HOME), "No usage yet · updates when Codex runs in ~/.codex");
  assert.equal(noDataText(row({ home: "" }), HOME), "No usage yet");
});

test("metaText covers stale, fresh and window-less entries", () => {
  const now = 10_000_000_000;
  assert.equal(metaText(row({ status: "stale", staleMinutes: 42, source: "codex rollout" }), now, HOME), "stale ~42m ago · codex rollout");
  // Herdr98_retro: past an hour, hours and days rather than a count of minutes.
  const stale = (staleMinutes) => metaText(row({ status: "stale", staleMinutes, source: "codex rollout" }), now, HOME).split(" · ")[0];
  assert.equal(stale(59), "stale ~59m ago");
  assert.equal(stale(60), "stale ~1h ago");
  assert.equal(stale(135), "stale ~2h 15m ago");
  assert.equal(stale(1440), "stale ~1d ago");
  assert.equal(stale(3320), "stale ~2d 7h ago");
  assert.equal(stale(0), "stale ~0m ago");
  assert.equal(stale(undefined), "stale");
  assert.equal(metaText(row({ windows: [{}], fetchedAtMs: now - 120_000 }), now, HOME), "claude statusLine cache · updated 2m ago");
  assert.equal(metaText(row({ source: "none" }), now, HOME), "no source");
});

test("calloutParts alternates text and code", () => {
  assert.deepEqual(calloutParts("token expired, run `grok login` now"), ["token expired, run ", "grok login", " now"]);
});

test("compactName and compactPlaceholder", () => {
  const lone = { family: "claude", members: [row({ label: "Claude", planType: "Max" })] };
  assert.equal(compactName(lone.members[0], lone), "Claude Max");
  const noPlan = { family: "claude", members: [row()] };
  assert.equal(compactName(noPlan.members[0], noPlan), "Claude");
  const two = { family: "claude", members: [row({ profileLabel: "work" }), row()] };
  assert.equal(compactName(two.members[0], two), "Claude work");
  const titled = { family: "codex", label: "Codex", members: [row({ family: "codex", label: "personal", profileLabel: "personal" }), row()] };
  assert.equal(compactName(titled.members[0], titled), "Codex personal");
  const single = { family: "codex", label: "Codex", members: [row({ family: "codex", label: "personal", planType: "Plus" })] };
  assert.equal(compactName(single.members[0], single), "Codex Plus");
  assert.equal(compactPlaceholder(row({ status: "needs-login", action: "grok login" })), "grok login");
  assert.equal(compactPlaceholder(row({ status: "needs-login", action: "run /login in Kimi Code" })), "run /login in Kimi Code");
  assert.equal(compactPlaceholder(row({ status: "no-data" })), "no usage yet");
  assert.equal(compactPlaceholder(row({ status: "unavailable" })), "no data");
});

test("lowCacheText lists panes with one decimal", () => {
  assert.equal(lowCacheText({ lowCachePanes: [{ label: "Task A", hitPercent: 35 }, { label: "Task B", hitPercent: 12.34 }] }),
    "⚠ low cache performance: Task A 35.0%, Task B 12.3%");
});

test("quotaPolicyTitle names only the two quota-disabled reports", () => {
  assert.equal(quotaPolicyTitle({ emptyMessage: "(subscription quotas disabled)" }), "Subscription quotas disabled");
  assert.equal(quotaPolicyTitle({ emptyMessage: "(invalid [ui] providers; quotas disabled)" }), "Invalid [ui] providers; quotas disabled");
  assert.equal(quotaPolicyTitle({ emptyMessage: "(no usage data yet)" }), "");
  assert.equal(quotaPolicyTitle({ emptyMessage: "(no agent panes open)" }), "");
  assert.equal(quotaPolicyTitle({}), "");
  assert.equal(quotaPolicyTitle(null), "");
});

test("emptyStateTitle prefers the report's wording", () => {
  assert.equal(emptyStateTitle(null, null, false), "Loading…");
  assert.equal(emptyStateTitle(null, "boom", false), "No data");
  assert.equal(emptyStateTitle({ emptyMessage: "(no usage data yet)" }, null, false), "No usage data yet");
  assert.equal(emptyStateTitle({}, null, false), "No agent panes open");
  assert.equal(emptyStateTitle({}, null, true), "No usage data yet");
});

test("footerText says when it was read and how often it is", () => {
  assert.match(footerText(1, 15000), /^Updated \d\d:\d\d · every 15s$/);
  assert.equal(footerText(null, 15000), "");
});

test("missingUsagebar: what is missing, that the tab is optional, and where to get it", () => {
  const m = missingUsagebar("env: /home/user-1/.local/bin/usagebar: No such file or directory", `${HOME}/.local/bin/usagebar`, HOME);
  assert.equal(m.title, "usagebar is not installed");
  assert.deepEqual(m.lines, [
    "The Usage tab is optional: the rest of Herdr98 works without it.",
    "It looks for the program at ~/.local/bin/usagebar.",
    "Get it from the herdr-agent-usage releases (Update... below). Another place for it goes in usage/local.json.",
  ]);
  assert.ok(!JSON.stringify(m).includes("herdr-app-install"));
  assert.equal(missingUsagebar("usagebar exited 2", "/x", HOME), null, "any other failure is an error, said in its own words");
  assert.equal(missingUsagebar(new Error("spawn /x: No such file or directory"), "/x", HOME).lines[1], "It looks for the program at /x.");
});

test("quotaWindowRows groups within one account by stable ID, not title or position", () => {
  const scoped = (id, label, durationTag) => ({ scope: { id, label }, durationTag, tag: [label, durationTag].filter(Boolean).join(" ") });
  const windows = [
    { tag: "24h" }, scoped("a", "A", "5h"), scoped("b", "B", "7d"),
    scoped("a", "Renamed", "7d"), scoped("c", "A", "30d"), scoped("b", "B", "5h"),
    scoped("d", "No period"), scoped("", "Unknown", "5h"), scoped("", "Unknown", "7d"),
    { tag: "Old 7d" },
  ];
  const rows = quotaWindowRows(windows);
  assert.deepEqual(rows.map(({ heading, tag, window }) => [heading, tag, windows.indexOf(window)]), [
    ["", "24h", 0], ["A", "5h", 1], ["", "7d", 3], ["B", "7d", 2], ["", "5h", 5],
    ["", "A 30d", 4], ["", "No period", 6], ["", "Unknown 5h", 7], ["", "Unknown 7d", 8], ["", "Old 7d", 9],
  ]);
  assert.equal(quotaWindowRows([windows[1]])[0].tag, "A 5h");
  const mixed = quotaWindowRows([scoped("x", "X", "5h"), scoped("x", "X")]);
  assert.deepEqual(mixed.map((row) => row.tag), ["5h", "—"]);
});

test("refusedText names what was not taken, and is empty when everything was", () => {
  assert.equal(refusedText([]), "");
  assert.equal(refusedText(["configDir"]), "local.json: configDir must be a full path. Using the default.");
  assert.equal(refusedText(["binary", "configDir"]), 'local.json: binary and configDir must be a full path (the binary\'s without "="). Using the default.');
});
