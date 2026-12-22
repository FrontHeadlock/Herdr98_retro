// Git for the right panel of the Herdr98_retro layout, drawn with w98.js:
//   (no role)   the Git tab: the focused terminal's repository and branch, with three views: the files changed
//               against HEAD (Changes), the commits (History), the branches and worktrees (Branches), and the
//               open pull requests on GitHub with their checks (PRs)
//   diff        the diff window beside the terminal (the layout's git-diff block)
//   commit      the confirm dialog of a commit, opened over the app by the Changes view
//   remote      the confirm dialog of a pull or a push, opened by the Git tab's sync bar
//   tree        the confirm dialog that removes a worktree, forgets lost ones or deletes a local branch, opened by
//               the Branches view
// It reads with git status, diff, rev-parse, log, rev-list, diff-tree, for-each-ref and worktree list, and with
// `gh pr list`, `gh pr view` and a GraphQL query for review threads. Every command that changes anything is in
// write.js: git add, git restore --staged, git fetch, and after a confirm dialog git commit, a fast-forward (pull)
// and git push, never forced, git worktree remove (never forced) and prune, and git branch -D after its own check of what would be lost. It never writes to GitHub itself. A message to an agent is shown first, can be
// edited, and is sent by the person (pulls.js).

import { View, div } from "gpui-kit";
import { props } from "herdr";
import Panel from "./panel.js";
import Viewer from "./viewer.js";
import CommitDialog from "./commit.js";
import RemoteDialog from "./remote.js";
import TreeDialog from "./tree.js";

const ROLES = { diff: Viewer, commit: CommitDialog, remote: RemoteDialog, tree: TreeDialog };

export default class DeskGit extends View {
  init(p, cx) {
    const pr = props() ?? p ?? {};
    const R = pr.role ? ROLES[pr.role] : Panel;
    this.role = R ? new R() : null;
    this.role?.init?.(pr, cx);
  }

  // Herdr is closing this block: the role lets go of what it holds. It is cleanup() there, since close() is
  // the diff window's and the dialogs' own Close.
  close(cx) {
    return this.role?.cleanup?.(cx);
  }

  render(cx) {
    if (!this.role) return div().child(`desk-git: no role "${props()?.role}"`);
    return this.role.render(cx);
  }
}
