# ADR 0002: Edit XLSX files in place

* Status: accepted
* Date: 2026-12-21

## Context

Operators' spreadsheets carry formatting, conditional formatting, filters
and extra sheets. Full spreadsheet libraries rewrite the whole package on
save and lose some of these features.

## Decision

`App\Spreadsheet\Workbook` opens the package with ZipArchive, edits only the
first worksheet XML through DOM, and copies every other part byte for byte.
It is a port of the legacy `xlsx-lite.js`.

## Consequences

* Output files look exactly like the input plus the new values.
* Only inline strings are written; formulas in output columns are replaced.
