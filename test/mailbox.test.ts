import type { Account } from '../src/config.ts'
import { Buffer } from 'node:buffer'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createImapReader } from '../src/mailbox.ts'

// A fake server connection with only the read commands facteur may use: any other call fails.
const state = vi.hoisted(() => ({
  readOnly: true as boolean | undefined,
  locks: [] as { path: string, options: unknown }[],
  source: '',
  instances: 0,
}))

vi.mock('../src/config.ts', async importOriginal => ({
  ...await importOriginal<typeof import('../src/config.ts')>(),
  resolvePassword: async () => 'secret',
}))

vi.mock('imapflow', () => ({
  ImapFlow: class {
    mailbox: false | { path: string, readOnly?: boolean } = false
    constructor() {
      state.instances++
    }

    on() {}
    async connect() {}
    async logout() {}
    async list() {
      return [
        { path: 'INBOX', flags: new Set(), status: { messages: 2, unseen: 1 } },
        { path: '[Gmail]', flags: new Set(['\\Noselect']) },
        { path: 'Sent', specialUse: '\\Sent', flags: new Set(), status: { messages: 1, unseen: 0 } },
      ]
    }

    async getMailboxLock(path: string, options: unknown) {
      state.locks.push({ path, options })
      this.mailbox = { path, readOnly: state.readOnly }
      return { path, release: () => {} }
    }

    async search() {
      return [3, 1, 2]
    }

    async fetchAll(range: string) {
      return range.split(',').map(Number).map(uid => ({
        uid,
        envelope: { date: new Date(Date.UTC(2026, 11, uid)), subject: `m${uid}` },
        flags: new Set<string>(),
      }))
    }

    async fetchOne(uid: string) {
      return { uid: Number(uid), size: state.source.length, flags: new Set(['\\Seen']), source: Buffer.from(state.source) }
    }
  },
}))

const account: Account = { name: 'kinora', host: 'imap.migadu.com', port: 993, secure: true, user: 'hello@kinora.dev' }

beforeEach(() => {
  state.readOnly = true
  state.locks = []
  state.instances = 0
})

describe('imap reader', () => {
  it('opens every folder read-only', async () => {
    const reader = createImapReader()
    await reader.search(account, 'INBOX', {}, 10)
    await reader.read(account, 'Sent', 1, 1000).catch(() => {})
    expect(state.locks).toEqual([
      { path: 'INBOX', options: { readOnly: true } },
      { path: 'Sent', options: { readOnly: true } },
    ])
  })

  it('refuses a folder the server opened read-write', async () => {
    state.readOnly = false
    await expect(createImapReader().search(account, 'INBOX', {}, 10)).rejects.toThrow(/did not open read-only/)
  })

  it('refuses when the server does not say read-only', async () => {
    state.readOnly = undefined
    await expect(createImapReader().search(account, 'INBOX', {}, 10)).rejects.toThrow(/did not open read-only/)
  })

  it('reuses one connection per account', async () => {
    const reader = createImapReader()
    await reader.listFolders(account)
    await reader.search(account, 'INBOX', {}, 10)
    expect(state.instances).toBe(1)
  })

  it('lists selectable folders only', async () => {
    expect(await createImapReader().listFolders(account)).toEqual([
      { path: 'INBOX', specialUse: undefined, messages: 2, unseen: 1 },
      { path: 'Sent', specialUse: '\\Sent', messages: 1, unseen: 0 },
    ])
  })

  it('keeps the latest matches, newest first', async () => {
    const res = await createImapReader().search(account, 'INBOX', {}, 2)
    expect(res.total).toBe(3)
    expect(res.messages.map(m => m.uid)).toEqual([3, 2])
  })

  it('parses a message into text, headers and attachment names', async () => {
    state.source = [
      'From: Enrico <e@haiku.fr>',
      'To: hello@kinora.dev',
      'Subject: Re: kinora',
      'Message-ID: <a@haiku.fr>',
      'MIME-Version: 1.0',
      'Content-Type: multipart/mixed; boundary=b',
      '',
      '--b',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Hello Joris,</p><p>We will self-host.</p>',
      '--b',
      'Content-Type: application/pdf; name=quote.pdf',
      'Content-Disposition: attachment; filename=quote.pdf',
      'Content-Transfer-Encoding: base64',
      '',
      'JVBERi0=',
      '--b--',
      '',
    ].join('\r\n')
    const m = await createImapReader().read(account, 'INBOX', 5, 1000)
    expect(m).toMatchObject({ uid: 5, seen: true, truncated: false, attachments: [{ filename: 'quote.pdf', contentType: 'application/pdf', size: 5 }] })
    expect(m!.body).toContain('Hello Joris,')
    expect(m!.body).toContain('We will self-host.')
  })
})
