import React, { useState, useEffect } from 'react';
import { Send, AlertTriangle, Lock, MessageSquare } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { communicationService } from '../../../services/communicationService';

export function TextMessageThreadModal({ isOpen, onClose, clientName = 'Client Contact', clientPhone = '', matterTitle = 'Selected Matter', matterId = '' }) {
  const { addToast } = useToast();
  const [messages, setMessages] = useState([]);
  const [targetPhone, setTargetPhone] = useState(clientPhone);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setTargetPhone(clientPhone || '');
    communicationService
      .getCommunications({ type: 'Mobile Message', matterId: matterId || undefined })
      .then((res) => {
        const list = Array.isArray(res) ? res : (res?.data || []);
        setMessages(
          list.map((c) => ({
            id: c.id,
            fromMe: c.direction !== 'INBOUND',
            sender: c.sender || (c.direction === 'INBOUND' ? clientName : 'Firm Counsel'),
            time: c.date ? new Date(c.date).toLocaleString() : '',
            text: c.summary || c.subject,
          }))
        );
      })
      .catch(() => setMessages([]));
  }, [isOpen, clientPhone, matterId, clientName]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!reply.trim() || !targetPhone.trim()) {
      addToast('Recipient phone number and SMS message body are required.', 'error');
      return;
    }

    setSending(true);
    try {
      const dispatch = await communicationService.sendTwilioSms(targetPhone.trim(), reply.trim(), {
        matterId: matterId || undefined,
        subject: `Outbound Twilio SMS to ${clientName}`,
        senderName: 'Firm Counsel',
        logCommunication: true,
      });
      if (!dispatch?.communication) {
        await communicationService.ingestCommunication({
          channel: 'SMS',
          providerMessageId: dispatch?.sid,
          senderIdentifier: targetPhone.trim(),
          senderName: 'Firm Counsel',
          recipientIdentifier: targetPhone.trim(),
          subject: `Outbound Twilio SMS to ${clientName}`,
          content: reply.trim(),
          direction: 'OUTBOUND',
          suggestedMatterId: matterId || undefined,
        }).catch(() => {});
      }

      setMessages((prev) => [
        ...prev,
        {
          id: dispatch?.sid || `sms-${Date.now()}`,
          fromMe: true,
          sender: 'Firm Counsel (Twilio)',
          time: 'Just now',
          text: reply.trim(),
        },
      ]);
      setReply('');
      addToast(`SMS dispatched via Twilio (SID: ${dispatch?.sid || 'sent'}).`, 'success');
    } catch (err) {
      addToast(err?.message || 'Twilio SMS not configured or failed.', 'error');
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Twilio SMS Thread: ${clientName}`}
      subtitle={`Linked Matter: ${matterTitle}`}
      maxWidth="max-w-md"
    >
      <div className="space-y-4 text-xs">
        <div className="p-2.5 bg-amber-50 border border-amber-200 rounded text-amber-900 text-[11px] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            <strong>Utah RPC 1.6 &amp; Apple Exclusion Notice:</strong> Outbound SMS requires configured Twilio credentials. Native Apple iMessage / personal iPhone history extraction is excluded and unsupported.
          </span>
        </div>

        <div>
          <label className="block text-[11px] font-semibold text-[#06244B] mb-1">Recipient Mobile Number (E.164)</label>
          <input
            type="text"
            value={targetPhone}
            onChange={(e) => setTargetPhone(e.target.value)}
            placeholder="+18015550144"
            className="w-full px-3 py-1.5 border border-[#D9D6CF] rounded text-xs"
          />
        </div>

        <div className="p-3 bg-slate-100 rounded-lg border border-[#D9D6CF] space-y-2.5 max-h-60 overflow-y-auto">
          {messages.length === 0 ? (
            <div className="text-center py-6 text-[#667085] flex flex-col items-center gap-1">
              <MessageSquare className="w-5 h-5 opacity-50" />
              <span>No SMS records archived for this selection yet.</span>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`p-2.5 rounded-lg max-w-[85%] ${
                  m.fromMe
                    ? 'ml-auto bg-[#06244B] text-white'
                    : 'mr-auto bg-white border border-[#D9D6CF] text-[#202A35]'
                }`}
              >
                <div className="text-[10px] opacity-75 mb-0.5">{m.sender} • {m.time}</div>
                <div>{m.text}</div>
              </div>
            ))
          )}
        </div>

        <form onSubmit={handleSend} className="flex gap-2">
          <input
            type="text"
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            placeholder="Type SMS reply via Twilio..."
            className="flex-1 px-3 py-2 border border-[#D9D6CF] rounded text-xs"
          />
          <Button type="submit" size="sm" variant="primary" icon={Send} disabled={sending}>
            {sending ? 'Sending...' : 'Send SMS'}
          </Button>
        </form>

        <div className="flex items-center gap-1.5 text-[10px] text-[#667085]">
          <Lock className="w-3 h-3" /> Dispatched only when Twilio credentials are active in Settings &gt; Integrations.
        </div>
      </div>
    </Modal>
  );
}
export default TextMessageThreadModal;
