// Words: a status is Herdr's (working, blocked, done, idle); a bucket is where
// this list puts an agent; a section draws a bucket's agents, or the pinned
// ones, under a header.

import { isBusy } from "./footer.js";

// Most urgent first: the list draws its sections in this order.
export const BUCKETS = ["blocked", "done", "working", "background", "idle"];
const SECTIONS = ["pinned", ...BUCKETS];

// An agent to come back to carries this terminal label, as with
// herdr-marks-as-unread, so every Herdr client sees the same marks.
export const MARK_LABEL = "herdr.mark";
export const MARK_VALUE = "unread";

const ATTEND = ["blocked", "done"];

// `footers` maps an address to what parseFooter read off its screen, `held`
// is nextHold's address, and `since` is nextSince's map.
//
// An entry is `{ address, agent, bucket, section, kids, footer, marked, since }`,
// and each of `kids` is `{ terminal, status, kept, guides }`, in tree order.
// A kept sub-agent, one with a pane of its own, sits in its parent's tree
// rather than on a row of its own; a pinned one has a row of its own instead.
//
// Returns the non-empty `sections` as `{ id, entries }`, every row's `entries`
// in drawing order, `counts` per bucket, the `order` keys go through (kept
// sub-agents right after their parent), and every agent's bucket by address.
export function buildQueue({ agents, terminals, footers = {}, held = null, since = {} }) {
  const live = terminals.filter((terminal) => terminal.state === "live");
  const liveByAddress = new Map(live.map((terminal) => [terminal.address, terminal]));
  const statuses = new Map(
    agents.map((agent) => [
      agent.address,
      failedOr(liveByAddress.get(agent.address), agent.status),
    ]),
  );
  const pinned = new Set(agents.filter((agent) => agent.pinned).map((agent) => agent.address));
  const children = new Map();
  for (const terminal of live) {
    if (!terminal.parent || pinned.has(terminal.address)) continue;
    children.set(terminal.parent, [...(children.get(terminal.parent) ?? []), terminal]);
  }

  const all = agents.map((agent) => {
    const kids = subAgents(children, agent.address, statuses);
    const footer = footers[agent.address] ?? null;
    const marked = isMarked(liveByAddress.get(agent.address));
    const bucket = bucketOf(
      statuses.get(agent.address),
      kids.map((kid) => kid.status),
      { busy: isBusy(footer), held: held === agent.address, marked },
    );
    return {
      address: agent.address,
      agent,
      bucket,
      section: agent.pinned ? "pinned" : bucket,
      kids,
      footer,
      marked,
      since: since[agent.address]?.at ?? 0,
    };
  });

  const nested = new Set(all.flatMap((entry) => entry.kids.map((kid) => kid.terminal.address)));
  const rows = all.filter((entry) => !nested.has(entry.address)).sort(byUrgency);
  const sections = SECTIONS.map((id) => ({
    id,
    entries: rows.filter((entry) => entry.section === id),
  })).filter((section) => section.entries.length > 0);
  const entries = sections.flatMap((section) => section.entries);

  return {
    sections,
    entries,
    counts: Object.fromEntries(
      BUCKETS.map((bucket) => [bucket, rows.filter((entry) => entry.bucket === bucket).length]),
    ),
    order: entries.flatMap((entry) => [
      entry.address,
      ...entry.kids.filter((kid) => kid.kept).map((kid) => kid.terminal.address),
    ]),
    buckets: new Map(all.map((entry) => [entry.address, entry.bucket])),
  };
}

// A turn that failed needs the person as a question does; agents() has no
// word for it, but the terminal reports it.
function failedOr(terminal, status) {
  return terminal?.status === "error" ? "blocked" : status;
}

function bucketOf(own, kids, { busy, held, marked }) {
  if (own === "blocked" || kids.includes("blocked")) return "blocked";
  if (own === "working") return "working";
  if (held) return "done";
  if (own === "idle" && kids.includes("working")) return "working";
  if (marked) return "done";
  if (busy) return "background";
  if (own === "done") return "done";
  return "idle";
}

// Sub-agents of `parent`, depth first. `guides` says what each level of the
// tree draws in front of a row: a branch or an end at its own level, and a
// line through or nothing at its ancestors'.
function subAgents(children, parent, statuses, guides = []) {
  const kids = children.get(parent) ?? [];
  return kids.flatMap((terminal, index) => {
    const last = index === kids.length - 1;
    return [
      {
        terminal,
        status: kidStatus(terminal, statuses),
        kept: statuses.has(terminal.address),
        guides: [...guides, last ? "end" : "branch"],
      },
      ...subAgents(children, terminal.address, statuses, [...guides, last ? "none" : "through"]),
    ];
  });
}

// A kept sub-agent is listed and keeps its own word, done included. One
// without a pane reports to its parent: its done is the parent's news.
function kidStatus(terminal, statuses) {
  if (statuses.has(terminal.address)) return statuses.get(terminal.address);
  return failedOr(terminal, terminal.status === "done" ? "idle" : (terminal.status ?? "idle"));
}

function byUrgency(a, b) {
  return (
    BUCKETS.indexOf(a.bucket) - BUCKETS.indexOf(b.bucket) ||
    b.since - a.since ||
    b.agent.seq - a.agent.seq
  );
}

export function isMarked(terminal) {
  return Boolean(terminal?.labels?.[MARK_LABEL]);
}

// Onward from the one in view through Needs you, then Done, and round again.
export function nextToAttend(entries) {
  const waiting = ATTEND.flatMap((bucket) => entries.filter((entry) => entry.bucket === bucket));
  const here = waiting.findIndex((entry) => entry.agent.focused);
  const next = waiting[(here + 1) % waiting.length];
  return next && !next.agent.focused ? next : null;
}

// The sub-agents an entry shows. Folded, only the stuck ones, hung straight
// from their parent.
export function shownKids(kids, open) {
  if (open) return kids;
  const stuck = kids.filter((kid) => kid.status === "blocked");
  return stuck.map((kid, i) => ({ ...kid, guides: [i === stuck.length - 1 ? "end" : "branch"] }));
}
