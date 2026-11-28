// Refreshes src/data/bosta-places.json (Bosta governorates and areas used at checkout).
// Usage: BOSTA_API_KEY=... node scripts/bosta-places.mjs
// Bosta's API is often slow: each governorate is saved to .bosta-places-cache/ as it arrives,
// so a rerun only fetches what is still missing.
import fs from "node:fs";
const K = process.env.BOSTA_API_KEY;
if (!K) throw new Error("Set BOSTA_API_KEY");
const B = "https://app.bosta.co/api/v2";
const out = new URL("../src/data/bosta-places.json", import.meta.url);
const cacheDir = new URL("../.bosta-places-cache/", import.meta.url);
fs.mkdirSync(cacheDir, { recursive: true });

async function get(path, tries = 3) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(`${B}/${path}`, { headers: { Authorization: K }, signal: AbortSignal.timeout(120_000) });
      const j = await r.json();
      if (j.success === false) throw new Error(j.message);
      return j.data;
    } catch (e) {
      console.log(`retry ${path} #${i}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 5000 * i));
    }
  }
  return null;
}

const cd = await get("cities", 8);
if (!cd) throw new Error("Could not load the city list");
const cities = (cd.list ?? cd).filter((c) => c.dropOffAvailability !== false);
for (let pass = 1; pass <= 6; pass++) {
  const missing = cities.filter((c) => !fs.existsSync(new URL(`${c._id}.json`, cacheDir)));
  if (!missing.length) break;
  console.log(`pass ${pass}: ${missing.length} governorates left`);
  for (const c of missing) {
    const ds = await get(`cities/${c._id}/districts`);
    if (!ds) continue;
    const districts = ds
      .filter((d) => d.dropOffAvailability !== false)
      .map((d) => ({ id: d.districtId, name: d.districtName, nameAr: d.districtOtherName ?? "", zone: d.zoneName ?? "" }));
    fs.writeFileSync(new URL(`${c._id}.json`, cacheDir), JSON.stringify({ id: c._id, name: c.name, nameAr: c.nameAr ?? "", districts }));
    console.log(`${c.name}: ${districts.length}`);
  }
}
const missing = cities.filter((c) => !fs.existsSync(new URL(`${c._id}.json`, cacheDir)));
if (missing.length) throw new Error(`Still missing: ${missing.map((c) => c.name).join(", ")}. Run again.`);
const snap = {
  fetchedAt: new Date().toISOString(),
  cities: cities.map((c) => JSON.parse(fs.readFileSync(new URL(`${c._id}.json`, cacheDir), "utf8"))).sort((a, b) => a.name.localeCompare(b.name)),
};
fs.writeFileSync(out, JSON.stringify(snap));
fs.rmSync(cacheDir, { recursive: true, force: true });
console.log(`DONE ${snap.cities.length} governorates, ${snap.cities.reduce((n, c) => n + c.districts.length, 0)} areas, ${fs.statSync(out).size} bytes`);
