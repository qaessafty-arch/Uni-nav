import { NextResponse, type NextRequest } from "next/server";
import { createSupabase } from "@campusnav/data/supabase";
import { SUPABASE_ANON_KEY, SUPABASE_URL, backendMode } from "@/lib/config";
import { clientKey, RateLimiter } from "@/lib/server/rate-limit";

/**
 * Daily database health check, called by the Vercel cron job in vercel.json.
 * Supabase pauses free projects after about a week without activity; this one
 * small read a day keeps the project active, and a failed run shows up in the
 * Vercel cron logs. Uses the public anon key and returns no data.
 */
export const dynamic = "force-dynamic";

const limiter = new RateLimiter(5, 60_000);
const NO_STORE = { "Cache-Control": "no-store" };

export async function GET(req: NextRequest) {
  if (!limiter.check(clientKey(req.headers)).allowed) return NextResponse.json({ status: "rate_limited" }, { status: 429, headers: NO_STORE });
  if (backendMode !== "supabase") return NextResponse.json({ status: "no_backend" }, { headers: NO_STORE });
  const { error } = await createSupabase({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY, persistSession: false }).from("universities").select("id").limit(1);
  return NextResponse.json({ status: error ? "unavailable" : "ok" }, { status: error ? 503 : 200, headers: NO_STORE });
}
