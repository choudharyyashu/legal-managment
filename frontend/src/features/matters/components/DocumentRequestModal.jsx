import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Upload, CheckCircle2, Plus, FileCheck } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { taskService } from '../../../services/taskService';
import { documentService } from '../../../services/documentService';
import { dayFromToday } from '../../../utils/formatDate';

export function DocumentRequestModal({
  isOpen,
  onClose,
  matterId,
  clientId,
  matterTitle = 'Selected Matter',
  clientName = 'Client',
}) {
  const { addToast } = useToast();
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(false);
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newDue, setNewDue] = useState(dayFromToday(7));
  const [submitting, setSubmitting] = useState(false);
  const [uploadTargetId, setUploadTargetId] = useState(null);
  const fileInputRef = useRef(null);

  const loadRequests = useCallback(async () => {
    if (!matterId) {
      setRequests([]);
      return;
    }
    setLoading(true);
    try {
      const [taskRes, docsRes] = await Promise.all([
        taskService.getTasks({ matterId, limit: 100 }),
        documentService.getDocuments({ matterId }),
      ]);
      const docs = Array.isArray(docsRes) ? docsRes : [];
      const docTasks = (taskRes?.tasks || []).filter(
        (t) =>
          (t.category || '').toLowerCase().includes('document request') ||
          String(t.description || '').includes('[DOC_REQ]')
      );

      setRequests(
        docTasks.map((t) => {
          const matchedDoc = docs.find(
            (d) =>
              d.title?.toLowerCase() === t.title?.toLowerCase() ||
              String(t.description || '').includes(`[DOC:${d.id}]`)
          );
          const status =
            t.status === 'Completed'
              ? 'Approved'
              : matchedDoc
              ? 'Uploaded'
              : 'Requested';
          return {
            id: t.id,
            title: t.title,
            category: t.category || 'Client Document Request',
            dueDate: t.dueDate ? new Date(t.dueDate).toISOString().split('T')[0] : 'Open',
            status,
            uploadedFile: matchedDoc?.versions?.[0]?.fileName || matchedDoc?.title || null,
            documentId: matchedDoc?.id || null,
          };
        })
      );
    } catch (err) {
      addToast(err?.message || 'Failed to load document requests from server.', 'error');
    } finally {
      setLoading(false);
    }
  }, [matterId, addToast]);

  useEffect(() => {
    if (isOpen) loadRequests();
  }, [isOpen, loadRequests]);

  const handleCreateRequest = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !matterId) return;
    setSubmitting(true);
    try {
      await taskService.createTask({
        matterId,
        title: newTitle.trim(),
        description: `[DOC_REQ] Requested for client submission (${clientName}).`,
        priority: 'Medium',
        dueDate: newDue,
      });
      await loadRequests();
      setNewTitle('');
      setIsAddOpen(false);
      addToast('Client document request saved to database and visible to matter team.', 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to create document request.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const triggerUpload = (reqId) => {
    setUploadTargetId(reqId);
    fileInputRef.current?.click();
  };

  const handleRealFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !uploadTargetId || !matterId) return;
    const reqItem = requests.find((r) => r.id === uploadTargetId);
    if (!reqItem) return;

    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('matterId', matterId);
      if (clientId) formData.append('clientId', clientId);
      formData.append('title', reqItem.title);
      formData.append('category', 'Client Submission');

      const uploaded = await documentService.uploadNewDocument(formData);
      if (uploaded?.document?.id) {
        await taskService.updateTask(reqItem.id, {
          description: `[DOC_REQ] [DOC:${uploaded.document.id}] File uploaded (${file.name}).`,
          status: 'In Progress',
        });
      }
      await loadRequests();
      addToast(`Uploaded "${file.name}" to encrypted vault and linked to request.`, 'success');
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'File upload failed.', 'error');
    } finally {
      setUploadTargetId(null);
    }
  };

  const handleApprove = async (reqId) => {
    try {
      await taskService.updateTaskStatus(reqId, 'Completed');
      await loadRequests();
      addToast('Document request approved and marked completed.', 'success');
    } catch (err) {
      addToast(err?.message || 'Failed to approve document request.', 'error');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Client Document Requests & Submission Tracker"
      size="lg"
    >
      <div className="space-y-4 text-xs text-[#202A35]">
        <input
          ref={fileInputRef}
          type="file"
          className="hidden"
          onChange={handleRealFileSelected}
        />

        <div className="flex items-center justify-between p-3 bg-[#F5F0E5]/60 rounded border border-[#D9D6CF]">
          <div>
            <span className="font-bold text-[#06244B] text-xs block">{matterTitle}</span>
            <span className="text-[11px] text-[#667085]">Client: {clientName}</span>
          </div>

          <Button size="xs" variant="primary" onClick={() => setIsAddOpen(true)}>
            <Plus className="w-3.5 h-3.5 mr-1" />
            Request Document
          </Button>
        </div>

        <div className="divide-y divide-[#D9D6CF] border border-[#D9D6CF] rounded bg-white max-h-72 overflow-y-auto">
          {loading ? (
            <div className="p-4 text-center text-[#667085]">Loading matter document requests...</div>
          ) : requests.length === 0 ? (
            <div className="p-4 text-center text-[#667085]">
              No client document requests recorded for this matter yet.
            </div>
          ) : (
            requests.map((req) => (
              <div key={req.id} className="p-3 flex items-start justify-between gap-3 hover:bg-[#FAF7F0] transition-colors">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`text-[9px] uppercase font-bold px-2 py-0.5 rounded border ${
                      req.status === 'Approved'
                        ? 'bg-emerald-100 text-emerald-800 border-emerald-200'
                        : req.status === 'Uploaded'
                        ? 'bg-blue-100 text-blue-800 border-blue-200'
                        : 'bg-amber-100 text-amber-800 border-amber-200'
                    }`}>
                      {req.status}
                    </span>
                    <span className="font-semibold text-[#06244B]">{req.title}</span>
                  </div>
                  <div className="text-[10px] text-[#667085] flex items-center gap-3">
                    <span>{req.category}</span>
                    <span>•</span>
                    <span>Due: {req.dueDate}</span>
                    {req.uploadedFile && (
                      <>
                        <span>•</span>
                        <span className="font-mono text-[#06244B] font-semibold">{req.uploadedFile}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 flex-shrink-0">
                  {req.status === 'Requested' && (
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => triggerUpload(req.id)}
                      className="text-[10px]"
                    >
                      <Upload className="w-3 h-3 mr-1" />
                      Upload File
                    </Button>
                  )}

                  {req.status === 'Uploaded' && (
                    <Button
                      size="xs"
                      variant="primary"
                      onClick={() => handleApprove(req.id)}
                      className="text-[10px] bg-emerald-700 hover:bg-emerald-800 text-white"
                    >
                      <CheckCircle2 className="w-3 h-3 mr-1" />
                      Approve Document
                    </Button>
                  )}

                  {req.status === 'Approved' && (
                    <span className="text-emerald-700 font-bold text-[10px] flex items-center gap-1">
                      <FileCheck className="w-3.5 h-3.5" />
                      Approved in Vault
                    </span>
                  )}
                </div>
              </div>
            ))
          )}
        </div>

        {isAddOpen && (
          <form onSubmit={handleCreateRequest} className="p-3 bg-white rounded border border-[#06244B]/40 space-y-2.5">
            <h4 className="font-bold text-xs text-[#06244B]">New Client Document Request</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div className="sm:col-span-2">
                <input
                  type="text"
                  required
                  placeholder="Document title or description..."
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  className="w-full text-xs p-1.5 border border-[#D9D6CF] rounded"
                />
              </div>
              <div>
                <input
                  type="date"
                  value={newDue}
                  onChange={(e) => setNewDue(e.target.value)}
                  className="w-full text-xs p-1.5 border border-[#D9D6CF] rounded"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <Button size="xs" variant="outline" type="button" onClick={() => setIsAddOpen(false)}>
                Cancel
              </Button>
              <Button size="xs" variant="primary" type="submit" disabled={submitting}>
                {submitting ? 'Saving...' : 'Dispatch Request'}
              </Button>
            </div>
          </form>
        )}

        <div className="flex justify-end pt-2 border-t border-[#D9D6CF]">
          <Button size="sm" variant="outline" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>
    </Modal>
  );
}
