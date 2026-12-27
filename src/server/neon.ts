/**
 * Neon (Postgres) backend, used when DATABASE_URL is set.
 *
 *  - The whole store lives in one row of the `store` table (jsonb), with a
 *    version number for optimistic locking, so concurrent serverless
 *    instances never overwrite each other's orders.
 *  - Uploads (product photos, customer designs) live in the `uploads` table
 *    and are served through /uploads/<name>, so URLs are the same as with
 *    local files.
 *
 * Tables are created automatically on first use; nothing to run by hand.
 * DATABASE_URL is server-only; never expose it with a NEXT_PUBLIC_ prefix.
 */
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

const ROW = 1;
let client: NeonQueryFunction<false, false> | null = null;
let ready: Promise<void> | null = null;

export function neonEnabled() {
  return Boolean(process.env.DATABASE_URL);
}

async function db() {
  if (!client) client = neon(process.env.DATABASE_URL!);
  const sql = client;
  if (!ready) {
    ready = (async () => {
      await sql`create table if not exists store (
        id integer primary key,
        data jsonb not null,
        version integer not null default 1,
        updated_at timestamptz not null default now()
      )`;
      await sql`create table if not exists uploads (
        name text primary key,
        type text not null,
        data bytea not null,
        created_at timestamptz not null default now()
      )`;
    })();
    ready.catch(() => (ready = null)); // retry next time if the database was unreachable
  }
  await ready;
  return sql;
}

/* --- store ------------------------------------------------------------- */

/**
 * Read the store. Pass the version you already hold and `data` comes back
 * null when nothing changed since, so an unchanged store costs a few bytes
 * of network transfer instead of the whole row.
 */
export async function neonRead<T>(known = 0): Promise<{ data: T | null; version: number } | null> {
  const sql = await db();
  const rows = await sql`select version, case when version = ${known} then null else data end as data
    from store where id = ${ROW}`;
  return rows[0] ? { data: (rows[0].data as T) ?? null, version: Number(rows[0].version) } : null;
}

/** Insert the first version. Returns false if another instance got there first. */
export async function neonCreate<T>(data: T): Promise<boolean> {
  const sql = await db();
  const rows = await sql`insert into store (id, data, version) values (${ROW}, ${JSON.stringify(data)}::jsonb, 1)
    on conflict (id) do nothing returning id`;
  return rows.length > 0;
}

/** Write only if nobody else wrote since `version`. Returns the new version, or null on conflict. */
export async function neonWrite<T>(data: T, version: number): Promise<number | null> {
  const sql = await db();
  const rows = await sql`update store set data = ${JSON.stringify(data)}::jsonb, version = version + 1, updated_at = now()
    where id = ${ROW} and version = ${version} returning version`;
  return rows[0] ? Number(rows[0].version) : null;
}

/* --- uploads ----------------------------------------------------------- */

export async function neonSaveFile(name: string, type: string, buf: Buffer) {
  const sql = await db();
  await sql`insert into uploads (name, type, data) values (${name}, ${type}, decode(${buf.toString("base64")}, 'base64'))`;
}

export async function neonFileSize(name: string): Promise<number | null> {
  const sql = await db();
  const rows = await sql`select octet_length(data) as size from uploads where name = ${name}`;
  return rows[0] ? Number(rows[0].size) : null;
}

/** Bytes [start, end] (inclusive) of a file, so a video seek doesn't pull the whole clip. */
export async function neonReadFile(name: string, start = 0, end?: number): Promise<Buffer | null> {
  const sql = await db();
  const rows =
    end === undefined
      ? await sql`select encode(data, 'base64') as b64 from uploads where name = ${name}`
      : await sql`select encode(substring(data from ${start + 1} for ${end - start + 1}), 'base64') as b64
          from uploads where name = ${name}`;
  return rows[0] ? Buffer.from(rows[0].b64 as string, "base64") : null;
}

export async function neonFileExists(name: string) {
  const sql = await db();
  const rows = await sql`select 1 from uploads where name = ${name}`;
  return rows.length > 0;
}

/* --- spin wheel codes --------------------------------------------------- */

/*
 * One small row per spin, apart from the store row: a spin must not make every
 * server instance download the whole store again.
 */
