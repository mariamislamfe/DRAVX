/**
 * DATA STORE. Two backends, same data shape:
 *
 *  - Neon Postgres (when DATABASE_URL is set): the store is one jsonb row,
 *    uploads are rows in an `uploads` table. Use this on Vercel or any
 *    serverless host. See src/server/neon.ts.
 *  - Local files otherwise:
 *      <DATA_DIR>/store.json   catalog, categories, customizer templates, orders, settings
 *      <DATA_DIR>/uploads/     product photos and customer designs
 *    DATA_DIR defaults to ./data and must be on a persistent disk.
 *
 * Every read/write in the app goes through the functions below.
 */
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { SEED_PRODUCTS } from "@/data/products";
import { DEFAULT_BRAND, DEFAULT_HOME, DEFAULT_PAYMENTS, INTRO_VIDEO, DEFAULT_SIZE_CHART, type Catalog, type CustomTemplate, type DB } from "@/data/schema";
import { setCurrency } from "@/config/brand";
import { DEFAULT_WHEEL, publicWheel } from "@/data/wheel";
import { neonCreate, neonRead, neonWrite, neonEnabled } from "./neon";

export const DATA_DIR = path.resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR ?? path.join(process.cwd(), "data"));
export const UPLOAD_DIR = path.join(DATA_DIR, "uploads");
const FILE = path.join(DATA_DIR, "store.json");

function seed(): DB {
  return {
    version: 1,
    seq: 1000,
    settings: {
      shippingFee: 10,
      freeShippingThreshold: 150,
      shippingZones: [],
      payments: structuredClone(DEFAULT_PAYMENTS),
      customizerEnabled: true,
      brand: { ...DEFAULT_BRAND },
      home: structuredClone(DEFAULT_HOME),
      text: {},
      metaPixels: [],
    },
    categories: [
      {
        id: "hoodies",
        name: "Hoodies",
        description: "Oversized. Quiet front, loud back.",
        order: 1,
        active: true,
        sizeChart: structuredClone(DEFAULT_SIZE_CHART),
      },
    ],
    products: SEED_PRODUCTS,
    templates: [seedTemplate()],
    orders: [],
    notifications: [],
    discounts: [],
    wheel: structuredClone(DEFAULT_WHEEL),
    integrations: {},
  };
}

/** The oversized hoodie blank, photographed in white and black. */
function seedTemplate(): CustomTemplate {
  return {
    id: "custom-hoodie",
    name: "Custom Hoodie",
    categoryId: "hoodies",
    description: "Our oversized hoodie blank, printed with your artwork.",
    basePrice: 80,
    sizes: ["S", "M", "L", "XL", "XXL"],
    colors: SEED_COLORS,
    views: [
      {
        side: "front",
        enabled: true,
        mockup: "/customizer/hoodie-white-front.webp",
        mockupW: 1000,
        mockupH: 1150,
        area: { x: 0.34, y: 0.3, w: 0.32, h: 0.26 },
        printWidthCm: 26,
        printPrice: 10,
      },
      {
        side: "back",
        enabled: true,
        mockup: "/customizer/hoodie-white-back.webp",
        mockupW: 1000,
        mockupH: 1150,
        area: { x: 0.3, y: 0.3, w: 0.4, h: 0.44 },
        printWidthCm: 33,
        printPrice: 15,
      },
    ],
    // colours added later without their own photos get the white mockup tinted
    tint: true,
    active: true,
    order: 1,
  };
}

const SEED_COLORS = [
  {
    id: "white",
    name: "White",
    hex: "#f2f2f0",
    photos: { front: "/customizer/hoodie-white-front.webp", back: "/customizer/hoodie-white-back.webp" },
  },
  {
    id: "black",
    name: "Black",
    hex: "#141416",
    photos: { front: "/customizer/hoodie-black-front.webp", back: "/customizer/hoodie-black-back.webp" },
  },
];

