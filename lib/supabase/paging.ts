/**
 * PostgREST returns at most 1000 rows per request (`max_rows` in supabase/config.toml, also the hosted default) and
 * cuts a longer result short without an error. Every read that needs all of its rows (all users' preferences, every
 * candidate job, the whole skill list) goes through `fetchAll`, ordered by a unique key so pages never overlap or skip.
 */
export const PAGE_ROWS = 1000;
const MAX_PAGES = 200;

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;

/** Read every row: `page(from, to)` is the query with `.range(from, to)` applied. */
export async function fetchAll<T>(label: string, page: (from: number, to: number) => Page<T>): Promise<T[]> {
  const rows: T[] = [];
  for (let n = 0; n < MAX_PAGES; n++) {
    const from = n * PAGE_ROWS;
    const { data, error } = await page(from, from + PAGE_ROWS - 1);
    if (error) throw new Error(`${label}: ${error.message}`);
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_ROWS) return rows;
  }
  throw new Error(`${label}: more than ${MAX_PAGES * PAGE_ROWS} rows`);
}
