import { MODULE_ID } from '../shared/policy.js';
import { FAMILIES, LEGACY_PERMISSIONS, accessKey } from '../shared/access.js';
import { createBrowserClient } from './client.js';
import { createExecutor } from './executor.js';

const LABELS = { scenes: 'Scènes et tous leurs éléments', actors: 'Acteurs et inventaires', items: 'Objets du monde', journals: 'Journaux et pages' };
export function secretSettingKey(game) {
  const worldId = game.world?.id;
  if (typeof worldId !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(worldId)) throw new Error('WORLD_NOT_READY');
  return `secret-${worldId}`;
}
const hasStoredSecret = (game, key) => game.settings.storage?.get('client')?.getItem(`${MODULE_ID}.${key}`) != null;
export async function migratePermissions(game) {
  if (!game.user?.isGM || game.settings.get(MODULE_ID,'permissionVersion') >= 1) return;
  const old = key => game.settings.get(MODULE_ID,key) === true;
  const modes = { scenes: old('allowTokenCreate') || old('allowTokenUpdate'), actors: old('allowDocumentCreate') || old('allowDocumentUpdate'), items: old('allowDocumentCreate') || old('allowDocumentUpdate'), journals: old('allowJournalCreate') || old('allowJournalUpdate') };
  for (const family of FAMILIES) await game.settings.set(MODULE_ID,accessKey(family),modes[family] ? 'write' : 'read');
  await game.settings.set(MODULE_ID,'permissionVersion',1);
}

export function installModule({ Hooks, getGame, JournalEntry, Actor, Item, document, window, ui, createClient = createBrowserClient }) {
  let client, timer;
  function connect() {
    client?.stop(); client = null;
    const game = getGame();
    if (!game.ready || !game.user?.isGM || !game.settings.get(MODULE_ID, 'enabled')) return;
    if (Number(game.release?.generation) !== 14) { ui.notifications.warn('Hermès : version Foundry non prise en charge.'); return; }
    try {
      const toText = content => {
        const template = document.createElement('template');
        template.innerHTML = content;
        template.content.querySelectorAll('script,style,iframe,object,embed').forEach(n => n.remove());
        return template.content.textContent ?? '';
      };
      const key = secretSettingKey(game);
      const secret = hasStoredSecret(game, key) ? game.settings.get(MODULE_ID, key) : game.settings.get(MODULE_ID, 'secret');
      client = createClient({
        url: game.settings.get(MODULE_ID, 'bridgeUrl'), secret,
        worldId: game.world.id, userId: game.user.id,
        execute: createExecutor({ game, JournalEntry, Actor, Item, toText }),
        onStatus: async status => {
          if (status === 'connected') {
            ui.notifications.info('Hermès : monde connecté à Conan.');
            // The old client setting was shared by all worlds on this origin.
            // Only associate its value with a world after mutual authentication.
            if (!hasStoredSecret(game, key)) {
              try { await game.settings.set(MODULE_ID, key, secret, { hermesSecretMigration: true }); }
              catch { ui.notifications.warn('Hermès : connexion établie, mais la clé de ce monde n’a pas pu être mémorisée.'); }
            }
          }
          if (status === 'blocked') ui.notifications.warn('Hermès : connexion refusée. Vérifiez les paramètres et la présence d’un autre onglet MJ connecté.');
        },
      });
      client.start();
    } catch { ui.notifications.warn('Hermès : configurez une URL WSS et la clé privée de ce navigateur.'); }
  }
  const reconnect = () => { clearTimeout(timer); timer = setTimeout(connect, 250); };
  Hooks.once('init', () => {
    const game = getGame();
    game.settings.register(MODULE_ID, 'enabled', { name: 'Activer la connexion à Conan', hint: 'Un seul onglet MJ doit être connecté par monde.', scope: 'world', config: true, type: Boolean, default: false, onChange: reconnect });
    game.settings.register(MODULE_ID, 'bridgeUrl', { name: 'URL du pont privé (WSS)', hint: 'Exemple : wss://votre-serveur.votre-tailnet.ts.net:8444/bridge', scope: 'client', config: true, type: String, default: '', onChange: reconnect });
    game.settings.register(MODULE_ID, 'secret', { scope: 'client', config: false, type: String, default: '' });
    game.settings.register(MODULE_ID, secretSettingKey(game), { name: 'Clé privée de ce monde', hint: 'Clé hexadécimale de 64 caractères. Mémorisée séparément pour ce monde dans ce navigateur MJ de confiance.', scope: 'client', config: true, type: String, default: '', onChange: (_value, options) => { if (!options?.hermesSecretMigration) reconnect(); } });
    game.settings.register(MODULE_ID, 'operationLedger', { name: 'Historique technique des opérations', hint: '', scope: 'world', config: false, type: Object, default: { entries: [] } });
    for (const family of FAMILIES) game.settings.register(MODULE_ID,accessKey(family), { name: LABELS[family], hint: 'Les éléments intégrés héritent de ce droit. Le serveur applique aussi son autorisation globale pour cette famille.', scope:'world',config:true,type:String,choices:{none:'Désactivé',read:'Lecture',write:'Lecture et écriture'},default:'read' });
    // Hidden legacy values are read once to migrate existing installations.
    for (const key of LEGACY_PERMISSIONS) game.settings.register(MODULE_ID,key,{scope:'world',config:false,type:Boolean,default:false});
    game.settings.register(MODULE_ID,'permissionVersion',{scope:'world',config:false,type:Number,default:0});
  });
  Hooks.on('renderSettingsConfig', (_app, html) => {
    const root = html?.querySelector ? html : html?.[0];
    const field = root?.querySelector(`input[name="${MODULE_ID}.${secretSettingKey(getGame())}"]`);
    if (field) { field.type = 'password'; field.autocomplete = 'off'; }
  });
  Hooks.once('ready', async () => { try { await migratePermissions(getGame()); connect(); } catch { ui.notifications.warn('Hermès : migration des autorisations interrompue. Rechargez le monde.'); } });
  window.addEventListener('beforeunload', () => { clearTimeout(timer); client?.stop(); });
}

// Foundry replaces its provisional global game object before emitting init.
// Resolve it inside lifecycle callbacks rather than capturing the provisional one.
if (typeof Hooks !== 'undefined') installModule({ Hooks, getGame: () => globalThis.game, JournalEntry, Actor, Item, document, window, ui });
