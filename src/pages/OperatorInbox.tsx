import { cn } from "@/lib/utils";
import { ArrowLeft } from "lucide-react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import WhatsAppInbox from "@/components/WhatsAppInbox";
import { OperatorInboxWorkspacePersistenceGate } from "@/components/whatsapp/OperatorInboxWorkspacePersistenceGate";
import { WhatsAppWorkQueue } from "@/components/whatsapp/workQueue/WhatsAppWorkQueue";
import { OperatorInboxSourceHandoff } from "@/components/whatsapp/OperatorInboxSourceHandoff";
import { useWhatsAppPermissions } from "@/hooks/useWhatsAppPermissions";

/**
 * What AdminLayout leaves for a page: its header, the padding of <main> and, below lg, the bottom navigation.
 * A full viewport height here pushes the reply box under the edge of the screen.
 */
const SHELL_HEIGHT = "h-[calc(100dvh-10.5rem)] sm:h-[calc(100dvh-11rem)] lg:h-[calc(100dvh-4.75rem)]";

/**
 * /admin/operator-inbox and /admin/whatsapp.
 *
 * Default: the simple work queue (Needs Action first). The full conversation console is unchanged
 * and is reached with ?packet=<id> (from a task, or an existing deep link) or ?view=all, which is
 * limited to users who can assign or close. The role gate is a UI default; RLS and the Core RPCs
 * remain the enforcement.
 */
export default function OperatorInbox() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const wa = useWhatsAppPermissions();

  const packetParam = searchParams.get("packet")?.trim();
  const wantsAll = searchParams.get("view") === "all";
  const canViewAll = wa.has("wa.intake.assign") || wa.has("wa.intake.close");

  if (wantsAll && !packetParam) {
    // Do not mount the full console (and its queries) until the viewer's permissions are known.
    if (wa.loading) {
      return (
        <div className="flex h-screen items-center justify-center text-sm text-ops-olive-grey" role="status">
          Checking your WhatsApp access…
        </div>
      );
    }
    if (!canViewAll) return <Navigate to="/admin/operator-inbox" replace />;
  }

  if (packetParam || wantsAll) {
    return (
      <OperatorInboxWorkspacePersistenceGate>
        <div
          // On a phone or tablet one conversation is the whole screen, like a chat app: nothing scrolls behind it.
          className={cn("flex flex-col max-lg:fixed max-lg:inset-0 max-lg:z-40 max-lg:!h-[100dvh] max-lg:bg-background max-lg:pb-[env(safe-area-inset-bottom)] max-lg:pt-[env(safe-area-inset-top)]", SHELL_HEIGHT)}
          data-conversation-open
        >
          <div className="flex h-10 shrink-0 items-center border-b border-ops-border bg-ops-panel px-3">
            <button
              type="button"
              onClick={() => navigate("/admin/operator-inbox")}
              className="inline-flex items-center gap-1 rounded text-sm font-medium text-ops-secondary-ink outline-none hover:text-ops-olive-leaf focus-visible:ring-2 focus-visible:ring-ops-focus focus-visible:ring-offset-2"
              data-back-to-work-queue
            >
              <ArrowLeft className="h-4 w-4" aria-hidden /> Back to work queue
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden [&>[role=main]]:!h-full">
            <WhatsAppInbox />
          </div>
        </div>
      </OperatorInboxWorkspacePersistenceGate>
    );
  }

  // Fixed height only beside the desktop sidebar. On a phone the page scrolls as one: a box of fixed
  // height inside a scrolling page left a blank band under a list cut to one card.
  return (
    <div className="flex min-h-0 flex-col lg:h-[calc(100dvh-4.75rem)]">
      {!wa.loading && wa.has("wa.intake.read") && wa.has("wa.intake.triage") && (
        <OperatorInboxSourceHandoff />
      )}
      <div className="min-h-0 flex-1">
        <WhatsAppWorkQueue
          canViewAllConversations={canViewAll}
          onOpenAllConversations={() => navigate("/admin/operator-inbox?view=all")}
          onOpenConversation={(packetId) => navigate(`/admin/operator-inbox?packet=${encodeURIComponent(packetId)}`)}
        />
      </div>
    </div>
  );
}
