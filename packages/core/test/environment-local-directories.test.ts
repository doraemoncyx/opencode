import path from "node:path"
import { describe } from "bun:test"
import { Effect } from "effect"
import { ChildProcessSpawner } from "effect/process"
import { CrossSpawnSpawner } from "@opencode/util/cross-spawn-spawner"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { makeFiles, makeLocalDriver } from "../src/environment/index"
import { it } from "./lib/effect"

describe("local environment directories", () => {
  // A Windows drive root rejects recursive mkdir with EPERM even though it already exists, so
  // creating the root has to be a no-op; otherwise every write beside it fails the same way.
  it.effect("treats an existing filesystem root as a directory", () =>
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner
      const files = makeFiles(makeLocalDriver(spawner))
      yield* files.mkdir(path.parse(process.cwd()).root)
    }).pipe(Effect.provide(LayerNode.compile(CrossSpawnSpawner.node))),
  )
})
