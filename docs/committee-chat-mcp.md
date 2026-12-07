# Ask a KayrosLab committee from a client chat

English · [Français](committee-chat-mcp.fr.md)

A sales lead is discussing a 15% discount with their assistant. They want Finance and Legal to review it before committing to the customer. With the committee MCP connector, they can submit the question and read the committee’s opinion in the same conversation. An authorized person records the decision in the KayrosLab console.

## What the user sees

Illustrative conversation with fictional figures, using the `demo` profile.

| Moment | Conversation |
|---|---|
| Request | **Sales lead** — “Ask our commercial committee whether we can offer 15% off for a two-year commitment. Our margin target is 30%. Use demo mode.” |
| Receipt | **Assistant** — “I’ve submitted the question and the margin target. The review is running.” |
| A later turn | **Sales lead** — “What did the committee say?” **Assistant** — “Simulated opinion: conditional GO. Finance asks for a cap on support costs. Human arbitration is pending.” |
| After arbitration | **Sales lead** — “Has anyone decided?” **Assistant** — “The authorized reviewer accepted the committee’s recommendation. Open the dossier to see the recorded decision.” |

### Where the decision lives

```mermaid
flowchart TD
    chat["Client chat · assistant and MCP connector"]
    mcp["KayrosLab · committee MCP endpoint"]
    mission["Mission API · opens the case"]
    committee["Committee · reviews the question"]
    dossier["Decision dossier · opinion and arbitration"]
    reviewer["Authorized reviewer · KayrosLab console"]
    chat -->|"Question and selected context"| mcp
    mcp --> mission
    mission --> committee
    committee -->|"Opinion, risks and conditions"| dossier
    reviewer -->|"Records the decision"| dossier
    dossier -.->|"Read on request through the connector"| chat
```

The client chooses which facts and source excerpts to send. KayrosLab runs the committee with the workspace’s voting rules. The dossier link lets the reviewer open the same case in the console.

## Connect a pilot

1. Deploy a revision containing the committee endpoint. In **Console → Integrations**, create a dedicated integration key for the pilot and select the permitted collective. Grant the scopes below for the full conversation.
2. In a private chat connector or the client’s backend, choose **Streamable HTTP** and enter `https://<api-host>/v1/public/mcp`. Store the key in the connector’s secret settings and send it as `Authorization: Bearer <integration-key>`.
3. Connect and list the tools. Discovery reflects the key’s scopes. For a first run, select `demo` for simulated opinions. The default `fast` profile requests an analysis from the configured engine.

| Tool | Required scope | What the chat should retain |
|---|---|---|
| `kayros_list_committees` | `collectives:read` | The chosen committee’s `id`, used as `collective_id`. |
| `kayros_submit_decision` | `missions:write` | The original arguments and `request_id` for retries. Save the returned `mission_id` for later turns. |
| `kayros_get_decision` | `missions:read` | The latest `state`, committee `verdict`, `human_decision` and `dossier_url`. |

The key represents one service account. In a shared chat, individual user permissions require delegated identity. The separate developer portal at `/mcp` uses its own token for specialized swarms. [Developer portal guide](developer-portal-mcp.md)

## Follow the same mission across turns

```mermaid
sequenceDiagram
    participant C as Client chat
    participant K as KayrosLab
    participant H as Human reviewer
    C->>K: Submit question and request_id
    K-->>C: mission_id and estimated time
    Note over C,K: The review continues while the chat is disconnected
    C->>K: Get decision using mission_id
    K-->>C: completed · advisory verdict
    H->>K: Record arbitration in the console
    C->>K: Get decision using the same mission_id
    K-->>C: arbitrated · human_decision
```

**If the first reply is lost**, retry the submission with the same integration key, `request_id` and arguments. KayrosLab returns the existing mission. Changing the payload under the same ID yields a conflict (409). Once the chat has the `mission_id`, it can read the mission directly after reconnecting.

**When reporting a result**, surface conditions, risks and any `clarification_questions`. Label simulated or degraded results when `llm.simulated` or `llm.degraded` is true. At `completed`, describe the committee’s opinion. At `arbitrated`, report the recorded `human_decision.action` and its justification when available. If the mission is still running or has failed, report that state. The chat retrieves updates on demand.

The integration test exercises reconnection, duplicate submission, console arbitration and a read restricted to another committee. [Integration test](../backend/fastify/tests/committee-mcp.test.mjs) · [Mission API reference](API.md)
