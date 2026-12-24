import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { defaultCoreRpcClient, type CoreRpcClient } from "@/lib/core-contracts/coreRpc";
import {
  listSupportMessages,
  postSupportReply,
  SUPPORT_REPLY_MAX,
  type SupportConversationFailure,
  type SupportMessage,
} from "@/lib/core-contracts/supportConversationContract";

const READ_FAILURE: Record<SupportConversationFailure, string> = {
  unavailable: "Customer messages are not available in this environment yet.",
  forbidden: "Your role cannot read customer messages.",
  missing: "This ticket no longer exists. Refresh the queue.",
  closed: "This ticket is closed.",
  invalid: "The conversation could not be read. Try again.",
  unknown: "The conversation could not be read. Try again.",
};

const SEND_FAILURE: Record<SupportConversationFailure, string> = {
  ...READ_FAILURE,
  forbidden: "Your role cannot answer customers.",
  closed: "This ticket was closed, so the reply was not sent.",
  invalid: `Write between 1 and ${SUPPORT_REPLY_MAX.toLocaleString("en-IN")} characters.`,
  unknown: "We could not confirm that the reply was sent. Press Send again; it will not be sent twice.",
};

const formatIst = (value: string) =>
  new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value));

const CORE_CLIENT = defaultCoreRpcClient();

interface Props {
  ticketId: string;
  closed: boolean;
  onReplied?: () => void;
  client?: CoreRpcClient;
}

/** What the customer wrote in the Buyers app about this ticket, and the staff answer they will see there. */
export default function SupportConversationPanel({ ticketId, closed, onReplied, client = CORE_CLIENT }: Props) {
  const inputId = useId();
  const [messages, setMessages] = useState<SupportMessage[] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // Kept until the text changes, so a retry after a lost answer cannot post twice.
  const attempt = useRef<{ body: string; key: string } | null>(null);

  // Only the newest read may update the list: an older answer that arrives late is out of date.
  const latestRead = useRef(0);
  const reload = useCallback(async () => {
    const read = ++latestRead.current;
    const result = await listSupportMessages(client, ticketId);
    if (read !== latestRead.current) return;
    if (result.ok === false) {
      setReadError(READ_FAILURE[result.failure]);
      return;
    }
    setReadError(null);
    setMessages(result.value);
  }, [client, ticketId]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const send = async () => {
    const body = draft.trim();
    if (attempt.current?.body !== body) attempt.current = { body, key: crypto.randomUUID() };
    setSending(true);
    setSendError(null);
    const result = await postSupportReply(client, ticketId, body, attempt.current.key);
    if (result.ok === false) {
      setSendError(SEND_FAILURE[result.failure]);
    } else {
      attempt.current = null;
      setDraft("");
      await reload();
      onReplied?.();
    }
    setSending(false);
  };

  return (
    <section aria-label="Conversation with the customer" className="space-y-3 rounded-lg border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-foreground">Conversation with the customer</h3>
        <Button type="button" size="sm" variant="ghost" onClick={() => void reload()}>Refresh messages</Button>
      </div>
      {readError && <p role="alert" className="text-xs text-destructive">{readError}</p>}
      {!messages && !readError && <p role="status" className="text-xs text-muted-foreground">Loading messages…</p>}
      {messages?.length === 0 && (
        <p className="text-xs text-muted-foreground">No messages yet. The customer has only sent the description above.</p>
      )}
      {messages && messages.length > 0 && (
        <ol className="max-h-80 space-y-2 overflow-y-auto">
          {messages.map((message) => (
            <li key={message.id} className={`max-w-[85%] rounded-lg p-2 text-xs ${message.fromCustomer ? "bg-muted" : "ml-auto bg-primary/10"}`}>
              <p className="font-medium text-foreground">
                {message.authorName ?? (message.fromCustomer ? "Customer" : "Oasis")}
                <span className="ml-2 font-normal text-muted-foreground">{formatIst(message.createdAt)} IST</span>
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words text-foreground">{message.body}</p>
            </li>
          ))}
        </ol>
      )}
      {closed ? (
        <p className="text-xs text-muted-foreground">This ticket is closed, so no reply can be added.</p>
      ) : messages && (
        <div className="space-y-2">
          <label htmlFor={inputId} className="text-xs font-medium">Reply to the customer</label>
          <Textarea id={inputId} value={draft} maxLength={SUPPORT_REPLY_MAX} disabled={sending} onChange={(event) => { setDraft(event.target.value); }} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={sending || draft.trim() === ""} onClick={() => void send()}>
              {sending ? "Sending…" : "Send reply"}
            </Button>
            <span className="text-xs text-muted-foreground">The customer sees it in the Buyers app.</span>
          </div>
        </div>
      )}
      {sendError && <p role="alert" className="text-xs text-destructive">{sendError}</p>}
    </section>
  );
}
