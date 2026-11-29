// A status glyph or spinner agents put before their title ("✳ Fix login"),
// emoji included. Opening brackets and curly quotes stay, as do a path's
// leading ~ and /.
const LEADING_GLYPHS = /^[^\p{L}\p{N}\p{Ps}\p{Pi}~/]+/u;

// What each agent is on, by address. `tabs` maps a tab id to the tab.
export function labelsOf(agents, tabs) {
  const perTab = new Map();
  for (const agent of agents) perTab.set(agent.tab, (perTab.get(agent.tab) ?? 0) + 1);
  return new Map(
    agents.map((agent) => [
      agent.address,
      agentLabel(agent, tabs.get(agent.tab), perTab.get(agent.tab) > 1),
    ]),
  );
}

export function agentLabel(agent, tab, sharesTab) {
  if (tab?.named && !sharesTab) return tab.name;
  return tellingTitle(agent) ?? (tab?.named ? tab.name : null);
}

// A shell's own title is a path or user@host, and some programs title their
// terminal with their own name: none of those tells what the agent is on.
function tellingTitle(agent) {
  const title = (agent.title ?? "").replace(LEADING_GLYPHS, "").trim();
  const program = agent.program;
  const tells =
    title &&
    title !== agent.address &&
    title !== program?.name &&
    title.toLowerCase() !== program?.key &&
    !/^[~/]/.test(title) &&
    !title.includes("@");
  return tells ? title : null;
}

export function agentName(agent) {
  return agent.space_name || agent.program?.name || agent.address;
}

// For tooltips and screen readers.
export function agentTitle(agent, label) {
  return label ? `${agentName(agent)} · ${label}` : agentName(agent);
}

export function kidName(terminal) {
  return terminal.name || terminal.template || terminal.program?.name || terminal.address;
}

// How long it has been, as the shipped agents list says it.
export function duration(ms) {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return "<1m";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

// The machine of a remote agent (`vps/t7`), or null for this computer.
export function machineOf(address) {
  const slash = address.indexOf("/");
  return slash < 0 ? null : address.slice(0, slash);
}
