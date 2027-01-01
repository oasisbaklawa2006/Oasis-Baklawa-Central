import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { outletApi, type OutletLogins } from "@/lib/outlet3pgs/outletBooking";
import { card } from "@/components/outlet3pgs/styles";

/** Admins say which outlet each outlet-manager login belongs to. */
export default function OutletLoginsPanel() {
  const [data, setData] = useState<OutletLogins | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await outletApi.logins());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load outlet logins");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const assign = async (userId: string, code: string) => {
    try {
      await outletApi.assign(userId, code || null);
      toast.success("Outlet saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save the outlet");
    }
    await load();
  };

  return (
    <section aria-label="Outlet logins" className={`${card} space-y-2`}>
      <h2 className="font-semibold text-[#1C1915]">Outlet logins</h2>
      {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      {data && data.logins.length === 0 && (
        <p className="text-sm text-[#6B6358]">No outlet logins yet. Invite one from Users with the role Outlet Manager.</p>
      )}
      {data?.logins.map((login) => (
        <label key={login.user_id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>{login.email}</span>
          <select aria-label={`Outlet for ${login.email}`} value={login.outlet_code ?? ""} onChange={(e) => { void assign(login.user_id, e.target.value); }}
            className="min-h-11 rounded-lg border border-[#D5CCB7] bg-white px-2 font-semibold">
            <option value="">Not linked</option>
            {data.outlets.map((outlet) => <option key={outlet.code} value={outlet.code}>{outlet.name}</option>)}
          </select>
        </label>
      ))}
    </section>
  );
}
