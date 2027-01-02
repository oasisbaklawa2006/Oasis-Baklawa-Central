import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import JsBarcode from "jsbarcode";
import { Printer } from "lucide-react";
import { findTagBatch, logTagPrint } from "@/lib/departmentHead/tagPrint";

/** One 50 x 25 mm tag per tray, printed from the browser. Only the tags reach the paper. */
const PRINT_CSS = `
#tray-labels { display: none; }
@media print {
  @page { size: 50mm 25mm; margin: 0; }
  body > *:not(#tray-labels) { display: none !important; }
  #tray-labels { display: block; color: #000; background: #fff; font-family: sans-serif; }
  #tray-labels .tray-label { width: 50mm; height: 24.5mm; overflow: hidden; display: flex; flex-direction: column; align-items: center; justify-content: center; break-after: page; }
  #tray-labels svg { width: 46mm; height: 9mm; }
  #tray-labels b { font-size: 8pt; white-space: nowrap; }
  #tray-labels span { font-size: 6.5pt; white-space: nowrap; }
}`;

const MAX_TRAYS = 99;

interface Dates { madeOn?: string; useBy?: string | null }

function Tag({ batchCode, product, madeOn, useBy, tray, trays }: { batchCode: string; product: string; tray: number; trays: number } & Dates) {
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (svg.current) JsBarcode(svg.current, batchCode, { format: "CODE128", height: 40, width: 1.4, margin: 4, displayValue: false });
  }, [batchCode]);
  return (
    <div className="tray-label">
      <span>{product}</span>
      <svg ref={svg} preserveAspectRatio="none" />
      <b>{batchCode}</b>
      {madeOn || useBy ? <span>{[madeOn && `Made ${madeOn}`, useBy && `Use by ${useBy}`].filter(Boolean).join(" · ")}</span> : null}
      <span>Tray {tray} of {trays}</span>
    </div>
  );
}

export default function TrayTags({ batchCode, product, madeOn }: { batchCode: string; product: string; madeOn?: string }) {
  const [trays, setTrays] = useState("1");
  const [printing, setPrinting] = useState(0);
  const [dates, setDates] = useState<Dates>({});
  const [reason, setReason] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  // Kept until the print is logged, so a retry is counted once.
  const requestId = useRef<string | null>(null);
  const count = Number(trays);
  const valid = Number.isInteger(count) && count >= 1 && count <= MAX_TRAYS;

  useEffect(() => {
    if (!printing) return;
    // The tags draw their barcodes in their own effects, which have run by the next frame.
    const frame = requestAnimationFrame(() => {
      window.print();
      setPrinting(0);
    });
    return () => { cancelAnimationFrame(frame); };
  }, [printing]);

  const print = async () => {
    setBusy(true);
    setNote("");
    try {
      const batch = await findTagBatch(batchCode);
      let log = "no-log";
      if (batch) {
        requestId.current ??= crypto.randomUUID();
        log = await logTagPrint(batch.id, count, reason ?? "", requestId.current);
      }
      if (log === "reason-needed") {
        setReason((r) => r ?? "");
        setNote("These tags were printed before. Say why you are printing again.");
        return;
      }
      setDates({ madeOn: batch?.madeOn ?? madeOn, useBy: batch?.useBy });
      setNote([log === "no-log" ? "This print was not logged." : "", batch && !batch.useBy ? "No shelf life on this product, so no use-by date." : ""].filter(Boolean).join(" "));
      setReason(null);
      requestId.current = null;
      setPrinting(count);
    } catch (e) {
      setNote(`Not printed. ${e instanceof Error ? e.message : "Try again."}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1 text-xs text-[#5D564B]">
        Trays
        <input
          type="number" inputMode="numeric" min={1} max={MAX_TRAYS} value={trays}
          onChange={(e) => { setTrays(e.target.value); }}
          className="min-h-11 w-16 rounded-lg border border-[#E3DCCB] px-2 text-base"
        />
      </label>
      <button
        type="button" disabled={!valid || busy || (reason !== null && reason.trim().length < 3)} onClick={() => { void print(); }}
        className="flex min-h-11 items-center gap-1.5 rounded-lg border border-[#D5CCB7] bg-white px-3 text-sm font-semibold text-[#1C1915] disabled:opacity-50"
      >
        <Printer size={14} aria-hidden="true" /> Print tray tags
      </button>
      {reason !== null && (
        <input aria-label="Reason for reprint" placeholder="Reason, e.g. tag torn" maxLength={200} value={reason}
          onChange={(e) => { setReason(e.target.value); requestId.current = null; }}
          className="min-h-11 w-52 rounded-lg border border-[#E3DCCB] px-2 text-base" />
      )}
      {note && <p role="status" className="w-full text-xs text-[#5D564B]">{note}</p>}
      {printing > 0 && createPortal(
        <>
          <style>{PRINT_CSS}</style>
          <div id="tray-labels">
            {Array.from({ length: printing }, (_, i) => <Tag key={i} batchCode={batchCode} product={product} {...dates} tray={i + 1} trays={printing} />)}
          </div>
        </>,
        document.body,
      )}
    </div>
  );
}
