import { ROOT_FAMILIES, documentPath } from './documents.js';
export const FAMILIES = ['scenes', 'actors', 'items', 'journals'];
export const ACCESS_MODES = ['none', 'read', 'write'];
export const LEGACY_PERMISSIONS = ['allowJournalCreate', 'allowJournalUpdate', 'allowTokenCreate', 'allowTokenUpdate', 'allowDocumentCreate', 'allowDocumentUpdate'];
export const accessKey = family => 'access' + family[0].toUpperCase() + family.slice(1);
const writes = new Set(['foundry_upload_image', 'foundry_create_journal', 'foundry_update_page', 'foundry_create_tokens', 'foundry_update_token', 'foundry_create_document', 'foundry_update_document', 'foundry_create_documents', 'foundry_update_documents', 'foundry_scene_action']);
export const isWrite = method => writes.has(method);
export const isMutation = (method, args) => isWrite(method) && args?.dryRun !== true && (method !== 'foundry_upload_image' || args?.action === 'finish');
export function familyForCall(method, args = {}) {
  if (method === 'foundry_upload_image') return 'scenes';
  if (['foundry_get_world_info','foundry_get_operation','foundry_get_capabilities'].includes(method)) return null;
  if (args.type) return ROOT_FAMILIES[documentPath(args)[0]?.type ?? args.type];
  if (args.kind) return args.kind;
  if (/journal|page/.test(method)) return 'journals';
  if (/scene|token/.test(method)) return 'scenes';
  return null;
}
export function assertAccess(permissions, method, args) {
  const family = familyForCall(method, args);
  if (!family) return;
  const mode = permissions[family];
  if (mode !== 'read' && mode !== 'write') throw new Error(isWrite(method) ? 'WRITE_DISABLED' : 'READ_DISABLED');
  if (isWrite(method) && mode !== 'write') throw new Error('WRITE_DISABLED');
}
export function modulePermissions(game) {
  return Object.fromEntries(FAMILIES.map(f => { const mode = game.settings.get('hermes-foundry-bridge', accessKey(f)); return [f, ACCESS_MODES.includes(mode) ? mode : 'none']; }));
}
export function worldPermissions(world) {
  if (world.permissions) return world.permissions;
  const modes = Object.fromEntries(FAMILIES.map(f => [f, 'read']));
  const tools = world.tools ?? [];
  if (tools.includes('foundry_create_tokens') || tools.includes('foundry_update_token')) modes.scenes = 'write';
  if (tools.includes('foundry_create_document') || tools.includes('foundry_update_document')) modes.actors = modes.items = 'write';
  if (tools.includes('foundry_create_journal') || tools.includes('foundry_update_page')) modes.journals = 'write';
  return modes;
}
export function toolEnabled(world, method) {
  const modes = worldPermissions(world);
  const family = familyForCall(method);
  if (family) return isWrite(method) ? modes[family] === 'write' : modes[family] !== 'none';
  if (method === 'foundry_create_document' || method === 'foundry_update_document') return ['actors','items'].some(f=>modes[f] === 'write');
  if (method === 'foundry_get_operation' || method === 'foundry_get_world_info' || method === 'foundry_get_capabilities') return true;
  return Object.values(modes).some(mode => isWrite(method) ? mode === 'write' : mode !== 'none');
}

export function effectivePermissions(server, browser) {
  return Object.fromEntries(FAMILIES.map(f => [f, ACCESS_MODES[Math.min(Math.max(0,ACCESS_MODES.indexOf(server[f])),Math.max(0,ACCESS_MODES.indexOf(browser?.[f])))]]));
}
export function restrictResult(permissions, method, result) {
  if (method === 'foundry_get_world_info' || method === 'foundry_get_capabilities') {
    result = { ...result, ...(method === 'foundry_get_world_info' ? {moduleUpdateRequired:!(result?.documentApiVersion >= 1)} : {}), permissions: effectivePermissions(permissions,result?.permissions) };
    if (method === 'foundry_get_world_info') {
      if (result.permissions.scenes === 'none') result.activeSceneId = result.viewedSceneId = null;
      result.pendingOperations = (result.pendingOperations ?? []).filter(e => FAMILIES.includes(e.family) && ['read','write'].includes(result.permissions[e.family]));
    }
  }
  if (method === 'foundry_get_operation' && result?.state !== 'unknown') {
    if (result?.family ? !FAMILIES.includes(result.family) || permissions[result.family] === 'none' : FAMILIES.some(f=>permissions[f] === 'none')) throw new Error('READ_DISABLED');
  }
  return result;
}
