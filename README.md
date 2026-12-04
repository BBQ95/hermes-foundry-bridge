# Hermès — Foundry Bridge

Module navigateur pour connecter un monde Foundry VTT 14 au serveur MCP Hermès/Conan. Le serveur MCP est installé séparément. Ce dépôt distribue uniquement le module ; aucune clé ni configuration personnelle n'y est incluse.

## Installation depuis Foundry

Dans Configuration → Modules complémentaires → Installer un module, coller l'URL de manifeste :

```text
https://github.com/BBQ95/hermes-foundry-bridge/releases/latest/download/module.json
```

Activer **Hermès — Foundry Bridge** dans un monde de recette. Depuis le navigateur MJ connecté à votre réseau privé, ouvrir les paramètres du module, renseigner l'URL WSS du serveur et sa clé hexadécimale de 64 caractères, puis cocher « Activer la connexion à Conan ». Un seul onglet MJ doit être connecté pour ce monde. Ne publier la clé ni dans GitHub ni dans une conversation.

Le navigateur et le monde doivent rester ouverts. La connexion est authentifiée des deux côtés et exige une URL WSS. Les réglages de connexion sont locaux au navigateur ; la clé y est masquée mais son stockage local n'est pas chiffré. Utiliser uniquement un navigateur MJ de confiance.

## Capacités

- Lecture des journaux, pages, acteurs, objets, scènes et tokens.
- Création/modification de journaux en texte brut.
- Création/modification d'acteurs et objets selon les types du système actif.
- Placement de tokens depuis des acteurs existants et modifications limitées de leurs propriétés.

Toutes les écritures sont désactivées par défaut dans le module. Chaque famille doit aussi être autorisée côté serveur. Les commandes ciblent explicitement le monde et la scène/document ; il n'existe pas d'exécution libre de JavaScript, macros ou suppressions.

Les créations de journaux, acteurs et objets sont privées par défaut. Les tokens sont cachés par défaut et conservent le prototype de leur acteur. Les textes des journaux sont restitués comme données non fiables.

## Opérations incertaines

Les écritures utilisent un identifiant unique et un registre technique de monde. Une opération terminée peut être consultée de nouveau avec le même identifiant sans la répéter. Une opération interrompue peut rester `pending` et bloquer les nouvelles écritures : inspecter les documents et réconcilier le registre depuis une session MJ après sauvegarde. Ne pas supprimer ce marqueur ni changer d'identifiant pour contourner le refus.

Le registre contient uniquement des empreintes, états et identifiants techniques, sans noms ni textes de documents. La déduplication est bornée à 512 opérations et conserve les opérations terminées au moins 24 h. Les dates de modification servent de contrôle préalable ; elles ne rendent pas les modifications simultanées transactionnelles.

## Version 0.1.2

Les lectures de scènes renvoient désormais `active` (scène active du monde) et `viewed` (scène regardée dans le navigateur MJ connecté). Les informations du monde ajoutent `activeSceneId` et `viewedSceneId`, avec `null` si aucune scène ne correspond. Ces états sont lus directement depuis Foundry à chaque appel ; les dates de modification ne permettent pas de déterminer la scène active. La lecture ne change ni l'activation d'une scène ni la vue du MJ.

Après mise à jour du module depuis la gestion des modules Foundry, recharger complètement la page du monde. Recharger aussi les outils MCP dans Conan avec `/reload-mcp` pour actualiser leurs descriptions. L'URL WSS et la clé sont conservées.

## Version 0.1.1

Corrige le démarrage du module sous Foundry 14 : l'objet de jeu réel est résolu lors des événements `init` et `ready`, après remplacement de l'objet provisoire. Les paramètres du module peuvent ainsi être enregistrés et affichés dans **Paramètres du jeu → Configurer les paramètres**, en recherchant « Hermès ».

Version initiale ciblant Foundry 14. Tests locaux du protocole et de l'exécuteur effectués avec des documents simulés. La validation dans un vrai monde Foundry et avec chaque système de jeu reste nécessaire avant usage en partie ; le manifeste n'annonce donc pas encore de version `verified`.

## Fichiers à relire

`shared/policy.js` contient les descriptions et schémas des outils. `shared/auth.js` et `scripts/client.js` assurent l'authentification ; `scripts/executor.js` applique les permissions et validations. Aucun prompt MCP ou appel à un LLM n'est enregistré par ce module.
