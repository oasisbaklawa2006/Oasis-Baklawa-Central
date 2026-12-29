import { supabase } from "@/integrations/supabase/client";
import { TV_GROUPS, type TvGroup } from "@/lib/tvDevice";

/** Browser wall TVs: a TV-role account bound to one screen in Core's `tv_devices`. Admin only (Core enforces it). */
const SCREENS: Record<TvGroup, { label: string; path: string }> = {
  ARABIC_SWEETS: { label: "Arabic Sweets", path: "/tv/arabic-sweets" },
  CHOCOLATES_CONFECTIONERY: { label: "Chocolate", path: "/tv/chocolate" },
  FUSION_SWEETS: { label: "Fusion Sweets", path: "/tv/fusion" },
  BAKERY: { label: "Bakery", path: "/tv/bakery" },
  SEASONED_NUTS_MIXES: { label: "Nuts and mixes", path: "/tv/nuts" },
  RGS: { label: "Ready Goods Store", path: "/tv/rgs" },
  PACKING_ASSEMBLY: { label: "Packing and Assembly", path: "/tv/packing" },
  DISPATCH: { label: "Dispatch", path: "/tv/dispatch" },
};
const SCREEN_MAP = new Map(Object.entries(SCREENS));
export const tvScreen = (group: TvGroup) => SCREEN_MAP.get(group) ?? { label: group, path: "" };

export const isTvGroup = (value: string): value is TvGroup => (TV_GROUPS as readonly string[]).includes(value);

export interface TvLogin {
  userId: string;
  name: string;
  /** The screen this login is registered to, or null when it has none. */
  device: { id: string; label: string; group: string; enabled: boolean } | null;
}

interface Result { data: unknown; error: { message?: string } | null }
type Rpc = (name: string, args: Record<string, unknown>) => PromiseLike<Result>;

const orThrow = (result: Result) => {
  if (result.error) throw new Error(result.error.message || "TV registration failed");
  return result.data;
};
const rpc: Rpc = (name, args) => (supabase.rpc as unknown as Rpc).call(supabase, name, args);

export async function listTvLogins(): Promise<TvLogin[]> {
  const users = orThrow(await supabase.from("users").select("id, full_name, name, email").in("role", ["tv_display", "tv_assembly", "tv_ready"])) as
    { id: string; full_name: string | null; name: string | null; email: string | null }[] | null;
  const devices = orThrow(await supabase.from("tv_devices").select("id, auth_user_id, device_label, tv_group, is_enabled, revoked_at")) as
    { id: string; auth_user_id: string; device_label: string; tv_group: string; is_enabled: boolean; revoked_at: string | null }[] | null;
  const byUser = new Map((devices ?? []).map((d) => [d.auth_user_id, d]));
  return (users ?? []).map((u) => {
    const d = byUser.get(u.id);
    return {
      userId: u.id,
      name: u.full_name || u.name || u.email || `TV login ${u.id.slice(0, 8)}`,
      device: d ? { id: d.id, label: d.device_label, group: d.tv_group, enabled: d.is_enabled && !d.revoked_at } : null,
    };
  });
}

export async function registerTv(userId: string, label: string, group: TvGroup): Promise<void> {
  orThrow(await rpc("register_tv_device", { p_auth_user_id: userId, p_device_label: label.trim(), p_tv_group: group }));
}

export async function disableTv(deviceId: string): Promise<void> {
  orThrow(await rpc("disable_tv_device", { p_device_id: deviceId, p_reason: "Turned off from Display Management" }));
}
