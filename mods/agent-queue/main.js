// The sidebar's agents by what needs you. Background holds a finished turn
// with work still running behind it. ./queue.js decides where each agent goes;
// this file reads what that takes, remembers what it must, and draws.

import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import {
  agents,
  checking,
  exec,
  focused,
  nextCommand,
  notify,
  panes,
  run,
  setAgentOrder,
  setBadge,
  spaces,
  terminals,
  theme,
} from "herdr";
import { parseFooter } from "./footer.js";
import { hcOk } from "./hc.js";
import { notifyError } from "./notify.js";
import {
  BUCKETS,
  MARK_LABEL,
  MARK_VALUE,
  buildQueue,
  isMarked,
  nextToAttend,
  shownKids,
} from "./queue.js";
import { RAIL_PX, programIcon, sidebarPx } from "./sidebar.js";
import { load, save } from "./storage.js";
import { agentName, agentTitle, duration, kidName, labelsOf, machineOf } from "./text.js";
import { clearsMark, nextHold, nextSince } from "./tracking.js";
import { GIT_DIRS_ARGS, isLinked, uncheckedFolders, worktreeBranches } from "./worktree.js";

const FOOTER_POLL_MS = 5_000;
const READ_TIMEOUT_MS = 3_000;
const GIT_TIMEOUT_MS = 3_000;
const CLOCK_TICK_MS = 30_000;
const FOLDED_KEY = "agent-queue.folded";
const SINCE_KEY = "agent-queue.since";
const CHROME_ICONS = "mods/workspace-chrome";
// Wide enough for "59m", so the rows' texts end in one column.
const DURATION_PX = 24;
const TITLES = {
  pinned: "Pinned",
  blocked: "Needs you",
  done: "Done",
  working: "Working",
  background: "Background",
  idle: "Idle",
};
const MAX_STEP_CELLS = 10;
// Sub-agent rows step in a level at a time, each level's guide hanging below
// the icon above it.
const KID_ROW_PX = 26;
const KID_ICON_PX = 14;
const TREE_STEP_PX = 20;
const TREE_ORIGIN_PX = 16.25;
// A guide's turn stops short of the sub-agent's icon.
const TREE_TURN_PX = 9.75;

export default class AgentQueue extends View {
  init(_props, cx) {
    this.folded = new Set(load(FOLDED_KEY, ["idle"]));
    this.foldedTrees = new Set();
    this.hiddenBuckets = new Set();
    this.since = load(SINCE_KEY, {});
    this.footers = {};
    // Addresses whose screen is still being read.
    this.reading = new Set();
    // Whether each agent folder is a linked worktree, by worktree.js's
    // folderKey, and the folders still being asked.
    this.linked = new Map();
    this.asking = new Set();
    this.held = null;
    // The agent in view at the last render; undefined until the first.
    this.inView = undefined;
    this.hovered = null;
    // The badge last set; undefined until the first, so that one goes out.
    this.badge = undefined;
    this.marking = new Set();
    // The last render's queue, for commands and the hold.
    this.queue = null;
    this.act = this.actions();
    if (checking()) return;
    this.poll(cx);
    cx.timer.every(FOOTER_POLL_MS, (cx) => this.poll(cx));
    cx.timer.every(CLOCK_TICK_MS, (cx) => cx.notify());
    cx.spawn(async (cx) => {
      for (;;) this.command(await nextCommand(), cx);
    });
  }

  actions() {
    const toggle = (set, key, cx) => {
      if (set.has(key)) set.delete(key);
      else set.add(key);
      cx.notify();
    };
    // A row that moves away from under the pointer gets no hover-out.
    const moved = (cx) => {
      this.hovered = null;
      cx.notify();
    };
    return {
      hover: (address, on, cx) => {
        const hovered = on ? address : this.hovered === address ? null : this.hovered;
        if (hovered === this.hovered) return;
        this.hovered = hovered;
        cx.notify();
      },
      toggleSection: (id, cx) => {
        toggle(this.folded, id, cx);
        save(FOLDED_KEY, [...this.folded]);
      },
      toggleTree: (address, cx) => toggle(this.foldedTrees, address, cx),
      toggleBucket: (bucket, cx) => toggle(this.hiddenBuckets, bucket, cx),
      mark: (address, on, cx) => {
        this.setMark(address, on, cx);
        moved(cx);
      },
      pin: (address, pinned, cx) => {
        run("terminal.pin", { terminal: address, pinned });
        moved(cx);
      },
    };
  }

