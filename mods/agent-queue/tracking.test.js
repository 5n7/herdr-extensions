import { describe, expect, test } from "bun:test";
import { clearsMark, nextHold, nextSince } from "./tracking.js";

const DAY = 24 * 60 * 60_000;
const NOW = 100 * DAY;

describe("nextSince", () => {
  test("stamps an agent seen for the first time or in a new status", () => {
    const since = { t1: { status: "working", at: 1 } };
    const next = nextSince(
      since,
      [
        { address: "t1", status: "blocked" },
        { address: "t2", status: "idle" },
      ],
      NOW,
    );
    expect(next).toEqual({ t1: { status: "blocked", at: NOW }, t2: { status: "idle", at: NOW } });
  });

  test("returns the same object when nothing changed", () => {
    const since = { t1: { status: "working", at: 1 } };
    expect(nextSince(since, [{ address: "t1", status: "working" }], NOW)).toBe(since);
  });

  test("counts done and idle as one", () => {
    const since = { t1: { status: "idle", at: 1 } };
    expect(nextSince(since, [{ address: "t1", status: "done" }], NOW)).toBe(since);
  });

  test("forgets an agent gone for over 30 days, on the next change", () => {
    const since = {
      old: { status: "idle", at: NOW - 31 * DAY },
      recent: { status: "idle", at: NOW - DAY },
    };
    expect(Object.keys(nextSince(since, [{ address: "t1", status: "working" }], NOW))).toEqual([
      "recent",
      "t1",
    ]);
  });
});

describe("nextHold", () => {
  test("holds the agent you come to from Done, and no other", () => {
    expect(nextHold(null, "t2", { address: "t1", status: "idle" }, true)).toBe("t1");
    expect(nextHold("t2", "t2", { address: "t1", status: "idle" }, false)).toBeNull();
  });

  test("holds the agent in view at the first render when it sat in Done", () => {
    expect(nextHold(null, undefined, { address: "t1", status: "idle" }, true)).toBe("t1");
  });

  test("keeps the hold while you stay, whatever looking does to the agent", () => {
    expect(nextHold("t1", "t1", { address: "t1", status: "idle" }, false)).toBe("t1");
    expect(nextHold("t1", "t1", { address: "t1", status: "done" }, false)).toBe("t1");
  });

  test("lets go once the agent works or asks something", () => {
    for (const status of ["working", "blocked"]) {
      expect(nextHold("t1", "t1", { address: "t1", status }, true)).toBeNull();
    }
  });

  test("holds nothing when no agent is in view", () => {
    expect(nextHold("t1", "t1", undefined, false)).toBeNull();
  });
});

describe("clearsMark", () => {
  test("clears the mark of the agent you arrive at", () => {
    expect(clearsMark("t1", "t2", true)).toBe(true);
  });

  test("leaves the mark of the agent you stay on", () => {
    expect(clearsMark("t2", "t2", true)).toBe(false);
  });

  test("counts the agent in view at the first render as seen", () => {
    expect(clearsMark(undefined, "t2", true)).toBe(false);
  });

  test("clears nothing when the agent you arrive at has no mark, or nothing is in view", () => {
    expect(clearsMark("t2", "t1", false)).toBe(false);
    expect(clearsMark("t2", null, false)).toBe(false);
  });
});