export type SpinRow = {
  code: string;
  slice_id: string;
  label: string;
  type: "percent" | "fixed" | "free_shipping" | "none";
  value: number;
  min_subtotal: number;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  order_number: string | null;
  ip_hash: string;
  email: string;
  /** The mailbox behind `email`, so a+1@ and a+2@ count as one person. */
  email_key: string;
};

let spinsReady: Promise<unknown> | null = null;

async function spins() {
  const sql = await db();
  spinsReady ??= (async () => {
    await sql`create table if not exists wheel_spins (
      code text primary key,
      slice_id text not null,
      label text not null,
      type text not null,
      value double precision not null,
      min_subtotal double precision not null,
      created_at timestamptz not null default now(),
      expires_at timestamptz not null,
      used_at timestamptz,
      order_number text,
      ip_hash text not null,
      email text not null,
      email_key text not null
    )`;
    await sql`create table if not exists wheel_emails (
      email_key text primary key,
      spun_at timestamptz not null
    )`;
    await sql`create index if not exists wheel_spins_ip on wheel_spins (ip_hash, created_at)`;
  })();
  spinsReady.catch(() => (spinsReady = null));
  await spinsReady;
  return sql;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const toSpin = (r: Record<string, unknown>): SpinRow =>
  ({ ...r, created_at: iso(r.created_at), expires_at: iso(r.expires_at), used_at: iso(r.used_at) }) as SpinRow;

/**
 * Saves a spin unless this email already had one after `since`. One statement,
 * so two requests at the same moment can't both get a code.
 */
export async function neonAddSpin(s: SpinRow, since: string): Promise<boolean> {
  const sql = await spins();
  const rows = await sql`with turn as (
      insert into wheel_emails (email_key, spun_at) values (${s.email_key}, ${s.created_at})
      on conflict (email_key) do update set spun_at = excluded.spun_at where wheel_emails.spun_at <= ${since}
      returning email_key
    )
    insert into wheel_spins (code, slice_id, label, type, value, min_subtotal, created_at, expires_at, ip_hash, email, email_key)
    select ${s.code}, ${s.slice_id}, ${s.label}, ${s.type}, ${s.value}::double precision, ${s.min_subtotal}::double precision,
      ${s.created_at}::timestamptz, ${s.expires_at}::timestamptz, ${s.ip_hash}, ${s.email}, email_key from turn
    returning code`;
  return rows.length > 0;
}

export async function neonEmailSpunAt(emailKey: string): Promise<string | null> {
  const sql = await spins();
  const rows = await sql`select spun_at from wheel_emails where email_key = ${emailKey}`;
  return iso(rows[0]?.spun_at);
}

export async function neonGetSpin(code: string): Promise<SpinRow | undefined> {
  const sql = await spins();
  const rows = await sql`select * from wheel_spins where code = ${code}`;
  return rows[0] && toSpin(rows[0]);
}

/** Marks a code used. Atomic: of two orders at the same moment only one gets the row. */
export async function neonClaimSpin(code: string): Promise<SpinRow | undefined> {
  const sql = await spins();
  const rows = await sql`update wheel_spins set used_at = now()
    where code = ${code} and used_at is null and expires_at > now() and type <> 'none' returning *`;
  return rows[0] && toSpin(rows[0]);
}

/** After the order: note its number, or (null) hand the code back because no order was made. */
export async function neonSettleSpin(code: string, order: string | null) {
  const sql = await spins();
  if (order) await sql`update wheel_spins set order_number = ${order} where code = ${code}`;
  else await sql`update wheel_spins set used_at = null where code = ${code} and order_number is null`;
}

export async function neonCountSpins(ipHash: string, since: string): Promise<number> {
  const sql = await spins();
  const rows = await sql`select count(*)::int as n from wheel_spins where ip_hash = ${ipHash} and created_at > ${since}`;
  return Number(rows[0].n);
}

export async function neonSpinStats(limit: number) {
  const sql = await spins();
  const [totals, recent] = await Promise.all([
    sql`select count(*)::int as spins, count(*) filter (where type <> 'none')::int as codes, count(used_at)::int as used from wheel_spins`,
    sql`select * from wheel_spins where type <> 'none' order by created_at desc limit ${limit}`,
  ]);
  return { ...(totals[0] as { spins: number; codes: number; used: number }), recent: recent.map(toSpin) };
}
