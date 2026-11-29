const FORGET_MS = 30 * 24 * 60 * 60_000;

// When each agent's status last changed: `{ [address]: { status, at } }`.
// Done and idle count as one, since looking at a finished agent turns it idle
// and that isn't the agent doing anything. An entry outlives its agent for a
// while, as a remote machine's agents drop out while it reconnects. Returns
// `since` itself when nothing changed, so the caller saves only real changes.
export function nextSince(since, agents, now) {
  const changed = agents.filter((agent) => since[agent.address]?.status !== settled(agent.status));
  if (changed.length === 0) return since;

  const next = { ...since };
  for (const agent of changed) next[agent.address] = { status: settled(agent.status), at: now };
  const listed = new Set(agents.map((agent) => agent.address));
  for (const [address, entry] of Object.entries(next)) {
    if (!listed.has(address) && now - entry.at > FORGET_MS) delete next[address];
  }
  return next;
}

function settled(status) {
  return status === "done" ? "idle" : status;
}

// The address of the agent kept with Done, or null. Looking turns a done
// agent idle and clears a mark, so the agent you come to from Done stays there
// until you look elsewhere, rather than moving away under you. It lets go once
// the agent works again or asks something. `previous` is the address in view
// at the last render; `wasDone`, whether `current` sat in Done in it.
export function nextHold(held, previous, current, wasDone) {
  if (!current) return null;
  if (current.address !== previous) return wasDone ? current.address : null;
  const active = current.status === "working" || current.status === "blocked";
  return active ? null : held;
}

// Whether arriving at `current` clears its mark. `previous` is undefined
// before the first render, so the agent in view when the list starts counts as
// seen, and a mark made on the agent in view stays until you leave it and come
// back.
export function clearsMark(previous, current, marked) {
  return previous !== undefined && current !== null && current !== previous && marked;
}
