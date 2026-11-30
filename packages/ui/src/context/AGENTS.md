# UI context

`marked-parser.tsx` is upstream-owned. The fork adds only `\[...\]` display math: `inlineBracketMathRegex` plus one `inlineBracketKatex` extension in the `mathExtension` list.

When merging `upstream/dev`, take upstream's `createMarkdownParser`, `codeExtension`, `renderFenceMath`, and `mathExtension` verbatim. Re-add the bracket extension as one self-contained object; do not restore the old `markdownMath` renderer object.

`marked-base.tsx` carries one fork block beside the `link` renderer: the `tokenizer.del` override, which defers to marked only for a double tilde so the single `~` in a range such as `0.7~1.0 s` stays text instead of opening a `<del>` span. Take upstream's `createMarkdownBase` verbatim and re-add that `tokenizer` key; `marked-base.test.ts` fails if it goes missing.
