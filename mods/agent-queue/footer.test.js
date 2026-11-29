import { describe, expect, test } from "bun:test";
import { isBusy, parseFooter } from "./footer.js";

const RULE = "─".repeat(80);
const NOTHING = { running: [], workflows: [] };

// Claude Code's bottom with the owner's statusline (repo, then model), as
// `hc read` gives it. `above` goes over the prompt box, `footer` under the
// statusline.
function screen(footer, above = "✻ Baked for 6m 28s · done 11:20 PM") {
  return [
    above,
    "",
    RULE,
    "❯ ",
    RULE,
    "  5n7/dotfiles · ⎇ main · (+0,-0)",
    "  Model: Opus 5.5 · xhigh · [███░░░░░░░] 343k/1000k 34% · Cost: $3.23",
    ...footer,
    "",
  ].join("\n");
}

describe("parseFooter", () => {
  test("counts the shells and monitors the mode line says still run", () => {
    expect(
      parseFooter(screen(["  ⏵⏵ accept edits on · 1 shell · 2 monitors · ↓ to manage"])).running,
    ).toEqual(["1 shell", "2 monitors"]);
  });

  test("takes counts separated by commas too", () => {
    expect(parseFooter(screen(["  1 shell, 1 monitor · ↓ to manage"])).running).toEqual([
      "1 shell",
      "1 monitor",
    ]);
  });

  test("counts each background agent in the task list as a task", () => {
    const footer = parseFooter(
      screen([
        "  ⏵⏵ bypass permissions on (shift+tab to cycle) · ⧉ agent-queue · ↓ to manage",
        "  ⏺ main",
        "  ◯ general-purpose  Fetching the file list",
        "  ◯ Explore  Finding the callers",
      ]),
    );
    expect(footer.running).toEqual(["2 tasks"]);
  });

  test("still sees the task list while someone picks from it", () => {
    const footer = parseFooter(
      screen([
        "  ↑/↓ to select",
        "❯ ⏺ main",
        "  ◯ general-purpose  waiting on 11 shells · Visual check · since Thursday 12:57 PM",
      ]),
    );
    expect(footer.running).toEqual(["1 task"]);
  });

  test("reads each running workflow's name and steps", () => {
    const footer = parseFooter(
      screen([
        "  ⏵⏵ bypass permissions on",
        "  ◯ review-round  ░░░░  2/5 · 8m29s · ↓ 1.4m tokens",
        "❯ ◯ docs-sync  ▓▓░░░░  0/12",
      ]),
    );
    expect(footer).toEqual({
      running: [],
      workflows: [
        { name: "review-round", done: 2, total: 5 },
        { name: "docs-sync", done: 0, total: 12 },
      ],
    });
  });

  test("finds nothing when no work is left running", () => {
    expect(parseFooter(screen(["  ⏵⏵ bypass permissions on (shift+tab to cycle)"]))).toEqual(
      NOTHING,
    );
    expect(
      parseFooter(screen(["  ⏵⏵ bypass permissions on (shift+tab to cycle) · ⧉ isoge"])),
    ).toEqual(NOTHING);
  });

  test("doesn't read the statusline's context bar as a workflow", () => {
    expect(parseFooter(screen([])).workflows).toEqual([]);
  });

  test("reads only below the last rule", () => {
    const above = "◯ review-round  ░░░░  2/5 · 2 shells · ↓ to manage";
    expect(parseFooter(screen([], above))).toEqual(NOTHING);
  });

  test("finds nothing on a screen without Claude Code's rules", () => {
    expect(parseFooter("$ ls\n1 shell · ↓ to manage\n")).toEqual(NOTHING);
  });
});

describe("isBusy", () => {
  test("is busy with running work or a workflow, and not without a footer", () => {
    expect(isBusy({ running: ["1 shell"], workflows: [] })).toBe(true);
    expect(isBusy({ running: [], workflows: [{ name: "a", done: 0, total: 1 }] })).toBe(true);
    expect(isBusy(NOTHING)).toBe(false);
    expect(isBusy(undefined)).toBe(false);
  });
});
