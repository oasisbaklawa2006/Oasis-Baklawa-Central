import { supabase } from "@/integrations/supabase/client";

export interface StaffOption {
  id: string;
  name: string;
}

const NOT_STAFF = /buyer|customer|client|pending|tv_display|system_service|catalogue_contributor/i;

/** Core refuses anyone who is not active staff, so this list only narrows the choice. */
export async function loadActiveStaff(): Promise<StaffOption[]> {
  const { data, error } = await supabase
    .from("users")
    .select("id, full_name, name, email, role")
    .eq("is_active", true)
    .is("deleted_at", null)
    .order("full_name");
  if (error) throw new Error(error.message);
  return data.filter((row) => row.role && !NOT_STAFF.test(row.role)).map((row) => ({ id: row.id, name: `${row.full_name || row.name || row.email || row.id.slice(0, 8)} (${row.role})` }));
}
