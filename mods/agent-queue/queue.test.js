import { describe, expect, test } from "bun:test";
import { MARK_LABEL, buildQueue, isMarked, nextToAttend, shownKids } from "./queue.js";

const BUSY = { running: ["1 shell"], workflows: [] };

function agent(address, status, extra = {}) {
  return { address, status, pinned: false, focused: false, seq: 0, ...extra };
}

function terminal(address, extra = {}) {
  return { address, state: "live", labels: {}, ...extra };
}

function marked(address) {
  return terminal(address, { labels: { [MARK_LABEL]: "unread" } });
}

// A live terminal for each agent; one in `terminals` with the same address
// takes its place, and the rest are added.
function queueOf(agents, { terminals = [], ...rest } = {}) {
  const given = new Set(terminals.map((t) => t.address));
  const own = agents.filter((a) => !given.has(a.address)).map((a) => terminal(a.address));
  return buildQueue({ agents, terminals: [...own, ...terminals], ...rest });
}

function buckets(queue) {
  return Object.fromEntries(queue.entries.map((entry) => [entry.address, entry.bucket]));
}

function addresses(entries) {
  return entries.map((entry) => entry.address);
}

describe("buildQueue", () => {
  test("puts each status in its own bucket", () => {
    const queue = queueOf([
      agent("t1", "idle"),
      agent("t2", "working"),
      agent("t3", "done"),
      agent("t4", "blocked"),
    ]);
    expect(buckets(queue)).toEqual({ t1: "idle", t2: "working", t3: "done", t4: "blocked" });
  });

  test("puts a failed turn under Needs you", () => {
    const queue = queueOf([agent("t1", "idle")], {
      terminals: [terminal("t1", { status: "error" })],
    });
    expect(buckets(queue)).toEqual({ t1: "blocked" });
  });

  test("moves a finished or idle agent with work still running to Background", () => {
    const queue = queueOf([agent("t1", "done"), agent("t2", "idle"), agent("t3", "working")], {
      footers: { t1: BUSY, t2: BUSY, t3: BUSY },
    });
    expect(buckets(queue)).toEqual({ t1: "background", t2: "background", t3: "working" });
  });

  test("keeps the agent held in view with Done once looking turned it idle", () => {
    const queue = queueOf([agent("t1", "idle", { focused: true })], {
      held: "t1",
    });
    expect(buckets(queue)).toEqual({ t1: "done" });
  });

  test("keeps a held agent with Done though its sub-agents work", () => {
    const queue = queueOf([agent("t1", "idle", { focused: true })], {
      held: "t1",
      terminals: [terminal("t5", { parent: "t1", status: "working" })],
    });
    expect(buckets(queue)).toEqual({ t1: "done" });
  });

  test("keeps a held agent with Done though work still runs behind it", () => {
    const queue = queueOf([agent("t1", "idle", { focused: true })], {
      held: "t1",
      footers: { t1: BUSY },
    });
    expect(buckets(queue)).toEqual({ t1: "done" });
  });

  test("lets a held agent go to Needs you or Working when it asks or works", () => {
    const held = "t1";
    expect(buckets(queueOf([agent("t1", "blocked", { focused: true })], { held }))).toEqual({
      t1: "blocked",
    });
    expect(buckets(queueOf([agent("t1", "working", { focused: true })], { held }))).toEqual({
      t1: "working",
    });
  });

  test("puts a marked agent in Done unless it needs you or works", () => {
    const queue = queueOf(
      [agent("t1", "idle"), agent("t2", "done"), agent("t3", "working"), agent("t4", "blocked")],
      { terminals: ["t1", "t2", "t3", "t4"].map(marked), footers: { t2: BUSY } },
    );
    expect(buckets(queue)).toEqual({ t1: "done", t2: "done", t3: "working", t4: "blocked" });
  });

  test("lifts a parent to Needs you when any sub-agent is stuck or failed", () => {
    const queue = queueOf([agent("t1", "working"), agent("t2", "idle")], {
      terminals: [
        terminal("t5", { parent: "t1", status: "working" }),
        terminal("t6", { parent: "t5", status: "blocked" }),
        terminal("t7", { parent: "t2", status: "error" }),
      ],
    });
    expect(buckets(queue)).toEqual({ t1: "blocked", t2: "blocked" });
  });

  test("counts an idle parent waiting on working sub-agents as working, a done one as done", () => {
    const queue = queueOf([agent("t1", "idle"), agent("t2", "done")], {
      terminals: [
        terminal("t5", { parent: "t1", status: "working" }),
        terminal("t6", { parent: "t2", status: "working" }),
      ],
    });
    expect(buckets(queue)).toEqual({ t1: "working", t2: "done" });
  });

  test("reads a paneless sub-agent's done as idle and a kept one's as its own", () => {
    const queue = queueOf([agent("t1", "working"), agent("t6", "done")], {
      terminals: [
        terminal("t5", { parent: "t1", status: "done" }),
        terminal("t6", { parent: "t1", status: "idle" }),
      ],
    });
    expect(queue.entries[0].kids.map((kid) => [kid.status, kid.kept])).toEqual([
      ["idle", false],
      ["done", true],
    ]);
  });

  test("draws sub-agents depth first with the tree's guides", () => {
    const queue = queueOf([agent("t1", "working")], {
      terminals: [
        terminal("t5", { parent: "t1" }),
        terminal("t7", { parent: "t5" }),
        terminal("t6", { parent: "t1" }),
      ],
    });
    expect(
      queue.entries[0].kids.map((kid) => [kid.terminal.address, kid.guides.join(" ")]),
    ).toEqual([
      ["t5", "branch"],
      ["t7", "through end"],
      ["t6", "end"],
    ]);
  });

  test("leaves ended sub-agents out", () => {
    const queue = queueOf([agent("t1", "working")], {
      terminals: [terminal("t5", { parent: "t1", state: "lost", status: "blocked" })],
    });
    expect(queue.entries[0].kids).toEqual([]);
    expect(buckets(queue)).toEqual({ t1: "working" });
  });

  test("shows a kept sub-agent in its parent's tree, not on a row of its own", () => {
    const queue = queueOf([agent("t1", "working"), agent("t5", "blocked")], {
      terminals: [terminal("t5", { parent: "t1" })],
    });
    expect(addresses(queue.entries)).toEqual(["t1"]);
    expect(queue.entries[0].kids.map((kid) => [kid.terminal.address, kid.kept])).toEqual([
      ["t5", true],
    ]);
    expect(queue.counts.blocked).toBe(1);
    expect(queue.buckets).toEqual(
      new Map([
        ["t1", "blocked"],
        ["t5", "blocked"],
      ]),
    );
  });

  test("gives a pinned sub-agent a row of its own and leaves it out of its parent's tree", () => {
    const queue = queueOf([agent("t1", "working"), agent("t6", "blocked", { pinned: true })], {
      terminals: [terminal("t6", { parent: "t1" }), terminal("t7", { parent: "t6" })],
    });
    expect(addresses(queue.entries)).toEqual(["t6", "t1"]);
    expect(queue.entries[1].kids).toEqual([]);
    expect(queue.entries[0].kids.map((kid) => kid.terminal.address)).toEqual(["t7"]);
    expect(buckets(queue)).toEqual({ t6: "blocked", t1: "working" });
    expect(queue.counts.blocked).toBe(1);
  });

  test("orders by bucket, then the latest change, then the latest sequence", () => {
    const queue = queueOf(
      [
        agent("t1", "idle", { seq: 9 }),
        agent("t2", "working", { seq: 1 }),
        agent("t3", "working", { seq: 2 }),
        agent("t4", "working", { seq: 3 }),
        agent("t5", "blocked"),
      ],
      { since: { t2: { at: 200 }, t3: { at: 100 }, t4: { at: 100 } } },
    );
    expect(addresses(queue.entries)).toEqual(["t5", "t2", "t4", "t3", "t1"]);
  });

  test("puts pinned agents in a section of their own, first", () => {
    const queue = queueOf([agent("t1", "blocked"), agent("t2", "idle", { pinned: true })]);
    expect(queue.sections.map((s) => [s.id, addresses(s.entries)])).toEqual([
      ["pinned", ["t2"]],
      ["blocked", ["t1"]],
    ]);
  });

  test("counts every bucket, pinned agents included", () => {
    const queue = queueOf([agent("t1", "blocked"), agent("t2", "idle", { pinned: true })]);
    expect(queue.counts).toEqual({ blocked: 1, done: 0, working: 0, background: 0, idle: 1 });
  });

  test("orders keys through kept sub-agents right after their parent", () => {
    const queue = queueOf([agent("t1", "blocked"), agent("t5", "idle"), agent("t2", "working")], {
      terminals: [terminal("t5", { parent: "t1" }), terminal("t7", { parent: "t1" })],
    });
    expect(queue.order).toEqual(["t1", "t5", "t2"]);
  });
});

