// Every part and role of herdr-tools drawn on the test host. tools/test.sh mods/herdr-tools/render.test.js
import { fileURLToPath } from "node:url";
import { renderAll, deskLayout } from "../../tools/test-support/render-all.js";

const REPO = "/home/user-1/work";
function inRepo(host) {
  host.spaces = [{ id: "s1", name: "work", active: true, folder: REPO, tabs: [{ id: "t1", name: "zsh", active: true, index: 1 }] }];
  host.panes = () => [{ pane: "p1", tab: "t1", space: "s1", cwd: REPO, title: "zsh", focused: true }];
  host.focused = { pane: "p1", tab: "t1", cwd: REPO };
}
const shown = (tab) => (host) => { inRepo(host); host.layout = deskLayout(tab); };
const gitDialog = (role, extra = {}) => ({ part: "git", role, overlay: "o1", root: REPO, on: null, ...extra });
const skills = (role, extra = {}) => ({ part: "skills", role, overlay: "o1", on: null, ...extra });

renderAll(fileURLToPath(new URL("./main.js", import.meta.url)), [
  { name: "usage", props: { part: "usage" }, setup: shown("usage"), shows: ["Agent Usage", "Show:", "View:", "Trend:"] },
  { name: "git: the tab", props: { part: "git" }, setup: shown("git"), shows: ["Changes", "History", "Branches"] },
  { name: "git diff: the window, nothing open", props: { part: "git", role: "diff" }, setup: shown("git"), shows: ["Git Diff", "< Prev", "Next >"] },
  { name: "git commit dialog", props: gitDialog("commit", { message: "Fix it" }), shows: ["Commit", "Fix it", "Only staged files are committed."] },
  { name: "git remote dialog: push", props: gitDialog("remote", { kind: "push" }), shows: ["Push", /^not forced/] },
  { name: "git tree dialog: remove a worktree", props: gitDialog("tree", { kind: "remove", path: `${REPO}-tree` }), shows: ["Remove Worktree", "Remove"] },
  { name: "agent: the New Agent dialog", props: { part: "agent", overlay: "o1" }, setup: inRepo, shows: ["New Agent", "Start a new agent"] },
  { name: "skills: the panel", props: { part: "skills" }, setup: shown("skills"), shows: ["skillshare", "Overview", "Library"] },
  { name: "skills install dialog", props: skills("install", { scope: "global" }), shows: ["Install", "Source"] },
  { name: "skills text dialog", props: skills("text", { title: "Output", text: "all good" }), shows: ["Output", "all good", "Close"] },
  { name: "skills syncboth dialog", props: skills("syncboth", { repo: REPO, git: {} }), shows: ["Sync both ways?"] },
  { name: "skills conflict dialog", props: skills("conflict", { repo: REPO, files: [], previews: {} }), shows: ["Resolve pull conflicts"] },
  { name: "skills toggle: the tab-bar button", props: skills("toggle"), shows: ["skillshare"] },
]);
