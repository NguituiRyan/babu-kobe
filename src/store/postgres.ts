// Production storage: Postgres via DATABASE_URL (Neon, Supabase or any
// Postgres). The schema migration is idempotent and runs at start-up.

import pg from "pg";
import { normalizeMemory, type CallbackJob, type CallbackStatus, type CallerMemory, type Store } from "./types.ts";

export const MIGRATION = `
create table if not exists kobe_callers (
  key         text primary key,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create table if not exists kobe_callbacks (
  id          text primary key,
  memory_key  text not null,
  due_at      timestamptz not null,
  status      text not null,
  data        jsonb not null,
  updated_at  timestamptz not null default now()
);
create index if not exists kobe_callbacks_due on kobe_callbacks (status, due_at);
create index if not exists kobe_callbacks_memory on kobe_callbacks (memory_key);
`;

export class PostgresStore implements Store {
  readonly kind = "postgres" as const;

  private constructor(private pool: pg.Pool) {}

  static async open(connectionString: string): Promise<PostgresStore> {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(connectionString);
    const pool = new pg.Pool({
      connectionString,
      max: 5,
      ssl: local || /sslmode=disable/.test(connectionString) ? undefined : { rejectUnauthorized: false },
    });
    await pool.query(MIGRATION);
    return new PostgresStore(pool);
  }

  async getMemory(key: string) {
    const r = await this.pool.query<{ data: CallerMemory }>("select data from kobe_callers where key = $1", [key]);
    return r.rows[0] ? normalizeMemory(r.rows[0].data) : null;
  }
  async saveMemory(m: CallerMemory) {
    await this.pool.query(
      `insert into kobe_callers (key, data, updated_at) values ($1, $2, now())
       on conflict (key) do update set data = excluded.data, updated_at = now()`,
      [m.key, JSON.stringify(m)],
    );
  }
  async deleteMemory(key: string) {
    await this.pool.query("delete from kobe_callers where key = $1", [key]);
  }
  async saveJob(j: CallbackJob) {
    await this.pool.query(
      `insert into kobe_callbacks (id, memory_key, due_at, status, data, updated_at) values ($1, $2, $3, $4, $5, now())
       on conflict (id) do update set memory_key = excluded.memory_key, due_at = excluded.due_at,
         status = excluded.status, data = excluded.data, updated_at = now()`,
      [j.id, j.memoryKey, j.dueAt, j.status, JSON.stringify(j)],
    );
  }
  async getJob(id: string) {
    const r = await this.pool.query<{ data: CallbackJob }>("select data from kobe_callbacks where id = $1", [id]);
    return r.rows[0]?.data ?? null;
  }
  async dueJobs(nowIso: string) {
    const r = await this.pool.query<{ data: CallbackJob }>(
      "select data from kobe_callbacks where status = 'scheduled' and due_at <= $1 order by due_at limit 50",
      [nowIso],
    );
    return r.rows.map((x) => x.data);
  }
  async jobsFor(memoryKey: string) {
    const r = await this.pool.query<{ data: CallbackJob }>("select data from kobe_callbacks where memory_key = $1 order by due_at", [memoryKey]);
    return r.rows.map((x) => x.data);
  }
  async jobsWithStatus(status: CallbackStatus) {
    const r = await this.pool.query<{ data: CallbackJob }>("select data from kobe_callbacks where status = $1 order by due_at limit 500", [status]);
    return r.rows.map((x) => x.data);
  }
  async deleteJobsFor(memoryKey: string) {
    await this.pool.query("delete from kobe_callbacks where memory_key = $1", [memoryKey]);
  }
  async countScheduled() {
    const r = await this.pool.query<{ n: string }>("select count(*)::text as n from kobe_callbacks where status = 'scheduled'");
    return Number(r.rows[0]?.n ?? 0);
  }
  async forgetIdle(cutoffIso: string) {
    const r = await this.pool.query<{ callers: number; callbacks: number }>(
      `with gone as (
         delete from kobe_callers c
         where coalesce(greatest((c.data->>'lastCallAt')::timestamptz, (c.data->>'firstCallAt')::timestamptz), c.updated_at) < $1::timestamptz
           and not exists (select 1 from kobe_callbacks j where j.memory_key = c.key and j.status in ('scheduled', 'ringing'))
         returning c.key
       ), their_jobs as (
         delete from kobe_callbacks j using gone where j.memory_key = gone.key returning j.id
       )
       select (select count(*) from gone)::int as callers, (select count(*) from their_jobs)::int as callbacks`,
      [cutoffIso],
    );
    const old = await this.pool.query("delete from kobe_callbacks where status not in ('scheduled', 'ringing') and updated_at < $1::timestamptz", [cutoffIso]);
    return { callers: r.rows[0]?.callers ?? 0, callbacks: (r.rows[0]?.callbacks ?? 0) + (old.rowCount ?? 0) };
  }
  async close() {
    await this.pool.end();
  }
}