  poll(cx) {
    this.readFooters(cx);
    this.checkFolders(cx);
  }

  // A screen not read in time drops its last reading, so nothing stale keeps
  // an agent in Background.
  readFooters(cx) {
    const claude = agents().filter((a) => a.app === "claude-code");
    cx.spawn(async (cx) => {
      const screens = await Promise.all(claude.map((agent) => this.readScreen(agent.address, cx)));
      const next = {};
      claude.forEach((agent, i) => {
        if (screens[i] != null) next[agent.address] = parseFooter(screens[i]);
      });
      if (JSON.stringify(next) === JSON.stringify(this.footers)) return;
      this.footers = next;
      cx.notify();
    });
  }

  // hc can't be told to give up, so a read still running when the time is up
  // isn't started again until it ends.
  readScreen(address, cx) {
    if (this.reading.has(address)) return null;
    this.reading.add(address);
    const read = hcOk(["read", address])
      .catch(() => null)
      .finally(() => this.reading.delete(address));
    return Promise.race([read, cx.sleep(READ_TIMEOUT_MS).then(() => null)]);
  }

  // Asks git once per folder; whether a folder is a linked worktree doesn't
  // change while it exists. A folder outside git counts as no, and a git that
  // couldn't run is asked again at the next poll.
  checkFolders(cx) {
    const folders = uncheckedFolders(agents(), panes(), this.linked).filter(
      (folder) => !this.asking.has(folder.key),
    );
    for (const { key, cwd, machine } of folders) {
      this.asking.add(key);
      cx.spawn(async (cx) => {
        const linked = await exec("git", GIT_DIRS_ARGS, {
          cwd,
          on: machine,
          timeout: GIT_TIMEOUT_MS,
        }).then(
          (result) => result.code === 0 && isLinked(result.stdout),
          () => null,
        );
        this.asking.delete(key);
        if (linked === null) return;
        this.linked.set(key, linked);
        if (linked) cx.notify();
      });
    }
  }

  command(name, cx) {
    if (name === "attend") this.attend();
    else if (name === "mark") this.toggleMarkInView(cx);
  }

  attend() {
    const next = nextToAttend(this.queue?.entries ?? []);
    if (next) run("agent.focus", { terminal: next.address });
    else notify({ title: "Nothing else needs you", level: "info", timeout: 2000 });
  }

  toggleMarkInView(cx) {
    const agent = agents().find((a) => a.focused);
    if (!agent) {
      notify({
        title: "No agent to mark",
        body: "Focus an agent first.",
        level: "warning",
        timeout: 3000,
      });
      return;
    }
    const terminal = terminals().find((t) => t.address === agent.address);
    this.setMark(agent.address, !isMarked(terminal), cx);
  }

  // The mark is a terminal label; the list follows the core's echo of it.
  setMark(address, on, cx) {
    if (this.marking.has(address)) return;
    this.marking.add(address);
    cx.spawn(async () => {
      try {
        await hcOk(["label", address, `${MARK_LABEL}=${on ? MARK_VALUE : ""}`]);
      } catch (err) {
        notifyError("Couldn't change the mark", err);
      } finally {
        this.marking.delete(address);
      }
    });
  }

