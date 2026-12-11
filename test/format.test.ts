import { describe, expect, it } from 'vitest'
import { htmlToText, summarize, toSearchObject, truncate } from '../src/format.ts'

describe('toSearchObject', () => {
  it('matches everything without filters', () => {
    expect(toSearchObject({})).toEqual({ all: true })
  })

  it('maps filters to IMAP search keys', () => {
    expect(toSearchObject({ since: '2026-12-01', from: 'enrico', unseen: true })).toEqual({
      since: new Date('2026-12-01'),
      from: 'enrico',
      seen: false,
    })
  })
})

describe('summarize', () => {
  it('formats addresses, flags and dates', () => {
    const s = summarize({
      uid: 42,
      envelope: { date: new Date('2026-12-02T10:00:00Z'), subject: 'Re: kinora', from: [{ name: 'Alistair', address: 'a@ground.news' }], to: [{ address: 'hello@kinora.dev' }] },
      flags: new Set(['\\Seen']),
      size: 1200,
    })
    expect(s).toMatchObject({ uid: 42, date: '2026-12-02T10:00:00.000Z', from: ['Alistair <a@ground.news>'], to: ['hello@kinora.dev'], seen: true, answered: false })
    expect(s.cc).toBeUndefined()
  })

  it('falls back to the internal date', () => {
    expect(summarize({ uid: 1, internalDate: '2026-12-03T08:00:00Z' }).date).toBe('2026-12-03T08:00:00.000Z')
  })
})

describe('htmlToText', () => {
  it('keeps the text and line breaks, drops styles and tags', () => {
    const html = '<html><head><style>p{color:red}</style></head><body><p>Hi&nbsp;Joris,</p><div>Thanks &amp; <b>bye</b><br>E.</div></body></html>'
    expect(htmlToText(html)).toBe('Hi Joris,\nThanks & bye\nE.')
  })
})

describe('truncate', () => {
  it('cuts past the limit and says so', () => {
    expect(truncate('abcdef', 3)).toEqual({ text: 'abc', truncated: true })
    expect(truncate('abc', 3)).toEqual({ text: 'abc', truncated: false })
  })
})
