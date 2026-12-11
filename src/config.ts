import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { z } from 'zod'

const run = promisify(execFile)

export const KEYCHAIN_SERVICE = 'facteur'

const accountSchema = z.object({
  name: z.string().regex(/^[\w-]+$/, 'letters, digits, _ and - only'),
  host: z.string().min(1),
  port: z.number().int().positive().default(993),
  // false: plain connection upgraded with STARTTLS (port 143).
  secure: z.boolean().default(true),
  user: z.string().min(1),
  // Program printing the password on stdout, as argv. Default: the macOS Keychain.
  passwordCommand: z.array(z.string()).min(1).optional(),
})

const configSchema = z.object({
  accounts: z.array(accountSchema).min(1),
}).refine(c => new Set(c.accounts.map(a => a.name)).size === c.accounts.length, 'account names must be unique')

export type Account = z.infer<typeof accountSchema>
export type Config = z.infer<typeof configSchema>

export function defaultConfigPath(): string {
  const base = process.env.XDG_CONFIG_HOME || join(homedir(), '.config')
  return join(base, 'facteur', 'config.json')
}

export function parseConfig(raw: unknown): Config {
  const result = configSchema.safeParse(raw)
  if (!result.success)
    throw new Error(`invalid config: ${z.prettifyError(result.error)}`)
  return result.data
}

export async function loadConfig(path: string): Promise<Config> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  }
  catch {
    throw new Error(`no config at ${path} (see the README for its format)`)
  }
  try {
    return parseConfig(JSON.parse(text))
  }
  catch (err) {
    throw new Error(`${path}: ${err instanceof Error ? err.message : String(err)}`)
  }
}

export function passwordCommandFor(account: Account, platform: NodeJS.Platform = process.platform): string[] {
  if (account.passwordCommand)
    return account.passwordCommand
  if (platform === 'darwin')
    return ['security', 'find-generic-password', '-s', KEYCHAIN_SERVICE, '-a', account.user, '-w']
  throw new Error(`account "${account.name}": set passwordCommand (the Keychain default only exists on macOS)`)
}

export async function resolvePassword(account: Account): Promise<string> {
  const [cmd, ...args] = passwordCommandFor(account)
  try {
    const { stdout } = await run(cmd!, args, { timeout: 15_000 })
    const password = stdout.replace(/\r?\n$/, '')
    if (!password)
      throw new Error('empty output')
    return password
  }
  // The command's own error can echo its arguments, never the password: keep the message short anyway.
  catch {
    throw new Error(`account "${account.name}": could not read the password with \`${cmd}\``)
  }
}