  render(cx) {
    const agentList = agents();
    const terminalList = terminals();
    const inView = agentList.find((a) => a.focused);
    const now = Date.now();
    if (!checking()) this.remember(agentList, terminalList, inView, now, cx);
    const queue = buildQueue({
      agents: agentList,
      terminals: terminalList,
      footers: this.footers,
      held: this.held,
      since: this.since,
    });
    this.queue = queue;
    setAgentOrder(queue.order);
    if (!checking()) this.showBadge(queue.counts.blocked);

    const t = theme();
    const tabs = new Map(
      spaces()
        .flatMap((space) => space.tabs)
        .map((tab) => [tab.id, tab]),
    );
    const look = {
      t,
      now,
      hovered: this.hovered,
      foldedTrees: this.foldedTrees,
      labels: labelsOf(agentList, tabs),
      branches: worktreeBranches(agentList, panes(), this.linked),
      // The agent in view, and the one an agent view shows, sub-agents included.
      inView: new Set([inView?.address, focused()?.agent].filter(Boolean)),
    };
    const rail = sidebarPx() < RAIL_PX;
    // The rail has no chips to show a hidden bucket again, so it hides none.
    const rows = rail
      ? railRows(queue.entries, look)
      : queue.sections.flatMap((section) => {
          const entries = section.entries.filter((entry) => !this.hiddenBuckets.has(entry.bucket));
          if (entries.length === 0) return [];
          const folded = this.folded.has(section.id);
          return [
            sectionHeader(section.id, entries.length, folded, t, this.act),
            ...(folded ? [] : entries.flatMap((entry) => agentRows(entry, look, this.act))),
          ];
        });

    return v_flex()
      .id("agent-queue")
      .size_full()
      .min_h(0)
      .bg(t.chrome)
      .border_t(1)
      .border_color(t.border)
      .text_size(13)
      .text_color(t.foreground)
      .when(!rail, (el) =>
        el
          .child(heading(t))
          .child(
            agentList.length === 0
              ? emptyNote(t)
              : summary(queue.counts, this.hiddenBuckets, t, this.act),
          ),
      )
      .child(
        v_flex()
          .id("agent-queue-list")
          .flex_1()
          .min_h(0)
          .px(rail ? 0 : 8)
          .pb(8)
          .overflow_y_scrollbar()
          .children(rows),
      );
  }

  // Right after the app starts agents() is empty for a moment, which mustn't
  // count as looking away.
  remember(agentList, terminalList, inView, now, cx) {
    if (agentList.length === 0) return;
    const since = nextSince(this.since, agentList, now);
    if (since !== this.since) {
      this.since = since;
      save(SINCE_KEY, since);
    }
    const address = inView?.address ?? null;
    const terminal = terminalList.find((t) => t.address === address && t.state === "live");
    const wasDone = this.queue?.buckets.get(address) === "done" || inView?.status === "done";
    this.held = nextHold(this.held, this.inView, inView, wasDone);
    if (clearsMark(this.inView, address, isMarked(terminal))) this.setMark(address, false, cx);
    this.inView = address;
  }

  showBadge(count) {
    const text = count > 0 ? String(count) : null;
    if (text === this.badge) return;
    this.badge = text;
    setBadge(text);
  }

  async close() {
    setBadge(null);
  }
}

function heading(t) {
  return h_flex()
    .flex_none()
    .h(41)
    .px(16)
    .pt(14)
    .pb(5)
    .items_center()
    .child(div().text_size(11.5).font_medium().text_color(t.dim).child("Agents"));
}

function emptyNote(t) {
  return div()
    .px(12)
    .text_size(12)
    .text_color(t.dim)
    .child("No agents yet. An agent shows up here once it reports its status.");
}

// A hidden bucket keeps its chip when it empties, so it can be shown again.
function summary(counts, hiddenBuckets, t, act) {
  const present = BUCKETS.filter((bucket) => counts[bucket] > 0);
  const chips = BUCKETS.filter((bucket) => counts[bucket] > 0 || hiddenBuckets.has(bucket));
  return v_flex()
    .flex_none()
    .px(16)
    .pb(6)
    .gap(7)
    .child(
      h_flex()
        .h(4)
        .gap(2)
        .rounded(2)
        .overflow_hidden()
        .children(
          present.map((bucket) =>
            div()
              .h_full()
              .flex_basis(0)
              .flex_grow(counts[bucket])
              .bg(bucketColor(bucket, t))
              .when(bucket === "idle", (el) => el.opacity(0.45)),
          ),
        ),
    )
    .child(
      h_flex()
        .flex_wrap()
        .gap(4)
        .children(
          chips.map((bucket) =>
            bucketChip(bucket, counts[bucket], hiddenBuckets.has(bucket), t, act),
          ),
        ),
    );
}

