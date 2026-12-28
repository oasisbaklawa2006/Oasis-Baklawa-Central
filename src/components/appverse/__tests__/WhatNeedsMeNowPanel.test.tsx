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
                route: "/admin/operator-inbox?packet=pkt-1",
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
    expect(screen.getByRole("link")).toHaveAttribute("href", "/admin/operator-inbox?packet=pkt-1");
  });

  it("shows a visible notice when support or gifting lists are truncated", () => {
    render(
      <MemoryRouter>
        <WhatNeedsMeNowPanel
          status="ready"
          loadError={null}
          onRetry={() => undefined}
          result={{
            items: [],
            domains: {
              whatsapp: { state: "ok", itemCount: 0 },
              support: { state: "ok", itemCount: 40, truncated: true },
              gifting: { state: "ok", itemCount: 25, truncated: true },
            },
          }}
        />
      </MemoryRouter>,
    );

    expect(screen.getByText("More not shown")).toBeInTheDocument();
    const bullets = screen.getAllByRole("listitem").map((node) => String(node.textContent));
    expect(bullets.some((text) => /complaints are not shown/i.test(text))).toBe(true);
    expect(bullets.some((text) => /gifting enquiries are not shown/i.test(text))).toBe(true);
  });
});