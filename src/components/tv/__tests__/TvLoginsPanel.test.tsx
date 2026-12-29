import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TvLoginsPanel } from "../TvLoginsPanel";

const rpc = vi.fn();
let users: unknown[] = [];
let devices: unknown[] = [];
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (table: string) => ({
      select: () => {
        const result = { data: table === "users" ? users : devices, error: null };
        return { in: () => Promise.resolve(result), then: (resolve: (v: typeof result) => void) => { resolve(result); } };
      },
    }),
  },
}));

afterEach(() => { rpc.mockReset(); users = []; devices = []; });

describe("TvLoginsPanel", () => {
  it("registers an unregistered TV login to the chosen screen through Core", async () => {
    users = [{ id: "u1", full_name: "Wall TV 1", name: null, email: null }];
    rpc.mockResolvedValue({ data: null, error: null });
    render(<TvLoginsPanel />);
    await screen.findByText("Not registered");
    fireEvent.change(screen.getByLabelText("Screen for Wall TV 1"), { target: { value: "BAKERY" } });
    fireEvent.change(screen.getByLabelText("Name of the TV for Wall TV 1"), { target: { value: " Bakery wall " } });
    fireEvent.click(screen.getByText("Register TV"));
    await waitFor(() => { expect(rpc).toHaveBeenCalledWith("register_tv_device", { p_auth_user_id: "u1", p_device_label: "Bakery wall", p_tv_group: "BAKERY" }); });
  });

  it("shows where a registered TV should open, turns it off, and shows Core's refusal", async () => {
    users = [{ id: "u1", full_name: "Wall TV 1", name: null, email: null }];
    devices = [{ id: "d1", auth_user_id: "u1", device_label: "Packing wall", tv_group: "PACKING_ASSEMBLY", is_enabled: true, revoked_at: null }];
    rpc.mockResolvedValue({ data: null, error: { message: "Not authorised to register TV devices" } });
    render(<TvLoginsPanel />);
    await screen.findByText("On: Packing and Assembly, open /tv/packing");
    fireEvent.click(screen.getByText("Turn off"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not authorised");
    expect(rpc).toHaveBeenCalledWith("disable_tv_device", expect.objectContaining({ p_device_id: "d1" }));
  });
});
