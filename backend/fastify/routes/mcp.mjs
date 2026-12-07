import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createDeveloperPortalMcpServer } from '../lib/developer-portal-mcp.mjs';
import { createCommitteeMcpServer } from '../lib/committee-mcp.mjs';

const committeePath = '/v1/public/mcp';

function jsonRpcError(reply, statusCode, message, id = null) {
  return reply.code(statusCode).type('application/json').send({
    jsonrpc: '2.0',
    error: { code: statusCode === 401 ? -32001 : statusCode === 403 ? -32003 : -32603, message },
    id,
  });
}

export default async function mcpRoutes(app) {
  app.decorateRequest('mcpPrincipal', null);

  app.addHook('preHandler', async (req, reply) => {
    const origin = String(req.headers.origin || '').trim();
    const allowedOrigins = app.kayrosContext.MCP_ALLOWED_ORIGINS || [];
    if (origin && !allowedOrigins.includes(origin)) {
      return jsonRpcError(reply, 403, 'origine MCP non autorisée', req.body?.id ?? null);
    }

    try {
      const authorization = req.headers.authorization || '';
      if (req.routeOptions.url === committeePath) {
        if (!authorization.startsWith('Bearer ')) return jsonRpcError(reply, 401, 'jeton Bearer requis', req.body?.id ?? null);
        req.mcpPrincipal = await app.kayrosContext.apiKeys.authenticate(authorization.slice(7).trim());
      } else {
        req.mcpPrincipal = app.kayrosContext.mcpClients.authenticate(authorization);
      }
    } catch (error) {
      return jsonRpcError(reply, error.statusCode || 401, error.message, req.body?.id ?? null);
    }
  });

  const handlePost = async (req, reply) => {
    const principal = req.mcpPrincipal;
    const clientId = principal.clientId || principal.keyId;
    const method = String(req.body?.method || 'unknown');
    await app.kayrosContext.journal?.({
      type: 'mcp.request',
      clientId,
      tenantId: principal.tenantId,
      method,
    });

    const server = req.routeOptions.url === committeePath
      ? createCommitteeMcpServer({ app, principal, authorization: req.headers.authorization })
      : createDeveloperPortalMcpServer({ ctx: app.kayrosContext, principal });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });

    try {
      await server.connect(transport);
      reply.hijack();
      await transport.handleRequest(req.raw, reply.raw, req.body);
    } catch (error) {
      app.log.error({ err: error, clientId, method }, 'MCP request failed');
      if (!reply.raw.headersSent) {
        reply.raw.statusCode = 500;
        reply.raw.setHeader('content-type', 'application/json');
        reply.raw.end(JSON.stringify({
          jsonrpc: '2.0', error: { code: -32603, message: 'Internal MCP error' }, id: req.body?.id ?? null,
        }));
      }
    } finally {
      await transport.close().catch(() => {});
      await server.close().catch(() => {});
    }
    return reply;
  };

  const methodNotAllowed = async (_req, reply) => reply
    .header('allow', 'POST')
    .code(405)
    .send({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed' }, id: null });

  for (const path of ['/mcp', committeePath]) {
    app.post(path, {
      config: { rateLimit: { max: app.kayrosContext.MCP_RATE_LIMIT || 60, timeWindow: '1 minute' } },
    }, handlePost);
    app.get(path, methodNotAllowed);
    app.delete(path, methodNotAllowed);
  }
}
