import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

/** The server returns at most 1000 rows a request, so the directory is read in pages. */
export async function fetchAllCompanies(client: SupabaseClient<Database>, pageSize = 1000) {
  const all: Database["public"]["Tables"]["companies"]["Row"][] = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await client
      .from("companies")
      .select("*")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    if (error) throw error;
    all.push(...(data ?? []));
    if (!data || data.length < pageSize) return all;
  }
}
