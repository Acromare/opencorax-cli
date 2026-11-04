# OpenCorax CLI

A TypeScript-first terminal interface prototype for an npm-installed coding assistant.

## Run locally

Requires Node.js 20 or later.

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

When CC Switch is installed, OpenCorax reads its local SQLite database in read-only mode. It reports active providers by app type and lists model IDs configured by those providers. API keys and other secret values are never printed. If CC Switch is not installed or its database cannot be read, the CLI reports that state and remains usable.

## npm package

The package exposes the `corax` command. To prepare a release, update the version and publish the built package:

```sh
npm version patch
npm publish
```

This package has not been published. Its name may need to change if it is already in use on npm.

## Git

The local repository uses the `main` branch. Run `git status` to review work and `git log --oneline` to see commits.
