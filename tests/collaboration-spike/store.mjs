import pg from "pg";
import { createHash } from "node:crypto";
import * as Y from "yjs";

export const COMMIT_LOCK = 761_294;

export class SpikeStore {
  constructor(port) {
    this.pool = new pg.Pool({
      host: "127.0.0.1",
      port,
      database: "postgres",
      user: "spike",
      password: "local-test-only",
      max: 2,
      connectionTimeoutMillis: 5_000,
      statement_timeout: 20_000,
    });
    this.tail = Promise.resolve();
  }

  async initialize() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS spike_notes (
        name text PRIMARY KEY,
        state bytea NOT NULL,
        revision bigint NOT NULL DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS spike_receipts (
        name text NOT NULL,
        request_id uuid NOT NULL,
        generation integer NOT NULL,
        revision bigint NOT NULL,
        PRIMARY KEY (name, request_id)
      );
      CREATE TABLE IF NOT EXISTS spike_updates (
        sequence bigserial PRIMARY KEY,
        name text NOT NULL,
        digest text NOT NULL,
        "update" bytea NOT NULL,
        UNIQUE (name, digest)
      )
    `);
  }

  async fetch(name) {
    const result = await this.pool.query(
      "SELECT state FROM spike_notes WHERE name = $1",
      [name],
    );
    const updates = await this.pool.query(
      'SELECT "update" FROM spike_updates WHERE name = $1 ORDER BY sequence',
      [name],
    );
    const states = [
      ...result.rows.map((row) => row.state),
      ...updates.rows.map((row) => row.update),
    ];
    return states.length ? Y.mergeUpdates(states) : null;
  }

  append(name, update) {
    const digest = createHash("sha256").update(update).digest("hex");
    const write = () => this.pool.query(
      `INSERT INTO spike_updates (name, digest, "update") VALUES ($1, $2, $3)
       ON CONFLICT (name, digest) DO NOTHING`,
      [name, digest, Buffer.from(update)],
    );
    const result = this.tail.then(write, write);
    this.tail = result;
    return result;
  }

  persist(name, state, barrier = null) {
    const write = () => this.commit(name, state, barrier);
    // A failed request rejects its caller without poisoning subsequent retries.
    const result = this.tail.then(write, write);
    this.tail = result;
    return result;
  }

  async commit(name, state, barrier) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock($1)", [COMMIT_LOCK]);
      if (barrier) {
        const existing = await client.query(
          "SELECT generation, revision FROM spike_receipts WHERE name = $1 AND request_id = $2",
          [name, barrier.id],
        );
        if (existing.rowCount) {
          if (existing.rows[0].generation !== barrier.generation) {
            throw new Error("Barrier identity reused for another generation");
          }
          await client.query("COMMIT");
          return existing.rows[0].revision;
        }
      }
      const saved = await client.query(
        `INSERT INTO spike_notes (name, state) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE
         SET state = EXCLUDED.state, revision = spike_notes.revision + 1
         RETURNING revision`,
        [name, state],
      );
      const revision = saved.rows[0].revision;
      if (barrier) {
        await client.query(
          "INSERT INTO spike_receipts VALUES ($1, $2, $3, $4)",
          [name, barrier.id, barrier.generation, revision],
        );
      }
      await client.query("COMMIT");
      return revision;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}
