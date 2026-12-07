import { it } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { bearer, buildTestApp, registerComex } from './test-helpers.mjs';

it('resumes one committee mission across MCP connections and reads the human arbitration', async (t) => {
  const { app, ctx } = await buildTestApp({}, { console: true });
  t.after(() => app.close());
  await registerComex(ctx);
  const session = await bearer(ctx, 'comex@test.local', 'secret1234');
  async function consolePost(path, payload) {
    const res = await app.inject({ method: 'POST', url: '/v1/console/' + path, headers: { authorization: 'Bearer ' + session }, payload });
    assert.ok(res.statusCode < 300, res.body);
    return res.json();
  }
  const { session: room } = await consolePost('sessions', { name: 'Pilote', active_agents: ['cfo', 'cto'] });
  const key = await consolePost('integrations/keys', { name: 'Chat pilote', collective_ids: [room.session_id] });
  const url = new URL('/v1/public/mcp', await app.listen({ host: '127.0.0.1', port: 0 }));
  async function connect(token) {
    const client = new Client({ name: 'pilot-test', version: '1' });
    await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer ' + token } } }));
    return client;
  }
  const chat = await connect(key.token);
  const tools = await chat.listTools();
  assert.deepEqual(tools.tools.map(tool => tool.name).sort(), ['kayros_get_decision', 'kayros_list_committees', 'kayros_submit_decision']);
  const committees = await chat.callTool({ name: 'kayros_list_committees', arguments: {} });
  assert.deepEqual(committees.structuredContent.committees.map(item => item.id), [room.session_id]);
  const submission = { collective_id: room.session_id, question: 'Accorder la remise ?', request_id: 'turn-1', profile: 'demo' };
  const start = await chat.callTool({ name: 'kayros_submit_decision', arguments: submission });
  assert.ok(start.structuredContent.eta_seconds >= 0);
  const { mission_id } = start.structuredContent;
  await chat.close();

  const resumed = await connect(key.token);
  try {
    const replay = await resumed.callTool({ name: 'kayros_submit_decision', arguments: submission });
    assert.equal(replay.structuredContent.mission_id, mission_id);
    assert.equal(replay.structuredContent.replayed, true);
    const conflict = await resumed.callTool({ name: 'kayros_submit_decision', arguments: { ...submission, question: 'Autre décision ?' } });
    assert.equal(conflict.isError, true);
    assert.equal(JSON.parse(conflict.content[0].text).status, 409);

    await ctx.hybridGateway.idle();
    const getDecision = async () => (await resumed.callTool({ name: 'kayros_get_decision', arguments: { mission_id } })).structuredContent;
    const done = await getDecision();
    assert.equal(done.state, 'completed');
    assert.equal(done.llm.simulated, true);
    assert.ok(done.verdict);
    assert.equal(done.human_decision, null);
    const thread = new URLSearchParams(new URL(done.dossier_url).hash.split('?')[1]).get('thread');
    await consolePost(`threads/${thread}/arbitrate`, { action: 'accept_consensus' });
    const decided = await getDecision();
    assert.equal(decided.state, 'arbitrated');
    assert.equal(decided.human_decision.action, 'accept_consensus');

    const readerKey = await consolePost('integrations/keys', { name: 'Autre comité', collective_ids: ['other_room'], scopes: ['missions:read'] });
    const reader = await connect(readerKey.token);
    try {
      assert.deepEqual((await reader.listTools()).tools.map(tool => tool.name), ['kayros_get_decision']);
      const inaccessible = await reader.callTool({ name: 'kayros_get_decision', arguments: { mission_id } });
      assert.equal(inaccessible.isError, true);
      assert.equal(JSON.parse(inaccessible.content[0].text).status, 404);
    } finally { await reader.close(); }
  } finally { await resumed.close(); }
});
