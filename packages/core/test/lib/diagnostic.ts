import type { Tool } from "@opencode/core/tool"

/**
 * The text of a Code Mode failure, with psychoscript's rendering of the failing source site normalized
 * away: 0.3.0 ends the message with `(line 1, col 8)`, while 0.9.0 prefixes `Error: ` and appends a
 * `\n    at <program>:1:8` stack line. The host parses that message and appends its own remedy, so the
 * tests that pin the remedy must not pin one dependency version's wording.
 */
export const failureText = (content: Tool.Result["content"]) => {
  if (typeof content === "string" || content === undefined) throw new Error(`expected one text block, got ${content}`)
  const [block] = content
  if (content.length !== 1 || block?.type !== "text") throw new Error(`expected one text block, got ${content.length}`)
  return block.text
    .replace(/^Error: /, "")
    .replace(/\n {4}at <program>:\d+:\d+(?=\n|$)/, "")
    .replace(/ \(line \d+, col \d+\)(?=\n|$)/, "")
}
