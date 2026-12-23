import { packetThread } from "./operatorInboxReplies";
import { formatDistanceToNow } from "date-fns";
import { ChevronRight, Clock, Pin } from "lucide-react";
import type { MouseEvent } from "react";
import { cn } from "@/lib/utils";
import type { OperatorInboxPacket } from "./operatorInboxTypes";
import {
  inferLocalIntentFromText,
  operatorInboxIntentRowBorderClass,
  operatorInboxPacketPreviewSummary,
  packetStitchedPlainText,
} from "./operatorInboxUtils";
import { OperatorInboxIntentDot } from "./OperatorInboxReadOnlyPanels";
import { latestInboundSnippet, NEW_MESSAGE_LABEL, packetNeedsReview, packetPlainStatus } from "./operatorInboxTriage";

export interface OperatorInboxPacketRowProps {
  packet: OperatorInboxPacket;
  selected: boolean;
  pinned: boolean;
  onSelect: (packet: OperatorInboxPacket) => void;
  onPin: (id: string, e: MouseEvent) => void;
  /** Optional id for keyboard aria-activedescendant */
  rowId?: string;
  /** Denser layout for virtualized list */
  compact?: boolean;
  /** Plain-English "Team · Owner" line. Omitted (no line) when ownership could not be read; never guessed. */
  teamOwnerLabel?: string;
}

export function OperatorInboxPacketRow({
  packet,
  selected,
  pinned,
  onSelect,
  onPin,
  rowId,
  compact = false,
  teamOwnerLabel,
}: OperatorInboxPacketRowProps) {
  const stitchedText = packetStitchedPlainText(packet.stitched_content);
  const intent = inferLocalIntentFromText(stitchedText);
  const thread = packetThread(packet);
  const needsReview = packetNeedsReview(thread);
  const status = packetPlainStatus(thread);
  // Prefer the customer's own latest words; fall back to the packet preview when messages are not loaded.
  const snippet = latestInboundSnippet(packet.messages) || operatorInboxPacketPreviewSummary(packet);
  const displayName = packet.customer_name?.trim() || packet.phone_number || "Unknown sender";
  return (
    <div
      id={rowId}
      role="option"
      aria-selected={selected}
      tabIndex={-1}
      onClick={() => onSelect(packet)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(packet);
        }
      }}
      className={cn(
        "cursor-pointer border-b border-gray-200 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-green-600 focus-visible:ring-offset-2",
        compact ? "p-2.5" : "p-4",
        selected ? "border-l-4 border-l-green-500 bg-green-50" : cn("border-l-4", operatorInboxIntentRowBorderClass(intent.tone), "hover:bg-gray-50"),
        needsReview && !selected && "bg-green-50/40",
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className={cn("truncate font-semibold text-gray-900", compact && "text-sm")}>{displayName}</p>
            <OperatorInboxIntentDot tone={intent.tone} label={intent.label} />
          </div>
          {packet.customer_name?.trim() && packet.phone_number ? (
            <p className="truncate text-xs text-gray-500">{packet.phone_number}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className={cn(
              "min-h-11 min-w-11 rounded p-1.5 text-gray-500 hover:bg-gray-200 hover:text-gray-900 md:min-h-9 md:min-w-9",
              pinned && "text-amber-700",
            )}
            title={pinned ? "Unpin" : "Pin (local)"}
            aria-pressed={pinned}
            onClick={(e) => onPin(packet.id, e)}
          >
            <Pin className={cn("h-4 w-4", pinned && "fill-amber-200")} aria-hidden />
          </button>
          <ChevronRight className="h-5 w-5 text-gray-400" aria-hidden />
        </div>
      </div>

      <p className={cn("mt-1 line-clamp-2 text-gray-700", compact ? "text-xs" : "text-sm")} data-operator-inbox-snippet>
        {snippet || "No message text"}
      </p>

      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-gray-600">
        {needsReview ? (
          <span
            className="rounded bg-green-600 px-1.5 py-0.5 text-[10px] font-semibold text-white"
            data-operator-inbox-new-message
          >
            {NEW_MESSAGE_LABEL}
          </span>
        ) : null}
        <span className={cn("font-medium", status.tone === "needs_review" ? "text-amber-800" : "text-gray-600")} data-operator-inbox-status>
          {status.label}
        </span>
        <span className="flex items-center text-gray-500">
          <Clock className="mr-1 h-3 w-3" aria-hidden />
          {formatDistanceToNow(new Date(packet.last_message_at), { addSuffix: true })}
        </span>
      </div>
      {teamOwnerLabel ? (
        <p className="mt-0.5 truncate text-xs text-gray-500" data-operator-inbox-team-owner>
          {teamOwnerLabel}
        </p>
      ) : null}
    </div>
  );
}
