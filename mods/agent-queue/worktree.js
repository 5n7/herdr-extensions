// Which agents work in a linked git worktree, and on which branch. An agent
// that moves into one (Claude Code's EnterWorktree) stays in its pane, so its
// row says where the work went.

import { machineOf } from "./text.js";

// Prints the git dir and the repository's common one, a line each. They differ
// only in a linked worktree.
export const GIT_DIRS_ARGS = [
  "rev-parse",
  "--path-format=absolute",
  "--git-dir",
  "--git-common-dir",
];

// The agents' folders `linked` has no word on yet, once each, as
// `{ key, cwd, machine }`. `linked` maps a folderKey to whether it is a
// linked worktree.
export function uncheckedFolders(agents, panes, linked) {
  const byPane = new Map(panes.map((pane) => [pane.pane, pane]));
  const folders = new Map();
  for (const agent of agents) {
    const cwd = byPane.get(agent.pane)?.cwd;
    if (!cwd) continue;
    const key = folderKey(agent.address, cwd);
    if (!linked.has(key)) folders.set(key, { key, cwd, machine: machineOf(agent.address) });
  }
  return [...folders.values()];
}

export function isLinked(stdout) {
  const [gitDir, commonDir] = stdout.trim().split("\n");
  return Boolean(gitDir && commonDir) && gitDir !== commonDir;
}

// The branch of each agent in a linked worktree, by address.
export function worktreeBranches(agents, panes, linked) {
  const byPane = new Map(panes.map((pane) => [pane.pane, pane]));
  const branches = new Map();
  for (const agent of agents) {
    const pane = byPane.get(agent.pane);
    if (pane?.cwd && pane.branch && linked.get(folderKey(agent.address, pane.cwd))) {
      branches.set(agent.address, pane.branch);
    }
  }
  return branches;
}

export function folderKey(address, cwd) {
  return `${machineOf(address) ?? ""}:${cwd}`;
}
