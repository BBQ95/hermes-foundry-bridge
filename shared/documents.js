// A closed registry of Foundry documents, not a set of user permissions.
// Permissions always belong to the world root (Scene, Actor, Item, JournalEntry).
const spec = (parents, fields, required = []) => ({ parents, fields: fields.split(' '), required });
export const DOCUMENTS = {
  Scene: spec([], 'name width height padding grid environment backgroundColor tokenVision fog weather navigation navName navOrder initial initialLevel playlist playlistSound journal journalEntryPage sort', ['name']),
  Actor: spec([], 'name type img system prototypeToken folder sort', ['name', 'type']),
  Item: spec(['Actor'], 'name type img system folder sort', ['name', 'type']),
  JournalEntry: spec([], 'name folder sort', ['name']),
  Wall: spec(['Scene'], 'c dir door doorSound ds light move sight sound threshold', ['c']),
  Token: spec(['Scene'], 'name actorId actorLink x y width height rotation elevation hidden texture alpha disposition displayName displayBars bar1 bar2 sight detectionModes light lockRotation appendNumber prependAdjective ring occludable level', ['actorId', 'x', 'y']),
  AmbientLight: spec(['Scene'], 'x y rotation walls vision config hidden elevation level', ['x', 'y']),
  AmbientSound: spec(['Scene'], 'x y radius path volume easing walls repeat hidden darkness effects elevation level', ['x', 'y', 'path']),
  Tile: spec(['Scene'], 'x y width height rotation elevation sort hidden locked texture alpha overhead occlusion restrictions video roof level', ['x', 'y', 'width', 'height', 'texture']),
  Drawing: spec(['Scene'], 'x y shape rotation elevation sort hidden locked fillType fillColor fillAlpha strokeWidth strokeColor strokeAlpha text fontFamily fontSize textColor textAlpha bezierFactor texture level', ['x', 'y', 'shape']),
  Note: spec(['Scene'], 'x y entryId pageId global iconSize iconTint text fontFamily fontSize textAnchor textColor texture elevation level', ['x', 'y']),
  Region: spec(['Scene'], 'name color shapes elevation visibility locked', ['shapes']),
  MeasuredTemplate: spec(['Scene'], 't x y direction distance angle width borderColor fillColor texture hidden elevation level', ['t', 'x', 'y', 'distance']),
  Level: spec(['Scene'], 'name elevation background foreground fog textures visibility sort', ['name']),
  JournalEntryPage: spec(['JournalEntry'], 'name type sort title text image video src caption', ['name', 'type']),
  ActiveEffect: spec(['Actor', 'Item'], 'name img type description origin disabled duration changes statuses tint transfer system sort', ['name']),
};
export const DOCUMENT_TYPES = Object.keys(DOCUMENTS);
export const ROOT_FAMILIES = { Scene: 'scenes', Actor: 'actors', Item: 'items', JournalEntry: 'journals' };
export const documentPath = args => args.parents ?? (args.parent ? [args.parent] : []);
export function validDocumentTarget(type, path) {
  if (!Object.hasOwn(DOCUMENTS, type) || !Array.isArray(path) || path.length > 3) return false;
  if (!path.length) return Object.hasOwn(ROOT_FAMILIES, type);
  if (!Object.hasOwn(ROOT_FAMILIES, path[0].type)) return false;
  const chain = [...path.map(p => p.type), type];
  return chain.slice(1).every((child, i) => DOCUMENTS[child]?.parents.includes(chain[i]));
}
