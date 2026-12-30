/**
 * Precloak MCP connector — entry point.
 *
 *   PRECLOAK_MCP_TOKEN=... npm run mcp
 *
 * Deploy this behind HTTPS (Render, Fly, a VPS) and add the resulting
 * https://your-host/mcp URL as a custom connector in Claude.
 */

import 'dotenv/config';
import { createMcpApp } from './app.ts';
import { readConfig } from './config.ts';

const PORT = Number(process.env.PORT) || 8787;

try {
  const config = readConfig();
  const app = createMcpApp(config);

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Precloak MCP connector listening on http://0.0.0.0:${PORT}`);
    console.log(`  endpoint:  POST /mcp`);
    console.log(`  health:    GET  /health`);
    console.log(`  auth:      ${config.token ? 'bearer token required' : 'DISABLED (allow-anon)'}`);
    console.log(`  style:     ${config.style}`);
    console.log(`  rules:     ${config.terms.length} terms, ${config.identifiers.length} ids, ${config.blocklist.length} blocked`);
  });
} catch (error) {
  console.error('Precloak MCP connector failed to start:', error instanceof Error ? error.message : error);
  process.exit(1);
}
