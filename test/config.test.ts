import { describe, expect, it } from 'vitest'
import { parseConfig, passwordCommandFor, resolvePassword } from '../src/config.ts'

describe('parseConfig', () => {
  it('fills in the IMAPS defaults', () => {
    const config = parseConfig({ accounts: [{ name: 'kinora', host: 'imap.migadu.com', user: 'hello@kinora.dev' }] })
    expect(config.accounts[0]).toEqual({ name: 'kinora', host: 'imap.migadu.com', port: 993, secure: true, user: 'hello@kinora.dev' })
  })

  it('rejects duplicate account names', () => {
    const a = { name: 'x', host: 'h', user: 'u' }
    expect(() => parseConfig({ accounts: [a, a] })).toThrow(/unique/)
  })

  it('rejects an empty account list', () => {
    expect(() => parseConfig({ accounts: [] })).toThrow(/invalid config/)
  })
})

describe('password', () => {
  const account = { name: 'x', host: 'h', port: 993, secure: true, user: 'me@example.com' }

  it('reads the macOS Keychain by default', () => {
    expect(passwordCommandFor(account, 'darwin')).toEqual(['security', 'find-generic-password', '-s', 'facteur', '-a', 'me@example.com', '-w'])
  })

  it('needs a passwordCommand off macOS', () => {
    expect(() => passwordCommandFor(account, 'linux')).toThrow(/passwordCommand/)
  })

  it('takes the command output without its trailing newline', async () => {
    await expect(resolvePassword({ ...account, passwordCommand: ['printf', 's3cret\n'] })).resolves.toBe('s3cret')
  })

  it('never puts the command output in its error', async () => {
    const err: Error = await resolvePassword({ ...account, passwordCommand: ['sh', '-c', 'echo leaked; exit 1'] }).then(() => new Error('resolved'), e => e)
    expect(err.message).toContain('could not read the password')
    expect(err.message).not.toContain('leaked')
  })
})
