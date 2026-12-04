import { MODULE_ID, WRITE_PERMISSIONS } from '../shared/policy.js';
import { createBrowserClient } from './client.js';
import { createExecutor } from './executor.js';

const LABELS = {
  allowJournalCreate: 'Créer des journaux', allowJournalUpdate: 'Modifier des pages de journal',
  allowTokenCreate: 'Créer des tokens', allowTokenUpdate: 'Modifier des tokens',
  allowDocumentCreate: 'Créer des acteurs et objets', allowDocumentUpdate: 'Modifier des acteurs et objets',
};

export function installModule({ Hooks, getGame, JournalEntry, Actor, Item, document, window, ui }) {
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
      client = createBrowserClient({
        url: game.settings.get(MODULE_ID, 'bridgeUrl'), secret: game.settings.get(MODULE_ID, 'secret'),
        worldId: game.world.id, userId: game.user.id,
        execute: createExecutor({ game, JournalEntry, Actor, Item, toText }),
        onStatus: status => {
          if (status === 'connected') ui.notifications.info('Hermès : monde connecté à Conan.');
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
    game.settings.register(MODULE_ID, 'secret', { name: 'Clé privée de connexion', hint: 'Clé hexadécimale de 64 caractères. Stockée dans ce navigateur uniquement : utilisez votre navigateur MJ de confiance.', scope: 'client', config: true, type: String, default: '', onChange: reconnect });
    game.settings.register(MODULE_ID, 'operationLedger', { name: 'Historique technique des opérations', hint: '', scope: 'world', config: false, type: Object, default: { entries: [] } });
    for (const permission of WRITE_PERMISSIONS) game.settings.register(MODULE_ID, permission, { name: LABELS[permission], hint: 'Nécessite aussi une autorisation dans la configuration du serveur MCP.', scope: 'world', config: true, type: Boolean, default: false });
  });
  Hooks.on('renderSettingsConfig', (_app, html) => {
    const root = html?.querySelector ? html : html?.[0];
    const field = root?.querySelector(`input[name="${MODULE_ID}.secret"]`);
    if (field) { field.type = 'password'; field.autocomplete = 'off'; }
  });
  Hooks.once('ready', connect);
  window.addEventListener('beforeunload', () => { clearTimeout(timer); client?.stop(); });
}

// Foundry replaces its provisional global game object before emitting init.
// Resolve it inside lifecycle callbacks rather than capturing the provisional one.
if (typeof Hooks !== 'undefined') installModule({ Hooks, getGame: () => globalThis.game, JournalEntry, Actor, Item, document, window, ui });
