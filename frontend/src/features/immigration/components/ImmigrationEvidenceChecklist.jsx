import React, { useState, useEffect, useCallback } from 'react';
import { FileCheck, Upload, FileText } from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { Input } from '../../../components/ui/Input';
import { useToast } from '../../../components/ui/Toast';
import { documentService } from '../../../services/documentService';

export function ImmigrationEvidenceChecklist({
  matterId,
  clientId,
  evidenceItems = [],
  onUpdateEvidence,
}) {
  const [items, setItems] = useState(evidenceItems);
  const [isUploadModalOpen, setIsUploadModalOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState('Primary Civil Document');
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const { addToast } = useToast();

  const loadMatterEvidence = useCallback(async () => {
    if (!matterId) {
      setItems(evidenceItems);
      return;
    }
    try {
      const docs = await documentService.getDocuments({ matterId });
      // The forms and papers made by the program are not evidence.
      const docItems = (Array.isArray(docs) ? docs : []).filter((d) => !/^(Official Form |Immigration Filing: )/.test(d.title || '')).map((d) => ({
        id: d.id,
        category: d.category || 'Evidence Exhibit',
        title: d.title,
        status: d.isFinal ? 'Verified & Admitted' : 'Pending Review',
        file: d.versions?.[0]?.fileName || d.documentCode || d.title,
        required: false,
        documentId: d.id,
      }));
      const merged = [...docItems];
      evidenceItems.forEach((ev) => {
        if (!merged.some((d) => d.title === ev.title)) merged.push(ev);
      });
      setItems(merged);
    } catch {
      setItems(evidenceItems);
    }
  }, [matterId, evidenceItems]);

  useEffect(() => {
    loadMatterEvidence();
  }, [loadMatterEvidence]);

  const handleToggleVerified = async (item) => {
    const nextStatus = item.status === 'Verified & Admitted' ? 'Pending Review' : 'Verified & Admitted';
    if (item.documentId) {
      try {
        await documentService.updateDocument(item.documentId, {
          isFinal: nextStatus === 'Verified & Admitted',
        });
      } catch (err) {
        addToast(err?.response?.data?.error?.message || err?.message || 'The status could not be saved.', 'error');
        return;
      }
    }
    setItems((prev) =>
      prev.map((row) => (row.id === item.id ? { ...row, status: nextStatus } : row))
    );
    addToast('Document verification status updated.', 'info');
  };

  const handleRealUpload = async (e) => {
    e.preventDefault();
    if (!newTitle.trim() || !selectedFile) {
      addToast('Please provide an exhibit title and select a file from disk.', 'error');
      return;
    }
    if (!matterId) {
      addToast('Select a saved database matter before uploading exhibits.', 'error');
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('matterId', matterId);
      if (clientId) formData.append('clientId', clientId);
      formData.append('title', newTitle.trim());
      formData.append('category', newCategory);

      const res = await documentService.uploadNewDocument(formData);
      const uploadedDoc = res?.document;
      const newItem = {
        id: uploadedDoc?.id || `ev-${Date.now()}`,
        documentId: uploadedDoc?.id,
        category: newCategory,
        title: newTitle.trim(),
        status: 'Pending Review',
        file: selectedFile.name,
        required: true,
      };
      if (onUpdateEvidence) onUpdateEvidence(newItem);
      await loadMatterEvidence();
      addToast(`Exhibit "${newTitle.trim()}" uploaded to encrypted document vault.`, 'success');
      setIsUploadModalOpen(false);
      setNewTitle('');
      setSelectedFile(null);
    } catch (err) {
      addToast(err?.response?.data?.error?.message || err?.message || 'Failed to upload exhibit.', 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D9D6CF] pb-2">
        <div>
          <h4 className="font-bold text-sm text-[#06244B] flex items-center gap-1.5">
            <FileCheck className="w-4 h-4 text-[#A4432B]" />
            USCIS Mandatory Civil Evidence &amp; Attachments
          </h4>
          <span className="text-xs text-[#667085]">
            Primary civil records, translation affidavits, and certified transcripts stored in the document vault.
          </span>
        </div>
        <Button size="sm" variant="outline" icon={Upload} onClick={() => setIsUploadModalOpen(true)}>
          Upload Exhibit
        </Button>
      </div>

      <div className="border border-[#D9D6CF] rounded-lg overflow-x-auto bg-white">
        <table className="w-full text-xs text-left">
          <thead className="bg-[#F5F0E5] text-[#06244B] font-bold">
            <tr>
              <th className="p-2.5">Category</th>
              <th className="p-2.5">Evidence Description</th>
              <th className="p-2.5">File Attachment</th>
              <th className="p-2.5">Status</th>
              <th className="p-2.5 text-right">Verification</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#D9D6CF]">
            {items.length === 0 ? (
              <tr>
                <td colSpan={5} className="p-4 text-center text-[#667085]">
                  No civil exhibits uploaded to this matter yet. Click <strong>Upload Exhibit</strong> to attach a file.
                </td>
              </tr>
            ) : (
              items.map((item) => (
                <tr key={item.id} className="hover:bg-slate-50">
                  <td className="p-2.5 font-semibold text-[#A4432B]">{item.category}</td>
                  <td className="p-2.5 font-medium text-[#202A35]">
                    {item.title}
                    {item.required && <span className="text-red-600 font-bold ml-1">*</span>}
                  </td>
                  <td className="p-2.5 font-mono text-[11px] text-[#667085]">
                    {item.file ? (
                      <span className="flex items-center gap-1 text-[#06244B]">
                        <FileText className="w-3.5 h-3.5 text-[#A4432B]" />
                        {item.file}
                      </span>
                    ) : (
                      <span className="text-amber-700 italic">Awaiting Upload</span>
                    )}
                  </td>
                  <td className="p-2.5">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold border ${
                        item.status === 'Verified & Admitted'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                          : 'bg-amber-50 text-amber-900 border-amber-300'
                      }`}
                    >
                      {item.status}
                    </span>
                  </td>
                  <td className="p-2.5 text-right">
                    <button
                      onClick={() => handleToggleVerified(item)}
                      className="text-xs font-semibold text-[#A4432B] hover:underline"
                    >
                      {item.status === 'Verified & Admitted' ? 'Mark Pending' : 'Verify & Admit'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Live Upload Modal */}
      <Modal
        isOpen={isUploadModalOpen}
        onClose={() => setIsUploadModalOpen(false)}
        title="Upload Immigration Exhibit"
        subtitle="Attach certified translation, medical report, or civil certificate to the matter vault"
        maxWidth="max-w-md"
      >
        <form onSubmit={handleRealUpload} className="space-y-4 text-xs">
          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Evidence Category
            </label>
            <select
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              className="w-full text-xs p-2.5 rounded border border-[#D9D6CF] bg-white font-medium"
            >
              <option value="Primary Civil Document">Primary Civil Document</option>
              <option value="Certified Translation">Certified Translation Affidavit</option>
              <option value="Financial Affidavit">Financial Record / Tax Transcript</option>
              <option value="Medical Examination">Form I-693 Medical Exam</option>
              <option value="Expert Letter">Expert / Rebuttal Letter</option>
            </select>
          </div>

          <Input
            label="Exhibit Title"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g. Certified Translation of Birth Certificate"
            required
          />

          <div>
            <label className="block text-xs font-semibold text-[#202A35] uppercase mb-1">
              Select File (PDF, DOCX, JPG, PNG) *
            </label>
            <input
              type="file"
              accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
              onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
              required
              className="w-full text-xs p-2 border border-[#D9D6CF] rounded bg-white"
            />
          </div>

          <div className="pt-2 border-t border-[#D9D6CF] flex justify-end gap-2">
            <Button size="sm" variant="outline" type="button" onClick={() => setIsUploadModalOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" variant="primary" type="submit" disabled={uploading}>
              {uploading ? 'Uploading...' : 'Upload & Admit Exhibit'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
