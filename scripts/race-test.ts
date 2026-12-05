/**
 * Double-booking race test against the local database.
 *
 * Fires N simultaneous create_booking() calls for the SAME staff member and
 * slot, each on its own connection/transaction. Exactly one must succeed; the
 * rest must fail with `slot_taken`. The created booking is removed afterwards.
 *
 *   npm run db:start && npm run db:reset   # once
 *   npm run test:race
 */
import { config } from "dotenv";
config({ path: [".env.local", ".env"] });
import postgres from "postgres";

const DB_URL =
  process.env.SUPABASE_DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const PARALLEL = 8;

const SHOP = "00000000-0000-4000-8000-000000000001";
const GIORGI = "00000000-0000-4000-8000-0000000000a1";
const HAIRCUT = "00000000-0000-4000-8000-0000000000b1";
const CUSTOMER = "00000000-0000-4000-8000-0000000000c1";

async function main() {
  const sql = postgres(DB_URL, { max: PARALLEL + 1, onnotice: () => {} });
  try {
    // A free 10:00 slot for Giorgi (Mon–Sat) on the first such day after tomorrow.
    const [slot] = await sql<{ start_at: Date }[]>`
      select (d::date + time '10:00') at time zone 'Asia/Tbilisi' as start_at
      from generate_series((now() at time zone 'Asia/Tbilisi')::date + 2,
                           (now() at time zone 'Asia/Tbilisi')::date + 9, interval '1 day') d
      where extract(dow from d) between 1 and 6
        and not exists (
          select 1 from public.bookings b
          where b.staff_id = ${GIORGI} and b.status <> 'cancelled'
            and (b.start_at at time zone 'Asia/Tbilisi')::date = d::date)
      order by d limit 1`;
    if (!slot) throw new Error("No free test slot found; run `npm run db:reset` first.");
    console.log(`Racing ${PARALLEL} requests for ${slot.start_at.toISOString()} …`);

    const attempts = Array.from({ length: PARALLEL }, (_, i) =>
      sql
        .begin(async (tx) => {
          const [row] = await tx<{ id: string }[]>`
            select id from public.create_booking(
              ${SHOP}, ${GIORGI}, ${HAIRCUT}, ${slot.start_at}, 'online',
              ${CUSTOMER}, ${`Race ${i}`}, '+995555111111')`;
          return { ok: true as const, id: row.id };
        })
        .catch((e: Error) => ({ ok: false as const, error: e.message })),
    );
    const results = await Promise.all(attempts);

    const wins = results.filter((r) => r.ok);
    const losses = results.filter((r) => !r.ok);
    for (const r of results) console.log(r.ok ? `  ✔ booked ${r.id}` : `  ✘ ${r.error}`);

    for (const w of wins) await sql`delete from public.bookings where id = ${w.id}`;

    const pass = wins.length === 1 && losses.every((l) => !l.ok && l.error === "slot_taken");
    console.log(pass ? "\nPASS: exactly one booking was created." : "\nFAIL");
    process.exitCode = pass ? 0 : 1;
  } finally {
    await sql.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
