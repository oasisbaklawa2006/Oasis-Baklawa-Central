import { useState } from "react";
import { productionGovernedRpc } from "@/lib/production-lifecycle";
import { toast } from "sonner";
import { Loader2, Image as ImageIcon, CheckCircle2, XCircle, AlertTriangle, Flame, Clock } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { ProductionJob, PRIORITY_STYLES } from "./types";
import { formatJobQuantity } from "@/lib/production-lifecycle/jobQuantity";

interface Props {
  jobs: ProductionJob[];
  userId: string | undefined;
  onRefresh: () => void;
  /** The queue could not be read, so an empty list does not mean there are no jobs. */
  unavailable?: boolean;
}

export default function JobIntakeTab({ jobs, userId, onRefresh, unavailable }: Props) {
  const [acting, setActing] = useState<string | null>(null);
  const [rejectJobId, setRejectJobId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const pendingJobs = jobs.filter((j) => j.status === "pending");

  const handleAccept = async (jobId: string) => {
    setActing(jobId);
    const batchNum = `B-${Date.now().toString(36).toUpperCase()}`;
    const { error } = await productionGovernedRpc.acceptJob({
      p_job_id: jobId,
      p_batch_number: batchNum,
    });
    if (error) {
      toast.error(error.message || "Could not accept job");
    } else {
      toast.success("Job Accepted ✅");
      onRefresh();
    }
    setActing(null);
  };

  const handleReject = async () => {
    if (!rejectJobId || !rejectReason.trim()) {
      toast.error("Rejection reason is required");
      return;
    }
    setActing(rejectJobId);
    const { error } = await productionGovernedRpc.rejectJob({
      p_job_id: rejectJobId,
      p_rejection_reason: rejectReason,
    });
    if (error) {
      toast.error(error.message || "Could not reject job");
    } else {
      toast.success("Job Rejected");
      setRejectJobId(null);
      setRejectReason("");
      onRefresh();
    }
    setActing(null);
  };

  if (pendingJobs.length === 0) {
    return (
      <div className="text-center py-16">
        <CheckCircle2 size={48} className="mx-auto text-emerald-400 mb-3 opacity-50" />
        <p className="text-[#6B6358] font-bold uppercase  text-sm">{unavailable ? "Jobs could not be loaded" : "No Pending Jobs"}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {pendingJobs.map((job) => {
        const pri = PRIORITY_STYLES[job.priority] || PRIORITY_STYLES.normal;
        return (
          <motion.div
            key={job.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className={`bg-white rounded-2xl border-l-[6px] ${pri.border} p-4 shadow-sm`}
          >
            <div className="flex gap-3">
              <div className="w-16 h-16 bg-[#F1EDE3] rounded-xl flex-shrink-0 flex items-center justify-center overflow-hidden border border-[#E3DCCB]">
                {job.product?.image_url ? (
                  <img src={job.product.image_url} alt="" className="w-full h-full object-cover" />
                ) : (
                  <ImageIcon size={20} className="text-slate-300" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="font-semibold text-[#1C1915] text-base leading-tight truncate" style={{ fontFamily: "inherit" }}>{job.product?.name || "Unknown SKU"}</h2>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className={`text-xs font-semibold uppercase  px-2 py-0.5 rounded ${pri.bg} ${pri.text}`}>
                    {job.priority === "red" ? <Flame size={10} className="inline mr-1" /> : null}
                    {pri.label}
                  </span>
                  {job.product?.sku && <span className="text-xs text-[#6B6358] font-mono">{job.product.sku}</span>}
                </div>
                <div className="flex items-center gap-4 mt-2 text-sm">
                  <span className="font-semibold text-[#1C1915]">To make: {formatJobQuantity(job)}</span>
                  {job.order_id && (
                    <span className="text-xs text-[#6B6358] font-bold">
                      {job.order?.order_number || `SO-${job.order_id.split("-")[0].toUpperCase()}`}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex gap-2 mt-3 pt-3 border-t border-[#EEEAE0]">
              <button
                onClick={() => { void handleAccept(job.id); }}
                disabled={acting === job.id}
                className="flex-1 py-3 rounded-xl bg-emerald-700 text-white font-semibold text-xs uppercase  active:scale-95 flex items-center justify-center gap-1.5"
              >
                {acting === job.id ? <Loader2 size={14} className="animate-spin" /> : <><CheckCircle2 size={14} /> Accept Job</>}
              </button>
              <button
                onClick={() => { setRejectJobId(job.id); }}
                aria-label={`Reject ${job.product?.name || "job"}`}
                className="py-3 px-4 rounded-xl bg-red-50 text-red-700 font-semibold text-xs uppercase  active:scale-95 border border-red-200"
              >
                <XCircle size={14} />
              </button>
            </div>
          </motion.div>
        );
      })}

      {/* Reject Modal */}
      <AnimatePresence>
        {rejectJobId && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.9 }}
              animate={{ scale: 1 }}
              exit={{ scale: 0.9 }}
              className="bg-white rounded-2xl w-full max-w-sm shadow-2xl p-5 space-y-4"
            >
              <h3 className="font-semibold text-lg text-[#1C1915]">Reject Job</h3>
              <textarea
                value={rejectReason}
                onChange={(e) => { setRejectReason(e.target.value); }}
                placeholder="Reason for rejection (required)..."
                className="w-full border border-[#E3DCCB] rounded-xl p-3 text-sm min-h-[100px] outline-none focus:border-red-400"
              />
              <div className="flex gap-2">
                <button onClick={() => { setRejectJobId(null); setRejectReason(""); }} className="flex-1 py-3 rounded-xl bg-[#F1EDE3] text-[#5D564B] font-bold text-sm">
                  Cancel
                </button>
                <button onClick={() => { void handleReject(); }} disabled={!!acting} className="flex-1 py-3 rounded-xl bg-red-600 text-white font-semibold text-sm active:scale-95">
                  {acting ? <Loader2 size={14} className="animate-spin mx-auto" /> : "Confirm Reject"}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
