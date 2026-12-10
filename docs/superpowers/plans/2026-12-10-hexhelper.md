# HexHelper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship HexHelper, a single-screen HEX/DEC arithmetic and bit inspector, on GitHub Pages.

**Architecture:** Pure expression and conversion modules feed a native-input editor and a copyable results table. Keep the publishable site isolated in `site/`, and publish `main` with relative assets from the repository root via `index.html` and `site/`.

**Tech Stack:** Plain HTML, CSS, JavaScript ES modules, Node test runner, Chromium smoke tests, GitHub Pages.

**Spec:** `docs/superpowers/specs/2026-12-10-hexhelper-design.md`.

## Global Constraints

- No backend, sign-in, telemetry, or remote processing.
- Big Endian and Little Endian byte sequences for every available fixed-width representation.
- No eval, truncation disguised as conversion, or page reload.

## Review Focus

- A quotient that later becomes an integer stays exact: Task 1.
- Right-associated powers and signed bases have conventional precedence: Task 1.
- `FF` is 255 unsigned and −1 signed at width 8, not width 16: Task 2.
- Float32 tie rounding, negative zero, padding before endian reversal: Task 2.
- Token override survives independent edits but not replacement; mobile use is not blocked by overflow: Task 3.

### Task 1: Expression engine

**Files:** `site/engine.mjs`, `tests/engine.test.mjs`.
**Produces:** `tokenize(text)`, `evaluate(tokens, overrides = new Map()) -> {value: {n, d, approximate, negativeZero}, mode}`, `remapOverrides(oldText, text, oldTokens, tokens, overrides, edit?) -> Map`. Tokens use `{kind, text, start, end, bases}` and overrides map token start to `hex` or `dec`.

- [ ] Assert `evaluate(tokenize('(9007199254740993 / 2) * 2')).value.n === 9007199254740993n`, `-2**2 === -4`, and `2**3**2 === 512`; include radix, edit, and error tests.
- [ ] Run `node --test tests/engine.test.mjs`: RED without implementation.
- [ ] Implement a bounded lexer, precedence parser, and exact rational arithmetic.
- [ ] Run same command: all assertions pass.
- [ ] Commit `feat: evaluate mixed-base expressions exactly`.

### Task 2: Representation engine

**Files:** `site/inspect.mjs`, `tests/inspect.test.mjs`.
**Consumes:** evaluated result and mode from Task 1.
**Produces:** `inspect(result) -> {hex, dec, hexApprox, decApprox, rows}`. Row fields: `{label, width, detail, values: [{label,text,approximate?}], bits, be, le}`. Missing values use null or empty list.

- [ ] Assert 16-bit `0x1234` gives `12 34`/`34 12`; verify signed width, infinities, NaNs, negative zero, Float32 ties, 64-bit boundaries, and nonintegral results.
- [ ] Run `node --test tests/inspect.test.mjs`: RED without implementation.
- [ ] Implement positional display, width guards, endian serialization, direct ties-to-even rational-to-IEEE rounding, and bit interpretation.
- [ ] Run `node --test tests/*.test.mjs`: all passed.
- [ ] Commit `feat: inspect numbers and IEEE 754 byte layouts`.

### Task 3: Editor, UI and delivery

**Files:** `index.html`, `site/app.mjs`, `site/style.css`, `site/icon.svg`, `tests/browser.mjs`, `.nojekyll`, `README.md`.
**Consumes:** both modules above. **Produces:** static browser app and documented Pages URL.

- [ ] Browser test enters `0x1234`, asserts reversed bytes, clicks inline tokens, exercises keyboard, errors, copying, and mobile width.
- [ ] Run browser test against local HTTP root: RED without UI.
- [ ] Implement native input with an inline token-color mirror, automatic results, byte and bit table, accessible controls and hints, responsive dark inspector. Use textContent for user-facing values; no HTML interpolation of input.
- [ ] Run Node and browser suites against local root: all pass. Audit screenshots at desktop and mobile.
- [ ] Commit, obtain independent review, fix findings with regressions, create public `Fabio-Longo/HexHelper` and push `main`. Enable Pages from `main` at `/`, verify remote SHA, Pages build, same assets, and browser tests against the HTTPS deployment.
