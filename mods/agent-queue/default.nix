# Takes the place of the app's agents list in a sidebar block:
#
#   { "id": "agents", "type": "block", "size": { "weight": 1 }, "content": { "mod": "agent-queue" } }
#
# Its commands, `agent-queue.attend` and `agent-queue.mark`, go in keys.json.
# The app hands a mod's commands only to a copy on screen, so with its block
# hidden they do nothing.
{ buildMod }:
buildMod {
  dir = ./.;
  files = {
    "footer.js" = ./footer.js;
    "queue.js" = ./queue.js;
    "text.js" = ./text.js;
    "tracking.js" = ./tracking.js;
    "worktree.js" = ./worktree.js;
  };
}
