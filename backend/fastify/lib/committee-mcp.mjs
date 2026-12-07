import { createHash } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { missionCreateSchema } from '../routes/public-api.mjs';

export function createCommitteeMcpServer({ app, principal, authorization }) {
  const server = new McpServer({ name: 'kayroslab-committees', version: '1.0.0' });

  // Dispatch only to fixed routes inside this Fastify instance. The public API
  // rechecks the key, scopes, collective restrictions and mission quotas.
  async function callApi(request, project) {
    const response = await app.inject({
      ...request, headers: { authorization, ...request.headers },
    });
    if (response.statusCode >= 400) {
      let code = 'request_failed';
      try { code = response.json().code || code; } catch { /* Non-JSON gateway error. */ }
      return { isError: true, content: [{ type: 'text', text: JSON.stringify({ status: response.statusCode, code }) }] };
    }
    const payload = project(response.json());
    return { structuredContent: payload, content: [{ type: 'text', text: JSON.stringify(payload) }] };
  }

  if (principal.scopes.includes('collectives:read')) {
    server.registerTool('kayros_list_committees', {
      description: 'List the accessible committees before selecting one for a decision.',
      annotations: { readOnlyHint: true },
      inputSchema: {},
    }, () => callApi({ method: 'GET', url: '/v1/public/collectives' }, ({ collectives }) => ({
      committees: collectives.map(({ id, name, voting_threshold }) => ({ id, name, voting_threshold })),
    })));
  }
  if (principal.scopes.includes('missions:write')) {
    server.registerTool('kayros_submit_decision', {
      description: 'Start a committee review when the user asks. Send only the relevant question and context. Keep the mission_id for later turns. Retry the same submission with identical arguments and request_id.',
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
      inputSchema: {
        ...missionCreateSchema.pick({ collective_id: true, question: true, context: true, profile: true }).shape,
        request_id: z.string().trim().min(1).max(160).describe('Unique ID for this submission. Reuse on retry, even after reconnecting. Use a new ID for a new decision.'),
      },
    }, ({ request_id, ...payload }) => {
      const digest = createHash('sha256').update(JSON.stringify([principal.keyId, request_id])).digest('hex');
      return callApi({
        method: 'POST', url: '/v1/public/missions', payload,
        headers: { 'idempotency-key': `mcp-${digest}` },
      }, ({ mission_id, state, eta_seconds, dossier_url, note, replayed }) => ({
        mission_id, state, eta_seconds, dossier_url, note, replayed: !!replayed,
      }));
    });
  }
  if (principal.scopes.includes('missions:read')) {
    server.registerTool('kayros_get_decision', {
      description: 'Read an existing mission. Report simulated or degraded results explicitly. A completed verdict is advisory. Only human_decision records the actual arbitration.',
      annotations: { readOnlyHint: true },
      inputSchema: { mission_id: z.string().regex(/^msn_[A-Za-z0-9_-]+$/).max(160) },
    }, ({ mission_id }) => callApi({ method: 'GET', url: `/v1/public/missions/${mission_id}` },
      ({ mission_id, state, status, verdict, summary, risks, conditions, clarification_questions, llm, human_decision, dossier_url }) => ({
        mission_id, state, status, verdict, summary, risks, conditions, clarification_questions, llm, human_decision, dossier_url,
      })));
  }
  return server;
}
