import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { nextSpin, publicWheel, type SpinResult } from "@/data/wheel";
import { readDB } from "@/server/db";
import { cleanEmail, getSpin, spin, tooManySpins, type SpinRow } from "@/server/wheel";

export const runtime = "nodejs";

const COOKIE = "dravx_spin";

const result = (r: SpinRow, again: boolean): SpinResult => ({
  ok: true,
  sliceId: r.slice_id,
  label: r.label,
  code: r.type === "none" ? null : r.code,
  minSubtotal: r.min_subtotal,
  expiresAt: r.expires_at,
  used: !!r.used_at,
  spunAt: r.created_at,
  again,
});

const fail = (error: string, status: number) => NextResponse.json<SpinResult>({ ok: false, error }, { status });

const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "Africa/Cairo" });

/** POST { email }: spin once per email. The same device gets its first result back until the dashboard's number of days has passed. */
export async function POST(req: Request) {
  try {
    const db = await readDB();
    if (!publicWheel(db.wheel)) return fail("The wheel is closed right now.", 404);

    const jar = await cookies();
    const mine = jar.get(COOKIE)?.value;
    if (mine) {
      const r = await getSpin(mine.slice(0, 20));
      const next = r && nextSpin(r.created_at, db.wheel!.againDays);
      if (r && next! > new Date()) {
        if (r.expires_at > new Date().toISOString()) return NextResponse.json(result(r, true));
        return fail(`You've already had your spin. You can spin again on ${day(next!)}.`, 409);
      }
    }

    const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
    if (await tooManySpins(ip)) return fail("Too many tries from your network. Try again in an hour.", 429);

    const email = cleanEmail((await req.json().catch(() => null))?.email);
    if (!email) return fail("Please enter a valid email.", 400);

    const out = await spin(db.wheel!, ip, email);
    // the code itself isn't shown: anyone could type someone else's email
    if ("spunAt" in out) return fail(`This email already had its spin. It can spin again on ${day(nextSpin(out.spunAt, db.wheel!.againDays))}.`, 409);
    const r = out.row;
    jar.set(COOKIE, r.code, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      // only remembers which spin was theirs; the waiting time is checked above
      maxAge: 400 * 86_400,
    });
    return NextResponse.json(result(r, false));
  } catch (e) {
    console.error("wheel spin failed", e);
    return fail("The wheel got stuck. Please try again.", 500);
  }
}
