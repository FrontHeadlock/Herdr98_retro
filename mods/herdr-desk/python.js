// When /usr/bin/python3, which the System and Explorer tabs read with, cannot run: what counts as that, and what
// they say. Pure, so `node --test` can run it (python.test.mjs).
//
// On a Mac without Apple's Command Line Tools /usr/bin/python3 is a stand-in: each run prints a note, fails, and
// makes macOS offer the install in a dialog of its own. So it is asked once, not every 15 seconds.

/** Whether a failed run (its stderr, or what exec threw) means there is no python3, rather than an error of the script's. */
export function noPython(said) {
  const s = String(said?.message ?? said ?? "");
  return /xcode-select: |no developer tools were found|invalid active developer path/i.test(s)
    || /\/usr\/bin\/python3\b.*(not found|no such file)/i.test(s);
}

/** What a panel shows then (w98.js, missing). on: the machine it was looked for on; null: this Mac. */
export function pythonMissing(on) {
  return on
    ? { title: `Python 3 was not found on ${on}`, lines: ["Files on another machine are read with /usr/bin/python3 there.", "Install Python 3 on it, then press Refresh."] }
    : { title: "Python 3 is not installed", lines: [
      "This tab reads with /usr/bin/python3, which comes with Apple's Command Line Tools.",
      "Install them with: xcode-select --install",
      "Then press Refresh.",
    ] };
}
