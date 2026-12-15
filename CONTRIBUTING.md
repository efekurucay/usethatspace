# Contributing

Start with the [wiki](wiki/README.md). Open a focused issue for changes that affect stored data, permissions or the public agent interface. Give a synthetic reproduction, expected behavior and what a user can observe. Keep real workspaces, credentials, customer references and private screenshots out of issues and test data.

Use Node.js 22.18+ and install from the lockfile. Work in TypeScript with strict checking. Add a regression test that exercises the boundary you changed. For UI work verify mobile, desktop and read-only sharing. For persistence verify a second writer and a restart. Format touched source files with Prettier.

Before submitting, run the checks in the [README](README.md#development) and update the relevant wiki module. Include the user outcome, verification and known limitations in the pull request. Keep unrelated cleanup separate.
