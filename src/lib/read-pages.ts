type QueryResult<T> = { data: T[] | null; error: { code: string; message: string } | null };

export const PAGE_SIZE = 250;

export async function readPages<T extends { id: string }>(query: (after: string | null) => PromiseLike<QueryResult<T>>): Promise<QueryResult<T>> {
  const rows: T[] = [];
  let after: string | null = null;
  for (;;) {
    const { data, error } = await query(after);
    if (error) return { data: null, error };
    if (!data?.length) return { data: rows, error: null };
    rows.push(...data);
    after = data[data.length - 1].id;
  }
}
