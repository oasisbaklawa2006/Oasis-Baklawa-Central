import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ComplaintEvidence from "../ComplaintEvidence";

const mock = vi.hoisted(() => ({ read: vi.fn(), sign: vi.fn(), bucket: vi.fn(), filter: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      if (table !== "commercial_complaints") throw new Error(`Unexpected table ${table}`);
      return { select: () => ({ eq: (column: string, value: string) => {
        mock.filter(column, value);
        return { maybeSingle: mock.read };
      } }) };
    },
    storage: { from: (bucket: string) => {
      mock.bucket(bucket);
      return { createSignedUrl: mock.sign };
    } },
  },
}));

const complaintId = "20000000-0000-4000-8000-000000000002";
const file = (name: string) => ({
  kind: "storage_object", bucket_id: "complaint-evidence", object_path: `company/user/order/${name}`,
});
const complaint = (evidence_references: unknown) => ({
  data: { complaint_type: "DAMAGE", description: "Four boxes arrived crushed.", evidence_references }, error: null,
});

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><ComplaintEvidence complaintId={complaintId} actorId="staff-id" /></QueryClientProvider>);
}

beforeEach(() => {
  vi.resetAllMocks();
  mock.sign.mockImplementation(async (path: string) => ({ data: { signedUrl: `https://files.test/${path}?token=t` }, error: null }));
});

describe("ComplaintEvidence", () => {
  it("shows photos inline and PDFs as links, through signed URLs on the private bucket", async () => {
    mock.read.mockResolvedValue(complaint([file("a.jpg"), file("b.pdf")]));
    mount();

    expect(await screen.findByRole("img", { name: "Claim photo 1" })).toHaveAttribute(
      "src", "https://files.test/company/user/order/a.jpg?token=t");
    expect(screen.getByRole("link", { name: "Open claim document 2 (PDF)" })).toHaveAttribute(
      "href", "https://files.test/company/user/order/b.pdf?token=t");
    expect(screen.getByText("Four boxes arrived crushed.")).toBeInTheDocument();
    expect(mock.bucket).toHaveBeenCalledWith("complaint-evidence");
    expect(mock.filter).toHaveBeenCalledWith("id", complaintId);
  });

  it("signs new links when a ticket is reopened, so an old link cannot expire on screen", async () => {
    mock.read.mockResolvedValue(complaint([file("a.jpg")]));
    const client = new QueryClient();
    const view = () => (
      <QueryClientProvider client={client}><ComplaintEvidence complaintId={complaintId} actorId="staff-id" /></QueryClientProvider>
    );
    const first = render(view());
    await screen.findByRole("img", { name: "Claim photo 1" });
    first.unmount();
    await new Promise((resolve) => setTimeout(resolve, 10));

    render(view());
    expect(screen.getByRole("status")).toHaveTextContent("Loading claim evidence");
    await screen.findByRole("img", { name: "Claim photo 1" });
    expect(mock.sign).toHaveBeenCalledTimes(2);
  });

  it("shows typed evidence as text and never as a link", async () => {
    mock.read.mockResolvedValue(complaint(["https://evil.test/photo.jpg"]));
    mount();
    expect(await screen.findByText("https://evil.test/photo.jpg")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(mock.sign).not.toHaveBeenCalled();
  });

  it("does not sign a reference to any other bucket", async () => {
    mock.read.mockResolvedValue(complaint([{ kind: "storage_object", bucket_id: "receipts", object_path: "a/b/c/d.jpg" }]));
    mount();
    expect(await screen.findByText(/Unrecognised evidence entry/)).toBeInTheDocument();
    expect(mock.sign).not.toHaveBeenCalled();
  });

  it("keeps the other files visible when one cannot be opened", async () => {
    mock.read.mockResolvedValue(complaint([file("gone.jpg"), file("ok.png")]));
    mock.sign.mockImplementation(async (path: string) => path.endsWith("gone.jpg")
      ? { data: null, error: { message: "Object not found" } }
      : { data: { signedUrl: "https://files.test/ok" }, error: null });
    mount();
    expect(await screen.findByRole("img", { name: "Claim photo 2" })).toBeInTheDocument();
    expect(screen.getByText("Claim photo 1 could not be opened.")).toBeInTheDocument();
  });

  it("says so when a photo fails to download, and tries again once its link is renewed", async () => {
    mock.read.mockResolvedValue(complaint([file("a.jpg"), file("b.jpg")]));
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><ComplaintEvidence complaintId={complaintId} actorId="staff-id" /></QueryClientProvider>);

    fireEvent.error(await screen.findByRole("img", { name: "Claim photo 1" }));
    expect(screen.getByText("Claim photo 1 could not be opened.")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Claim photo 2" })).toBeInTheDocument();

    mock.sign.mockImplementation(async (path: string) => ({ data: { signedUrl: `https://files.test/${path}?token=new` }, error: null }));
    await act(() => client.refetchQueries());
    expect(await screen.findByRole("img", { name: "Claim photo 1" })).toHaveAttribute(
      "src", "https://files.test/company/user/order/a.jpg?token=new");
  });

  it("says so when the evidence cannot be read, instead of showing none", async () => {
    mock.read.mockResolvedValue({ data: null, error: { message: "denied" } });
    mount();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the claim evidence.");
    expect(screen.getByRole("button", { name: "Retry evidence" })).toBeInTheDocument();
  });

  it("treats a complaint hidden by row security as a failure", async () => {
    mock.read.mockResolvedValue({ data: null, error: null });
    mount();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("says when the buyer sent no evidence", async () => {
    mock.read.mockResolvedValue(complaint([]));
    mount();
    expect(await screen.findByText("The buyer attached no evidence.")).toBeInTheDocument();
  });
});
