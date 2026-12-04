import { DOCUMENTS, ROOT_FAMILIES, documentPath } from '../shared/documents.js';
import { FAMILIES, modulePermissions } from '../shared/access.js';
import { fail, safeJson, stableJson, MODULE_VERSION } from '../shared/policy.js';

const size = value => new TextEncoder().encode(JSON.stringify(value)).length;
const values = collection => Array.from(collection?.values?.() ?? []);
const forbidden = new Set(['flags', 'script', 'command', 'macro', 'macros', 'ownership', 'permission', 'pack', 'delta', 'actorData']);
const escape = text => String(text).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
function checkContent(value, depth = 0) {
  if (depth > 12) fail('INVALID_ARGUMENTS');
  if (typeof value === 'string' && /^\s*(javascript|data|vbscript):/i.test(value)) fail('INVALID_ARGUMENTS');
  if (!value || typeof value !== 'object') return;
  for (const [k,v] of Object.entries(value)) { if (forbidden.has(k)) fail('INVALID_ARGUMENTS'); checkContent(v, depth+1); }
}
const digest = async value => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableJson(value))))).map(b=>b.toString(16).padStart(2,'0')).join('');

function describeField(field, depth = 0) {
  const name = field?.constructor?.name ?? '';
  const type = /Number|Angle|Integer/.test(name) ? 'number' : /Boolean/.test(name) ? 'boolean' : /Array|Set/.test(name) ? 'array' : /String|HTML|FilePath|Color|DocumentId|UUID/.test(name) ? 'string' : 'object';
  const out = { type }, options = field?.options ?? {};
  for (const key of ['required','nullable','integer','min','max','step']) if (['boolean','number'].includes(typeof options[key])) out[key] = options[key];
  if (options.choices && typeof options.choices === 'object') out.choices = Object.fromEntries(Object.entries(options.choices).slice(0,50).filter(([,v])=>['number','string'].includes(typeof v)));
  if (depth < 2 && type === 'object' && typeof field?.entries === 'function') out.properties = Object.fromEntries([...field.entries()].slice(0,50).map(([key,f])=>[key,describeField(f,depth+1)]));
  if (depth < 2 && type === 'array' && field?.element) out.items = describeField(field.element,depth+1);
  return out;
}

