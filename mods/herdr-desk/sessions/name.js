// What a row of Sessions is called, apart from drawing it. Nothing here touches Herdr (name.test.mjs).
//
// An agent says what it is working on in its terminal's title: Claude Code writes a line about the conversation
// there ("Fix the login form"), Codex what its /title lists (the project, unless told otherwise). That is what
// tells two Claude Code rows apart, so it is the row's name; the brand icon beside it already says which agent.

// What an agent may put before its title to mark its state: Claude Code's star, spinner frames, a bullet.
const MARK = /^[\s\u2800-\u28ff\u2700-\u27bf\u25a0-\u25ff\u2022\u00b7*]+/;
// The shell's own title, still there until the agent started in it writes one: "me@mac:~/work".
const PROMPT = /^[^\s@]+@[^\s:]+:\s*[~/]/;
// Control characters, and those that show nothing or turn the text around: any program can write them into a title.
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

/** Whether `text` is only what the program itself is called, in any case. */
const itsOwn = (pane, text) => [pane.program?.name, pane.program?.key, pane.app].some((own) => own && own.toLowerCase() === text.toLowerCase());

/** The title an agent gave its terminal when that says what the work is, else "". pane: one of Herdr's panes(). */
export function taskTitle(pane) {
  const program = pane?.program;
  if (!program || program.shell || !(program.agent || pane.app || pane.status)) return "";
  const title = String(pane.title ?? "").replace(UNSEEN, "").replace(MARK, "").trim().match(/^.{0,200}/u)[0];
  // Its own name is no news: the icon says it.
  return PROMPT.test(title) || itsOwn(pane, title) ? "" : title;
}

/**
 * A row's name and what it is, `{ name, task }`. First a name the person gave: the pane's, then the tab's. Then the
 * agent's word for its work (task: true), then what there was before: the tab, the program, the title.
 * launched: the names the taskbar, the Start menu and the New Agent dialog give the tabs they open ("Claude Code",
 * "DOS Prompt"). A tab called exactly that, or as the program in it is, was not named by the person.
 */
export function rowName(pane, tab, launched = []) {
  const tabName = tab?.named ? String(tab.name ?? "").trim() : "";
  const own = tabName && !launched.includes(tabName) && !itsOwn(pane, tabName);
  if (pane.name) return { name: pane.name, task: false };
  if (own) return { name: tabName, task: false };
  const task = taskTitle(pane);
  if (task) return { name: task, task: true };
  return { name: tabName || pane.program?.name || pane.title || "Terminal", task: false };
}
