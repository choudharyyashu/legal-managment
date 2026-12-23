export interface MissingFieldFlag {
  placeholderTag: string;
  sourceEntity: string;
  sourceField: string;
  reason: 'MISSING_DATA' | 'INVALID_FORMAT' | 'NULL_VALUE' | 'SOURCE_DATA_MISMATCH' | 'APPROVED_WORDING_REQUIRED';
  description: string;
  isRequired?: boolean;
  /** The field in plain words. */
  label?: string;
  sourceRecordType?: string;
  sourceRecordNavigationUrl?: string;
  suggestedTaskTitle?: string;
  suggestedTaskDescription?: string;
  suggestedPriority?: 'Low' | 'Medium' | 'High' | 'Critical';
}

export interface DraftValidationResult {
  isValid: boolean;
  canGenerate: boolean;
  templateCode: string;
  templateName: string;
  versionNumber: string;
  matterNumber: string;
  clientName: string;
  totalFieldsCount: number;
  missingFieldsCount: number;
  missingRequiredCount: number;
  missingOptionalCount: number;
  missingFields: MissingFieldFlag[];
  optionalMissingFields: MissingFieldFlag[];
  resolvedPreview: Record<string, string | number | boolean>;
}

/**
 * Where a draft stands for the people reading the screen. `status` stays the stored value.
 * DRAFT: something required is missing. TECHNICALLY_GENERATED: complete, but no attorney has been asked or has decided.
 */
export type DraftReviewState =
  | 'DRAFT' | 'TECHNICALLY_GENERATED' | 'AWAITING_ATTORNEY_REVIEW' | 'ATTORNEY_APPROVED' | 'REJECTED' | 'NEEDS_CORRECTION'
  | 'CANDIDATE' | 'REPLACED';

export interface SignatureEvidence {
  executionMethod: 'WET_INK' | 'DOCUSIGN';
  signerName: string;
  signerEmail?: string | null;
  signedAt: string;
  envelopeId?: string | null;
  documentId?: string | null;
  versionLabel?: string | null;
  sha256Checksum?: string | null;
  recordedByUserId: string;
  recordedByName?: string | null;
  recordedAt: string;
  notes?: string | null;
}

export interface DocumentDraftResponse {
  reviewState: DraftReviewState;
  missingDataCount: number;
  /** Sections still waiting for an attorney's text. */
  pendingWording: { key: string; label: string }[];
  submittedForReview: { byName: string | null; at: string; notes: string | null } | null;
  /** What was typed in for this draft. Only in the single-draft response. */
  inputs?: Record<string, any>;
  id: string;
  draftCode: string;
  matterId: string;
  matterNumber?: string | null;
  matterTitle?: string | null;
  clientId: string;
  clientNumber?: string | null;
  clientName?: string | null;
  templateId: string;
  templateCode?: string | null;
  templateName?: string | null;
  templateVersionId: string;
  versionNumber?: string | null;
  settlementVersionId?: string | null;
  settlementVersionNumber?: number | null;
  title: string;
  status: string;
  docxStorageKey: string | null;
  pdfStorageKey: string | null;
  hasPdf: boolean;
  missingFieldsFlags: MissingFieldFlag[];
  enclosures: DraftEnclosure[];
  generatedByUserId: string;
  generatedByName?: string | null;
  reviewedByUserId: string | null;
  reviewedByName?: string | null;
  reviewedAt: string | null;
  hasManualEdits: boolean;
  isStale: boolean;
  finalDocumentId: string | null;
  createdAt: string;
  updatedAt: string;
  transmissionEvidence?: TransmissionEvidence | null;
  signatureEvidence?: SignatureEvidence | null;
}

export interface DraftListQuery {
  page?: number;
  limit?: number;
  matterId?: string;
  clientId?: string;
  status?: string;
  search?: string;
}

/** A file that goes out with a letter: the version that was chosen, by its checksum. */
export interface DraftEnclosure {
  documentId: string;
  versionId: string;
  documentCode: string;
  title: string;
  fileName: string;
  fileSizeBytes: number;
  sha256Checksum: string;
}

export interface TransmissionEvidence {
  transmissionId: string;
  draftId?: string;
  documentId?: string | null;
  draftCode: string;
  versionLabel?: string;
  sha256Checksum?: string;
  channel: 'EMAIL' | 'PORTAL' | 'CERTIFIED_MAIL' | 'FAX' | 'MANUAL_HAND_DELIVERY';
  recipient: {
    name: string;
    email?: string;
    mailingAddress?: string;
    fax?: string;
    organization?: string;
  };
  sentByUserId: string;
  sentByName?: string | null;
  sentAt: string;
  sendStatus: 'SENT' | 'FAILED';
  deliveryStatus: 'PENDING_CONFIRMATION' | 'DELIVERED' | 'UNDELIVERED' | 'BOUNCED';
  notes?: string;
  enclosures?: DraftEnclosure[];
}

export interface DraftApprovalResult {
  draft: DocumentDraftResponse;
  finalDocument: any;
  completedTasksCount: number;
}

export interface DraftRejectionResult {
  draft: DocumentDraftResponse;
  correctionTask: any;
  rejectionReason: string;
}

export interface DraftSendResult {
  draft: DocumentDraftResponse;
  transmission: TransmissionEvidence;
}