export function createDocumentEngine({ game, classes = {}, toText = String }) {
  const roots = { Scene: game.scenes, Actor: game.actors, Item: game.items, JournalEntry: game.journal };
  function resolve(args) {
    const path = documentPath(args);
    let parent;
    for (const ref of path) {
      const collection = parent ? parent.getEmbeddedCollection(ref.type) : roots[ref.type];
      parent = collection?.get(ref.id) ?? fail('NOT_FOUND');
    }
    const collection = parent ? parent.getEmbeddedCollection(args.type) : roots[args.type];
    const cls = classes[args.type] ?? collection?.documentClass ?? globalThis.CONFIG?.[args.type]?.documentClass;
    return { parent, collection, cls };
  }
  function rawData(doc, type) {
    const source = doc._source ?? doc.toObject?.() ?? doc;
    const result = {};
    for (const field of DOCUMENTS[type].fields) if (source[field] !== undefined) result[field] = JSON.parse(JSON.stringify(source[field]));
    if (size(result) > 96000) fail('DOCUMENT_TOO_LARGE');
    return result;
  }
  async function record(doc, args) {
    const raw = rawData(doc, args.type);
    const revision = await digest({ type: args.type, id: doc.id, parent: documentPath(args), data: raw });
    const data = Object.fromEntries(Object.entries(raw).filter(([field]) => !args.fields || args.fields.includes(field)));
    if (args.type === 'JournalEntryPage' && data.text?.content !== undefined) data.text.content = toText(data.text.content);
    if (args.type === 'ActiveEffect' && typeof data.description === 'string') data.description = toText(data.description);
    return { id: doc.id, type: args.type, name: doc.name ?? null, revision, data, ...(args.type === 'Scene' ? { active: doc.active === true, viewed: game.scenes?.viewed?.id === doc.id } : {}) };
  }
  async function normalize(type, data, creating, parent) {
    const out = structuredClone(data); safeJson(out); checkContent(out);
    if (creating && DOCUMENTS[type].required.some(field => out[field] === undefined)) fail('INVALID_DOCUMENT_DATA');
    if ((type === 'Actor' || type === 'Item') && out.type !== undefined) {
      const declared = game.documentTypes?.[type] ?? game.system?.documentTypes?.[type] ?? [];
      if (!(Array.isArray(declared) ? declared : Object.keys(declared)).includes(out.type)) fail('INVALID_DOCUMENT_TYPE');
    }
    if (type === 'JournalEntryPage') {
      if (out.type !== undefined && out.type !== 'text') fail('UNSUPPORTED_PAGE_TYPE');
      if (out.text) {
        if (typeof out.text.content !== 'string' || Object.keys(out.text).some(k => !['content','format'].includes(k))) fail('INVALID_ARGUMENTS');
        out.text = { content: '<p>'+escape(out.text.content).replace(/\r?\n/g,'<br>')+'</p>', format: 1 };
      }
    }
    if (type === 'ActiveEffect' && out.changes) for (const change of out.changes) {
      if (typeof change.key !== 'string' || !/^system\.[A-Za-z0-9_.-]+$/.test(change.key) || /__proto__|constructor|prototype/.test(change.key)) fail('INVALID_ARGUMENTS');
    }
    if (type === 'Token' && creating) {
      const actor = game.actors?.get(out.actorId) ?? fail('NOT_FOUND');
      if (typeof actor.getTokenDocument !== 'function') fail('INVALID_DOCUMENT_DATA');
      const token = (await actor.getTokenDocument({ ...out, hidden: out.hidden ?? true })).toObject();
      delete token._id;
      Object.assign(out, token, { actorId: actor.id, hidden: out.hidden ?? true });
    }
    if (out.folder) {
      const folder = game.folders?.get(out.folder);
      if (!folder || folder.type !== type || parent) fail('INVALID_FOLDER');
    }
    if (creating && !parent && Object.hasOwn(ROOT_FAMILIES, type)) out.ownership = { default: 0 };
    return out;
  }
  function validateNative(cls, data, parent, doc) {
    if (cls?.schema?.has && Object.keys(data).some(field=>!cls.schema.has(field))) fail('INVALID_DOCUMENT_DATA');
    try {
      if (doc) {
        if (typeof doc.updateSource !== 'function') fail('INVALID_DOCUMENT_DATA');
        doc.updateSource(structuredClone(data), { dryRun: true, strict: true, fallback: false });
      } else {
        if (typeof cls !== 'function') fail('INVALID_DOCUMENT_DATA');
        const candidate = new cls(structuredClone(data), { parent, strict: true });
        if (candidate.validate({ strict: true, fallback: false, joint: true, dropInvalidEmbedded: false, dropInvalidElements: false }) === false) fail('INVALID_DOCUMENT_DATA');
      }
    } catch { fail('INVALID_DOCUMENT_DATA'); }
  }
  return {
    capabilities(args = {}) {
      const permissions = modulePermissions(game);
      const types = Object.entries(DOCUMENTS).filter(([type])=>!args.type || args.type === type).map(([type,s]) => {
        const cls = classes[type] ?? roots[type]?.documentClass ?? globalThis.CONFIG?.[type]?.documentClass;
        const fields = s.fields.filter(f=>!cls?.schema?.has || cls.schema.has(f));
        return { type, parents:s.parents, world:Object.hasOwn(ROOT_FAMILIES,type), family:ROOT_FAMILIES[type] ?? 'inherits-root-parent', fields, requiredOnCreate:s.required, ...(args.type ? { fieldSchemas:Object.fromEntries(fields.map(f=>[f,describeField(cls?.schema?.get?.(f))])) } : {}), ...(type === 'JournalEntryPage' ? { content:'Creation/modification supports text pages; text.content is plain text' } : {}) };
      });
      const constants = globalThis.CONST ?? {};
      const enums = Object.fromEntries(['WALL_DOOR_TYPES','WALL_DOOR_STATES','WALL_MOVEMENT_TYPES','EDGE_SENSE_TYPES','EDGE_DIRECTIONS'].filter(k=>constants[k]).map(k=>[k,JSON.parse(JSON.stringify(constants[k]))]));
      return { moduleVersion:MODULE_VERSION, documentApiVersion:1, imageUpload:{format:'image/png',maxBytes:8388608,maxChunkBytes:24576}, sceneActions:['activate','view'], permissions, modes:['none','read','write'],maxBatchSize:10,maxPageSize:100,writes:'create-and-update', types, families:FAMILIES, enums };
    },
    async read(method, args) {
      const {collection} = resolve(args);
      if (method === 'foundry_get_document') return record(collection?.get(args.documentId) ?? fail('NOT_FOUND'), args);
      const docs = values(collection).filter(d => !args.query || (d.name??'').toLocaleLowerCase().includes(args.query.toLocaleLowerCase())).sort((a,b)=>a.id.localeCompare(b.id));
      const documents = []; let bytes = 0;
      for (const doc of docs.slice(args.offset,args.offset+args.limit)) {
        const item = await record(doc,args), count = size(item);
        if (count > 100000) fail('DOCUMENT_TOO_LARGE');
        if (documents.length && bytes+count > 100000) break;
        documents.push(item); bytes += count;
      }
      const next = args.offset+documents.length;
      return { documents, total: docs.length, nextOffset: next<docs.length ? next : null };
    },
    async prepare(method,args) {
      const {parent,collection,cls} = resolve(args), creating = method === 'foundry_create_documents';
      const documents = [], checks = [];
      for (const entry of creating ? args.documents : args.updates) {
        const doc = creating ? null : collection?.get(entry.id) ?? fail('NOT_FOUND');
        if (doc && (await record(doc,args)).revision !== entry.revision) fail('STALE_DOCUMENT');
        if (doc && args.type === 'JournalEntryPage' && (doc.type ?? doc._source?.type ?? doc.toObject?.().type) !== 'text') fail('UNSUPPORTED_PAGE_TYPE');
        const data = await normalize(args.type, creating ? entry : entry.patch, creating,parent);
        validateNative(cls,data,parent,doc);
        documents.push(creating ? data : { ...data,_id:entry.id });
        if (doc) checks.push({ doc, revision: entry.revision });
      }
      if (args.dryRun) return { dryRun:true, count:documents.length, type:args.type, documents:documents.map(({_id,...data})=>({ ...(_id ? {id:_id} : {}), data })) };
      return async () => {
        for (const {doc,revision} of checks) if ((await record(doc,args)).revision !== revision) fail('STALE_DOCUMENT');
        const returned = parent
          ? await parent[creating ? 'createEmbeddedDocuments' : 'updateEmbeddedDocuments'](args.type,documents)
          : await cls[creating ? 'createDocuments' : 'updateDocuments'](documents);
        if (!Array.isArray(returned) || returned.length !== documents.length || returned.some(doc=>!doc?.id)) fail('OUTCOME_UNKNOWN');
        return { type:args.type, count:returned.length, documentIds:returned.map(doc=>doc.id) };
      };
    },
  };
}
