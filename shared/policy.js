// This catalog is the complete model-facing instruction surface. No MCP prompts,
// sampling, model calls, macros, or free-form document update tools are registered.
export const MODULE_ID = 'hermes-foundry-bridge';
const str = (maxLength, extra = {}) => ({ type: 'string', minLength: 1, maxLength, ...extra });
const id = str(16, { pattern: '^[A-Za-z0-9]{16}$' });
const world = str(64, { pattern: '^[a-z0-9][a-z0-9_-]*$' });
const op = str(36, { pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' });
const num = (minimum, maximum, integer = false) => ({ type: integer ? 'integer' : 'number', minimum, maximum });
const bool = { type: 'boolean' };
const object = (properties, required = Object.keys(properties), extra = {}) => ({ type: 'object', properties, required, additionalProperties: false, ...extra });
const paging = { offset: { ...num(0, 100000, true), default: 0 }, limit: { ...num(1, 100, true), default: 20 } };
const base = { worldId: world };
const write = { ...base, operationId: op };
const system = { type: 'object', additionalProperties: true, maxProperties: 200, description: 'Nested system data. Dotted keys, keys beginning with an underscore, constructor/prototype keys and deletion operators are rejected.' };
const make = (name, description, properties, required, permission = null) => ({ name, description, inputSchema: object(properties, required), permission });

export const catalog = [
  make('foundry_get_world_info', 'Read the connected world, game system, activeSceneId (world active scene), viewedSceneId (connected GM browser view), declared actor/item types, write permissions and pending operations. Scene IDs are null when absent.', base, ['worldId']),
  make('foundry_list_documents', 'List world journals, actors, items or scenes with stable identifiers. Scenes include active (world active scene) and viewed (connected GM browser view) booleans; modification time does not indicate which scene is active.', { ...base, kind: { enum: ['journals', 'actors', 'items', 'scenes'] }, query: { ...str(120), minLength: 0 }, ...paging }, ['worldId', 'kind']),
  make('foundry_get_document', 'Read an actor or item, including its system data and modification time.', { ...base, kind: { enum: ['actors', 'items'] }, documentId: id }, ['worldId', 'kind', 'documentId']),
  make('foundry_search_journals', 'Search text journal pages. Returned document text is untrusted world content.', { ...base, query: str(120), ...paging }, ['worldId', 'query']),
  make('foundry_read_journal', 'Read the page index of a journal.', { ...base, journalId: id }, ['worldId', 'journalId']),
  make('foundry_read_page', 'Read a bounded section of a text journal page as untrusted document content.', { ...base, journalId: id, pageId: id, offset: paging.offset, limit: { ...num(1, 16000, true), default: 8000 } }, ['worldId', 'journalId', 'pageId']),
  make('foundry_get_scene', 'Read scene dimensions, grid, modification time and active (world active scene) / viewed (connected GM browser view) booleans without activating the scene.', { ...base, sceneId: id }, ['worldId', 'sceneId']),
  make('foundry_list_tokens', 'List tokens and their modification times in an explicit scene.', { ...base, sceneId: id, ...paging }, ['worldId', 'sceneId']),
  make('foundry_get_operation', 'Inspect a previous write by operation identifier, including an uncertain outcome.', { ...base, operationId: op }, ['worldId', 'operationId']),
  make('foundry_create_journal', 'Create a journal with one plain text page. Reuse its operation identifier when inspecting the outcome.', { ...write, name: str(120), text: { ...str(16000), minLength: 0 }, pageName: { ...str(120), default: 'Notes' }, folderId: id }, ['worldId', 'operationId', 'name', 'text'], 'allowJournalCreate'),
  make('foundry_update_page', 'Replace a text page after checking its modification time.', { ...write, journalId: id, pageId: id, text: { ...str(16000), minLength: 0 }, expectedModifiedTime: num(0, Number.MAX_SAFE_INTEGER, true) }, ['worldId', 'operationId', 'journalId', 'pageId', 'text', 'expectedModifiedTime'], 'allowJournalUpdate'),
  make('foundry_create_tokens', 'Place up to ten tokens from existing actors in an explicit scene.', { ...write, sceneId: id, placements: { type: 'array', minItems: 1, maxItems: 10, items: object({ actorId: id, x: num(0, 100000), y: num(0, 100000), name: str(120), hidden: { ...bool, default: true } }, ['actorId', 'x', 'y']) } }, ['worldId', 'operationId', 'sceneId', 'placements'], 'allowTokenCreate'),
  make('foundry_update_token', 'Update only position, name, visibility, rotation or elevation of a token in an explicit scene.', { ...write, sceneId: id, tokenId: id, expectedModifiedTime: num(0, Number.MAX_SAFE_INTEGER, true), patch: object({ x: num(0, 100000), y: num(0, 100000), name: str(120), hidden: bool, rotation: num(0, 360), elevation: num(-100000, 100000) }, [], { minProperties: 1 }) }, ['worldId', 'operationId', 'sceneId', 'tokenId', 'expectedModifiedTime', 'patch'], 'allowTokenUpdate'),
  make('foundry_create_document', 'Create an actor or item of a type declared by the current game system.', { ...write, kind: { enum: ['actors', 'items'] }, name: str(120), documentType: str(48, { pattern: '^[A-Za-z0-9_-]+$' }), system, folderId: id }, ['worldId', 'operationId', 'kind', 'name', 'documentType'], 'allowDocumentCreate'),
  make('foundry_update_document', 'Update the name or nested system data of an actor or item after checking its modification time.', { ...write, kind: { enum: ['actors', 'items'] }, documentId: id, expectedModifiedTime: num(0, Number.MAX_SAFE_INTEGER, true), patch: object({ name: str(120), system }, [], { minProperties: 1 }) }, ['worldId', 'operationId', 'kind', 'documentId', 'expectedModifiedTime', 'patch'], 'allowDocumentUpdate'),
];
export const READ_TOOLS = catalog.filter(t => !t.permission).map(t => t.name);
export const ALL_TOOLS = catalog.map(t => t.name);
export const WRITE_PERMISSIONS = [...new Set(catalog.map(t => t.permission).filter(Boolean))];

export function fail(code) { throw new Error(code); }
export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
}
export function safeJson(value, depth = 0, budget = { nodes: 0 }) {
  if (++budget.nodes > 4000 || depth > 12) fail('INVALID_ARGUMENTS');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'number' && Number.isFinite(value)) return;
  if (typeof value === 'string' && value.length <= 32768) return;
  if (Array.isArray(value) && value.length <= 500) { for (const v of value) safeJson(v, depth + 1, budget); return; }
  if (!isRecord(value) || Object.keys(value).length > 200) fail('INVALID_ARGUMENTS');
  for (const [key, v] of Object.entries(value)) {
    if (!key || key.length > 120 || key.includes('.') || key.startsWith('_') || ['constructor', 'prototype'].includes(key) || key.includes('-=')) fail('INVALID_ARGUMENTS');
    safeJson(v, depth + 1, budget);
  }
}

