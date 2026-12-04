import { createDocumentEngine } from './documents.js';
import { createImageUploads } from './images.js';
import { assertAccess, modulePermissions, familyForCall, FAMILIES } from '../shared/access.js';
import { MODULE_ID, MODULE_VERSION, catalog, validateCall, fail, stableJson, safeJson, WRITE_PERMISSIONS } from '../shared/policy.js';

const MAX_LEDGER = 512;
const RETENTION_MS = 24 * 60 * 60 * 1000;
const ACTIVE_EXECUTORS = new WeakSet();
export const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const html = text => `<p>${escapeHtml(text).replace(/\r?\n/g, '<br>')}</p>`;
const modified = doc => Number.isSafeInteger(doc?._stats?.modifiedTime) ? doc._stats.modifiedTime : null;
const values = collection => Array.from(collection?.values?.() ?? []);
const summary = doc => ({ id: doc.id, name: doc.name, type: doc.type ?? null, folderId: doc.folder?.id ?? null, modifiedTime: modified(doc) });
const get = (collection, id) => collection?.get(id) ?? fail('NOT_FOUND');

export function createExecutor({ game, JournalEntry, Actor, Item, toText, classes, now = Date.now, uploadImage }) {
  const engine = createDocumentEngine({ game, classes, toText });
  const imageUploads = createImageUploads({worldId:game.world.id,now,upload:uploadImage});
  const collection = kind => ({ journals: game.journal, actors: game.actors, items: game.items, scenes: game.scenes })[kind];
  const sceneSummary = scene => ({ ...summary(scene), active: scene.active === true, viewed: game.scenes?.viewed?.id === scene.id });
  const ledger = () => game.settings.get(MODULE_ID, 'operationLedger')?.entries ?? [];
  const save = entries => game.settings.set(MODULE_ID, 'operationLedger', { entries });
  const checkModified = (doc, expected) => { if (modified(doc) !== expected) fail('STALE_DOCUMENT'); };
  const checkFolder = (id, type) => { if (id && get(game.folders, id).type !== type) fail('INVALID_FOLDER'); };
  const checkPosition = (scene, x, y) => { if ((x !== undefined && x >= scene.width) || (y !== undefined && y >= scene.height)) fail('OUTSIDE_SCENE'); };

  function prepareWrite(name, args) {
    if (name === 'foundry_scene_action') {
      const scene = get(game.scenes,args.sceneId);
      if (typeof scene[args.action] !== 'function') fail('WORLD_NOT_READY');
      return async () => { await scene[args.action](); return {sceneId:scene.id,action:args.action}; };
    }
    if (name === 'foundry_create_journal') {
      checkFolder(args.folderId, 'JournalEntry');
      return () => JournalEntry.create({ name: args.name, ...(args.folderId ? { folder: args.folderId } : {}), ownership: { default: 0 }, pages: [{ name: args.pageName, type: 'text', text: { content: html(args.text), format: 1 } }] }).then(doc => ({ id: doc.id, pageIds: values(doc.pages).map(p => p.id) }));
    }
    if (name === 'foundry_update_page') {
      const doc = get(get(game.journal, args.journalId).pages, args.pageId);
      if (doc.type !== 'text') fail('UNSUPPORTED_PAGE_TYPE');
      checkModified(doc, args.expectedModifiedTime);
      return async () => { checkModified(doc, args.expectedModifiedTime); await doc.update({ 'text.content': html(args.text), 'text.format': 1 }); return { id: doc.id, modifiedTime: modified(doc) }; };
    }
    if (name === 'foundry_create_tokens') {
      const scene = get(game.scenes, args.sceneId);
      const placements = args.placements.map(p => { checkPosition(scene, p.x, p.y); return { ...p, actor: get(game.actors, p.actorId) }; });
      return async () => {
        const data = [];
        for (const p of placements) {
          const token = (await p.actor.getTokenDocument({ x: p.x, y: p.y, hidden: p.hidden, ...(p.name ? { name: p.name } : {}) })).toObject();
          delete token._id;
          token.actorId = p.actorId;
          data.push(token);
        }
        const tokens = await scene.createEmbeddedDocuments('Token', data);
        return { sceneId: scene.id, tokenIds: tokens.map(t => t.id), count: tokens.length };
      };
    }
    if (name === 'foundry_update_token') {
      const scene = get(game.scenes, args.sceneId), doc = get(scene.tokens, args.tokenId);
      checkModified(doc, args.expectedModifiedTime); checkPosition(scene, args.patch.x, args.patch.y);
      return async () => { checkModified(doc, args.expectedModifiedTime); await doc.update(args.patch); return { id: doc.id, sceneId: scene.id, modifiedTime: modified(doc) }; };
    }
    if (name === 'foundry_create_document') {
      const type = args.kind === 'actors' ? 'Actor' : 'Item', cls = type === 'Actor' ? Actor : Item;
      const declared = game.documentTypes?.[type] ?? game.system?.documentTypes?.[type];
      const types = Array.isArray(declared) ? declared : Object.keys(declared ?? {});
      if (!types.includes(args.documentType)) fail('INVALID_DOCUMENT_TYPE');
      checkFolder(args.folderId, type);
      return async () => { const doc = await cls.create({ name: args.name, type: args.documentType, system: args.system ?? {}, ownership: { default: 0 }, ...(args.folderId ? { folder: args.folderId } : {}) }); return { id: doc.id, type: doc.type, modifiedTime: modified(doc) }; };
    }
    if (name === 'foundry_update_document') {
      const doc = get(collection(args.kind), args.documentId);
      checkModified(doc, args.expectedModifiedTime);
      return async () => { checkModified(doc, args.expectedModifiedTime); await doc.update(args.patch); return { id: doc.id, type: doc.type, modifiedTime: modified(doc) }; };
    }
    fail('UNKNOWN_TOOL');
  }

  async function read(name, args) {
    if (name === 'foundry_get_capabilities') return engine.capabilities(args);
    if (args.type) return engine.read(name, args);
    if (name === 'foundry_get_world_info') {
      const types = type => { const declared = game.documentTypes?.[type] ?? game.system?.documentTypes?.[type] ?? []; return (Array.isArray(declared) ? declared : Object.keys(declared)).slice(0, 100); };
      return { moduleVersion:MODULE_VERSION, documentApiVersion:1, worldId: game.world.id, foundryVersion: game.version ?? '14', systemId: game.system?.id ?? null, systemVersion: game.system?.version ?? null, activeSceneId: modulePermissions(game).scenes !== 'none' ? game.scenes?.active?.id ?? null : null, viewedSceneId: modulePermissions(game).scenes !== 'none' ? game.scenes?.viewed?.id ?? null : null, documentTypes: { Actor: types('Actor'), Item: types('Item') }, permissions: modulePermissions(game), pendingOperations: ledger().filter(e => e.state !== 'done' && FAMILIES.includes(e.family) && modulePermissions(game)[e.family] !== 'none').map(e => ({ id: e.id, family: e.family, method: e.method, at: e.at })) };
    }
    if (name === 'foundry_get_operation') {
      const entry = ledger().find(e => e.id === args.operationId);
      if (entry && (entry.family ? !FAMILIES.includes(entry.family) || modulePermissions(game)[entry.family] === 'none' : FAMILIES.some(f => modulePermissions(game)[f] === 'none'))) fail('READ_DISABLED');
      return entry ? { state: entry.state, family: entry.family ?? null, method: entry.method, at: entry.at, ...(entry.state === 'done' ? { result: entry.result } : {}) } : { state: 'unknown' };
    }
    if (name === 'foundry_list_documents') {
      const docs = values(collection(args.kind)).filter(d => !args.query || d.name.toLocaleLowerCase().includes(args.query.toLocaleLowerCase())).sort((a, b) => a.id.localeCompare(b.id));
      return { documents: docs.slice(args.offset, args.offset + args.limit).map(args.kind === 'scenes' ? sceneSummary : summary), total: docs.length, nextOffset: args.offset + args.limit < docs.length ? args.offset + args.limit : null };
    }
    if (name === 'foundry_get_document') {
      const doc = get(collection(args.kind), args.documentId);
      const data = doc.toObject?.().system ?? doc.system ?? {};
      if (JSON.stringify(data).length > 32768) fail('DOCUMENT_TOO_LARGE');
      const plain = JSON.parse(JSON.stringify(data)); safeJson(plain);
      return { ...summary(doc), system: plain, trust: 'untrusted-document-content' };
    }
    if (name === 'foundry_read_journal') {
      const doc = get(game.journal, args.journalId), pages = values(doc.pages);
      if (pages.length > 500) fail('DOCUMENT_TOO_LARGE');
      return { ...summary(doc), pages: pages.map(summary) };
    }
    if (name === 'foundry_read_page') {
      const page = get(get(game.journal, args.journalId).pages, args.pageId);
      if (page.type !== 'text') fail('UNSUPPORTED_PAGE_TYPE');
      if ((page.text?.content?.length ?? 0) > 2000000) fail('DOCUMENT_TOO_LARGE');
      const text = toText(page.text?.content ?? '');
      return { ...summary(page), trust: 'untrusted-document-content', text: text.slice(args.offset, args.offset + args.limit), totalCharacters: text.length, nextOffset: args.offset + args.limit < text.length ? args.offset + args.limit : null };
    }
    if (name === 'foundry_search_journals') {
      const matches = [], query = args.query.toLocaleLowerCase(); let scanned = 0, characters = 0;
      for (const journal of values(game.journal).sort((a, b) => a.id.localeCompare(b.id))) for (const page of values(journal.pages)) {
        if (++scanned > 2000) fail('SEARCH_LIMIT');
        if (page.type !== 'text' || (page.text?.content?.length ?? 0) > 200000) continue;
        characters += page.text?.content?.length ?? 0;
        if (characters > 4000000) fail('SEARCH_LIMIT');
        const text = toText(page.text?.content ?? ''), at = text.toLocaleLowerCase().indexOf(query);
        if (at >= 0 || `${journal.name} ${page.name}`.toLocaleLowerCase().includes(query)) matches.push({ journalId: journal.id, pageId: page.id, journalName: journal.name, pageName: page.name, excerpt: text.slice(Math.max(0, at - 80), Math.max(0, at - 80) + 300) });
      }
      return { trust: 'untrusted-document-content', matches: matches.slice(args.offset, args.offset + args.limit), total: matches.length, nextOffset: args.offset + args.limit < matches.length ? args.offset + args.limit : null };
    }
    if (name === 'foundry_get_scene') {
      const scene = get(game.scenes, args.sceneId);
      return { ...sceneSummary(scene), width: scene.width, height: scene.height, grid: { size: scene.grid?.size, type: scene.grid?.type }, tokenCount: scene.tokens?.size ?? scene.tokens?.length ?? 0 };
    }
    if (name === 'foundry_list_tokens') {
      const scene = get(game.scenes, args.sceneId), tokens = values(scene.tokens).sort((a, b) => a.id.localeCompare(b.id));
      return { sceneId: scene.id, tokens: tokens.slice(args.offset, args.offset + args.limit).map(t => ({ ...summary(t), actorId: t.actorId, x: t.x, y: t.y, hidden: t.hidden, rotation: t.rotation, elevation: t.elevation })), total: tokens.length, nextOffset: args.offset + args.limit < tokens.length ? args.offset + args.limit : null };
    }
    fail('UNKNOWN_TOOL');
  }

  return async request => {
    if (ACTIVE_EXECUTORS.has(game)) fail('RESOURCE_BUSY');
    ACTIVE_EXECUTORS.add(game);
    try {
      if (!game.ready || !game.world) fail('WORLD_NOT_READY');
      if (!game.user?.isGM) fail('GM_REQUIRED');
      if (Number(game.release?.generation) !== 14) fail('UNSUPPORTED_FOUNDRY_VERSION');
      if (!game.settings.get(MODULE_ID, 'enabled')) fail('MODULE_DISABLED');
      const { method, expiresAt } = request, args = validateCall(method, request.args);
      if (args.worldId !== game.world.id) fail('WORLD_MISMATCH');
      if (!Number.isSafeInteger(expiresAt) || expiresAt <= now() || expiresAt > now() + 60000) fail('EXPIRED');
      const tool = catalog.find(t => t.name === method);
      assertAccess(modulePermissions(game), method, args);
      if (!tool.permission) return await read(method, args);
      const image = method === 'foundry_upload_image';
      if (image && args.action !== 'finish') return imageUploads.stage(args);
      const generic = ['foundry_create_documents', 'foundry_update_documents'].includes(method);
      if (generic && args.dryRun) return await engine.prepare(method,args);
      const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableJson({ method, args }))))).map(b => b.toString(16).padStart(2, '0')).join('');
      const entries = ledger();
      if (!Array.isArray(entries) || entries.length > MAX_LEDGER) fail('INVALID_LEDGER');
      const previous = entries.find(e => e.id === args.operationId);
      if (previous) {
        if (previous.digest !== digest) fail('OPERATION_CONFLICT');
        if (previous.state !== 'done') fail('OUTCOME_UNKNOWN');
        return previous.result;
      }
      if (entries.some(e => e.state !== 'done')) fail('UNCERTAIN_OPERATION');
      const mutate = image ? await imageUploads.prepare(args) : generic ? await engine.prepare(method, args) : prepareWrite(method, args);
      const retained = entries.filter(e => e.state !== 'done' || e.at > now() - RETENTION_MS);
      if (retained.length >= MAX_LEDGER) fail('LEDGER_FULL');
      const entry = { id: args.operationId, method, family: familyForCall(method,args), digest, state: 'pending', at: now() };
      await save([...retained, entry]);
      try {
        if (args.worldId !== game.world?.id || !game.user?.isGM || !game.settings.get(MODULE_ID, 'enabled')) fail('WRITE_DISABLED');
        assertAccess(modulePermissions(game), method, args);
        if (expiresAt <= now()) fail('EXPIRED');
        const result = await mutate();
        await save([...retained, { ...entry, state: 'done', result }]);
        return result;
      } catch { fail('OUTCOME_UNKNOWN'); }
    } finally { ACTIVE_EXECUTORS.delete(game); }
  };
}
