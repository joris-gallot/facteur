import type { Account } from './config.ts'
import type { MessageSummary, SearchCriteria } from './format.ts'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { resolvePassword } from './config.ts'
import { htmlToText, summarize, toSearchObject, truncate } from './format.ts'

// Never more than this of one message's source: past it, attachments are what is cut.
const MAX_SOURCE_BYTES = 15 * 1024 * 1024

export interface Folder {
  path: string
  specialUse?: string
  messages?: number
  unseen?: number
}

export interface Message extends MessageSummary {
  replyTo?: string[]
  references?: string[]
  attachments: { filename?: string, contentType: string, size: number }[]
  body: string
  truncated: boolean
}

export interface SearchResult {
  total: number
  messages: MessageSummary[]
}

// The only things facteur can do to a mailbox. Nothing here stores flags, moves, deletes or sends.
export interface MailReader {
  listFolders: (account: Account) => Promise<Folder[]>
  search: (account: Account, folder: string, criteria: SearchCriteria, limit: number) => Promise<SearchResult>
  read: (account: Account, folder: string, uid: number, maxChars: number) => Promise<Message | undefined>
  close: () => Promise<void>
}

export function createImapReader(): MailReader {
  const clients = new Map<string, Promise<ImapFlow>>()

  function connect(account: Account): Promise<ImapFlow> {
    const existing = clients.get(account.name)
    if (existing)
      return existing
    const pending = (async () => {
      const client = new ImapFlow({
        host: account.host,
        port: account.port,
        secure: account.secure,
        auth: { user: account.user, pass: await resolvePassword(account) },
        // stdout is the MCP channel: imapflow must not log there.
        logger: false,
        disableAutoIdle: true,
      })
      client.on('error', () => clients.delete(account.name))
      client.on('close', () => clients.delete(account.name))
      await client.connect()
      return client
    })()
    clients.set(account.name, pending)
    pending.catch(() => clients.delete(account.name))
    return pending
  }

  // EXAMINE, never SELECT: the server itself then refuses any change to the folder.
  async function withFolder<T>(account: Account, folder: string, fn: (client: ImapFlow) => Promise<T>): Promise<T> {
    const client = await connect(account)
    const lock = await client.getMailboxLock(folder, { readOnly: true })
    try {
      if (!client.mailbox || client.mailbox.readOnly !== true)
        throw new Error(`${folder} did not open read-only, refusing to go on`)
      return await fn(client)
    }
    finally {
      lock.release()
    }
  }

  return {
    async listFolders(account) {
      const client = await connect(account)
      const list = await client.list({ statusQuery: { messages: true, unseen: true } })
      return list
        .filter(f => !f.flags.has('\\Noselect'))
        .map(f => ({ path: f.path, specialUse: f.specialUse, messages: f.status?.messages, unseen: f.status?.unseen }))
    },

    search(account, folder, criteria, limit) {
      return withFolder(account, folder, async (client) => {
        const uids = (await client.search(toSearchObject(criteria), { uid: true })) || []
        // Highest UIDs are the latest arrivals.
        const latest = uids.sort((a, b) => a - b).slice(-limit)
        if (latest.length === 0)
          return { total: 0, messages: [] }
        const fetched = await client.fetchAll(latest.join(','), { uid: true, envelope: true, flags: true, internalDate: true, size: true }, { uid: true })
        const messages = fetched.map(summarize).sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
        return { total: uids.length, messages }
      })
    },

    read(account, folder, uid, maxChars) {
      return withFolder(account, folder, async (client) => {
        const m = await client.fetchOne(String(uid), { uid: true, envelope: true, flags: true, internalDate: true, size: true, source: { maxLength: MAX_SOURCE_BYTES } }, { uid: true })
        if (!m || !m.source)
          return undefined
        const parsed = await simpleParser(m.source, { skipImageLinks: true })
        const text = parsed.text?.trim() || (parsed.html ? htmlToText(parsed.html) : '')
        const body = truncate(text, maxChars)
        const references = typeof parsed.references === 'string' ? [parsed.references] : parsed.references
        const replyTo = parsed.replyTo?.value.map(a => a.address ?? a.name).filter((a): a is string => !!a)
        return {
          ...summarize(m),
          ...(replyTo?.length && { replyTo }),
          ...(references?.length && { references }),
          attachments: parsed.attachments.map(a => ({ filename: a.filename, contentType: a.contentType, size: a.size })),
          body: body.text,
          truncated: body.truncated || (m.size ?? 0) > MAX_SOURCE_BYTES,
        }
      })
    },

    async close() {
      const all = [...clients.values()]
      clients.clear()
      await Promise.allSettled(all.map(async p => (await p).logout()))
    },
  }
}
