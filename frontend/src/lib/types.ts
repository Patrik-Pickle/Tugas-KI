export interface UserProfile {
  id: number;
  username: string;
  role: 'pelapor' | 'investigator';
  has_rsa_key: boolean;
  rsa_public_key: string;
  rsa_fingerprint: string;
}

export interface Disposition {
  status: string;
  notes: string;
  decision_number: string;
  verdict_category: string;
  tracking_token: string;
  updated_at: string;
}

export interface BenchmarkMetrics {
  report_id: number;
  ticket_code: string;
  cipher: string;
  text_time_ms: number;
  ktp_time_ms: number;
  doc_time_ms: number;
  video_time_ms: number;
  total_time_s: number;
  total_bytes: number;
  throughput_mb_s: number;
}

export interface MyReportItem {
  id: number;
  ticket_code: string;
  title: string;
  cipher_used: string;
  created_at: string;
  disposition: Disposition;
}

export interface PublicTrackResult {
  ticket_code: string;
  cipher_used: string;
  created_at: string;
  status: string;
  notes: string;
  decision_number: string;
  verdict_category: string;
  updated_at: string;
}

export interface InvestigatorReportSummary {
  id: number;
  ticket_code: string;
  title: string;
  reporter: string;
  cipher_used: string;
  created_at: string;
  status: string;
  verdict_category: string;
  updated_at: string;
}

export interface InvestigatorStats {
  total_reports: number;
  pending: number;
  investigating: number;
  need_evidence: number;
  completed: number;
  rejected: number;
  encrypted_file_count: number;
  total_storage_mb: number;
}

export interface FileTelemetry {
  exists: boolean;
  error: string | null;
  size_bytes?: number;
  size_kb?: number;
  sha256?: string;
  entropy?: number;
  hex_preview?: string;
  noise_png_b64?: string | null;
  filename: string;
  cipher: string;
  path: string;
}

export interface CaseDetail {
  id: number;
  ticket_code: string;
  title: string;
  reporter: string;
  cipher_used: string;
  created_at: string;
  disposition: Disposition;
  chronology_meta: {
    cipher: string;
    encrypted_size_bytes: number;
    entropy: number;
    hex_preview: string;
  };
  telemetry: {
    ktp: FileTelemetry;
    doc: FileTelemetry;
    video: FileTelemetry;
  };
  pdf_signatures: PdfSignatureLog[];
}

export interface ShareableReport {
  id: number;
  ticket_code: string;
  title: string;
  created_at: string;
  cipher_used: string;
  owner_username: string;
  request_status: 'pending' | 'approved' | 'rejected' | null;
}

export interface IncomingRequest {
  id: number;
  report_id: number;
  ticket_code: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  requester_username: string;
  report_title: string;
}

export interface OutgoingRequest {
  id: number;
  report_id: number;
  ticket_code: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  owner_username: string;
  report_title: string;
  is_claimed_in_session: boolean;
}

export interface ClaimedSharedReport {
  title: string;
  reporter: string;
  created_at: string;
  chronology: string;
  files: {
    ktp: { filename: string; size_bytes: number };
    doc: { filename: string; size_bytes: number };
    video: { filename: string; size_bytes: number };
  };
}

export interface PdfSignatureLog {
  id: number;
  report_id: number | null;
  document_type: string;
  signer_id: number;
  signer_username: string;
  signature_preview: string;
  byte_range: string;
  timestamp: string;
}

export interface PdfVerifyResult {
  has_signature: boolean;
  is_valid: boolean;
  integrity_intact: boolean;
  signature_valid: boolean;
  signer_name: string;
  signing_time: string;
  reason: string;
  byte_range: string;
  resolved_signer?: string;
  document_sha256?: string;
  message: string;
}

export interface SupplementalPeerRequest {
  id: number;
  requester_id: number;
  requester_username: string;
  created_at: string;
}

export interface SupplementalApprovedPeer {
  id: number;
  requester_id: number;
  requester_username: string;
  approved_by_username: string | null;
}

export interface SupplementalEvidenceItem {
  id: number;
  report_id: number;
  owner_id: number;
  owner_username: string;
  title: string;
  original_filename: string;
  file_type: 'image' | 'pdf';
  created_at: string;
  my_request_id: number | null;
  my_request_status: 'pending' | 'approved' | 'rejected' | null;
  approved_by_username: string | null;
  is_claimed_in_session: boolean;
  pending_peer_requests: SupplementalPeerRequest[];
  approved_peers: SupplementalApprovedPeer[];
}

export interface IncomingSupplementRequest {
  id: number;
  evidence_id: number;
  report_id: number;
  ticket_code: string;
  status: 'pending' | 'approved' | 'rejected';
  created_at: string;
  evidence_title: string;
  report_title: string;
  file_type: 'image' | 'pdf';
  requester_username: string;
  requester_role: string;
  approved_by_username: string | null;
}
