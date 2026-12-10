# Compact HexHelper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the large inspector with an input-first UI and per-type byte-stream interpretations.

**Architecture:** Keep the existing parser/editor. Build byte blocks and typed decimal/hex cells in `site/inspect.mjs`; render a summary and responsive cards in `site/app.mjs`, `index.html`, and `site/style.css`.

**Tech Stack:** Browser-native HTML, CSS, ES modules; Node tests and Chromium CDP; GitHub Pages.

**Spec:** The approved compact-inspector revision below supersedes the original display layout and HEX inspection mode in `../specs/2026-12-10-hexhelper-design.md`.

## Global Constraints

- A single editor line and `?` popup, then one-line `HEX LE`, `HEX BE`, `DEC` summary, then mini-tables. No explanatory text on the main surface.
- Separate Int8/16/32/64 and Float32/64 tables with Big Endian and Little Endian visible at once; each block is its own row. Preserve signed and unsigned values when they differ, and make bits available without adding a persistent column.
- HEX mode: take the original byte order (left to right), split into consecutive blocks at each type width, and interpret each block both ways as decimal values. Pad odd nibbles on the left for the whole byte stream and zero-extend the high bits of each partial block. Do not reverse the whole stream before slicing. Keep explicit leading bytes on unmodified single HEX literals. Use a minimal whole-byte two’s complement pattern for negative integral results.
- DEC mode: encode fitting integers and rounded IEEE 754 floats as HEX at each width. Do not present truncation as a fitting integer; fractional summaries show Float64 BE/LE bytes. Copy exact displayed values with no whitespace inside HEX strings.

## Review Focus

- Odd nibble input, partial final chunks, and zero extension for both orders.
- Whole-stream reversal vs per-chunk byte interpretation.
- Multiple independent Float32 and Float64 values from one stream, including signed zero, with no integer coercion.
- Significant leading zero bytes in a literal; signed/unsigned display and negative arithmetic.
- Popup keyboard handling, clipboard, usefulness on a narrow screen, and existing undo/token behavior.

### Task 1: Byte-block model

- [ ] Add `inspectCompact(result, {hexDigits = 0} = {}) -> {be,le,dec,decApprox,summaryKind,tables}`. Each table returns `{label,width,rows}`; a row returns `{offset,be,le,bitsBE,bitsLE}` with BE/LE arrays of `{text,approximate?,unsignedOnly?}`.
- [ ] Before coding, run tests asserting Int32 LE `[-1724791800,40]` and BE `[147075481,40]` for `8C4319928`; multiple float blocks; DEC HEX outputs; leading zeros.
- [ ] Pass all Node tests and commit the tested model.

### Task 2: Compact UI and publication

- [ ] Update Chromium smoke tests first for summary values, per-block tables, exact clipboard text, overflow and help popup. Watch the old UI fail.
- [ ] Render the approved layout from the model with native controls, visible focus, and responsive tables. Keep examples and help behind `?`.
- [ ] Pass Node and Chromium tests, independently review, resolve blockers and publish. Verify the matching Pages build commit and rerun Chromium against the public URL.
