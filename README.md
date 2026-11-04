# OpenCorax CLI

A TypeScript-first terminal interface prototype for an npm-installed coding assistant.

## Run locally

Requires Node.js 22.5 or later.

```sh
npm install
npm test
npm start
```

Or launch the built executable directly:

```sh
node dist/cli.js
```

## Try it

- Type a message to see the current prototype status.
- Enter `/help` to list commands, or `/exit` to quit.
- Enter `/pwd` to see the working directory.
- Enter `/status` to see which integrations are connected.
- Enter `/ccs` to refresh CC Switch status.
- Enter `/providers` to list providers stored by CC Switch.
- Enter `/models` to list configured model IDs and the CC Switch catalog.
- Enter `/models <provider>` to filter models by provider name or app type.
- Enter `/use <model-id>` to change the current provider's model.
- Enter `/provider <name>` to switch the current provider.
- Enter `/config` to show a safe configuration summary; `/config model ...` and `/config provider ...` update it.
- Enter `/login` for CCS login/configuration guidance. Credentials remain managed by CCS.

When CC Switch is installed, OpenCorax reads its local SQLite database in read-only mode. It reports active providers by app type and lists model IDs configured by those providers. API keys and other secret values are never printed. If CC Switch is not installed or its database cannot be read, the CLI reports that state and remains usable.

## Model requests

When a current Claude or Codex provider in CC Switch has a usable endpoint and credential, normal messages are sent to that provider. Anthropic Messages, OpenAI Responses, and OpenAI-compatible Chat Completions are supported. Requests currently return the complete response rather than streaming tokens. If no usable provider is configured, the CLI reports the problem and suggests checking `/ccs` and `/providers`.

## npm package

The package exposes the `corax` command. To prepare a release, update the version and publish the built package:

```sh
npm version patch
npm publish
```

This package has not been published. Its name may need to change if it is already in use on npm.

## Git

The local repository uses the `main` branch. Run `git status` to review work and `git log --oneline` to see commits.
