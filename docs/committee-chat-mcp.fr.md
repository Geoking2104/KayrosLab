# Consulter un comité KayrosLab depuis le chat d’un client

[English](committee-chat-mcp.md) · Français

Une responsable commerciale discute d’une remise de 15 % avec son assistant. Avant de s’engager auprès du client, elle souhaite recueillir l’avis de la finance et du juridique. Le connecteur MCP lui permet de saisir son comité et de lire son avis dans la même conversation. Une personne habilitée consigne la décision dans la console KayrosLab.

## Ce que voit l’utilisateur

Exemple de conversation avec des chiffres fictifs et le profil `demo`.

| Moment | Conversation |
|---|---|
| Demande | **Responsable commerciale** — « Demande au comité commercial si nous pouvons accorder 15 % de remise pour un engagement de deux ans. Notre marge cible est de 30 %. Utilise le mode démo. » |
| Accusé de réception | **Assistant** — « J’ai transmis la question et la marge cible. Le comité examine la demande. » |
| Quelques échanges plus tard | **Responsable commerciale** — « Qu’en pense le comité ? » **Assistant** — « Avis simulé du comité : GO conditionnel. La finance demande un plafond pour les coûts de support. L’arbitrage humain est en attente. » |
| Après l’arbitrage | **Responsable commerciale** — « Quelqu’un a-t-il tranché ? » **Assistant** — « La personne habilitée a accepté la recommandation du comité. Le dossier contient la décision enregistrée. » |

### Où se prend la décision

```mermaid
flowchart TD
    chat["Chat du client · assistant et connecteur MCP"]
    mcp["KayrosLab · point d’entrée MCP des comités"]
    mission["API de missions · ouvre le dossier"]
    committee["Comité · examine la question"]
    dossier["Dossier de décision · avis et arbitrage"]
    reviewer["Personne habilitée · console KayrosLab"]
    chat -->|"Question et contexte sélectionné"| mcp
    mcp --> mission
    mission --> committee
    committee -->|"Avis, risques et conditions"| dossier
    reviewer -->|"Consigne la décision"| dossier
    dossier -.->|"Consultation à la demande via le connecteur"| chat
```

Le client choisit les faits et les extraits de sources à transmettre. KayrosLab réunit le comité avec les règles de vote de l’espace de travail. Le lien du dossier permet à la personne chargée de l’arbitrage d’ouvrir la même affaire dans la console.

## Connecter un pilote

1. Déployer une version qui inclut le point d’entrée des comités. Dans **Console → Intégrations**, créer une clé dédiée au pilote et sélectionner le collectif autorisé. Accorder les permissions du tableau pour couvrir tout le parcours.
2. Dans un connecteur de chat privé ou dans le backend du client, choisir **Streamable HTTP** et saisir `https://<api-host>/v1/public/mcp`. Enregistrer la clé dans le gestionnaire de secrets du connecteur et l’envoyer dans l’en-tête `Authorization: Bearer <integration-key>`.
3. Se connecter et lister les outils. Les outils visibles dépendent des permissions de la clé. Pour un premier essai, choisir `demo` pour simuler les avis. Le profil par défaut `fast` demande une analyse au moteur configuré.

| Outil | Permission requise | Ce que le chat doit conserver |
|---|---|---|
| `kayros_list_committees` | `collectives:read` | L’`id` du comité choisi, qui devient le `collective_id`. |
| `kayros_submit_decision` | `missions:write` | Les arguments d’origine et le `request_id` pour une nouvelle tentative. Conserver le `mission_id` reçu pour les tours suivants. |
| `kayros_get_decision` | `missions:read` | L’état `state`, l’avis du comité `verdict`, l’arbitrage `human_decision` et le lien `dossier_url`. |

La clé représente un compte de service. Dans un chat partagé, l’application des droits de chaque utilisateur nécessite une identité déléguée. Le portail développeur accessible sur `/mcp` utilise son propre jeton pour les swarms spécialisés. [Guide du portail développeur](developer-portal-mcp.md)

## Retrouver la même mission au tour suivant

```mermaid
sequenceDiagram
    participant C as Chat du client
    participant K as KayrosLab
    participant H as Personne habilitée
    C->>K: Soumet la question et le request_id
    K-->>C: mission_id et estimation du délai
    Note over C,K: Le comité poursuit son examen pendant la déconnexion
    C->>K: Consulte le dossier avec le mission_id
    K-->>C: completed · avis consultatif
    H->>K: Consigne son arbitrage dans la console
    C->>K: Consulte le dossier avec le même mission_id
    K-->>C: arbitrated · human_decision
```

**Si le premier accusé de réception se perd**, renvoyer la demande avec la même clé d’intégration, le même `request_id` et les mêmes arguments. KayrosLab renvoie la mission existante. Modifier le contenu avec le même identifiant produit un conflit (409). Dès que le chat connaît le `mission_id`, il peut relire directement la mission après reconnexion.

**Pour présenter le résultat**, restituer les conditions, les risques et les questions en suspens de `clarification_questions`. Signaler une simulation ou un fonctionnement dégradé lorsque `llm.simulated` ou `llm.degraded` vaut vrai. À l’état `completed`, présenter l’avis du comité. À l’état `arbitrated`, indiquer l’action enregistrée dans `human_decision.action` et sa justification si elle est renseignée. Si la mission est en cours ou en échec, indiquer cet état. La lecture dans le chat se fait à la demande.

Le test d’intégration couvre la reconnexion, le rejeu d’une soumission, l’arbitrage dans la console et le contrôle de lecture entre comités. [Test d’intégration](../backend/fastify/tests/committee-mcp.test.mjs) · [Référence de l’API de missions](API.md)
