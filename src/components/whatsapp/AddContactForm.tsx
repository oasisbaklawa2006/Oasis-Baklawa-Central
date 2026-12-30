import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import {
  confirmWhatsAppCaseIdentity,
  searchWhatsAppB2BCompanies,
  type B2BCompanyCandidate,
} from "@/lib/wa-governance/caseDecisionDesk";
import { saveWhatsAppCompanyContact } from "@/lib/wa-governance/companyContacts";

/** Saves who is writing against a customer. It opens no prices or balances. */
export function AddContactForm({ caseId, packetId, onSaved }: { caseId: string; packetId: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [companies, setCompanies] = useState<B2BCompanyCandidate[]>([]);
  const [company, setCompany] = useState<B2BCompanyCandidate | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setMessage(null);
    try {
      await action();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : "Could not save. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const search = () =>
    run(async () => {
      const found = await searchWhatsAppB2BCompanies(supabase, query);
      setCompanies(found);
      setCompany(null);
      if (found.length === 0) setMessage("No customer found. New traders need a customer record first.");
    });

  const save = () =>
    run(async () => {
      if (!company) return;
      await saveWhatsAppCompanyContact(supabase, { packetId, companyId: company.id, contactName: name });
      try {
        await confirmWhatsAppCaseIdentity(supabase, {
          caseId,
          companyId: company.id,
          verificationMethod: "OPERATOR_VERIFIED",
          disclosureScope: [],
          mayReceiveClarification: true,
          mayConfirmCommercialScope: false,
          validUntil: null,
          identityEvidence: { note: "Saved as a contact", packet_id: packetId },
          idempotencyKey: `add-contact:${caseId}:${company.id}`,
        });
      } catch (caught) {
        const reason = caught instanceof Error ? caught.message : "please try again";
        throw new Error(`Contact saved, but this case was not confirmed: ${reason}`);
      }
      await onSaved();
    });

  return (
    <div className="mt-3 space-y-3 border-t border-slate-200 pt-3">
      <label className="block text-sm text-slate-700">
        Name
        <Input className="mt-1 h-12 text-base" value={name} maxLength={200} onChange={(event) => { setName(event.target.value); }} />
      </label>
      <label className="block text-sm text-slate-700">
        Company
        <span className="mt-1 flex gap-2">
          <Input className="h-12 text-base" value={query} placeholder="Name, phone or GST" onChange={(event) => { setQuery(event.target.value); }} />
          <Button type="button" variant="outline" className="h-12" disabled={busy || query.trim().length < 2} onClick={() => void search()}>
            Search
          </Button>
        </span>
      </label>
      {companies.length > 0 ? (
        <div className="max-h-44 space-y-1 overflow-auto">
          {companies.map((item) => (
            <button
              key={item.id}
              type="button"
              aria-pressed={company?.id === item.id}
              className="min-h-11 w-full rounded border border-slate-200 px-3 text-left text-sm aria-pressed:border-emerald-600 aria-pressed:bg-emerald-50"
              onClick={() => { setCompany(item); }}
            >
              {item.business_name}
            </button>
          ))}
        </div>
      ) : null}
      <p className="text-xs text-slate-600">
        Next time this number is recognised. It does not allow prices or balances to be shared.
      </p>
      <Button type="button" className="h-12 w-full text-base" disabled={busy || !company || name.trim().length === 0} onClick={() => void save()}>
        {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden /> : null}
        Save contact
      </Button>
      {message ? <p className="text-sm text-amber-900" role="alert">{message}</p> : null}
    </div>
  );
}
