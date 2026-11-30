import { describe, expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Mcp } from "@opencode/core/mcp/index"
import { Duration, Effect, Layer } from "effect"
import { tmpdirScoped } from "../fixture/tmpdir"
import { testEffect } from "../lib/effect"
import { stdio, world } from "./harness"

const it = testEffect(Layer.empty)

// Fork: a connected server that goes idle is released (its process closes) while its catalogues stay readable, and the
// next live interaction reconnects in place. The release is a real process exit, so the tests wait it out on the wall
// clock, well past the sweep interval.
const idle = { idleTimeout: Duration.millis(300), idleSweepInterval: Duration.millis(100) }

/** How many processes the fixture started: each appends its pid to the file. */
const spawnCount = (file: string) =>
  Effect.tryPromise({
    try: () => fs.readFile(file, "utf8"),
    catch: () => new Error("no pid file yet"),
  }).pipe(
    Effect.map((text) => text.split("\n").filter((line) => line.length > 0).length),
    Effect.orElseSucceed(() => 0),
  )

const pastIdle = Effect.promise(() => Bun.sleep(1_500))

const open = (pids: string) =>
  Effect.gen(function* () {
    const places = yield* world
    return yield* places.open({
      servers: { fixture: stdio({ era: "modern" }, { pids }) },
      mcp: Mcp.configured(idle),
    })
  })

describe("MCP idle release", () => {
  it.live(
    "releases an idle server and reconnects on the next live use",
    () =>
      Effect.gen(function* () {
        const pids = path.join((yield* tmpdirScoped()).path, "pids")
        const place = yield* open(pids)
        yield* place.settled("fixture")
        expect((yield* place.mcp.tools()).map((tool) => tool.name)).toContain("echo")
        expect(yield* spawnCount(pids)).toBe(1)

        // No live interaction past the idle window: the process is released while the catalogue it listed stays
        // available to the tool registry and to context assembly.
        yield* pastIdle
        expect((yield* place.mcp.tools()).map((tool) => tool.name)).toContain("echo")
        expect((yield* place.mcp.prompts()).map((prompt) => prompt.name)).toEqual(["greet"])
        expect(yield* place.mcp.instructions()).toEqual([
          { server: Mcp.ServerName.make("fixture"), instructions: "Use the fixture tools." },
        ])
        expect(yield* spawnCount(pids)).toBe(1)

        // The next live use reconnects on demand instead of waiting for a Location reboot.
        const result = yield* place.mcp.prompt({
          server: Mcp.ServerName.make("fixture"),
          name: "greet",
          args: { name: "Effect" },
        })
        expect(result?.messages).toEqual([{ role: "user", content: { type: "text", text: "hi Effect" } }])
        expect(yield* spawnCount(pids)).toBe(2)
        yield* place.close
      }),
    20_000,
  )

  it.live(
    "serves the cached resource catalog after idle release without reconnecting",
    () =>
      Effect.gen(function* () {
        const pids = path.join((yield* tmpdirScoped()).path, "pids")
        const place = yield* open(pids)
        yield* place.settled("fixture")
        // The first listing runs against the live server and populates the cache.
        const live = yield* place.mcp.resourceCatalog()
        expect(live.resources.map((resource) => resource.uri)).toEqual(["docs://readme"])
        expect(yield* spawnCount(pids)).toBe(1)

        // After the idle window releases the process, listing resources serves the cache and must not start a new
        // process; only a live interaction reconnects.
        yield* pastIdle
        const cached = yield* place.mcp.resourceCatalog()
        expect(cached.resources.map((resource) => resource.uri)).toEqual(["docs://readme"])
        expect(yield* spawnCount(pids)).toBe(1)
        yield* place.close
      }),
    20_000,
  )
})
