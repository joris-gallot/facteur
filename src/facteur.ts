#!/usr/bin/env node
import process from 'node:process'
import { parseArgs } from 'node:util'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import pkg from '../package.json' with { type: 'json' }
import { defaultConfigPath, KEYCHAIN_SERVICE, loadConfig } from './config.ts'
import { createImapReader } from './mailbox.ts'
import { registerTools } from './tools.ts'

const USAGE = `facteur-mcp - read-only IMAP MCP server

Config: FACTEUR_CONFIG / --config <path> (default: ${defaultConfigPath()})
  { "accounts": [{ "name": "work", "host": "imap.example.com", "user": "me@example.com" }] }

Password: macOS Keychain by default
  security add-generic-password -s ${KEYCHAIN_SERVICE} -a me@example.com -w
or "passwordCommand": ["op", "read", "op://Private/imap/password"] on the account.`

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { config: { type: 'string' }, help: { type: 'boolean', short: 'h' } } })
  if (values.help) {
    process.stdout.write(`${USAGE}\n`)
    return
  }
  const config = await loadConfig(values.config ?? process.env.FACTEUR_CONFIG ?? defaultConfigPath())
  const reader = createImapReader()
  const server = new McpServer({ name: 'facteur', version: pkg.version })
  registerTools(server, config, reader)
  await server.connect(new StdioServerTransport())
  // stdout is the protocol channel; status goes to stderr.
  process.stderr.write(`facteur-mcp running (${config.accounts.map(a => a.name).join(', ')})\n`)

  const shutdown = () => void reader.close().finally(() => process.exit(0))
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
  process.stdin.on('close', shutdown)
}

main().catch((err) => {
  process.stderr.write(`facteur-mcp: ${err instanceof Error ? err.message : String(err)}\n`)
  process.exit(1)
})
