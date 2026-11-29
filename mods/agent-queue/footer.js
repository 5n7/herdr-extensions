// What Claude Code keeps running behind a finished turn, read off its screen.
// Below its last rule it shows that work in two ways. The mode line counts
// shells and monitors,
//
//   ⏵⏵ bypass permissions on · 2 shells · ↓ to manage
//
// and a task list gives a ◯ row to each background agent and workflow, a
// workflow with a bar of its steps:
//
//   ⏺ main
//   ◯ general-purpose  Fetching the file list
//   ◯ review-round  ░░░░  2/5 · 8m29s · ↓ 1.4m tokens
//
// While someone picks from that list, `↑/↓ to select` takes the mode line's
// place and ❯ points at a row. A statusline of the user's own shares these
// lines, so only these shapes count.

const RULE = /^─{8,}$/;
const MANAGE_HINT = "↓ to manage";
const COUNT = /^\d+ \p{L}[\p{L} ]*$/u;
const PICKED = /^❯\s+/;
const TASK = /^◯\s+(\S+)\s+(.*)$/;
const STEPS = /^[░▒▓█]+\s+(\d+)\/(\d+)(?:\s|$)/;

// `running`: the work left running as the row says it ("2 shells", "1 task").
// `workflows`: `{ name, done, total }` for each running workflow.
export function parseFooter(screen) {
  const lines = belowLastRule(screen).map((line) => line.replace(PICKED, ""));
  const counts = lines
    .filter((line) => line.includes(MANAGE_HINT))
    .flatMap((line) => line.split(/ · |, /).map((part) => part.trim()))
    .filter((part) => COUNT.test(part));
  const workflows = [];
  let tasks = 0;
  for (const line of lines) {
    const task = TASK.exec(line);
    if (!task) continue;
    const steps = STEPS.exec(task[2]);
    if (steps) workflows.push({ name: task[1], done: Number(steps[1]), total: Number(steps[2]) });
    else tasks += 1;
  }
  return {
    running: tasks > 0 ? [...counts, `${tasks} ${tasks === 1 ? "task" : "tasks"}`] : counts,
    workflows,
  };
}

function belowLastRule(screen) {
  const lines = screen.split("\n").map((line) => line.trim());
  const rule = lines.findLastIndex((line) => RULE.test(line));
  return rule < 0 ? [] : lines.slice(rule + 1).filter(Boolean);
}

export function isBusy(footer) {
  return Boolean(footer && (footer.running.length > 0 || footer.workflows.length > 0));
}