describe("isMarked", () => {
  test("is marked by the label alone", () => {
    expect(isMarked(marked("t1"))).toBe(true);
    expect(isMarked(terminal("t1", { labels: { [MARK_LABEL]: "" } }))).toBe(false);
    expect(isMarked(undefined)).toBe(false);
  });
});

describe("nextToAttend", () => {
  const entry = (address, bucket, focused = false) => ({ address, bucket, agent: { focused } });

  test("goes to Needs you before Done, whatever the list's order", () => {
    const entries = [entry("p", "done"), entry("t1", "idle", true), entry("t2", "blocked")];
    expect(nextToAttend(entries)?.address).toBe("t2");
  });

  test("goes on from the one in view, and round again", () => {
    const entries = [entry("t1", "blocked"), entry("t2", "blocked", true), entry("t3", "done")];
    expect(nextToAttend(entries)?.address).toBe("t3");
    entries[1].agent.focused = false;
    entries[2].agent.focused = true;
    expect(nextToAttend(entries)?.address).toBe("t1");
  });

  test("finds nothing when only the one in view waits, or none does", () => {
    expect(nextToAttend([entry("t1", "blocked", true)])).toBeNull();
    expect(nextToAttend([entry("t1", "working")])).toBeNull();
  });
});

describe("shownKids", () => {
  const kid = (address, status, guides) => ({ terminal: { address }, status, guides });
  const kids = [kid("t5", "working", ["branch"]), kid("t6", "blocked", ["through", "end"])];

  test("shows every sub-agent when open", () => {
    expect(shownKids(kids, true)).toBe(kids);
  });

  test("shows only stuck ones when folded, hung from the parent", () => {
    expect(shownKids(kids, false)).toEqual([kid("t6", "blocked", ["end"])]);
  });
});
