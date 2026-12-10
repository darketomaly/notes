import { test, expect } from "@playwright/test";
import { fork } from "node:child_process";
import { once } from "node:events";
import { createServer as createSocketServer } from "node:net";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { createServer as createViteServer } from "vite";
import EmbeddedPostgres from "embedded-postgres";
import { COMMIT_LOCK, SpikeStore } from "./store.mjs";

const root = dirname(fileURLToPath(import.meta.url));

async function unusedPort() {
  const socket = createSocketServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((resolve, reject) => {
    socket.close((error) => error ? reject(error) : resolve());
  });
  return port;
}

async function startService(databasePort, wsPort = 0) {
  const child = fork(join(root, "service.mjs"), {
    env: {
      ...process.env,
      NODE_ENV: "testing",
      SPIKE_DB_PORT: String(databasePort),
      SPIKE_WS_PORT: String(wsPort),
    },
    stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => { output += chunk; });
  child.stderr.on("data", (chunk) => { output += chunk; });
  const deadline = setTimeout(() => child.kill("SIGKILL"), 20_000);
  try {
    const ready = await Promise.race([
      once(child, "message").then(([message]) => message),
      once(child, "exit").then(([code]) => {
        throw new Error(`Fixture service exited (${code}): ${output}`);
      }),
    ]);
    return { child, port: ready.port };
  } finally {
    clearTimeout(deadline);
  }
}

async function stopService(service, crash = false) {
  if (service.child.exitCode !== null || service.child.signalCode !== null) return;
  const exited = once(service.child, "exit");
  if (crash) service.child.kill("SIGKILL");
  else service.child.send("stop");
  await exited;
}

test("editor convergence and PostgreSQL commit coverage survive reconnect and crash", async ({ browser }, testInfo) => {
  const data = await mkdtemp(join(tmpdir(), "notes-collaboration-spike-"));
  const databasePort = await unusedPort();
  const postgres = new EmbeddedPostgres({
    databaseDir: join(data, "postgres"),
    user: "spike",
    password: "local-test-only",
    port: databasePort,
    persistent: true,
    createPostgresUser: false,
    postgresFlags: ["-h", "127.0.0.1"],
    onLog: () => {},
    onError: (message) => { console.error(message); },
  });
  const store = new SpikeStore(databasePort);
  const contexts = [];
  let service;
  let vite;
  let blocker;
  let startedPostgres = false;
  const start = performance.now();
  try {
    await postgres.initialise();
    await postgres.start();
    startedPostgres = true;
    await store.initialize();
    expect((await store.pool.query("SHOW fsync")).rows[0].fsync).toBe("on");
    expect((await store.pool.query("SHOW synchronous_commit")).rows[0].synchronous_commit).toBe("on");
    service = await startService(databasePort);
    vite = await createViteServer({
      root,
      logLevel: "error",
      server: { host: "127.0.0.1", port: 0, strictPort: true },
    });
    await vite.listen();
    const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
    expect((await fetch(base)).ok).toBe(true);
    expect((await fetch(`http://127.0.0.1:${service.port}`)).ok).toBe(true);
    const note = randomUUID();

    async function open(user, viewer = false, noteId = note) {
      const context = await browser.newContext();
      contexts.push(context);
      // Reproduce blocked storage in every independent client.
      await context.addInitScript(() => {
        Storage.prototype.setItem = () => {
          throw new DOMException("Fixture storage full", "QuotaExceededError");
        };
      });
      const page = await context.newPage();
      page.on("pageerror", (error) => { throw error; });
      const query = new URLSearchParams({
        ws: `ws://127.0.0.1:${service.port}`, note: noteId, user,
        ...(viewer ? { viewer: "1" } : {}),
      });
      await page.goto(`${base}?${query}`);
      await expect.poll(() => page.evaluate(() => window.spike?.state.ready)).toBe(true);
      return page;
    }

    async function converge(left, right) {
      await expect.poll(async () => {
        const [a, b] = await Promise.all([
          left.evaluate(() => window.spike.html),
          right.evaluate(() => window.spike.html),
        ]);
        return a === b;
      }).toBe(true);
    }

    const alice = await open("Alice");
    const imported = "<p>Legacy <strong>bold</strong><br>line</p><p></p><p>tail</p>";
    await alice.evaluate((html) => window.spike.importHTML(html), imported);
    await alice.evaluate(() => window.spike.save());
    await expect.poll(() => alice.evaluate(() => window.spike.saved)).toBe(true);
    expect(await alice.evaluate(() => window.spike.html)).toBe(imported);
    const bob = await open("Bob");
    await converge(alice, bob);
    await bob.evaluate(() => window.spike.select(3));
    await expect(alice.locator(".collaboration-carets__caret")).toHaveCount(1);
    expect(await alice.evaluate(() => window.spike.caretPrefix())).toBe("Le");
    await alice.evaluate(() => window.spike.prepend("XX"));
    await expect.poll(() => alice.evaluate(() => window.spike.caretPrefix())).toBe("XXLe");
    await alice.evaluate(() => window.spike.removePrefix(2));
    await converge(alice, bob);

    await bob.evaluate(() => window.spike.disconnect());
    await expect.poll(() => bob.evaluate(() => window.spike.state.status)).toBe("disconnected");
    await Promise.all([
      alice.evaluate(() => window.spike.append(" ALICE")),
      bob.evaluate(() => window.spike.append(" BOB")),
    ]);
    await bob.evaluate(() => window.spike.bold(1, 7));
    await bob.evaluate(() => window.spike.connect());
    await converge(alice, bob);
    expect(await alice.evaluate(() => window.spike.text)).toContain("ALICE");
    expect(await alice.evaluate(() => window.spike.text)).toContain("BOB");
    expect(await alice.evaluate(() => window.spike.html)).toContain("<strong>Legacy");
    await bob.evaluate(() => window.spike.append(" LOCAL-UNDO"));
    await converge(alice, bob);
    await alice.evaluate(() => window.spike.append(" REMOTE-KEEP"));
    await converge(alice, bob);
    await bob.evaluate(() => window.spike.undo());
    await converge(alice, bob);
    expect(await bob.evaluate(() => window.spike.text)).not.toContain("LOCAL-UNDO");
    expect(await bob.evaluate(() => window.spike.text)).toContain("REMOTE-KEEP");

    blocker = await store.pool.connect();
    await blocker.query("BEGIN");
    await blocker.query("LOCK TABLE spike_updates IN ACCESS EXCLUSIVE MODE");
    await alice.evaluate(() => window.spike.append(" COMMIT-FIRST"));
    await expect.poll(async () => (
      await store.pool.query(
        "SELECT count(*)::int AS count FROM pg_locks WHERE relation = 'spike_updates'::regclass AND NOT granted",
      )
    ).rows[0].count).toBeGreaterThan(0);
    expect(await bob.evaluate(() => window.spike.text)).not.toContain("COMMIT-FIRST");
    await blocker.query("COMMIT");
    blocker.release();
    blocker = null;
    await converge(alice, bob);

    await alice.evaluate(() => window.spike.selectEnd());
    const ime = await alice.context().newCDPSession(alice);
    await ime.send("Input.imeSetComposition", {
      text: "\u65e5\u672c", selectionStart: 2, selectionEnd: 2,
    });
    await bob.evaluate(() => window.spike.append(" DURING-IME"));
    await ime.send("Input.insertText", { text: "\u65e5\u672c" });
    await ime.detach();
    await converge(alice, bob);
    expect(await alice.evaluate(() => window.spike.text)).toContain("\u65e5\u672c");
    expect(await alice.evaluate(() => window.spike.text)).toContain("DURING-IME");

    blocker = await store.pool.connect();
    await blocker.query("SELECT pg_advisory_lock($1)", [COMMIT_LOCK]);
    await alice.evaluate(() => {
      window.spike.append(" FIRST");
      window.spike.save();
    });
    await expect.poll(() => alice.evaluate(() => window.spike.unsynced)).toBe(0);
    expect(await alice.evaluate(() => window.spike.saved)).toBe(false);
    await alice.evaluate(() => window.spike.append(" NEWER"));
    await blocker.query("SELECT pg_advisory_unlock($1)", [COMMIT_LOCK]);
    blocker.release();
    blocker = null;
    await expect.poll(() => alice.evaluate(() => window.spike.pending)).toBe(0);
    expect(await alice.evaluate(() => window.spike.saved)).toBe(false);
    await alice.evaluate(() => window.spike.save());
    await expect.poll(() => alice.evaluate(() => window.spike.saved)).toBe(true);

    await store.pool.query(
      "ALTER TABLE spike_notes ADD CONSTRAINT spike_reject_writes CHECK (false) NOT VALID",
    );
    const failedSave = await alice.evaluate(() => {
      window.spike.append(" RETRIED");
      return window.spike.save();
    });
    await expect.poll(() => alice.evaluate(() => window.spike.state.failures.length)).toBe(1);
    expect(await alice.evaluate(() => window.spike.saved)).toBe(false);
    await store.pool.query("ALTER TABLE spike_notes DROP CONSTRAINT spike_reject_writes");
    await alice.evaluate((id) => window.spike.retry(id), failedSave);
    await expect.poll(() => alice.evaluate(() => window.spike.saved)).toBe(true);

    const vector = await alice.evaluate(() => window.spike.vector);
    await alice.evaluate(() => window.spike.removeFirstCharacter());
    expect(await alice.evaluate(() => window.spike.vector)).toEqual(vector);
    expect(await alice.evaluate(() => window.spike.saved)).toBe(false);
    const lostAck = await alice.evaluate(() => window.spike.save(true));
    await expect.poll(async () => (
      await store.pool.query("SELECT count(*)::int AS count FROM spike_receipts WHERE request_id = $1", [lostAck])
    ).rows[0].count).toBe(1);
    expect(await alice.evaluate(() => window.spike.saved)).toBe(false);
    const receiptRevision = (await store.pool.query(
      "SELECT revision FROM spike_receipts WHERE request_id = $1", [lostAck],
    )).rows[0].revision;
    await alice.evaluate((id) => window.spike.retry(id), lostAck);
    await expect.poll(() => alice.evaluate(() => window.spike.saved)).toBe(true);
    expect(await alice.evaluate(() => window.spike.state.acknowledgements.at(-1).revision)).toBe(receiptRevision);
    await converge(alice, bob);
    const committed = await alice.evaluate(() => window.spike.html);

    const viewer = await open("Viewer", true);
    await converge(alice, viewer);
    expect(await viewer.locator(".tiptap").getAttribute("contenteditable")).toBe("false");
    await viewer.evaluate(() => window.spike.append(" FORBIDDEN"));
    await alice.evaluate(() => window.spike.select(2));
    await expect(viewer.locator(".collaboration-carets__caret")).not.toHaveCount(0);
    expect(await alice.evaluate(() => window.spike.html)).toBe(committed);

    const wsPort = service.port;
    await stopService(service, true);
    await alice.evaluate(() => {
      window.spike.append(" OFFLINE");
      window.spike.save();
    });
    service = await startService(databasePort, wsPort);
    await expect.poll(() => alice.evaluate(() => window.spike.saved)).toBe(true);
    await converge(alice, bob);
    const recovered = await open("Reloaded");
    await converge(alice, recovered);
    expect(await recovered.evaluate(() => window.spike.text)).toContain("OFFLINE");
    expect(await recovered.evaluate(() => window.spike.text)).not.toContain("FORBIDDEN");
    expect(await recovered.evaluate(() => window.spike.text)).not.toMatch(/Legacy.*Legacy/s);
    for (const page of [alice, bob, recovered]) {
      expect(await page.evaluate(() => window.spike.state.errors)).toEqual([]);
    }
    const benchmarkNote = randomUUID();
    const writer = await open("Writer", false, benchmarkNote);
    await writer.evaluate(() => {
      window.spike.importHTML(`<p>${"note text ".repeat(512)}</p>`);
      window.spike.save();
    });
    await expect.poll(() => writer.evaluate(() => window.spike.saved)).toBe(true);
    const observer = await open("Observer", false, benchmarkNote);
    await converge(writer, observer);
    const samples = [];
    for (let index = 0; index < 20; index += 1) {
      const suffix = ` edit-${index}`;
      const began = performance.now();
      await writer.evaluate((text) => {
        window.spike.append(text);
        window.spike.save();
      }, suffix);
      await Promise.all([
        expect.poll(() => writer.evaluate(() => window.spike.saved), { intervals: [10] }).toBe(true),
        expect.poll(() => observer.evaluate((text) => window.spike.text.endsWith(text), suffix), { intervals: [10] }).toBe(true),
      ]);
      samples.push(performance.now() - began);
    }
    samples.sort((a, b) => a - b);
    const p95Ms = samples[Math.ceil(samples.length * 0.95) - 1];
    expect(p95Ms).toBeLessThan(500);
    const resultsPath = testInfo.outputPath("proof-results.json");
    await writeFile(resultsPath, JSON.stringify({
        postgres: (await store.pool.query("SELECT version()")).rows[0].version,
        elapsedMs: Math.round(performance.now() - start),
        noteBytes: Buffer.byteLength(await store.fetch(note)),
        receipts: (await store.pool.query("SELECT count(*)::int AS count FROM spike_receipts")).rows[0].count,
        fixture: "One legacy HTML note; three editors and one hostile viewer; loopback, no artificial latency",
        benchmark: {
          clients: 2, startingTextCharacters: 5120, samples: 20,
          durableAckAndRemoteApplyP95Ms: Math.round(p95Ms),
          measurement: "Node-coordinated upper bound including Playwright calls and 10 ms polling; loopback only",
        },
      }, null, 2));
    await testInfo.attach("proof-results", {
      path: resultsPath, contentType: "application/json",
    });
  } finally {
    if (blocker) {
      await blocker.query("ROLLBACK");
      await blocker.query("SELECT pg_advisory_unlock($1)", [COMMIT_LOCK]);
      blocker.release();
    }
    await Promise.all(contexts.map((context) => context.close()));
    if (vite) await vite.close();
    if (service) await stopService(service);
    await store.close();
    if (startedPostgres) await postgres.stop();
    await rm(data, { recursive: true });
  }
});
