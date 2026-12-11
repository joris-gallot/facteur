# facteur

Read-only IMAP MCP server. Lets your coding agent search and read your mail, and nothing else: it cannot send, move, delete, or even mark a message as read.

## Setup

Describe your accounts in `~/.config/facteur/config.json` (or point `FACTEUR_CONFIG` / `--config` elsewhere):

```json
{
  "accounts": [
    { "name": "work", "host": "imap.example.com", "user": "me@example.com" }
  ]
}
```

`port` defaults to 993 and `secure` to `true` (IMAPS). Set `"secure": false` with port 143 for STARTTLS.

The password is never written in the config. On macOS facteur reads it from the Keychain (service `facteur`, account = `user`):

```sh
security add-generic-password -s facteur -a me@example.com -w
```

Elsewhere, or to use another secret store, give the account a `passwordCommand` printing it on stdout, such as `["op", "read", "op://Private/imap/password"]`.

Then add it to your agent:

```json
{
  "mcpServers": {
    "facteur": { "command": "npx", "args": ["-y", "facteur-mcp"] }
  }
}
```

With Claude Code: `claude mcp add facteur -- npx -y facteur-mcp`.

## Tools

- `list_accounts`: the configured accounts.
- `list_folders`: an account's folders, with message and unseen counts and their special use (`\Sent`, `\Junk`...).
- `search_messages`: one folder, newest first, filtered by date, from, to, subject, text or unseen. Headers only.
- `read_message`: one message by uid: headers, plain-text body (capped), attachment names.

## Read-only

Folders are opened with `EXAMINE`, so the server itself refuses any change, and facteur stops if a server does not confirm the folder is read-only. Bodies are fetched with `BODY.PEEK`. There is no SMTP code in the package.

Mail is written by anyone who can email you. Treat what the agent reads as untrusted input, and be careful about which other tools you give the same agent.

## License

MIT
