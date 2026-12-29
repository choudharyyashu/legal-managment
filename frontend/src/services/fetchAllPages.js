const PAGE_SIZE = 100; // the largest page the list APIs allow
const PARALLEL_REQUESTS = 4;

/**
 * Loads every page of a list API, so counts made from the result are complete.
 * `fetchPage({ page, limit })` resolves to `{ [key]: rows, pagination: { totalPages } }`.
 */
export async function fetchAllPages(fetchPage, key) {
  const first = await fetchPage({ page: 1, limit: PAGE_SIZE });
  const rows = Array.isArray(first?.[key]) ? [...first[key]] : [];
  const totalPages = Number(first?.pagination?.totalPages) || 1;

  for (let page = 2; page <= totalPages; page += PARALLEL_REQUESTS) {
    const count = Math.min(PARALLEL_REQUESTS, totalPages - page + 1);
    const results = await Promise.all(
      Array.from({ length: count }, (_, i) => fetchPage({ page: page + i, limit: PAGE_SIZE }))
    );
    results.forEach((result) => rows.push(...(Array.isArray(result?.[key]) ? result[key] : [])));
  }

  // A record added between two requests can move a row to the next page
  return [...new Map(rows.map((row) => [row.id, row])).values()];
}
