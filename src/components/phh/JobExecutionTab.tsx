import { useCallback, useEffect, useState, useRef } from "react";
import TrayTags from "./TrayTags";
import { supabase } from "@/integrations/supabase/client";
import { productionGovernedRpc } from "@/lib/production-lifecycle";
import { rgsGovernedRpc } from "@/lib/rgsGovernedRpc";
import { toast } from "sonner";
import { Loader2, Play, Pause, RotateCcw, Image as ImageIcon, AlertTriangle, Camera, Send, Lock, ChevronRight, CheckCircle2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { ProductionJob, STAGE_ORDER, STAGE_LABELS, PRIORITY_STYLES, DEPARTMENTS } from "./types";
import { executionFieldsForDepartment } from "./departmentExecutionFields";
import { formatJobQuantity, jobPackWeightKg, toGramPrecision } from "@/lib/production-lifecycle/jobQuantity";
import { WASTE_REASONS } from "./wasteReasons";
import { jobBatchCode } from "./productionBatch";

// Temporary typed boundary for production_issues, pending regenerated
// project-wide Supabase definitions (same escape-hatch pattern used
// elsewhere in this programme).
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const issuesDb = supabase as unknown as { from: (relation: string) => any };

type OpenIssue = {
  id: string;
  job_id: string;
  issue_type: string;
  comment: string;
  created_at: string;
};

const STAGE_LABEL_BY_KEY = new Map(Object.entries(STAGE_LABELS));

interface Props {
  jobs: ProductionJob[];
  userId: string | undefined;
  department: string;
  onRefresh: () => void;
  /** The queue could not be read, so an empty list does not mean there are no jobs. */
  unavailable?: boolean;
}

export default function JobExecutionTab({ jobs, userId, department, onRefresh, unavailable }: Props) {
  const [acting, setActing] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  // Always the live row: a copy kept from the tap would still offer "Start" after production had started.
  const selectedJob = jobs.find((j) => j.id === selectedJobId && ["accepted", "in_production", "paused"].includes(j.status)) ?? null;
  const [producedQty, setProducedQty] = useState("");
  const [wastedQty, setWastedQty] = useState("");
  const [wasteReason, setWasteReason] = useState("");
  // One id per wastage-only entry, kept until it saves, so a retry records once and a second lost batch still counts.
  const wasteAttempt = useRef<string | null>(null);
  const [pauseReason, setPauseReason] = useState<string>("");
  const [pauseComment, setPauseComment] = useState("");
  const [showPauseModal, setShowPauseModal] = useState(false);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [issueType, setIssueType] = useState("material");
  const [issueComment, setIssueComment] = useState("");
  const [executionMetadata, setExecutionMetadata] = useState<Record<string, string>>({});
  const [openIssues, setOpenIssues] = useState<OpenIssue[]>([]);
  const [resolutionNotesById, setResolutionNotesById] = useState<Record<string, string>>({});

  const activeJobs = jobs.filter((j) => ["accepted", "in_production", "paused"].includes(j.status));
  // Finished, and waiting for someone to confirm the goods have left the department.
  const unsentJobs = jobs.filter((j) => j.status === "completed" && Number(j.produced_qty) > 0);
  const executionFields = executionFieldsForDepartment(department);
  const departmentLabel = DEPARTMENTS.find((d) => d.value === department)?.label ?? department;

  // resolve_production_issue had zero callers anywhere in Central --
  // report_production_issue (above) closed the report side, but nothing
  // ever fetched or resolved an open issue once reported. Scoped to the
  // currently open job so the same worker/department that's dealing with
  // the job can close out a fixed issue right where they reported it,
  // without a separate admin screen.
  const fetchOpenIssues = useCallback(async (jobId: string) => {
    const { data } = await issuesDb
      .from("production_issues")
      .select("id, job_id, issue_type, comment, created_at")
      .eq("job_id", jobId)
      .eq("status", "open")
      .order("created_at", { ascending: false });
    setOpenIssues((data ?? []) as OpenIssue[]);
  }, []);

  const openJobId = selectedJob?.id ?? null;
  useEffect(() => {
    // Numbers typed for one job must never carry over to the next.
    setProducedQty("");
    setWastedQty("");
    setWasteReason("");
    setExecutionMetadata({});
    if (!openJobId) { setOpenIssues([]); return; }
    void fetchOpenIssues(openJobId);
  }, [openJobId, fetchOpenIssues]);

  const handleResolveIssue = async (issue: OpenIssue) => {
    const notes = (resolutionNotesById[issue.id] ?? "").trim();
    if (!notes) {
      toast.error("Enter resolution notes");
      return;
    }
    setActing(issue.id);
    const { error } = await rgsGovernedRpc.rpc("resolve_production_issue", {
      p_issue_id: issue.id,
      p_resolution_notes: notes,
    });
    if (error) {
      toast.error(error.message || "Could not resolve issue");
    } else {
      toast.success("✅ Issue Resolved");
      setOpenIssues((prev) => prev.filter((i) => i.id !== issue.id));
      setResolutionNotesById((prev) => { const next = { ...prev }; delete next[issue.id]; return next; });
      onRefresh();
    }
    setActing(null);
  };

  const handleStart = async (job: ProductionJob) => {
    setActing(job.id);
    const { error } = await productionGovernedRpc.startJob({ p_job_id: job.id }, job);
    if (error) {
      toast.error(error.message || "Could not start production");
    } else {
      toast.success("🏭 Production Started");
      onRefresh();
    }
    setActing(null);
  };

  const handlePause = async () => {
    if (!selectedJob || !pauseReason) return;
    setActing(selectedJob.id);
    const { error } = await productionGovernedRpc.pauseJob({
      p_job_id: selectedJob.id,
      p_reason: pauseReason,
      p_comment: pauseComment || null,
    }, selectedJob);
    if (error) {
      toast.error(error.message || "Could not pause production");
    } else {
      toast.success("⏸ Production Paused");
      setShowPauseModal(false);
      setPauseReason("");
      setPauseComment("");
      onRefresh();
    }
    setActing(null);
  };

  const handleResume = async (job: ProductionJob) => {
    setActing(job.id);
    const { error } = await productionGovernedRpc.resumeJob({ p_job_id: job.id }, job);
    if (error) {
      toast.error(error.message || "Could not resume production");
    } else {
      toast.success("▶ Production Resumed");
      onRefresh();
    }
    setActing(null);
  };

  const handleAdvanceStage = async (job: ProductionJob) => {
    const currentIdx = STAGE_ORDER.indexOf(job.stage);
    if (currentIdx >= STAGE_ORDER.length - 1) return;
    const nextStage = STAGE_ORDER[currentIdx + 1];
    setActing(job.id);
    const { error } = await productionGovernedRpc.advanceStage({ p_job_id: job.id }, job);
    if (error) {
      toast.error(error.message || "Could not advance stage");
    } else {
      toast.success(`Stage → ${STAGE_LABELS[nextStage]}`);
      onRefresh();
    }
    setActing(null);
  };

  const handleComplete = async (job: ProductionJob) => {
    // Order jobs are counted in sealed packs on the floor and recorded in kilograms, which is what Core keeps.
    const packKg = jobPackWeightKg(job);
    const counted = parseFloat(producedQty) || 0;
    const produced = packKg === null ? counted : toGramPrecision(counted * packKg);
    const wasted = parseFloat(wastedQty) || 0;

    // A whole batch can be lost. That is recorded on its own and the job stays open for the remake.
    const wasteOnly = produced === 0 && wasted > 0;

    if (produced < 0 || (produced === 0 && !wasteOnly)) {
      toast.error(packKg === null ? "Enter produced quantity" : "Enter how many packs were made");
      return;
    }
    if (packKg !== null && !Number.isInteger(counted)) {
      toast.error("Enter whole packs only. Ready Goods receives sealed packs.");
      return;
    }
    if (wastedQty.trim() === "" || wasted < 0) {
      toast.error("Enter the wastage, or 0 if there was none");
      return;
    }
    if (wasted > 0 && !wasteReason) {
      toast.error("Choose why it was wasted");
      return;
    }
    if (produced > job.assigned_qty * 1.1) {
      toast.error(packKg === null
        ? `Produced (${produced}) exceeds assigned qty (${job.assigned_qty}) by >10%`
        : `Made comes to ${toGramPrecision(produced)} kg. This job is for ${job.assigned_qty} kg, and the limit is 10% over.`);
      return;
    }

    setActing(job.id);

    // Record output (append-only, idempotent by correlation id), then declare
    // ready. Sending to Ready Goods is a separate tap, made when the goods leave. RGS stock is NOT touched here -- accepted_qty only ever posts at
    // RGS acceptance, once the goods have actually been dispatched, received
    // and accepted. This job's role ends at "declared ready + dispatched";
    // it does not itself increase permanent RGS inventory.
    const metadataPayload: Record<string, string | number> = {};
    for (const field of executionFields) {
      const raw = executionMetadata[field.key];
      if (raw === undefined || raw === "") continue;
      metadataPayload[field.key] = field.type === "number" ? Number(raw) : raw;
    }

    if (wasted > 0) metadataPayload.waste_reason = wasteReason;
    // A lost batch gets no batch code: nothing from it goes anywhere.
    const batchCode = userId && !wasteOnly ? await jobBatchCode(job.id, userId) : null;

    const { error: outputError } = await productionGovernedRpc.recordOutput({
      p_job_id: job.id,
      p_produced_qty: produced,
      p_wasted_qty: wasted,
      p_batch_number: wasteOnly ? job.batch_number : batchCode ?? job.batch_number,
      p_notes: wasted > 0 ? `Wastage reason: ${wasteReason}` : null,
      p_execution_metadata: metadataPayload,
      // The same entry pressed twice, or retried after a lost answer, is recorded once.
      p_correlation_id: wasteOnly
        ? `waste-${job.id}-${(wasteAttempt.current ??= crypto.randomUUID())}`
        : `output-${job.id}-${produced}-${wasted}`,
    }, job);
    if (outputError) {
      toast.error(outputError.message || "Could not record output");
      setActing(null);
      return;
    }

    if (wasteOnly) {
      wasteAttempt.current = null;
      toast.success("Wastage recorded. The job stays open for the remake.");
      setWastedQty("");
      setWasteReason("");
      setProducedQty("");
      onRefresh();
      setActing(null);
      return;
    }

    const { error: readyError } = await productionGovernedRpc.declareReady({ p_job_id: job.id }, {
      ...job,
      stage: "ready",
    });
    if (readyError) {
      toast.error(readyError.message || "Could not declare production ready");
      setActing(null);
      return;
    }

    toast.success(`Recorded${batchCode ? ` as batch ${batchCode}` : ""}. Tap "Left for Ready Goods" when the goods leave.`);
    setSelectedJobId(null);
    setProducedQty("");
    setWastedQty("");
    setWasteReason("");
    setExecutionMetadata({});
    onRefresh();
    setActing(null);
  };

  const handleSendUnsent = async (job: ProductionJob) => {
    setActing(job.id);
    const { error } = await productionGovernedRpc.dispatchToRgs(
      { p_job_id: job.id, p_dispatched_qty: job.produced_qty },
      { ...job, status: "ready" },
    );
    if (error) toast.error(error.message || "Could not send to Ready Goods");
    else {
      toast.success("Sent to Ready Goods. The store confirms when it receives the packs.");
      onRefresh();
    }
    setActing(null);
  };

  const handleReportIssue = async () => {
    if (!selectedJob || !issueComment.trim()) {
      toast.error("Enter issue details");
      return;
    }
    setActing(selectedJob.id);
    const { error } = await rgsGovernedRpc.rpc("report_production_issue", {
      p_job_id: selectedJob.id,
      p_department: department,
      p_issue_type: issueType,
      p_comment: issueComment,
      p_correlation_id: crypto.randomUUID(),
    });
    if (error) {
      toast.error(error.message || "Could not report issue");
      setActing(null);
      return;
    }
    toast.success("⚠️ Issue Reported");
    setShowIssueModal(false);
    setIssueComment("");
    void fetchOpenIssues(selectedJob.id);
    setActing(null);
  };

  if (activeJobs.length === 0 && unsentJobs.length === 0) {
    return (
      <div className="text-center py-16">
        <Play size={48} className="mx-auto text-slate-300 mb-3" />
        <p className="text-[#6B6358] font-bold uppercase  text-sm">{unavailable ? "Jobs could not be loaded" : "No Active Jobs"}</p>
        {!unavailable && <p className="text-xs text-[#6B6358] mt-1">Accept jobs from the Intake tab first</p>}
      </div>
    );
  }

  // Detail view for a selected job
  if (selectedJob) {
    const stageIdx = STAGE_ORDER.indexOf(selectedJob.stage);
    const pri = PRIORITY_STYLES[selectedJob.priority] || PRIORITY_STYLES.normal;
    const packKg = jobPackWeightKg(selectedJob);

    return (
      <div className="space-y-4">
        {/* Back */}
        <button onClick={() => { setSelectedJobId(null); }} className="text-sm font-bold text-[#6B6358] flex items-center gap-1">
          ← Back to Active Jobs
        </button>

        {/* Job Header */}
        <div className={`bg-white rounded-2xl border-2 ${pri.border} p-4`}>
          <div className="flex gap-3 items-start">
            <div className="w-16 h-16 bg-[#F1EDE3] rounded-xl flex-shrink-0 flex items-center justify-center overflow-hidden">
              {selectedJob.product?.image_url ? (
                <img src={selectedJob.product.image_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <ImageIcon size={20} className="text-slate-300" />
              )}
            </div>
            <div>
              <h3 className="font-semibold text-lg text-[#1C1915]">{selectedJob.product?.name}</h3>
              <span className={`text-xs font-semibold uppercase px-3 py-1 rounded-full mt-1 inline-block ${pri.bg} ${pri.text}`}>{pri.label}</span>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {([["To make", formatJobQuantity(selectedJob)], ["Batch", selectedJob.batch_number || "None yet"], ["Stage", STAGE_LABELS[selectedJob.stage] ?? selectedJob.stage]] as const).map(([label, value]) => (
              <div key={label} className={`min-w-0 ${label === "To make" ? "col-span-2 sm:col-span-1" : ""}`}><dt className="text-sm text-[#6B6358]">{label}</dt><dd className="break-words text-lg font-semibold">{value}</dd></div>
            ))}
          </dl>
        </div>

        {/* Stage Progress */}
        <div className="bg-white rounded-2xl p-4 border border-[#E3DCCB]">
          <p className="text-xs font-semibold uppercase  text-[#6B6358] mb-3">Production Stage</p>
          <div className="flex items-center gap-1">
            {STAGE_ORDER.map((s, i) => (
              <div key={s} className="flex-1 flex flex-col items-center">
                <div className={`w-full h-2 rounded-full ${i <= stageIdx ? "bg-emerald-500" : "bg-[#E3DCCB]"}`} />
                <span className={`text-xs font-medium mt-1 ${i <= stageIdx ? "text-emerald-600" : "text-[#6B6358]"}`}>{STAGE_LABEL_BY_KEY.get(s) ?? s}</span>
              </div>
            ))}
          </div>
          {stageIdx < STAGE_ORDER.length - 1 && selectedJob.status === "in_production" && (
            <button
              onClick={() => { void handleAdvanceStage(selectedJob); }}
              disabled={!!acting}
              className="w-full mt-3 py-2.5 rounded-xl bg-[#1B1915] text-white font-bold text-xs uppercase  active:scale-95 flex items-center justify-center gap-1"
            >
              Advance to {STAGE_LABELS[STAGE_ORDER[stageIdx + 1]]} <ChevronRight size={14} />
            </button>
          )}
        </div>

        {/* Start / Pause / Resume */}
        {selectedJob.status === "accepted" && (
          <button
            onClick={() => { void handleStart(selectedJob); }}
            disabled={!!acting}
            className="w-full py-4 rounded-2xl bg-blue-600 text-white font-semibold text-sm uppercase  active:scale-95 flex items-center justify-center gap-2"
          >
            {acting ? <Loader2 size={16} className="animate-spin" /> : <><Play size={16} /> Start Production</>}
          </button>
        )}

        {selectedJob.status === "in_production" && (
          <button
            onClick={() => { setShowPauseModal(true); }}
            disabled={!!acting}
            className="w-full py-3 rounded-xl bg-[#FFEEC7] text-[#7A4B00] font-semibold text-xs uppercase  active:scale-95 flex items-center justify-center gap-2"
          >
            <Pause size={14} /> Pause Production
          </button>
        )}

        {selectedJob.status === "paused" && (
          <button
            onClick={() => { void handleResume(selectedJob); }}
            disabled={!!acting}
            className="w-full py-3 rounded-xl bg-emerald-600 text-white font-semibold text-xs uppercase  active:scale-95 flex items-center justify-center gap-2"
          >
            {acting ? <Loader2 size={14} className="animate-spin" /> : <><RotateCcw size={14} /> Resume Production</>}
          </button>
        )}

        {/* Data Entry for completion */}
        {/* Core takes output only while the job is running, so a paused job is resumed first. */}
        {selectedJob.status === "in_production" && (
          <div className="bg-white rounded-2xl p-4 border border-[#E3DCCB] space-y-3">
            <p className="text-xs font-semibold uppercase  text-[#6B6358]">Completion Data</p>
            {Number(selectedJob.wasted_qty) > 0 && (
              <p className="text-xs font-bold text-red-700">{toGramPrecision(Number(selectedJob.wasted_qty))} wasted is already recorded. Don't enter it again.</p>
            )}
            <div>
              <label className="text-xs font-bold text-[#6B6358] uppercase" htmlFor="job-produced">{packKg === null ? "Produced Qty" : `Packs made (${packKg} kg each)`}</label>
              <input id="job-produced" type="number" inputMode="decimal" min="0" step={packKg === null ? "any" : "1"} value={producedQty} onChange={(e) => { setProducedQty(e.target.value); }} placeholder="0"
                className="w-full border border-[#E3DCCB] rounded-xl p-3 text-lg font-semibold outline-none focus:border-emerald-500 mt-1" />
            </div>
            <div>
              <label className="text-xs font-bold text-[#6B6358] uppercase" htmlFor="job-wasted">{packKg === null ? "Wasted Qty" : "Wasted (kg)"}</label>
              <input id="job-wasted" type="number" inputMode="decimal" min="0" step="any" value={wastedQty} onChange={(e) => { setWastedQty(e.target.value); }} placeholder="0"
                className="w-full border border-[#E3DCCB] rounded-xl p-3 text-lg font-semibold outline-none focus:border-red-400 mt-1" />
            </div>
            {parseFloat(wastedQty) > 0 && (
              <div>
                <label className="text-xs font-bold text-[#6B6358] uppercase" htmlFor="job-waste-reason">Why was it wasted?</label>
                <select id="job-waste-reason" value={wasteReason} onChange={(e) => { setWasteReason(e.target.value); }}
                  className="w-full border border-[#E3DCCB] rounded-xl p-3 text-sm font-semibold bg-white mt-1">
                  <option value="">Choose a reason</option>
                  {WASTE_REASONS.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
                </select>
              </div>
            )}
            {executionFields.length > 0 && (
              <div className="space-y-2 rounded-xl bg-[#F7F5EF] p-3">
                <p className="text-xs font-semibold uppercase  text-[#6B6358]">{departmentLabel} details</p>
                {executionFields.map((field) => (
                  <div key={field.key}>
                    <label className="text-xs font-bold text-[#6B6358] uppercase">{field.label}</label>
                    <input
                      type={field.type}
                      value={executionMetadata[field.key] ?? ""}
                      placeholder={field.placeholder}
                      onChange={(e) => { setExecutionMetadata((prev) => ({ ...prev, [field.key]: e.target.value })); }}
                      className="w-full border border-[#E3DCCB] rounded-lg p-2 text-sm outline-none focus:border-emerald-500 mt-1"
                    />
                  </div>
                ))}
              </div>
            )}
            {producedQty && (
              <p className="text-xs font-bold text-[#6B6358]">
                {packKg === null
                  ? `Total ${toGramPrecision(parseFloat(producedQty || "0") + parseFloat(wastedQty || "0"))} of ${selectedJob.assigned_qty} assigned`
                  : `${toGramPrecision(parseFloat(producedQty || "0") * packKg + parseFloat(wastedQty || "0"))} kg used of ${selectedJob.assigned_qty} kg planned`}
              </p>
            )}
            <button
              onClick={() => { void handleComplete(selectedJob); }}
              disabled={!!acting}
              className="w-full py-4 rounded-2xl bg-emerald-700 text-white font-semibold text-sm uppercase  active:scale-95 flex items-center justify-center gap-2 shadow-lg"
            >
              {acting ? <Loader2 size={16} className="animate-spin" /> : parseFloat(wastedQty) > 0 && !(parseFloat(producedQty) > 0) ? "Record wastage only" : <><Lock size={16} /> Finish job</>}
            </button>
          </div>
        )}

        {/* Open Issues for this job */}
        {openIssues.length > 0 && (
          <div className="bg-white rounded-2xl p-4 border border-red-200 space-y-3">
            <p className="text-xs font-semibold uppercase  text-red-500">Open issues on this job</p>
            {openIssues.map((issue) => (
              <div key={issue.id} className="rounded-xl border border-[#E3DCCB] p-3 space-y-2">
                <p className="text-xs font-bold uppercase text-[#6B6358]">{issue.issue_type}</p>
                <p className="text-sm text-[#3A352D]">{issue.comment}</p>
                <textarea
                  value={resolutionNotesById[issue.id] ?? ""}
                  onChange={(e) => { setResolutionNotesById((prev) => ({ ...prev, [issue.id]: e.target.value })); }}
                  placeholder="Resolution notes (what fixed it)..."
                  className="w-full border border-[#E3DCCB] rounded-lg p-2 text-sm min-h-[60px] outline-none focus:border-emerald-500"
                />
                <button
                  onClick={() => { void handleResolveIssue(issue); }}
                  disabled={!!acting}
                  className="w-full py-2.5 rounded-xl bg-emerald-600 text-white font-semibold text-xs uppercase  active:scale-95 flex items-center justify-center gap-1"
                >
                  {acting === issue.id ? <Loader2 size={14} className="animate-spin" /> : <><CheckCircle2 size={14} /> Mark Resolved</>}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Report Issue */}
        <button
          onClick={() => { setShowIssueModal(true); }}
          disabled={!!acting}
          className="w-full py-3 rounded-xl bg-red-50 text-red-600 font-semibold text-xs uppercase  border border-red-200 active:scale-95 flex items-center justify-center gap-2"
        >
          <AlertTriangle size={14} /> Report Issue
        </button>

        {/* Pause Modal */}
        <AnimatePresence>
          {showPauseModal && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
              <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }} className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-4">
                <h3 className="font-semibold text-lg">Pause Reason</h3>
                <div className="flex flex-col gap-2">
                  {[
                    { val: "machine_breakdown", label: "🔧 Machine Breakdown" },
                    { val: "material_shortage", label: "📦 Material Shortage" },
                    { val: "other", label: "📝 Other" },
                  ].map((r) => (
                    <button key={r.val} onClick={() => { setPauseReason(r.val); }}
                      className={`py-3 px-4 rounded-xl text-sm font-bold text-left border-2 ${pauseReason === r.val ? "border-amber-500 bg-amber-50" : "border-[#E3DCCB]"}`}>
                      {r.label}
                    </button>
                  ))}
                </div>
                <textarea value={pauseComment} onChange={(e) => { setPauseComment(e.target.value); }} placeholder="Additional notes..." className="w-full border border-[#E3DCCB] rounded-xl p-3 text-sm min-h-[80px] outline-none" />
                <div className="flex gap-2">
                  <button onClick={() => { setShowPauseModal(false); }} className="flex-1 py-3 rounded-xl bg-[#F1EDE3] font-bold text-sm">Cancel</button>
                  <button onClick={() => { void handlePause(); }} disabled={!pauseReason || !!acting} className="flex-1 py-3 rounded-xl bg-[#FFEEC7] text-[#7A4B00] font-semibold text-sm active:scale-95">Confirm Pause</button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Issue Modal */}
        <AnimatePresence>
          {showIssueModal && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
              <motion.div initial={{ scale: 0.9 }} animate={{ scale: 1 }} exit={{ scale: 0.9 }} className="bg-white rounded-2xl w-full max-w-sm p-5 space-y-4">
                <h3 className="font-semibold text-lg text-red-600">Report Issue</h3>
                <div className="flex gap-2">
                  {["material", "machine", "delay"].map((t) => (
                    <button key={t} onClick={() => { setIssueType(t); }}
                      className={`flex-1 py-2.5 rounded-xl text-xs font-semibold uppercase border-2 ${issueType === t ? "border-red-500 bg-red-50 text-red-600" : "border-[#E3DCCB] text-[#6B6358]"}`}>
                      {t}
                    </button>
                  ))}
                </div>
                <textarea value={issueComment} onChange={(e) => { setIssueComment(e.target.value); }} placeholder="Describe the issue..." className="w-full border border-[#E3DCCB] rounded-xl p-3 text-sm min-h-[100px] outline-none" />
                <div className="flex gap-2">
                  <button onClick={() => { setShowIssueModal(false); }} className="flex-1 py-3 rounded-xl bg-[#F1EDE3] font-bold text-sm">Cancel</button>
                  <button onClick={() => { void handleReportIssue(); }} disabled={!!acting} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-semibold text-sm active:scale-95 flex items-center justify-center gap-1">
                    {acting ? <Loader2 size={14} className="animate-spin" /> : "Submit Issue"}
                  </button>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  // Job list
  return (
    <div className="space-y-3">
      {unsentJobs.map((job) => (
        <div key={job.id} className="rounded-2xl border-l-[6px] border-amber-500 bg-white p-4 shadow-sm">
          <h2 className="text-sm font-semibold text-[#1C1915]" style={{ fontFamily: "inherit" }}>{job.product?.name}</h2>
          <p className="mt-1 text-sm text-[#6B6358]">{formatJobQuantity(job, job.produced_qty)} made. Waiting to leave for Ready Goods.</p>
          {job.batch_number?.startsWith("OAS-") && <div className="mt-2"><TrayTags batchCode={job.batch_number} product={job.product?.name ?? ""} /></div>}
          <button
            onClick={() => { void handleSendUnsent(job); }}
            disabled={!!acting}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-semibold text-white active:scale-95"
          >
            {acting === job.id ? <Loader2 size={16} className="animate-spin" /> : <><Send size={16} /> Left for Ready Goods</>}
          </button>
        </div>
      ))}
      {activeJobs.map((job) => {
        const pri = PRIORITY_STYLES[job.priority] || PRIORITY_STYLES.normal;
        const stageIdx = STAGE_ORDER.indexOf(job.stage);
        const stagePercent = ((stageIdx + 1) / STAGE_ORDER.length) * 100;

        return (
          <motion.div
            key={job.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            onClick={() => { setSelectedJobId(job.id); }}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedJobId(job.id); } }}
            className={`bg-white rounded-2xl border-l-[6px] ${pri.border} p-4 shadow-sm active:scale-[0.98] transition-transform cursor-pointer`}
          >
            <div className="flex gap-3 items-center">
              <div className="w-14 h-14 bg-[#F1EDE3] rounded-xl flex-shrink-0 flex items-center justify-center overflow-hidden">
                {job.product?.image_url ? (
                  <img src={job.product.image_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={18} className="text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="font-semibold text-[#1C1915] text-sm truncate" style={{ fontFamily: "inherit" }}>{job.product?.name}</h2>
                <p className="text-xs text-[#6B6358] font-bold">Batch: {job.batch_number || "—"} • To make: {formatJobQuantity(job)}</p>
                <div className="flex items-center gap-2 mt-1.5">
                  <div className="flex-1 h-1.5 bg-[#F1EDE3] rounded-full">
                    <div className="h-full bg-emerald-500 rounded-full transition-all" style={{ width: `${stagePercent}%` }} />
                  </div>
                  <span className="text-xs font-semibold text-[#6B6358] uppercase">{STAGE_LABELS[job.stage]}</span>
                </div>
              </div>
              <div className="flex flex-col items-center gap-1">
                <span className={`text-xs font-semibold uppercase px-1.5 py-0.5 rounded ${
                  job.status === "paused" ? "bg-amber-100 text-amber-800" : "bg-blue-100 text-blue-700"
                }`}>
                  {job.status === "paused" ? "⏸ PAUSED" : job.status === "accepted" ? "READY" : "▶ ACTIVE"}
                </span>
                <ChevronRight size={16} className="text-[#6B6358]" />
              </div>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}
