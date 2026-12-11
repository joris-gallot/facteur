import type { Config } from '../src/config.ts'
import type { MailReader } from '../src/mailbox.ts'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { describe, expect, it, vi } from 'vitest'
import { registerTools } from '../src/tools.ts'

const config: Config = {
  accounts: [
    { name: 'kinora', host: 'imap.migadu.com', port: 993, secure: true, user: 'hello@kinora.dev' },
    { name: 'reviu', host: 'imap.migadu.com', port: 993, secure: true, user: 'hello@reviu.dev' },
  ],
}

function fakeReader(over: Partial<MailReader> = {}): MailReader {
  return {
    listFolders: vi.fn(async () => [{ path: 'INBOX', messages: 3, unseen: 1 }, { path: 'Sent', specialUse: '\\Sent', messages: 2, unseen: 0 }]),
    search: vi.fn(async () => ({ total: 1, messages: [{ uid: 7, subject: 'hello', seen: false, answered: false }] })),
    read: vi.fn(async () => ({ uid: 7, subject: 'hello', seen: true, answered: false, attachments: [], body: 'hi', truncated: false })),
    close: vi.fn(async () => {}),
    ...over,
  }
}

async function connect(reader: MailReader) {
  const server = new McpServer({ name: 'facteur', version: '0.0.0' })
  registerTools(server, config, reader)
  const [a, b] = InMemoryTransport.createLinkedPair()
  const client = new Client({ name: 'test', version: '0.0.0' })
  await Promise.all([server.connect(a), client.connect(b)])
  return async (name: string, args: Record<string, unknown> = {}) => {
    const res = await client.callTool({ name, arguments: args }) as { content: { text: string }[], isError?: boolean }
    const text = res.content[0]!.text
    return res.isError ? { error: text } : JSON.parse(text)
  }
}

describe('tools', () => {
  it('exposes only read tools, all marked read-only', async () => {
    const server = new McpServer({ name: 'facteur', version: '0.0.0' })
    registerTools(server, config, fakeReader())
    const [a, b] = InMemoryTransport.createLinkedPair()
    const client = new Client({ name: 'test', version: '0.0.0' })
    await Promise.all([server.connect(a), client.connect(b)])
    const { tools } = await client.listTools()
    expect(tools.map(t => t.name).sort()).toEqual(['list_accounts', 'list_folders', 'read_message', 'search_messages'])
    expect(tools.every(t => t.annotations?.readOnlyHint === true && t.annotations?.destructiveHint === false)).toBe(true)
  })

  it('lists accounts without their connection details', async () => {
    const call = await connect(fakeReader())
    expect(await call('list_accounts')).toEqual({ accounts: [{ name: 'kinora', user: 'hello@kinora.dev' }, { name: 'reviu', user: 'hello@reviu.dev' }] })
  })

  it('searches INBOX with the default limit', async () => {
    const reader = fakeReader()
    const call = await connect(reader)
    const res = await call('search_messages', { account: 'kinora', from: 'enrico' })
    expect(res).toEqual({ folder: 'INBOX', total: 1, messages: [{ uid: 7, subject: 'hello', seen: false, answered: false }] })
    expect(reader.search).toHaveBeenCalledWith(config.accounts[0], 'INBOX', { from: 'enrico' }, 20)
  })

  it('rejects a date it cannot parse', async () => {
    const call = await connect(fakeReader())
    const res = await call('search_messages', { account: 'kinora', since: 'last week' })
    expect(res.error).toMatch(/expected a date/)
  })

  it('names the accounts when one is unknown', async () => {
    const call = await connect(fakeReader())
    expect(await call('list_folders', { account: 'nope' })).toEqual({ error: 'facteur: unknown account "nope" (accounts: kinora, reviu)' })
  })

  it('reads a message from the given folder', async () => {
    const reader = fakeReader()
    const call = await connect(reader)
    const res = await call('read_message', { account: 'reviu', folder: 'Sent', uid: 7 })
    expect(res).toMatchObject({ folder: 'Sent', uid: 7, body: 'hi' })
    expect(reader.read).toHaveBeenCalledWith(config.accounts[1], 'Sent', 7, 20_000)
  })

  it('reports a missing uid as an error', async () => {
    const call = await connect(fakeReader({ read: vi.fn(async () => undefined) }))
    expect(await call('read_message', { account: 'kinora', uid: 99 })).toEqual({ error: 'facteur: no message with uid 99 in INBOX' })
  })

  it('turns reader failures into tool errors', async () => {
    const call = await connect(fakeReader({ listFolders: vi.fn(async () => Promise.reject(new Error('auth failed'))) }))
    expect(await call('list_folders', { account: 'kinora' })).toEqual({ error: 'facteur: auth failed' })
  })
})
