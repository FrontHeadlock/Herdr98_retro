// The dialogs that more than one menu opens, as the props of base's dialog role: openDialog(d.kind, d), or
// { dialog: d } as what a menu item does.

const NAME_SHOWN = 60; // characters: a program can give its terminal a title of any length

const prompt = (title, text, icon, command, args, more) => ({ kind: "prompt", title, text, icon, ...more, command: { name: command, args } });
// Enter is No: what these end does not come back, and an agent may be at work in it.
const confirm = (title, text, run) => ({
  kind: "confirm", title, icon: "warning", text,
  buttons: [{ label: "&Yes", act: { run } }, { label: "&No", default: true }],
});

export const newSpace = () => prompt("New Space", "Type a name for the new space:", "folder", "space.new", {}, { machines: true });
export const newTab = (space) => (space
  ? prompt("New Tab", `Type a name for the new tab in '${space.name}':`, "dos", "tab.new", { space: space.id })
  : prompt("New Tab", "Type a name for the new tab:", "dos", "tab.new", {}));
export const renameTab = (tab) => prompt("Rename", "Type a new name for this tab:", "rename", "tab.rename", { id: tab.id }, { value: tab.name });
export const renameSpace = (space) => prompt("Rename", "Type a new name for this space:", "folder", "space.rename", { id: space.id }, { value: space.name });
export const closeTab = (tab) => confirm("Close Tab", `Are you sure you want to close '${tab.name}'?\nIts programs will be ended.`, ["tab.close", { id: tab.id }]);
export const closeTerminal = (pane) => {
  const name = String(pane.name || pane.title || pane.pane).slice(0, NAME_SHOWN);
  return confirm("Close Terminal", `Are you sure you want to close this terminal?\nIts programs will be ended.\n\n${name}`, ["pane.close", { pane: pane.pane }]);
};
export const closeSpace = (space) => confirm("Confirm Folder Delete",
  `Are you sure you want to close the space '${space.name}' and all its tabs?\nEvery program in it will be ended.`, ["space.close", { id: space.id, confirmed: true }]);
