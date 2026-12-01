# Changelog

All notable changes to this project are documented here.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.0] - 2026-12-01

### Added

- `SubQSnap` client for the SubQ Snap Decisions API (`POST /v1/systemone`), with answer types inferred from questions.
- Question builders `q.noul`, `q.choice` and `q.score`.
- Convenience methods `decide`, `ask`, `gate`, `classify` and `rate`.
- `decisions.batch()` and `decisions.map()` with bounded concurrency and progress callbacks.
- Models API: `models.list()`, `models.retrieve()` and `models.listSnapModels()`.
- Client-side validation of all documented request limits.
- Automatic retries with exponential backoff and jitter for 429, 5xx, timeouts and network errors.
- Typed error classes for each status code.
- Image helpers for bytes, base64, data URLs, Blobs and URLs, plus `imageFromFile` in `subq-snap/node`.
- Answer helpers: `isYes`, `gateDecision`, `rankChoices`, `confidentChoice`, `scoreLevel`, `mostLikelyLevel` and `normalizedScore`.
- Usage tracking, `estimateCost`, request hooks, per-request timeouts and `AbortSignal` support.
- A client-wide concurrency cap with `maxConcurrentRequests`.
- A one-time warning for retired model IDs.

[Unreleased]: https://github.com/david4473/subq-snap/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/david4473/subq-snap/releases/tag/v0.1.0
