// Pure logic of the Agent Usage panel: report data in, display data out.
// No herdr or gpui imports, so `node --test` can run it (model.test.js).
// main.js holds the view and the herdr calls.

// What the panel says when local.json held a path it did not take, or "".
export function refusedText(refused) {
  if (!refused?.length) return "";
  return `local.json: ${refused.join(" and ")} must be a full path${refused.includes("binary") ? ' (the binary\'s without "=")' : ""}. Using the default.`;
}

// Partial host icon overrides. Headings come from the report. A family with
// no own entry uses the generic usage glyph. Lookups ignore inherited names.
export const GENERIC_USAGE_ICON = "mods/herdr-tools/usage/usage.svg";
export const HOST_ICON_OVERRIDES = {
  claude: { icon: "icons/claude.svg", tint: false },
  codex: { icon: "icons/codex.svg", tint: false },
  opencode: { icon: "icons/opencode.svg", tint: true },
  grok: { icon: "icons/grok.svg", tint: true },
  agy: { icon: "icons/antigravity.svg", tint: false },
};

export const hostIconSpec = (family) =>
  Object.hasOwn(HOST_ICON_OVERRIDES, family ?? "") ? HOST_ICON_OVERRIDES[family] : { icon: GENERIC_USAGE_ICON, tint: true };

// A v1 tag is already complete for compact rows and singletons. Only use
// structured duration text under a heading; never split an older display tag.
export function quotaWindowRows(windows) {
  const groups = [], byScope = new Map();
  for (const w of windows) {
    const id = w.scope?.id;
    let group = id && byScope.get(id);
    if (!group) {
      group = [];
      groups.push(group);
      if (id) byScope.set(id, group);
    }
    group.push(w);
  }
  const rows = [];
  for (const group of groups) {
    const scope = group[0].scope;
    const grouped = group.length > 1;
    for (const [index, w] of group.entries()) {
      rows.push({
        window: w,
        heading: grouped && index === 0 ? scope.label || scope.id : "",
        tag: grouped ? w.durationTag || "—" : w.tag,
      });
    }
  }
  return rows;
}

// The report's empty-list wording ("(no agent panes open)") as a title.
export const emptyTitle = (message) => message.replace(/^\((.*)\)$/, "$1").replace(/^./, (c) => c.toUpperCase());

export const clock = (ms) => new Date(ms).toTimeString().slice(0, 5);
export const tilde = (path, homeDir) => (path && homeDir && path.startsWith(homeDir) ? "~" + path.slice(homeDir.length) : path ?? "");
export const sourceText = (source, homeDir) => (!source || source === "none" ? "no source" : tilde(source, homeDir));

