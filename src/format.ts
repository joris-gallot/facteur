import type { MessageAddressObject, MessageEnvelopeObject, SearchObject } from 'imapflow'

export interface SearchCriteria {
  since?: string
  before?: string
  from?: string
  to?: string
  subject?: string
  text?: string
  unseen?: boolean
}

export function toSearchObject(c: SearchCriteria): SearchObject {
  const query: SearchObject = {}
  if (c.since)
    query.since = new Date(c.since)
  if (c.before)
    query.before = new Date(c.before)
  if (c.from)
    query.from = c.from
  if (c.to)
    query.to = c.to
  if (c.subject)
    query.subject = c.subject
  if (c.text)
    query.text = c.text
  if (c.unseen)
    query.seen = false
  if (Object.keys(query).length === 0)
    query.all = true
  return query
}

export function formatAddress(a: MessageAddressObject): string {
  if (a.name && a.address)
    return `${a.name} <${a.address}>`
  return a.address || a.name || ''
}

export function formatAddresses(list?: MessageAddressObject[]): string[] | undefined {
  const out = list?.map(formatAddress).filter(Boolean)
  return out?.length ? out : undefined
}

function iso(d?: Date | string): string | undefined {
  if (!d)
    return undefined
  const date = d instanceof Date ? d : new Date(d)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}

export interface MessageSummary {
  uid: number
  date?: string
  from?: string[]
  to?: string[]
  cc?: string[]
  subject?: string
  seen: boolean
  answered: boolean
  size?: number
  messageId?: string
  inReplyTo?: string
}

export function summarize(m: { uid: number, envelope?: MessageEnvelopeObject, flags?: Set<string>, internalDate?: Date | string, size?: number }): MessageSummary {
  const e = m.envelope
  return {
    uid: m.uid,
    date: iso(e?.date) ?? iso(m.internalDate),
    from: formatAddresses(e?.from),
    to: formatAddresses(e?.to),
    cc: formatAddresses(e?.cc),
    subject: e?.subject,
    seen: m.flags?.has('\\Seen') ?? false,
    answered: m.flags?.has('\\Answered') ?? false,
    size: m.size,
    messageId: e?.messageId,
    inReplyTo: e?.inReplyTo,
  }
}

// Fallback for a message mailparser gave no text for: crude, but enough for an agent to read.
export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, '\'')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

export function truncate(text: string, max: number): { text: string, truncated: boolean } {
  if (text.length <= max)
    return { text, truncated: false }
  return { text: text.slice(0, max), truncated: true }
}
