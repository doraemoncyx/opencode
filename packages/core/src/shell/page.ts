import { Effect } from "effect"
import { decodeShellOutput } from "@opencode/util/encoding"

// Fork-only: paging and tail decoding for captured command output that may be GB18030. Kept out of
// `shell.ts` so an upstream rewrite of `Shell.output` needs at most a one-call adapter instead of a
// re-merge of this logic.

/** Reads up to `length` bytes from `start`; a missing or shorter file yields an empty/partial buffer. */
export type ReadRange = (start: number, length: number) => Effect.Effect<Buffer>

/** Bytes the caller already read, so one page never fetches the same range twice. */
export type Window = { readonly offset: number; readonly bytes: Uint8Array }

const windowed = (read: ReadRange, window: Window): ReadRange => (from, length) =>
  from >= window.offset && from + length <= window.offset + window.bytes.length
    ? Effect.succeed(Buffer.from(window.bytes.subarray(from - window.offset, from - window.offset + length)))
    : read(from, length)

// GB18030 is not self-synchronizing: a page that starts inside a multi-byte character would decode
// misaligned. Page starts are therefore snapped back to a byte that cannot be a GBK trail byte (ASCII
// controls and DEL are single-byte in both UTF-8 and GBK).
const boundaryBefore = (read: ReadRange, start: number) =>
  Effect.gen(function* () {
    if (start <= 0) return 0
    // Three bytes before the page cover any character straddling it, so the usual case stays one read.
    const edge = Math.max(0, start - 3)
    const near = yield* read(edge, start - edge)
    for (let index = near.length - 1; index >= 0; index -= 1) {
      const byte = near[index]!
      if (byte <= 0x3f || byte === 0x7f) return edge + index
    }
    const window = 64 * 1024
    let end = start
    while (true) {
      const from = Math.max(0, end - window)
      const bytes = yield* read(from, end - from)
      if (bytes.length === 0) return 0
      for (let index = bytes.length - 1; index >= 0; index -= 1) {
        const byte = bytes[index]!
        if (byte <= 0x3f || byte === 0x7f) return from + index
      }
      if (from === 0) return 0
      end = from
    }
  })

// Moves past UTF-8 continuation bytes (at most 3) so a byte cut never splits a character.
const boundaryAfter = (bytes: Uint8Array, offset: number) => {
  const limit = Math.min(bytes.length, offset + 3)
  for (let index = offset; index < limit; index++) if ((bytes[index]! & 0xc0) !== 0x80) return index
  return limit
}

/** A captured window decoded line by line, from the character boundary at or after `start`. */
export const decodeWindow = (bytes: Uint8Array, start: number) =>
  decodeShellOutput(bytes.subarray(boundaryAfter(bytes, start))).text

/**
 * One page of captured output, starting at `start` and covering about `limit` bytes of a `size`-byte file.
 * The already-delivered prefix is dropped after decoding, and a character straddling an edge is left whole:
 * a page never splits one, so the reported cursor lands on a character boundary and the next page rereads
 * what this one left out. When the page would otherwise be empty because one character outgrows `limit`,
 * that character is completed instead, so a caller always makes progress. A running command holds a
 * character cut off at the current end; an ended one decodes it now, since no later page will complete it.
 */
export const outputPage = (
  read: ReadRange,
  window: Window,
  start: number,
  size: number,
  limit: number,
  running: boolean,
) =>
  Effect.gen(function* () {
    if (limit <= 0) return { output: "", cursor: start }
    const serve = windowed(read, window)
    const from = yield* boundaryBefore(serve, start)
    const bytes = yield* serve(from, Math.min(size, start + limit + 4) - from)
    const skip = start - from
    const decode = (end: number) => {
      const cut = Math.min(end, bytes.length)
      return decodeShellOutput(bytes.subarray(0, cut), skip, !running && from + cut === size)
    }
    const page = decode(skip + limit)
    if (page.consumed > skip) return { output: page.text, cursor: Math.max(start, from + page.consumed) }
    // One character outgrew the page: complete it rather than return nothing and stall the cursor.
    for (let extra = 1; extra <= 4; extra++) {
      const widened = decode(skip + limit + extra)
      if (widened.consumed > skip) return { output: widened.text, cursor: Math.max(start, from + widened.consumed) }
    }
    return { output: page.text, cursor: Math.max(start, from + page.consumed) }
  })