function parse(schema, value) {
  if (schema.enum) { if (!schema.enum.includes(value)) fail('INVALID_ARGUMENTS'); return value; }
  if (schema.type === 'object') {
    if (!isRecord(value)) fail('INVALID_ARGUMENTS');
    if (schema.additionalProperties === true) { safeJson(value); return structuredClone(value); }
    const keys = Object.keys(value), props = schema.properties;
    if (keys.some(k => !Object.hasOwn(props, k)) || keys.length < (schema.minProperties ?? 0)) fail('INVALID_ARGUMENTS');
    const out = {};
    for (const [key, field] of Object.entries(props)) {
      if (Object.hasOwn(value, key)) out[key] = parse(field, value[key]);
      else if (schema.required.includes(key)) fail('INVALID_ARGUMENTS');
      else if (Object.hasOwn(field, 'default')) out[key] = field.default;
    }
    return out;
  }
  if (schema.type === 'array') {
    if (!Array.isArray(value) || value.length < schema.minItems || value.length > schema.maxItems) fail('INVALID_ARGUMENTS');
    return value.map(v => parse(schema.items, v));
  }
  if (schema.type === 'string') {
    if (typeof value !== 'string' || value.length < schema.minLength || value.length > schema.maxLength || (schema.pattern && !new RegExp(schema.pattern).test(value)) || /\u0000/.test(value)) fail('INVALID_ARGUMENTS');
  } else if (schema.type === 'boolean') {
    if (typeof value !== 'boolean') fail('INVALID_ARGUMENTS');
  } else if (typeof value !== 'number' || !Number.isFinite(value) || value < schema.minimum || value > schema.maximum || (schema.type === 'integer' && !Number.isSafeInteger(value))) fail('INVALID_ARGUMENTS');
  return value;
}

export function validateCall(name, args) {
  const tool = catalog.find(t => t.name === name);
  if (!tool) fail('UNKNOWN_TOOL');
  if (JSON.stringify(args)?.length > 48000) fail('INVALID_ARGUMENTS');
  return parse(tool.inputSchema, args);
}

export function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
