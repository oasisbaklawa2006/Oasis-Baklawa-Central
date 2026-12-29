import { useCallback, useEffect, useState } from "react";
import { Loader2, Tv } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import ShowFirst from "@/components/appverse/ShowFirst";
import { TV_GROUPS, type TvGroup } from "@/lib/tvDevice";
import { disableTv, isTvGroup, listTvLogins, registerTv, tvScreen, type TvLogin } from "@/lib/tv/tvLogins";

const message = (error: unknown) => (error instanceof Error ? error.message : "TV registration failed");

function TvLoginRow({ login, onChanged }: { login: TvLogin; onChanged: () => Promise<void> }) {
  const current = login.device && isTvGroup(login.device.group) ? login.device.group : null;
  const [group, setGroup] = useState<TvGroup>(current ?? "PACKING_ASSEMBLY");
  const [label, setLabel] = useState(login.device?.label ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (cause) {
      setError(message(cause));
    } finally {
      setBusy(false);
    }
  };

  const on = !!login.device?.enabled;
  const status = !login.device ? "Not registered" : on && current ? `On: ${tvScreen(current).label}, open ${tvScreen(current).path}` : "Turned off";

  return (
    <div className="rounded-lg border border-border p-3 space-y-2" data-testid="tv-login">
      <p className="text-sm font-semibold text-foreground">{login.name}</p>
      <p className="text-[11px] text-muted-foreground">{status}</p>
      <div className="flex flex-wrap gap-2">
        <select aria-label={`Screen for ${login.name}`} className="h-9 rounded-md border border-border bg-background px-3 text-sm"
          value={group} onChange={(e) => { if (isTvGroup(e.target.value)) setGroup(e.target.value); }}>
          {TV_GROUPS.map((g) => <option key={g} value={g}>{tvScreen(g).label}</option>)}
        </select>
        <Input aria-label={`Name of the TV for ${login.name}`} className="h-9 w-56" value={label} onChange={(e) => { setLabel(e.target.value); }} placeholder="Packing wall TV" />
        <Button size="sm" disabled={busy || !label.trim()} onClick={() => void run(() => registerTv(login.userId, label, group))}>
          {busy && <Loader2 size={14} className="mr-2 animate-spin" />}
          {on ? "Save" : "Register TV"}
        </Button>
        {on && login.device && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { const id = login.device?.id; if (id) void run(() => disableTv(id)); }}>Turn off</Button>
        )}
      </div>
      {error && <p role="alert" className="text-[11px] text-destructive">{error}</p>}
    </div>
  );
}

/** Registers a TV-role login to one wall screen, so a TV's web browser can show it. */
export function TvLoginsPanel() {
  const [logins, setLogins] = useState<TvLogin[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setLogins(await listTvLogins());
      setError(null);
    } catch (cause) {
      setError(message(cause));
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  return (
    <section className="bg-card border border-border rounded-2xl p-4 space-y-3">
      <div className="flex items-center gap-2">
        <Tv size={16} className="text-primary" />
        <h2 className="text-sm font-semibold text-foreground">Wall TVs that use a web browser</h2>
      </div>
      <p className="text-xs text-muted-foreground">
        Give each TV its own login with a TV role (Users page). Register it here to one screen, then sign in on the TV and open the address shown.
      </p>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
      {!logins && !error && <Loader2 size={18} className="animate-spin text-primary" />}
      {logins?.length === 0 && <p className="text-xs text-muted-foreground">No TV logins yet.</p>}
      <ShowFirst count={3}>{logins?.map((login) => <TvLoginRow key={login.userId} login={login} onChanged={load} />)}</ShowFirst>
    </section>
  );
}
