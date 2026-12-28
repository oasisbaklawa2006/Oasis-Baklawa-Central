import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import WhatNeedsMeNowPanel from "../WhatNeedsMeNowPanel";

describe("WhatNeedsMeNowPanel", () => {
  it("shows source failures instead of implying zero work", () => {
    render(
      <MemoryRouter>
        <WhatNeedsMeNowPanel
          status="ready"
          loadError={null}
          onRetry={() => undefined}
          result={{
            items: [],
            domains: {
              whatsapp: { state: "unavailable", reason: "WhatsApp work queue could not be read." },
              support: { state: "ok", itemCount: 0 },
              gifting: { state: "skipped", reason: "Gifting enquiries apply to admin roles only." },
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText(/Some sources could not be read/i)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing is waiting/i)).not.toBeInTheDocument();
  });

  it("renders a row with age and owner", () => {
    render(
      <MemoryRouter>
        <WhatNeedsMeNowPanel
          status="ready"
          loadError={null}
          onRetry={() => undefined}
          result={{
            items: [
              {
                id: "wa-1",
                category: "whatsapp",
                title: "Riyadh Trading",
                detail: "New message · Needs review",
                openedAt: new Date(Date.now() - 90 * 60_000).toISOString(),
                ownerLabel: "You",
                route: "/admin/operator-inbox",
              },
            ],
            domains: {
              whatsapp: { state: "ok", itemCount: 1 },
              support: { state: "ok", itemCount: 0 },
              gifting: { state: "skipped", reason: "Gifting enquiries apply to admin roles only." },
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("Riyadh Trading")).toBeInTheDocument();
    expect(screen.getByText(/Owner: You/i)).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/admin/operator-inbox");
  });
});