/** Bring stores created by older versions up to date. Returns true if changed. */
function upgrade(db: DB): boolean {
  let changed = false;
  const once = (id: string, fn: () => void) => {
    if (db.migrations?.includes(id)) return;
    fn();
    (db.migrations ??= []).push(id);
    changed = true;
  };
  if (!db.notifications) {
    db.notifications = [];
    changed = true;
  }
  if (!db.discounts) {
    db.discounts = [];
    changed = true;
  }
  if (!db.wheel) {
    db.wheel = structuredClone(DEFAULT_WHEEL);
    changed = true;
  }
  if (!db.integrations) {
    db.integrations = {};
    changed = true;
  }
  if (!db.settings.shippingZones) {
    db.settings.shippingZones = [];
    changed = true;
  }
  if (!db.settings.payments) {
    db.settings.payments = structuredClone(DEFAULT_PAYMENTS);
    changed = true;
  }
  if (!db.settings.brand) {
    db.settings.brand = { ...DEFAULT_BRAND };
    changed = true;
  } else if (Object.keys(DEFAULT_BRAND).some((k) => !(k in db.settings.brand))) {
    db.settings.brand = { ...DEFAULT_BRAND, ...db.settings.brand };
    changed = true;
  }
  if (!db.settings.home) {
    db.settings.home = structuredClone(DEFAULT_HOME);
    changed = true;
  }
  if (!db.settings.text) {
    db.settings.text = {};
    changed = true;
  }
  if (!db.settings.metaPixels) {
    db.settings.metaPixels = [];
    changed = true;
  }
  // the first video section shipped empty and switched off; give it the brand clip (once)
  once("intro-video", () => {
    const v = db.settings.home?.sections.find((x) => x.id === "video-1");
    if (v?.video && !v.video.src) {
      v.video.src = INTRO_VIDEO;
      v.enabled = true;
    }
  });
  // the store sells in Egypt: move off the old USD default (once; Settings can change it after)
  once("currency-egp", () => {
    if (db.settings.brand && db.settings.brand.currency === "USD") db.settings.brand.currency = "EGP";
  });
  // hoodies shipped with a hard-coded size guide; make it editable
  const hoodies = db.categories.find((c) => c.id === "hoodies");
  if (hoodies && !hoodies.sizeChart) {
    hoodies.sizeChart = structuredClone(DEFAULT_SIZE_CHART);
    changed = true;
  }
  for (const t of db.templates) {
    // the first customizer shipped with flat vector blanks; swap in the photos
    if (t.views.some((v) => /^\/customizer\/hoodie-(front|back)\.svg$/.test(v.mockup))) {
      const s = seedTemplate();
      t.views = s.views.map((v) => ({ ...v, enabled: t.views.find((x) => x.side === v.side)?.enabled ?? v.enabled }));
      t.colors = s.colors;
      changed = true;
    }
  }
  return changed;
}

let cache: { db: DB; mtime: number } | null = null;
let queue: Promise<unknown> = Promise.resolve();

async function load(): Promise<DB> {
  try {
    const stat = await fs.stat(FILE);
    if (cache && cache.mtime === stat.mtimeMs) return cache.db;
    const db = JSON.parse(await fs.readFile(FILE, "utf8")) as DB;
    if (upgrade(db)) {
      await persist(db);
      return db;
    }
    cache = { db, mtime: stat.mtimeMs };
    return db;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    const db = seed();
    await persist(db);
    return db;
  }
}