export function ago(ms, now) {
  const min = Math.max(0, Math.round((now - ms) / 60000));
  if (min < 1) return "just now";
  if (min < 60) return `${min}m ago`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h}h ago` : `${Math.floor(h / 24)}d ago`;
}

// A nonempty alsoInIndices list is the alias set. An omitted or empty list
// keeps the legacy alsoIn labels and does not invent aliases.
function aliasIndices(member) {
  const indices = member?.alsoInIndices;
  return Array.isArray(indices) && indices.length > 0 ? indices : undefined;
}

// Subscription rows in display order. displayGroups, even [], is already
// ordered and folded: member.index is into report.providers. alsoInIndices,
// when nonempty, are the other profiles in that same provider list; alsoIn
// remains the older profile-label list. Older reports keep the local grouping
// and only the primary row's own pane share.
export function groupAccounts(report) {
  if (Array.isArray(report?.displayGroups)) {
    const providers = report.providers ?? [];
    return report.displayGroups.map((g) => ({
      family: g.family,
      label: g.label,
      members: (g.members ?? []).map((m) => {
        const indices = aliasIndices(m);
        return {
          ...(providers[m?.index] ?? {}),
          alsoIn: m?.alsoIn ?? [],
          ...(indices ? { alsoInIndices: indices } : {}),
          familyTitle: g.label,
        };
      }),
    }));
  }
  // Providers with nothing on this machine (usagebar's inUse) never show.
  const providers = (report?.providers ?? []).filter((p) => p.inUse !== false);
  const alsoIn = new Map();
  for (const p of providers) {
    if (!p.sameAccountAs) continue;
    alsoIn.set(p.sameAccountAs, [...(alsoIn.get(p.sameAccountAs) ?? []), p.profileLabel || p.label]);
  }
  const groups = [];
  for (const p of providers.filter((p) => !p.sameAccountAs)) {
    const last = groups[groups.length - 1];
    const row = { ...p, alsoIn: alsoIn.get(p.providerId) ?? [] };
    if (last && last.family === p.family) last.members.push(row);
    else groups.push({ family: p.family, members: [row] });
  }
  return groups;
}

// displayGroups.label titles every group, including a singleton.
// Legacy headings are the report's own groupLabel or label.
export function groupName(g) {
  if (g.label) return g.label;
  const first = g.members[0];
  return g.members.length > 1 ? first.groupLabel || first.label : first.label;
}

export const accountTitle = (p) => p.profileLabel || p.accountLabel || p.label;

/** What an account is called in the history and its graph: "codex|work", and "codex|work (2)" for the second of that name. */
export function accountKey(g, p) {
  const nth = g.members.filter((m) => accountTitle(m) === accountTitle(p)).indexOf(p);
  return `${g.family}|${accountTitle(p)}${nth > 0 ? ` (${nth + 1})` : ""}`;
}

// Labels of folded profiles. Indices address report.providers and win when
// nonempty; each label is the profile, account, or provider name. A missing
// row or a row with no name contributes nothing. Otherwise the legacy alsoIn
// strings are used as given.
function aliasLabels(p, providers) {
  const indices = aliasIndices(p);
  if (!indices) return p?.alsoIn ?? [];
  return indices.map((index) => accountTitle(providers?.[index] ?? {})).filter(Boolean);
}

// The line right of an account: its login or home, and the dirs sharing it.
export function hint(p, homeDir, providers) {
  const identity = p.identity?.includes("@") ? p.identity : tilde(p.identity, homeDir);
  return [identity, ...aliasLabels(p, providers).map((label) => `also ${label}`)].filter(Boolean).join(" · ");
}

export const percentWord = (report) => (report?.limitPercent === "used" ? "used" : "left");

// The per-pane token split line, or null when there is nothing to show.
// shareText is already formatted and has no percent sign. Older panes only
// have sharePercent; print that number unchanged.
function shareAmount(pane) {
  if (pane.shareText != null && pane.shareText !== "") return String(pane.shareText);
  if (pane.sharePercent != null) return String(pane.sharePercent);
  return "";
}

export function shareLine(p, enabled) {
  const share = enabled ? (p.paneActivity?.panes ?? []) : [];
  if (!share.length) return null;
  return { tag: `${p.paneActivity.tag} share`, text: share.map((s) => `${s.label} ${shareAmount(s)}%`).join(" · ") };
}

// Full-view share rows for one displayed account. The primary line is the
// account's own shareLine. Each alsoInIndices entry adds that provider's own
// line, unmodified, and names the profile on the tag when it has one. Shares
// are never added together. Alias pane data is read here, only while the
// lines are being shown.
export function accountShareLines(providers, member, enabled) {
  if (!enabled || !member) return [];
  const lines = [];
  const primary = shareLine(member, true);
  if (primary) lines.push(primary);
  for (const index of aliasIndices(member) ?? []) {
    if (!Number.isInteger(index) || index < 0) continue;
    const profile = providers?.[index];
    const line = profile ? shareLine(profile, true) : null;
    if (!line) continue;
    const name = accountTitle(profile);
    lines.push(name ? { tag: `${line.tag} · ${name}`, text: line.text } : line);
  }
  return lines;
}

// Go supplies tokensText and costText. Raw numbers are the older-v1 fallback.
export function apiWindowParts(window, hasCost) {
  const tokens = window?.tokensText ?? (window?.tokens != null ? String(window.tokens) : "");
  const cost = hasCost ? (window?.costText ?? (window?.costUsd != null ? String(window.costUsd) : "")) : "";
  return { tag: window?.tag ?? "", tokens, cost };
}

export function apiModelsText(models) {
  return (models ?? [])
    .map((model) => `${model.modelId} ${model.tokensText ?? (model.tokens != null ? String(model.tokens) : "")}`.trim())
    .filter(Boolean)
    .join(" · ");
}

// Nothing recorded yet is a normal state, not a problem: say when it fills in.
export function noDataText(p, homeDir) {
  const agent = p.familyTitle || p.label;
  return p.home ? `No usage yet · updates when ${agent} runs in ${tilde(p.home, homeDir)}` : "No usage yet";
}

// How long a reading has been stale: minutes up to an hour, then hours and days ("2d 7h"), which read at a
// glance where "3320m" does not. No number from usagebar: just "stale".
export function staleText(minutes) {
  if (!Number.isFinite(minutes) || minutes < 0) return "stale";
  const m = Math.floor(minutes), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), rest = m % 60;
  const span = d ? (h ? `${d}d ${h}h` : `${d}d`) : h ? (rest ? `${h}h ${rest}m` : `${h}h`) : `${m}m`;
  return `stale ~${span} ago`;
}

// The source / freshness line under an account.
export function metaText(p, now, homeDir) {
  const stale = p.status === "stale";
  const parts = stale
    ? [staleText(p.staleMinutes), sourceText(p.source, homeDir)]
    : p.windows?.length ? [sourceText(p.source, homeDir), `updated ${ago(p.fetchedAtMs, now)}`] : [sourceText(p.source, homeDir)];
  return parts.join(" · ");
}

// The one-line account name in the compact view.
export function compactName(p, g) {
  const family = g.label || p.groupLabel || g.members[0]?.label || p.label;
  if (g.members.length > 1) return `${family} ${accountTitle(p)}`;
  const title = g.label || p.label;
  return p.planType ? `${title} ${p.planType}` : title;
}

// What the compact view says for an account with no window.
export const compactPlaceholder = (p) => (p.status === "needs-login" ? p.action : p.status === "no-data" ? "no usage yet" : "no data");

export const lowCacheText = (report) =>
  "⚠ low cache performance: " + (report?.lowCachePanes ?? []).map((p) => `${p.label} ${p.hitPercent.toFixed(1)}%`).join(", ");

// Quota policy notes that may sit above a pay-as-you-go list. Other empty
// reasons, including the ordinary "no data" lines, stay in the empty state.
const QUOTA_POLICY_EMPTY = new Set([
  "(subscription quotas disabled)",
  "(invalid [ui] providers; quotas disabled)",
]);

export function quotaPolicyTitle(report) {
  const message = report?.emptyMessage;
  if (!QUOTA_POLICY_EMPTY.has(message)) return "";
  return emptyTitle(message);
}

// The title of the empty state.
export function emptyStateTitle(report, error, all) {
  if (!report) return error ? "No data" : "Loading…";
  if (report.emptyMessage) return emptyTitle(report.emptyMessage);
  return all ? "No usage data yet" : "No agent panes open";
}

export const footerText = (updatedAt, everyMs) => (updatedAt ? `Updated ${clock(updatedAt)} · every ${everyMs / 1000}s` : "");

// Herdr98_retro: usagebar is not installed, which is an ordinary state and not a failure: { title, lines } for
// the panel to show in place of its list (w98.js, missing), or null for any other failure.
export function missingUsagebar(message, binary, homeDir) {
  if (!String(message?.message ?? message).includes("No such file")) return null;
  return {
    title: "usagebar is not installed",
    lines: [
      "The Usage tab is optional: the rest of Herdr98 works without it.",
      `It looks for the program at ${tilde(binary, homeDir)}.`,
      "Get it from the herdr-agent-usage releases (Update... below). Another place for it goes in usage/local.json.",
    ],
  };
}
