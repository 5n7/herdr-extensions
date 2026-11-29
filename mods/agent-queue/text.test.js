import { describe, expect, test } from "bun:test";
import {
  agentLabel,
  agentName,
  agentTitle,
  duration,
  kidName,
  labelsOf,
  machineOf,
} from "./text.js";

const CLAUDE = { key: "claude", name: "Claude Code" };

function agent(title, extra = {}) {
  return { address: "t1", title, program: CLAUDE, ...extra };
}

describe("labelsOf", () => {
  test("labels each agent by its tab, knowing which tabs are shared", () => {
    const tabs = new Map([
      ["a", { name: "Release", named: true }],
      ["b", { name: "Docs", named: true }],
    ]);
    const agents = [
      agent("✳ Fix login", { address: "t1", tab: "a" }),
      agent("✳ Write notes", { address: "t2", tab: "b" }),
      agent("✳ Review", { address: "t3", tab: "b" }),
    ];
    expect([...labelsOf(agents, tabs)]).toEqual([
      ["t1", "Release"],
      ["t2", "Write notes"],
      ["t3", "Review"],
    ]);
  });
});

describe("agentLabel", () => {
  const named = { name: "Release notes", named: true };
  const unnamed = { name: "2", named: false };

  test("takes the tab's name when someone named it", () => {
    expect(agentLabel(agent("✳ Fix login"), named, false)).toBe("Release notes");
  });

  test("takes the agent's title, without its status glyph, in a tab nobody named", () => {
    expect(agentLabel(agent("✳ Fix login"), unnamed, false)).toBe("Fix login");
    expect(agentLabel(agent("⠋ [web] login"), unnamed, false)).toBe("[web] login");
  });

  test("takes each agent's own title in a tab it shares, else the tab's name", () => {
    expect(agentLabel(agent("✳ Fix login"), named, true)).toBe("Fix login");
    expect(agentLabel(agent("Claude Code"), named, true)).toBe("Release notes");
  });

  test("says nothing for a title that tells nothing", () => {
    for (const title of ["Claude Code", "claude", "t1", "~/src/app", "/tmp", "me@host", "✳ ", ""]) {
      expect(agentLabel(agent(title), unnamed, false)).toBeNull();
    }
  });
});

describe("agentName", () => {
  test("names the space, else the program, else the address", () => {
    expect(agentName({ space_name: "dotfiles", program: CLAUDE, address: "t1" })).toBe("dotfiles");
    expect(agentName({ space_name: "", program: CLAUDE, address: "t1" })).toBe("Claude Code");
    expect(agentName({ space_name: "", program: null, address: "t1" })).toBe("t1");
  });
});

describe("agentTitle", () => {
  test("names the space, then the label when there is one", () => {
    expect(agentTitle({ space_name: "dotfiles" }, "Fix login")).toBe("dotfiles · Fix login");
    expect(agentTitle({ space_name: "", program: CLAUDE, address: "t1" }, null)).toBe(
      "Claude Code",
    );
  });
});

describe("kidName", () => {
  test("takes the terminal's name, then its template, program and address", () => {
    expect(kidName({ name: "lint", template: "x", address: "t5" })).toBe("lint");
    expect(kidName({ template: "review", address: "t5" })).toBe("review");
    expect(kidName({ program: CLAUDE, address: "t5" })).toBe("Claude Code");
    expect(kidName({ address: "t5" })).toBe("t5");
  });
});

describe("duration", () => {
  test("says minutes, hours or days, whole", () => {
    expect([30_000, 5 * 60_000, 3 * 3_600_000, 50 * 3_600_000].map(duration)).toEqual([
      "<1m",
      "5m",
      "3h",
      "2d",
    ]);
  });
});

describe("machineOf", () => {
  test("names the machine of a remote address only", () => {
    expect(machineOf("vps/t7")).toBe("vps");
    expect(machineOf("t7")).toBeNull();
  });
});
