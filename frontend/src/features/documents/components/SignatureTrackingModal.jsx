import React, { useState } from 'react';
import { CheckCircle2, RefreshCw, UserCheck } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { apiClient } from '../../../services/apiClient';

export function SignatureTrackingModal({
  isOpen,
  onClose,
  documentTitle = 'Attorney-Client Engagement Agreement',
  signerName = 'Assigned Signer',
  signerEmail = '',
  envelopeId = null,
  draftId = null,
  initialStatus = 'Sent',
  onSignedSuccessfully = null
}) {
  const { addToast } = useToast();
  const [status, setStatus] = useState(initialStatus);
  const [signedAt, setSignedAt] = useState(null);
  const [liveEnvelopeId, setLiveEnvelopeId] = useState(envelopeId);
  const [dispatching, setDispatching] = useState(false);

  const handleDispatchLiveDocuSign = async () => {
    if (!signerEmail) {
      addToast('Recipient signer email is required before dispatching via DocuSign.', 'error');
      return;
    }
    setDispatching(true);
    try {
      const res = await apiClient.post('/integrations/sandbox/docusign/envelopes', {
        recipientName: signerName,
        recipientEmail: signerEmail,
        documentTitle,
        draftId: draftId || undefined,
      });
      const envId = res?.data?.envelopeId || res?.envelopeId;
      if (envId) setLiveEnvelopeId(envId);
      setStatus('Sent');
      addToast(`DocuSign e-signature envelope dispatched (${envId || 'sent'}). Status updates automatically upon webhook completion.`, 'success');
    } catch (err) {
      addToast(
        err?.response?.data?.error?.message || err?.message || 'Configure DocuSign OAuth in Settings > Integrations to dispatch live e-signature requests.',
        'error'
      );
    } finally {
      setDispatching(false);
    }
  };

  const handleRecordOfflineExecution = () => {
    const timestamp = new Date().toISOString();
    setStatus('Signed');
    setSignedAt(timestamp);
    addToast(`Wet-ink / offline execution recorded for ${signerName}.`, 'success');
    if (onSignedSuccessfully) {
      onSignedSuccessfully(timestamp);
    }
  };

  const steps = [
    { id: 'Drafted', label: 'Prepared for Execution', time: status === 'Drafted' ? 'Pending' : 'Completed', done: true },
    { id: 'Sent', label: 'E-Signature Request', time: liveEnvelopeId ? `Envelope ${liveEnvelopeId}` : 'Awaiting DocuSign Dispatch', done: status === 'Sent' || status === 'Signed' },
    { id: 'Signed', label: 'Signed & Executed', time: signedAt ? new Date(signedAt).toLocaleString() : 'Awaiting Execution', done: status === 'Signed' },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Electronic Signature Tracking & Audit Trail"
      size="md"
    >
      <div className="space-y-4 text-xs text-[#202A35]">
        <div className="p-3 bg-[#F5F0E5]/60 rounded border border-[#D9D6CF] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[#06244B] text-xs">{documentTitle}</span>
            <span className={`text-[10px] uppercase font-bold px-2 py-0.5 rounded border ${
              status === 'Signed'
                ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                : 'bg-amber-100 text-amber-800 border-amber-200'
            }`}>
              {status === 'Signed' ? 'Executed' : 'Pending Signature'}
            </span>
          </div>

          <div className="text-[11px] text-[#667085] flex flex-wrap gap-x-4">
            <span>Signer: <strong>{signerName}</strong></span>
            <span>Email: <strong>{signerEmail || 'Not set'}</strong></span>
          </div>
        </div>

        <div className="p-4 bg-white rounded border border-[#D9D6CF] space-y-3">
          <h4 className="font-semibold text-[#06244B] text-xs uppercase tracking-wider">
            Signature Status Lifecycle:
          </h4>

          <div className="space-y-3">
            {steps.map((step, idx) => (
              <div key={step.id} className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                    step.done ? 'bg-emerald-600 text-white' : 'bg-[#D9D6CF] text-[#667085]'
                  }`}>
                    {step.done ? <CheckCircle2 className="w-4 h-4" /> : idx + 1}
                  </div>
                  <div>
                    <span className={`font-semibold block ${step.done ? 'text-[#06244B]' : 'text-[#667085]'}`}>
                      {step.label}
                    </span>
                    <span className="text-[10px] text-[#667085]">{step.time}</span>
                  </div>
                </div>

                <span className={`text-[10px] font-semibold ${step.done ? 'text-emerald-700' : 'text-[#667085]'}`}>
                  {step.done ? 'Verified' : 'Pending'}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="p-3 bg-white rounded border border-[#D9D6CF] space-y-1 text-[11px] text-[#667085]">
          <div className="flex justify-between">
            <span>E-Sign Compliance:</span>
            <span className="font-medium text-[#06244B]">Utah UETA (§ 46-4) • DocuSign Connect Webhook</span>
          </div>
          <div className="flex justify-between">
            <span>DocuSign Envelope ID:</span>
            <span className="font-mono text-[#06244B] text-[10px]">{liveEnvelopeId || 'Not yet dispatched'}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#D9D6CF]">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={dispatching}
            onClick={handleDispatchLiveDocuSign}
          >
            <RefreshCw className="w-3.5 h-3.5 mr-1" />
            {dispatching ? 'Dispatching...' : 'Send via DocuSign'}
          </Button>

          <div className="flex items-center gap-2">
            {status !== 'Signed' && (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={handleRecordOfflineExecution}
                className="bg-emerald-700 hover:bg-emerald-800 text-white"
              >
                <UserCheck className="w-3.5 h-3.5 mr-1.5" />
                Record Wet-Ink / Executed
              </Button>
            )}
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              {status === 'Signed' ? 'Done' : 'Close'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
