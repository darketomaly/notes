import { Server } from "@hocuspocus/server";
import { Database } from "@hocuspocus/extension-database";
import * as Y from "yjs";
import { SpikeStore } from "./store.mjs";

const port = Number(process.env.SPIKE_DB_PORT);
if (!Number.isInteger(port) || port < 1 || port > 65_535 || !process.send) {
  throw new Error("Run this loopback-only service through the spike test");
}

const store = new SpikeStore(port);
await store.initialize();
const server = new Server({
  address: "127.0.0.1",
  port: Number(process.env.SPIKE_WS_PORT) || 0,
  stopOnSignals: false,
  quiet: true,
  debounce: 60_000,
  maxDebounce: 60_000,
  extensions: [
    new Database({
      fetch: ({ documentName }) => store.fetch(documentName),
      store: ({ documentName, state }) => store.persist(documentName, state),
    }),
  ],
  async onAuthenticate({ token, connectionConfig }) {
    if (token !== "fixture-editor" && token !== "fixture-viewer") {
      throw new Error("Unknown fixture identity");
    }
    connectionConfig.readOnly = token === "fixture-viewer";
  },
  async beforeSync({ connection, documentName, document, type, payload }) {
    if (type === 0 || connection.readOnly) return;
    if (payload.byteLength > 256 * 1024) throw new Error("Fixture update too large");
    if (Y.snapshotContainsUpdate(Y.snapshot(document), payload)) return;
    const candidate = new Y.Doc();
    try {
      Y.applyUpdate(candidate, Y.encodeStateAsUpdate(document));
      Y.applyUpdate(candidate, payload);
    } finally {
      candidate.destroy();
    }
    await store.append(documentName, payload);
  },
  async onStateless({ connection, documentName, document, payload }) {
    const barrier = JSON.parse(payload);
    if (
      barrier.type !== "save-barrier" ||
      typeof barrier.id !== "string" ||
      !Number.isSafeInteger(barrier.generation) ||
      barrier.generation < 0 ||
      connection.readOnly
    ) {
      throw new Error("Invalid fixture save barrier");
    }
    let revision;
    try {
      revision = await store.persist(
        documentName,
        Buffer.from(Y.encodeStateAsUpdate(document)),
        barrier,
      );
    } catch (error) {
      console.error("Fixture persistence failure", error);
      connection.sendStateless(JSON.stringify({ type: "save-failed", id: barrier.id }));
      return;
    }
    if (!barrier.dropAck) {
      connection.sendStateless(
        JSON.stringify({
          type: "durable",
          id: barrier.id,
          generation: barrier.generation,
          revision,
        }),
      );
    }
  },
});

await server.listen();
process.send({ type: "ready", port: server.address.port });
process.on("message", async (message) => {
  if (message === "stop") {
    await server.destroy();
    await store.close();
    process.exit(0);
  }
});
