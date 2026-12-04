# Hermès — Foundry Bridge

## Version 0.3.0 — cartes PNG

Ajoute `foundry_upload_image`, couvert uniquement par le droit global Scènes → écriture. L'image transite par le navigateur MJ en morceaux bornés ; sa taille, son empreinte et son décodage PNG sont vérifiés avant dépôt avec le FilePicker natif de Foundry. Maximum : 8 Mio, 16 mégapixels, 8192 pixels par côté. Le nom est généré et le répertoire est limité à `worlds/<monde>/hermes-maps` ; aucune URL ou destination arbitraire n'est acceptée. Seule la finalisation écrit un fichier et passe dans le registre durable. Les morceaux en mémoire expirent après dix minutes.

Cette version permet au serveur privé 0.4.0 de transférer une carte créée notamment avec ComfyUI. Le module navigateur n'appelle aucun générateur d'images ni service de vision. La création d'une scène, de son niveau et de ses murs utilise les outils génériques déjà présents. Aucun droit par type d'élément n'est ajouté.

Après mise à jour, recharger complètement le monde MJ. Le rechargement du catalogue Conan dépend de l'interface utilisée ; la commande `/reload-mcp` n'est pas disponible dans toutes les interfaces Desktop. Ne pas tuer le relais partagé pour actualiser les outils.

Module navigateur pour connecter un monde Foundry VTT 14 au serveur MCP Hermès/Conan. Le serveur MCP est installé séparément. Ce dépôt distribue uniquement le module ; aucune clé ni configuration personnelle n'y est incluse.

## Installation depuis Foundry

Dans Configuration → Modules complémentaires → Installer un module, coller l'URL de manifeste :

```text
https://github.com/BBQ95/hermes-foundry-bridge/releases/latest/download/module.json
```

Activer **Hermès — Foundry Bridge** dans un monde de recette. Depuis le navigateur MJ connecté à votre réseau privé, ouvrir les paramètres du module, renseigner l'URL WSS du serveur et sa clé hexadécimale de 64 caractères, puis cocher « Activer la connexion à Conan ». Un seul onglet MJ doit être connecté pour ce monde. Ne publier la clé ni dans GitHub ni dans une conversation.

Le navigateur et le monde doivent rester ouverts. La connexion est authentifiée des deux côtés et exige une URL WSS. Les réglages de connexion sont locaux au navigateur ; la clé y est masquée mais son stockage local n'est pas chiffré. Utiliser uniquement un navigateur MJ de confiance.

## Plusieurs mondes — version 0.2.1

Chaque monde est appairé avec sa propre clé. Le navigateur mémorise désormais les clés séparément par identifiant de monde : passer d'un monde à un autre ne remplace plus leur clé respective. Le champ visible « Clé privée de ce monde » reste local au navigateur et masqué. L'ancienne clé locale est migrée uniquement après authentification réciproque réussie ; elle n'est pas associée à un autre monde lors d'un refus. Une clé effacée explicitement n'est pas restaurée depuis l'ancien réglage.

Après mise à jour, les mondes déjà appairés continuent de fonctionner et mémorisent leur clé automatiquement. Pour un nouveau monde, activer le module dans ce monde, saisir une fois sa clé distincte et activer la connexion. L'URL WSS reste commune. Le monde doit être ouvert dans le navigateur MJ.

## Capacités et autorisations

Quatre réglages seulement : **Scènes**, **Acteurs**, **Objets du monde**, **Journaux**. Chacun propose **Désactivé / Lecture / Lecture et écriture**. Le serveur applique les mêmes familles ; le droit effectif est le plus restrictif entre serveur et navigateur.

- Scènes : murs, tokens, lumières, sons, tuiles, dessins, notes, régions, gabarits et niveaux.
- Acteurs : fiches, inventaires et effets intégrés.
- Objets : objets indépendants du monde et leurs effets.
- Journaux : journaux et pages.

Les éléments intégrés héritent toujours du droit de leur parent racine : un objet d'inventaire relève des acteurs. Les références à d'autres documents ne transfèrent pas leurs droits. Lecture et écriture autorise lecture, création et modification ; les suppressions ne font pas partie de cette interface.

La version 0.2.0 migre automatiquement les anciennes cases : une famille passe en écriture si une ancienne autorisation d'écriture correspondante était cochée, sinon en lecture. Les anciennes cases sont masquées. Une installation neuve démarre en lecture pour les quatre familles, avec la connexion désactivée. La clé et l'URL sont conservées.

## Interface générique 0.2.0

`foundry_get_capabilities` décrit les types, les champs autorisés, leurs parents et les limites. Passer `type` pour obtenir les schémas de champs issus du modèle Foundry installé. Les constantes natives utiles aux murs sont aussi fournies. Un champ inconnu est refusé ; les schémas servent à valider les données, sans ajouter de réglages de droits.

`foundry_list_documents` et `foundry_get_document` acceptent `type` (par exemple `Wall`) et `parent: {type: "Scene", id: "..."}`. Pour un élément plus profond, utiliser `parents`, un chemin de références depuis le document racine. Les réponses génériques incluent les données et une empreinte `revision`. Les listes sont paginées et `fields` sélectionne des propriétés. Les anciens appels restent utilisables.

`foundry_create_documents` et `foundry_update_documents` traitent jusqu'à dix documents d'un même type et parent. Utiliser `dryRun: true` pour valider et obtenir un aperçu sans écriture ni réservation d'opération. Chaque modification fournit la révision obtenue à la lecture. Le contrôle préalable ne constitue pas une transaction contre les modifications simultanées d'un autre MJ. Un lot n'a pas de garantie d'atomicité ; une interruption reste incertaine.

`foundry_scene_action` permet explicitement `activate` (scène active du monde, affecte les joueurs) ou `view` (vue du navigateur MJ), avec le droit d'écriture Scènes. Une simple lecture ne change aucune scène.

Les écritures génériques utilisent les modèles natifs de Foundry pour valider les données. Les pages sont écrites en texte brut échappé. Les nouveaux documents racines sont privés par défaut, les tokens créés depuis un acteur conservent son prototype et sont cachés par défaut. Les scripts, macros, droits d'accès et flags d'automatisation ne sont pas modifiables par l'interface générique. Les textes du monde restent des données non fiables.

## Mise à jour

Mettre le module à jour dans la gestion des modules Foundry, puis recharger complètement la page du monde. Vérifier les quatre réglages de famille, puis envoyer `/reload-mcp` à Conan. L'interface générique demande le module 0.2.0 et le serveur MCP 0.3.0.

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
