// What the TV shows, worked out from the game (pure, no DOM). Nobody has to pick it: after the
// lobby the TV follows the game.
//
//   lobby  the join code (until the GM or autopilot moves on from the lobby)
//   session a campaign's start (sessiontv.js): making crawlers, the reveal, the opening
//   fight  a fight is on: the battle map, big, with the round and the attacks beside it
//   story  a story card, the narrator or someone talking: the scene's art, the party standing in
//          front of it, the words over it; the battle map shrinks to a minimap at the side
//   map    nothing to read right now and the party is on the battle map: the map, big (where
//          everyone is, who can move). A map nobody stands on yet stays a minimap. A chase stays
//          on the map through its cards, so everyone sees the race, and so does a story step whose
//          stage directions just moved people (the riggers cross the bridge, a blast at the doors).
//
// A scene with no battle map stays on its art (with a fight, the art and the enemy list).

/**
 * @param {object} view publicView()
 * @param {{ narrating?: boolean }} [opts] narrating: the narrator's words are on the TV now
 * @returns {{ mode: 'lobby'|'session'|'fight'|'story'|'map', art: string, minimap: boolean, cast: string[], focus: string[] }}
 *   art: the picture behind the story (scene art, else the adventure's cover); minimap: show the
 *   battle map small beside it; cast: crawler ids standing on the story stage; focus: the ones
 *   the moment is about (rolling, answering), who step forward.
 */
export function tvStage(view, { narrating = false } = {}) {
  const art = view?.scene?.image || view?.cover || '';
  const board = !!view?.board;
  const onMap = board && view.board.tokens.length > 0;
  const present = (view?.crawlers || []).filter((c) => !c.absent);
  const cast = present.filter((c) => c.art).map((c) => c.id);
  const rolling = new Set((view?.rolls || []).map((r) => r.crawlerId));
  const named = new Set(view?.prompt?.rolling || []);
  const focus = present.filter((c) => rolling.has(c.id) || named.has(c.name)).map((c) => c.id);
  const talking = view.table?.mode === 'npc' && !!view.table?.npc;
  const out = (mode) => ({
    mode,
    art,
    minimap: board && mode === 'story',
    cast: mode === 'story' ? cast : [],
    focus: mode === 'story' ? focus : [],
    npc: mode === 'story' && talking && !view.encounter && !view.campaign?.crossroads ? view.table.npc : null,
  });

  // a campaign's Session Zero (campaign/session.js) has a stage of its own, over the cover, then the stairs
  const cp = view?.campaign;
  if (cp && cp.phase !== 'play') return { mode: 'session', art: (['stairs', 'door'].includes(cp.phase) && cp.stairs?.image) || view.cover || art, minimap: false, cast: [], focus: [], npc: null };
  if (!view || view.tv?.mode === 'lobby') return out('lobby');
  if (view.encounter) return out(board ? 'fight' : 'story');
  // a chase is the board: everyone running the route, with its cards on top
  if ((view.chase || view.staging) && onMap) return out('map');
  if (view.prompt || narrating || talking || view.rest?.vote || view.rest?.resting || view.campaign?.crossroads) return out('story');
  return out(onMap ? 'map' : 'story');
}

/**
 * Where a card goes on the big map: 'top' (the default) or 'low' (docked at the bottom), whichever
 * covers fewer of the party's tokens. The card spans the middle ~70% of the map's width and up to
 * ~40% of its height, so a token near either side edge is clear either way. A tie keeps it at the
 * top unless most of the party stands in the top half (a chase's last leg up there).
 * @param {object|null} board publicView().board
 * @returns {'top'|'low'}
 */
export function cardDock(board) {
  const party = (board?.tokens || []).filter((t) => t.kind === 'crawler');
  if (!party.length) return 'top';
  const { cols, rows } = board.grid;
  const under = (t) => { const x = (t.col + 0.5) / cols; return x > 0.15 && x < 0.85; };
  const top = party.filter((t) => under(t) && t.row < rows * 0.42).length;
  const low = party.filter((t) => under(t) && t.row > rows * 0.58).length;
  if (top !== low) return top > low ? 'low' : 'top';
  return party.reduce((n, t) => n + t.row, 0) / party.length < rows / 2 ? 'low' : 'top';
}