function bucketChip(bucket, count, hidden, t, act) {
  const tip = `${hidden ? "Show" : "Hide"} ${TITLES[bucket]}`;
  return h_flex()
    .id(`chip-${bucket}`)
    .h(20)
    .px(6)
    .gap(4)
    .items_center()
    .rounded(5)
    .bg(t.hover)
    .text_size(11)
    .text_color(t.muted)
    .cursor_pointer()
    .hover((s) => s.bg(t.selected))
    .when(hidden, (el) => el.opacity(0.4))
    .tooltip(tip)
    .accessibility_label(tip)
    .on_click((_e, cx) => act.toggleBucket(bucket, cx))
    .child(statusMark(bucket, t))
    .child(div().child(String(count)));
}

// No tree in the rail, so kept sub-agents follow their parent.
function railRows(entries, look) {
  return entries.flatMap((entry) => [
    railRow(
      entry.address,
      entry.bucket,
      agentTitle(entry.agent, look.labels.get(entry.address)),
      look,
    ),
    ...entry.kids
      .filter((kid) => kid.kept)
      .map((kid) => railRow(kid.terminal.address, kid.status, kidName(kid.terminal), look)),
  ]);
}

function railRow(address, bucket, title, look) {
  const { t } = look;
  return h_flex()
    .id(`agent-${address}`)
    .flex_none()
    .h(26)
    .mx(6)
    .rounded(6)
    .items_center()
    .justify_center()
    .cursor_pointer()
    .when(look.inView.has(address), (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .tooltip(title)
    .accessibility_label(`${title}, ${TITLES[bucket]}`)
    .on_click(() => run("agent.focus", { terminal: address }))
    .child(statusMark(bucket, t));
}

function sectionHeader(id, count, folded, t, act) {
  return h_flex()
    .id(`section-${id}`)
    .flex_none()
    .h(30)
    .px(8)
    .pt(8)
    .gap(6)
    .items_center()
    .text_size(11)
    .font_medium()
    .cursor_pointer()
    .on_click((_e, cx) => act.toggleSection(id, cx))
    .child(div().text_color(bucketColor(id, t)).child(TITLES[id]))
    .child(div().text_color(t.dim).child(String(count)))
    .child(div().flex_1())
    .when(folded, (el) =>
      el.child(svg(`${CHROME_ICONS}/chevron-right.svg`).size(11).flex_none().text_color(t.dim)),
    );
}

function agentRows(entry, look, act) {
  const kids = shownKids(entry.kids, !look.foldedTrees.has(entry.address));
  return [agentRow(entry, look, act), ...kids.map((kid) => kidRow(kid, look))];
}

function agentRow(entry, look, act) {
  const { t, now } = look;
  const { agent, address } = entry;
  const label = look.labels.get(address);
  const branch = look.branches.get(address);
  const machine = machineOf(address);
  const inView = look.inView.has(address);
  const quiet = entry.bucket === "idle" && !inView;
  const meta = metaLine(entry, t);
  return v_flex()
    .id(`agent-${address}`)
    .flex_none()
    .rounded(8)
    .cursor_pointer()
    .when(inView, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .accessibility_label(`${agentTitle(agent, label)}, ${TITLES[entry.bucket]}`)
    .on_hover((on, cx) => act.hover(address, on, cx))
    .on_click(() => run("agent.focus", { terminal: address }))
    .child(
      h_flex()
        .h(30)
        .px(8)
        .gap(9)
        .items_center()
        .child(programIcon(agent.program, 16, t))
        .child(
          h_flex()
            .flex_1()
            .min_w(0)
            .overflow_hidden()
            .items_center()
            .child(
              div()
                .flex_none()
                .max_w(label ? 120 : 200)
                .truncate()
                .text_color(quiet ? t.muted : t.foreground)
                .child(agentName(agent)),
            )
            .when(branch, (el) => el.child(branchTag(address, branch, t).ml(5)))
            .when(label, (el) => el.child(rowLabel(label, t)))
            .when(entry.marked, (el) => el.child(unreadPill(address, t, act).ml(5))),
        )
        .when(machine, (el) =>
          el.child(div().flex_none().text_size(10).text_color(t.dim).child(machine)),
        )
        .when(entry.kids.length > 0, (el) => el.child(treeToggle(entry, look, act)))
        .when(look.hovered === address, (el) => el.child(rowButtons(entry, t, act)))
        .when(look.hovered !== address && entry.since > 0, (el) =>
          el.child(
            div()
              .flex_none()
              .min_w(DURATION_PX)
              .text_right()
              .text_size(11)
              .text_color(t.dim)
              .child(duration(now - entry.since)),
          ),
        )
        .child(statusMark(entry.bucket, t)),
    )
    .when(meta, (el) => el.child(meta));
}

// Unlike the agent's name beside it, the tag shrinks, down to its icon. Its
// text grows into the tag rather than shrinking with it: a shrunk text cut
// itself short, well before the tag's end.
function branchTag(address, branch, t) {
  return h_flex()
    .id(`branch-${address}`)
    .min_w(11)
    .max_w(110)
    .gap(3)
    .items_center()
    .text_size(11)
    .text_color(t.accent)
    .tooltip(`In the worktree of ${branch}`)
    .child(svg(`${CHROME_ICONS}/git-branch.svg`).size(11).flex_none())
    .child(div().flex_1().min_w(0).truncate().child(branch));
}

// The space before the label is inside it, so a label squeezed out by a branch
// leaves none behind.
function rowLabel(label, t) {
  return div()
    .flex_1()
    .min_w(0)
    .overflow_hidden()
    .child(div().ml(5).truncate().text_color(t.dim).child(label));
}

function unreadPill(address, t, act) {
  return rowControl(`unread-${address}`, "Clear the unread mark", (cx) =>
    act.mark(address, false, cx),
  )
    .h(16)
    .px(5)
    .bg(`${t.accent}26`)
    .text_size(10)
    .font_semibold()
    .text_color(t.accent)
    .child(MARK_VALUE);
}

function rowButtons(entry, t, act) {
  const { address, agent } = entry;
  return h_flex()
    .flex_none()
    .gap(2)
    .when(!entry.marked, (el) =>
      el.child(
        iconButton(`mark-${address}`, "square", "Mark as unread", t, (cx) =>
          act.mark(address, true, cx),
        ),
      ),
    )
    .child(
      iconButton(
        `pin-${address}`,
        agent.pinned ? "pin-off" : "pin",
        agent.pinned ? "Unpin" : "Pin to the top",
        t,
        (cx) => act.pin(address, !agent.pinned, cx),
      ),
    );
}

function iconButton(id, icon, tip, t, onClick) {
  return rowControl(id, tip, onClick)
    .p(2)
    .text_color(t.dim)
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .child(svg(`${CHROME_ICONS}/${icon}.svg`).size(13));
}

function treeToggle(entry, look, act) {
  const { t } = look;
  const open = !look.foldedTrees.has(entry.address);
  return rowControl(`tree-${entry.address}`, open ? "Fold sub-agents" : "Show sub-agents", (cx) =>
    act.toggleTree(entry.address, cx),
  )
    .h(18)
    .px(3)
    .gap(3)
    .text_size(11)
    .text_color(t.dim)
    .hover((s) => s.bg(t.hover).text_color(t.foreground))
    .child(
      svg(`${CHROME_ICONS}/chevron-${open ? "down" : "right"}.svg`)
        .size(11)
        .flex_none(),
    )
    .when(!open, (el) => el.child(String(entry.kids.length)));
}

// A control on a row, whose click stays off the row.
function rowControl(id, tip, onClick) {
  return h_flex()
    .id(id)
    .flex_none()
    .items_center()
    .rounded(4)
    .cursor_pointer()
    .tooltip(tip)
    .accessibility_label(tip)
    .on_click((_e, cx) => {
      cx.stop_propagation();
      onClick(cx);
    });
}

function metaLine(entry, t) {
  const running = entry.bucket === "background" ? (entry.footer?.running ?? []) : [];
  const workflows = entry.footer?.workflows ?? [];
  if (running.length === 0 && workflows.length === 0) return null;
  return h_flex()
    .pl(32)
    .pr(8)
    .pb(6)
    .mt(-4)
    .gap(10)
    .min_w(0)
    .overflow_hidden()
    .items_center()
    .text_size(11)
    .text_color(t.working)
    .when(running.length > 0, (el) => el.child(div().flex_none().child(running.join(" · "))))
    .children(workflows.map((workflow) => workflowView(workflow, t)));
}

function workflowView(workflow, t) {
  return h_flex()
    .min_w(0)
    .gap(5)
    .items_center()
    .child(div().min_w(0).max_w(110).truncate().child(workflow.name))
    .when(workflow.total <= MAX_STEP_CELLS, (el) => el.child(stepBar(workflow, t)))
    .child(div().flex_none().child(`${workflow.done}/${workflow.total}`));
}

function stepBar(workflow, t) {
  return h_flex()
    .flex_none()
    .gap(2)
    .children(
      Array.from({ length: workflow.total }, (_, step) =>
        div()
          .w(6)
          .h(4)
          .rounded(1)
          .bg(step < workflow.done ? t.working : `${t.working}40`),
      ),
    );
}

function kidRow(kid, look) {
  const { t } = look;
  const { terminal } = kid;
  const depth = kid.guides.length;
  const on = look.inView.has(terminal.address);
  const name = kidName(terminal);
  return h_flex()
    .id(`kid-${terminal.address}`)
    .relative()
    .flex_none()
    .h(KID_ROW_PX)
    .pl(TREE_ORIGIN_PX - KID_ICON_PX / 2 + TREE_STEP_PX * depth)
    .pr(8)
    .gap(8)
    .items_center()
    .rounded(8)
    .text_size(12.5)
    .cursor_pointer()
    .when(on, (el) => el.bg(t.selected))
    .hover((s) => s.bg(t.hover))
    .accessibility_label(`${name}, ${TITLES[kid.status]}`)
    .on_click(() => run(kid.kept ? "agent.focus" : "terminal.peek", { terminal: terminal.address }))
    .children(kid.guides.flatMap((guide, level) => treeGuides(guide, level, t)))
    .child(programIcon(terminal.program, KID_ICON_PX, t))
    .child(
      div()
        .flex_1()
        .min_w(0)
        .truncate()
        .text_color(on ? t.foreground : t.muted)
        .child(name),
    )
    .child(statusMark(kid.status, t));
}

function treeGuides(guide, level, t) {
  const x = TREE_ORIGIN_PX + TREE_STEP_PX * level;
  return [
    guide === "through" || guide === "branch"
      ? div().absolute().left(x).top(0).bottom(0).w(1.5).bg(t.input)
      : null,
    guide === "branch" || guide === "end"
      ? div()
          .absolute()
          .left(x)
          .top(-4)
          .h(KID_ROW_PX / 2 + 4)
          .w(TREE_TURN_PX)
          .border_l(1.5)
          .border_b(1.5)
          .rounded_bl(6)
          .border_color(t.input)
      : null,
  ].filter(Boolean);
}

// 14 wide whatever the mark, so the column lines up.
function statusMark(bucket, t) {
  const slot = h_flex().w(14).h(14).flex_none().items_center().justify_center();
  if (bucket === "working") {
    return slot.child(svg(`${CHROME_ICONS}/spinner.svg`).size(12).text_color(t.working).spin(900));
  }
  if (bucket === "blocked") {
    return slot
      .rounded(4)
      .bg(`${t.blocked}26`)
      .text_size(10.5)
      .font_bold()
      .text_color(t.blocked)
      .child("!");
  }
  if (bucket === "done") return slot.child(div().size(7).rounded_full().bg(t.done));
  if (bucket === "background") return slot.child(ring(8, t.working));
  return slot.child(ring(7, t.idle));
}

function ring(size, color) {
  return div().size(size).rounded_full().border(1.5).border_color(color);
}

function bucketColor(id, t) {
  if (id === "background") return `${t.working}b3`;
  return t[id] ?? t.dim;
}
