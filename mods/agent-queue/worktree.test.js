import { describe, expect, test } from "bun:test";
import { folderKey, isLinked, uncheckedFolders, worktreeBranches } from "./worktree.js";

const MAIN = "/src/app";
const LINKED = "/src/app/.wt/feat/login";

function pane(id, cwd, branch) {
  return { pane: id, cwd, branch };
}

describe("uncheckedFolders", () => {
  test("lists each new folder once, with its machine", () => {
    const agents = [
      { address: "t1", pane: "p1" },
      { address: "t2", pane: "p2" },
      { address: "vps/t3", pane: "p3" },
    ];
    const panes = [pane("p1", MAIN, "main"), pane("p2", MAIN, "main"), pane("p3", MAIN, "main")];
    expect(uncheckedFolders(agents, panes, new Map())).toEqual([
      { key: folderKey("t1", MAIN), cwd: MAIN, machine: null },
      { key: folderKey("vps/t3", MAIN), cwd: MAIN, machine: "vps" },
    ]);
  });

  test("skips folders already checked and panes with no folder", () => {
    const agents = [
      { address: "t1", pane: "p1" },
      { address: "t2", pane: "p2" },
    ];
    const panes = [pane("p1", MAIN, "main"), pane("p2", null, null)];
    const linked = new Map([[folderKey("t1", MAIN), false]]);
    expect(uncheckedFolders(agents, panes, linked)).toEqual([]);
  });
});

describe("isLinked", () => {
  test("says yes when the git dir is not the common one", () => {
    expect(isLinked("/src/app/.git/worktrees/login\n/src/app/.git\n")).toBe(true);
  });

  test("says no in the main checkout", () => {
    expect(isLinked("/src/app/.git\n/src/app/.git\n")).toBe(false);
  });

  test("says no when git printed too little", () => {
    expect(isLinked("")).toBe(false);
  });
});

describe("worktreeBranches", () => {
  test("names the branch only of agents in a linked worktree", () => {
    const agents = [
      { address: "t1", pane: "p1" },
      { address: "t2", pane: "p2" },
      { address: "t3", pane: "p3" },
    ];
    const panes = [
      pane("p1", MAIN, "main"),
      pane("p2", LINKED, "feat/login"),
      pane("p3", "/src/other", "fix"),
    ];
    const linked = new Map([
      [folderKey("t1", MAIN), false],
      [folderKey("t2", LINKED), true],
    ]);
    expect([...worktreeBranches(agents, panes, linked)]).toEqual([["t2", "feat/login"]]);
  });

  test("leaves out a detached worktree", () => {
    const agents = [{ address: "t1", pane: "p1" }];
    const linked = new Map([[folderKey("t1", LINKED), true]]);
    expect(worktreeBranches(agents, [pane("p1", LINKED, null)], linked).size).toBe(0);
  });
});

describe("folderKey", () => {
  test("keeps the same folder on two machines apart", () => {
    expect(folderKey("t1", MAIN)).not.toBe(folderKey("vps/t1", MAIN));
  });
});