async function persist(db: DB) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = `${FILE}.${randomUUID()}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  // Windows refuses the rename while another reader has the file open; retry briefly
  for (let i = 0; ; i++) {
    try {
      await fs.rename(tmp, FILE);
      break;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (i >= 6 || (code !== "EPERM" && code !== "EBUSY" && code !== "EACCES")) {
        await fs.rm(tmp, { force: true });
        throw e;
      }
      await new Promise((r) => setTimeout(r, 25 * (i + 1)));
    }
  }
  const stat = await fs.stat(FILE);
  cache = { db, mtime: stat.mtimeMs };
}

/* --- Neon: one jsonb row, optimistic locking ------------------------ */

/*
 * This server instance keeps its own copy of the store. Network transfer out
 * of Neon is billed, and the row holds every order, so instead of pulling it
 * on every request:
 *  - reads within FRESH_MS of the last check reuse the copy outright;
 *  - after that one small query compares versions, and the row is only sent
 *    again when another instance (or the dashboard) changed it;
 *  - our own writes replace the copy with exactly what was written.
 * Another instance's change shows up here within FRESH_MS.
 */
const FRESH_MS = 2_000;
let remote: { db: DB; version: number; at: number } | null = null;
let syncing: Promise<{ db: DB; version: number }> | null = null;

async function remoteSync(): Promise<{ db: DB; version: number }> {
  for (let i = 0; i < 5; i++) {
    const known = remote;
    const row = await neonRead<DB>(known?.version ?? 0);
    if (!row) {
      // first run on an empty project: seed it
      await neonCreate(seed());
      continue;
    }
    if (row.data === null) {
      if (known && known.version === row.version) {
        known.at = Date.now();
        return known;
      }
      remote = null; // our copy moved on while we asked; fetch the whole row
      continue;
    }
    let version = row.version;
    if (upgrade(row.data)) {
      const v = await neonWrite(row.data, row.version);
      if (v === null) continue;
      version = v;
    }
    remote = { db: row.data, version, at: Date.now() };
    return remote;
  }
  throw new Error("Couldn't load the store from the database.");
}

/** Check with the database now (one in-flight check shared by concurrent callers). */
function remoteFresh() {
  syncing ??= remoteSync().finally(() => (syncing = null));
  return syncing;
}

function remoteLoad(): Promise<{ db: DB; version: number }> {
  if (remote && Date.now() - remote.at < FRESH_MS) return Promise.resolve(remote);
  return remoteFresh();
}

async function remoteMutate<T>(fn: (db: DB) => T | Promise<T>): Promise<T> {
  for (let i = 0; i < 8; i++) {
    const cur = await remoteFresh();
    const db = structuredClone(cur.db); // readers share cur.db; never change it in place
    const out = await fn(db);
    const version = await neonWrite(db, cur.version);
    if (version !== null) {
      remote = { db, version, at: Date.now() };
      return out;
    }
    // someone else wrote in between (another serverless instance): redo on fresh data
    await new Promise((r) => setTimeout(r, 30 * (i + 1) + Math.random() * 40));
  }
  throw new Error("The store is busy, please try again.");
}

/* --- public API ---------------------------------------------------------- */

/** Read-only snapshot. Don't mutate the result; use `mutate`. */
export async function readDB(): Promise<DB> {
  let db: DB;
  if (neonEnabled()) db = (await remoteLoad()).db;
  else {
    await queue.catch(() => {});
    db = await load();
  }
  // prices rendered on the server use the currency chosen in Settings
  setCurrency(db.settings.brand?.currency);
  return db;
}

/**
 * Serialised read-modify-write. The callback may mutate `db` in place.
 * With Neon it can run more than once (on a write conflict), so keep it
 * free of side effects other than changing `db`.
 */
export function mutate<T>(fn: (db: DB) => T | Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    if (neonEnabled()) return remoteMutate(fn);
    const db = structuredClone(await load());
    const out = await fn(db);
    await persist(db);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

/** Public catalog for the storefront: only active items. */
export async function getCatalog(): Promise<Catalog> {
  const db = await readDB();
  const cats = db.categories.filter((c) => c.active).sort((a, b) => a.order - b.order);
  const catIds = new Set(cats.map((c) => c.id));
  return {
    settings: db.settings,
    wheel: publicWheel(db.wheel),
    categories: cats,
    products: db.products.filter((p) => p.active && catIds.has(p.categoryId)).sort((a, b) => a.rank - b.rank),
    templates: db.settings.customizerEnabled
      ? db.templates.filter((t) => t.active && t.views.some((v) => v.enabled)).sort((a, b) => a.order - b.order)
      : [],
    bostaPlaces: !!(db.integrations.bosta?.enabled && db.integrations.bosta.fields.apiKey),
  };
}
