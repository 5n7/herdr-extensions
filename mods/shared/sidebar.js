import { div, image, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { layout } from "herdr";

// The app's sidebar mods draw a rail below this width.
export const RAIL_PX = 160;

export function sidebarPx() {
  return findNode(layout(), "sidebar")?.size?.px ?? Infinity;
}

export function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

export function alertDot(color, t) {
  return div()
    .absolute()
    .top(-2)
    .right(-2)
    .size(6)
    .rounded(3)
    .bg(color)
    .border(1)
    .border_color(t.chrome);
}

// A program's icon from the app's program table, as the agents list draws it:
// a picture as is, a one-color glyph in the text color. Always `size` wide,
// so names beside it line up.
export function programIcon(program, size, t) {
  return h_flex()
    .size(size)
    .flex_none()
    .when(program?.icon, (el) =>
      el.child(
        program.tint
          ? svg(program.icon).size(size).text_color(t.foreground)
          : image(program.icon).w(size).h(size),
      ),
    );
}
