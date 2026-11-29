# Changelog

All notable changes to this project are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.0.1] - 2026-11-29

No changes to the library code.

### Changed

- Releases are now published from GitHub Actions via npm trusted publishing and include a provenance attestation, so you can verify that a release was built from this repository (`npm audit signatures`).

## [1.0.0] - 2026-11-29

First public release.

### Added

- `Cache` class and `createCache()` with stale-while-revalidate semantics (`freshFor`, `maxAge`).
- `getOrResolve()` with async resolvers, request deduplication and background revalidation.
- `getOrResolveSync()` and `memoizeSync()` for synchronous code.
- `memoize()` to wrap functions with a cache.
- Stale-if-error: failed background revalidations keep the stale value and call `onError`.
- LRU eviction via `maxEntries`.
- `resolverTimeout` and an `AbortSignal` passed to resolvers.
- Hooks `onError`, `onRevalidate` and `onEvict`.
- `get`, `getMany`, `peek`, `has`, `set`, `setMany`, `refresh`, `delete`, `clear`, `prune`, `size`, `stats()`.
- Optional `sweepInterval` that never keeps the Node.js process alive.
- `dispose()` and `Symbol.dispose` support.
- Durations as milliseconds or `Temporal.Duration`.
- Injectable clock (`now`) and debug logging (`debug`, `name`, `logFn`).
- Generated TypeScript declarations.

[Unreleased]: https://github.com/EduardDopler/cache-miyc/compare/v1.0.1...HEAD
[1.0.1]: https://github.com/EduardDopler/cache-miyc/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/EduardDopler/cache-miyc/releases/tag/v1.0.0
