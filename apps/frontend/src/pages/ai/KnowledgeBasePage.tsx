import { useEffect, useRef, useState, type FormEvent, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { apiClient } from '../../lib/api/apiClient';
import { config } from '../../app/config';
import { Icon } from '../../components/ui/Icon';
import { LoadingState } from '../../components/ui/LoadingState';
import { ErrorAlert } from '../../components/ui/ErrorAlert';
import { EmptyState } from '../../components/ui/EmptyState';
import { toast, swal } from '../../lib/alerts';

interface KnowledgeDoc {
  _id?: string;
  id?: string;
  docId?: string;
  title: string;
  originalFileName?: string;
  fileType: string;
  mimeType?: string;
  fileSizeBytes?: number;
  r2Key?: string;
  storageProvider?: string;
  chunkCount?: number;
  preview?: string;
  content?: string;
  downloadUrl?: string;
  createdAt: string;
}

interface StorageSummary {
  usedBytes: number;
  reservedBytes?: number;
  limitBytes: number;
  remainingBytes: number;
  percentage: number;
  plan: string;
  planName: string;
  isOverridden?: boolean;
}

interface QueryResult {
  answer: string;
  sources: string[];
  confidenceScore: number;
}

function formatBytes(bytes?: number | null): string {
  const val = Number(bytes || 0);
  if (!Number.isFinite(val) || val <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(val) / Math.log(1024)));
  const scaled = val / Math.pow(1024, idx);
  return `${scaled >= 10 || idx === 0 ? scaled.toFixed(0) : scaled.toFixed(1)} ${units[idx]}`;
}

export default function KnowledgeBasePage() {
  const [documents, setDocuments] = useState<KnowledgeDoc[]>([]);
  const [storage, setStorage] = useState<StorageSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'upload' | 'playground'>('upload');

  // Direct Text Upload State
  const [rawTitle, setRawTitle] = useState('');
  const [rawContent, setRawContent] = useState('');
  const [uploadingText, setUploadingText] = useState(false);

  // File Upload State
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState('');
  const [statusError, setStatusError] = useState(false);

  // RAG Playground State
  const [testQuery, setTestQuery] = useState('');
  const [querying, setQuerying] = useState(false);
  const [queryResult, setQueryResult] = useState<QueryResult | null>(null);

  const loadStorageSummary = async () => {
    try {
      const res = await apiClient.get<{ data: StorageSummary }>('/api/ai/knowledge/storage');
      if (res?.data) {
        setStorage(res.data);
      }
    } catch {
      try {
        const fallback = await apiClient.get<{ data: StorageSummary }>('/api/messages/storage');
        if (fallback?.data) {
          setStorage(fallback.data);
        }
      } catch {
        // Storage endpoint optional if backend not upgraded
      }
    }
  };

  const loadDocuments = async () => {
    setLoading(true);
    setError(null);
    try {
      try {
        const res = await apiClient.get<{ data: KnowledgeDoc[] }>('/api/ai/knowledge/documents');
        if (Array.isArray(res?.data)) {
          setDocuments(res.data);
          return;
        }
      } catch {
        // Fall back to chunk list endpoint
      }

      try {
        const res = await apiClient.get<{ data: KnowledgeDoc[] }>('/api/ai/knowledge');
        if (res?.data) {
          setDocuments(res.data);
        }
      } catch (err: any) {
        setError(err?.message || 'Failed to fetch knowledge base documents from backend.');
        setDocuments([]);
      }
    } finally {
      setLoading(false);
    }
  };

  const refreshAll = async () => {
    await Promise.all([loadDocuments(), loadStorageSummary()]);
  };

  useEffect(() => {
    void refreshAll();
  }, []);

  const isStorageLocked = Boolean(
    storage && (storage.limitBytes <= 0 || storage.remainingBytes <= 0 || storage.percentage >= 100),
  );

  const handleRawSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rawTitle.trim() || !rawContent.trim()) return;
    if (isStorageLocked) {
      toast.error('Storage limit reached. Delete old files or upgrade your plan.');
      return;
    }

    setUploadingText(true);
    setStatusError(false);
    setStatusMessage('Indexing raw document text into Gemini vector space...');
    try {
      await apiClient.post('/api/ai/knowledge', {
        title: rawTitle.trim(),
        content: rawContent,
      });

      setStatusMessage('Document text indexed successfully!');
      setRawTitle('');
      setRawContent('');
      await refreshAll();
      setTimeout(() => setStatusMessage(''), 3500);
    } catch (err: any) {
      const isQuota = err?.status === 413 || err?.data?.code === 'STORAGE_QUOTA_EXCEEDED';
      setStatusError(true);
      setStatusMessage(
        isQuota
          ? err?.data?.message || 'Workspace storage limit reached. Delete files or upgrade your plan.'
          : `Indexing failed: ${err?.message || 'Error uploading document'}`,
      );
      await loadStorageSummary();
    } finally {
      setUploadingText(false);
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      setSelectedFile(e.target.files[0]);
    }
  };

  const handleFileUpload = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile) return;

    if (isStorageLocked) {
      toast.error('Storage limit reached. Delete unused files or upgrade your plan.');
      return;
    }

    if (storage && selectedFile.size > storage.remainingBytes) {
      const msg = `File "${selectedFile.name}" (${formatBytes(selectedFile.size)}) exceeds remaining workspace storage (${formatBytes(storage.remainingBytes)}).`;
      setStatusError(true);
      setStatusMessage(msg);
      toast.error(msg);
      return;
    }

    setUploadingFile(true);
    setStatusError(false);
    setStatusMessage(`Uploading "${selectedFile.name}" to R2 storage & embedding chunks...`);

    try {
      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('title', selectedFile.name);

      await apiClient.post('/api/ai/knowledge/upload', formData);

      setStatusMessage(`Successfully uploaded "${selectedFile.name}" to Cloudflare R2 & indexed for Gemini RAG!`);
      setSelectedFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
      await refreshAll();
      toast.success(`"${selectedFile.name}" uploaded and indexed!`);
      setTimeout(() => setStatusMessage(''), 4000);
    } catch (err: any) {
      const isQuota = err?.status === 413 || err?.status === 403 || err?.data?.code === 'STORAGE_QUOTA_EXCEEDED';
      const errMsg = isQuota
        ? err?.data?.message || err?.message || 'Storage quota exceeded. Please delete files or upgrade your plan.'
        : `File upload failed: ${err?.message || 'Processing error'}`;
      setStatusError(true);
      setStatusMessage(errMsg);
      toast.error(errMsg);
      await loadStorageSummary();
    } finally {
      setUploadingFile(false);
    }
  };

  const getDocTargetId = (doc: KnowledgeDoc) => doc.docId || doc.id || doc._id || '';

  const handleDownloadDocument = async (doc: KnowledgeDoc) => {
    const targetId = getDocTargetId(doc);
    if (!targetId) return;

    setDownloadingId(targetId);
    try {
      const res = await apiClient.get<{
        data: {
          mode?: string;
          downloadUrl?: string;
          filename?: string;
        };
      }>(`/api/ai/knowledge/${encodeURIComponent(targetId)}/download?mode=url`);

      const downloadUrl = res?.data?.downloadUrl;
      const filename = res?.data?.filename || doc.originalFileName || doc.title || 'knowledge-document';

      if (downloadUrl && (downloadUrl.startsWith('https://') || downloadUrl.startsWith('http://'))) {
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = filename;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        toast.success(`Downloading "${filename}"`);
        return;
      }

      // Stream fallback with auth headers
      const streamEndpoint =
        downloadUrl && downloadUrl.startsWith('/')
          ? `${config.apiUrl}${downloadUrl}`
          : `${config.apiUrl}/api/ai/knowledge/${encodeURIComponent(targetId)}/download?mode=stream`;

      const headers: Record<string, string> = {};
      const token = localStorage.getItem('notifyiq_token');
      if (token) headers['Authorization'] = `Bearer ${token}`;
      const wsString = localStorage.getItem('notifyiq_workspace');
      if (wsString) {
        try {
          const ws = JSON.parse(wsString);
          const wsId = ws?.id || ws?._id;
          if (wsId) headers['x-workspace-id'] = wsId;
        } catch {
          // Ignore parse error
        }
      }

      const resp = await fetch(streamEndpoint, { headers });
      if (!resp.ok) {
        throw new Error(`Download failed (${resp.status})`);
      }

      const blob = await resp.blob();
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(blobUrl);
      toast.success(`Downloaded "${filename}"`);
    } catch (err: any) {
      toast.error(err?.message || 'Failed to download knowledge document');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDeleteDocument = async (doc: KnowledgeDoc) => {
    const targetId = getDocTargetId(doc);
    if (!targetId) return;

    const displayTitle = doc.originalFileName || doc.title;
    const confirmed = await swal.confirm(
      'Delete Document?',
      `Are you sure you want to delete "${displayTitle}"? This removes the file from R2 storage, deletes its Gemini RAG vectors, and frees workspace storage.`,
      'Delete File',
    );
    if (!confirmed) return;

    setDeletingId(targetId);
    try {
      const res = await apiClient.delete<{ data?: { releasedBytes?: number } }>(
        `/api/ai/knowledge/${encodeURIComponent(targetId)}`,
      );
      const released = res?.data?.releasedBytes;
      toast.success(
        released && released > 0
          ? `Deleted "${displayTitle}" (${formatBytes(released)} freed)`
          : `Deleted "${displayTitle}"`,
      );
      setDocuments((prev) => prev.filter((d) => getDocTargetId(d) !== targetId));
      await loadStorageSummary();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete knowledge document');
    } finally {
      setDeletingId(null);
    }
  };

  const handleRunQuery = async (e: FormEvent) => {
    e.preventDefault();
    if (!testQuery.trim()) return;

    setQuerying(true);
    setQueryResult(null);

    try {
      const res = await apiClient.post<{ data: QueryResult }>('/api/ai/query', {
        query: testQuery,
      });

      if (res.data) {
        setQueryResult(res.data);
      }
    } catch (err: any) {
      toast.error(err.message, 'RAG Search Error');
    } finally {
      setQuerying(false);
    }
  };

  const pct = Math.min(100, Math.max(0, storage?.percentage ?? 0));
  const barColor =
    isStorageLocked || pct >= 95
      ? 'var(--color-error)'
      : pct >= 75
      ? 'var(--color-warning)'
      : 'var(--color-primary)';

  return (
    <div style={{ flex: 1, padding: '32px', boxSizing: 'border-box', overflowY: 'auto', backgroundColor: 'var(--bg-primary)' }}>
      <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '22px' }}>
        <div>
          <h1 style={{ margin: 0, fontSize: '24px', fontWeight: 'bold', color: 'var(--color-foreground)' }}>
            RAG Knowledge Base &amp; R2 Storage
          </h1>
          <p style={{ margin: '4px 0 0 0', fontSize: '13px', color: 'var(--text-secondary)' }}>
            Store Word (.docx), PDF (.pdf), YAML, JSON, CSV, or Text files in Cloudflare R2. Gemini vectors ground AI auto-replies.
          </p>
        </div>

        <div className="tab-group">
          <button
            onClick={() => setActiveTab('upload')}
            className={`tab-item ${activeTab === 'upload' ? 'active' : ''}`}
          >
            Files &amp; Ingestion
          </button>
          <button
            onClick={() => setActiveTab('playground')}
            className={`tab-item ${activeTab === 'playground' ? 'active' : ''}`}
          >
            RAG Query Playground
          </button>
        </div>
      </header>

      {/* Workspace Storage Quota Card */}
      {storage && (
        <div
          className="section-card"
          style={{
            padding: '16px 20px',
            marginBottom: '20px',
            borderColor: isStorageLocked ? 'var(--color-error)' : 'var(--color-border)',
            backgroundColor: isStorageLocked ? 'var(--color-error-muted)' : 'var(--color-surface)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px', marginBottom: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--color-foreground)' }}>
                Workspace R2 Storage Quota
              </span>
              <span className="badge badge-primary">
                {storage.planName || storage.plan} Plan
              </span>
              {storage.isOverridden && (
                <span className="badge badge-info">Custom Limit</span>
              )}
              {isStorageLocked && (
                <span className="badge badge-error" style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                  <Icon name="lock" size={11} />
                  <span>Storage Limit Reached</span>
                </span>
              )}
            </div>

            <div style={{ fontSize: '13px', fontWeight: 700, color: 'var(--color-foreground)' }}>
              {formatBytes(storage.usedBytes)} / {formatBytes(storage.limitBytes)}{' '}
              <span style={{ color: 'var(--color-foreground-muted)', fontWeight: 600 }}>
                ({pct.toFixed(1)}% used • {formatBytes(storage.remainingBytes)} free)
              </span>
            </div>
          </div>

          <div
            style={{
              width: '100%',
              height: '8px',
              borderRadius: '999px',
              backgroundColor: 'var(--color-surface-secondary)',
              overflow: 'hidden',
              border: '1px solid var(--color-border)',
            }}
          >
            <div
              style={{
                width: `${pct}%`,
                height: '100%',
                backgroundColor: barColor,
                transition: 'width 250ms ease, background-color 200ms ease',
              }}
            />
          </div>

          {isStorageLocked && (
            <div style={{ marginTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
              <div style={{ fontSize: '12.5px', color: 'var(--color-error)', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '6px' }}>
                <Icon name="lock" size={14} />
                <span>
                  Storage limit reached for your {storage.planName || storage.plan} plan. Delete unused documents below or upgrade your plan to upload more files.
                </span>
              </div>
              <Link to="/billing" className="btn btn-primary btn-sm">
                Upgrade Plan
              </Link>
            </div>
          )}
        </div>
      )}

      {statusMessage && (
        <div
          style={{
            marginBottom: '20px',
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: statusError ? 'var(--color-error-muted)' : 'var(--bg-secondary)',
            border: `1px solid ${statusError ? 'var(--color-error)' : 'var(--accent)'}`,
            color: statusError ? 'var(--color-error)' : 'var(--text-primary)',
            fontSize: '13px',
            fontWeight: 500,
          }}
        >
          {statusMessage}
        </div>
      )}

      {activeTab === 'upload' ? (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '28px', alignItems: 'start' }}>
          {/* Multi-Format R2 Ingestion Form */}
          <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '24px', minWidth: 0 }}>
            <h3 style={{ margin: '0 0 12px 0', fontSize: '16px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <Icon name="attachment" style={{ color: 'var(--accent)' }} />
              <span>Cloudflare R2 File Upload</span>
            </h3>
            <p style={{ fontSize: '12px', color: 'var(--text-secondary)', marginBottom: '16px', lineHeight: 1.5 }}>
              Accepted extensions: <code>.docx</code>, <code>.pdf</code>, <code>.yaml</code>, <code>.json</code>, <code>.csv</code>, <code>.txt</code> (Max 25MB). Stored securely in Cloudflare R2 and split into 500-token RAG chunks.
            </p>

            <form onSubmit={handleFileUpload} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
              <div
                style={{
                  border: `2px dashed ${isStorageLocked ? 'var(--color-error)' : 'var(--border-color)'}`,
                  borderRadius: '10px',
                  padding: '28px',
                  textAlign: 'center',
                  backgroundColor: 'var(--bg-tertiary)',
                  opacity: isStorageLocked ? 0.6 : 1,
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  id="kb-file-input"
                  accept=".pdf,.docx,.doc,.yaml,.yml,.json,.csv,.txt"
                  onChange={handleFileChange}
                  disabled={isStorageLocked || uploadingFile}
                  style={{ display: 'none' }}
                />
                <label
                  htmlFor="kb-file-input"
                  style={{ cursor: isStorageLocked ? 'not-allowed' : 'pointer', display: 'block' }}
                >
                  <Icon
                    name={isStorageLocked ? 'lock' : 'attachment'}
                    style={{ fontSize: '28px', color: isStorageLocked ? 'var(--color-error)' : 'var(--accent)', marginBottom: '8px' }}
                  />
                  <div style={{ fontSize: '13px', fontWeight: 'bold', color: 'var(--text-primary)', wordBreak: 'normal', overflowWrap: 'anywhere' }}>
                    {isStorageLocked
                      ? 'Uploads Locked — Storage Limit Reached'
                      : selectedFile
                      ? `${selectedFile.name} (${formatBytes(selectedFile.size)})`
                      : 'Click to select file'}
                  </div>
                  <span style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                    PDF, Word, YAML, JSON, CSV, TXT (Max 25MB)
                  </span>
                </label>
              </div>

              <button
                type="submit"
                className="btn btn-primary"
                disabled={isStorageLocked || !selectedFile || uploadingFile}
                style={{ width: '100%' }}
              >
                {isStorageLocked
                  ? 'Storage Limit Reached'
                  : uploadingFile
                  ? 'Uploading to R2 & Embedding...'
                  : 'Upload to R2 & Embed Document'}
              </button>
            </form>

            <hr style={{ border: 'none', borderTop: '1px solid var(--border-color)', margin: '24px 0' }} />

            <h3 style={{ margin: '0 0 12px 0', fontSize: '14px', fontWeight: 'bold' }}>Direct Raw Text Entry</h3>
            <form onSubmit={handleRawSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <input
                type="text"
                placeholder="Document Title (e.g. Return Policy v2)"
                value={rawTitle}
                onChange={(e) => setRawTitle(e.target.value)}
                disabled={isStorageLocked || uploadingText}
                style={{ width: '100%', padding: '10px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', borderRadius: '8px', fontSize: '13px', boxSizing: 'border-box' }}
                required
              />
              <textarea
                rows={4}
                placeholder="Paste raw text content here..."
                value={rawContent}
                onChange={(e) => setRawContent(e.target.value)}
                disabled={isStorageLocked || uploadingText}
                style={{ width: '100%', padding: '10px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', borderRadius: '8px', fontSize: '13px', resize: 'vertical', boxSizing: 'border-box' }}
                required
              />
              <button
                type="submit"
                disabled={isStorageLocked || uploadingText}
                className="btn btn-secondary"
                style={{ width: '100%' }}
              >
                {uploadingText ? 'Embedding Raw Text...' : 'Index Text String'}
              </button>
            </form>
          </div>

          {/* Stored Documents & R2 Files List */}
          <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '24px', minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', gap: '8px' }}>
              <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Icon name="brain" style={{ color: 'var(--accent)' }} />
                <span>Stored Knowledge Documents ({documents.length})</span>
              </h3>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-icon"
                onClick={() => void refreshAll()}
                title="Refresh Knowledge Base"
                aria-label="Refresh Knowledge Base"
              >
                <Icon name="refresh" size={14} />
              </button>
            </div>

            {loading ? (
              <LoadingState message="Loading knowledge base documents..." />
            ) : error ? (
              <ErrorAlert message={error} onRetry={refreshAll} title="Knowledge Base Error" />
            ) : documents.length === 0 ? (
              <EmptyState
                title="No Knowledge Documents"
                description="Upload your first document (PDF, Word, TXT, CSV) or index raw text to train Gemini auto-reply AI."
                icon="document"
              />
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {documents.map((doc) => {
                  const targetId = getDocTargetId(doc);
                  const displayTitle = doc.originalFileName || doc.title;
                  const previewText = doc.preview || doc.content || '';
                  const isDownloading = downloadingId === targetId;
                  const isDeleting = deletingId === targetId;

                  return (
                    <div
                      key={targetId || doc.title}
                      style={{
                        padding: '14px',
                        borderRadius: '8px',
                        background: 'var(--bg-tertiary)',
                        border: '1px solid var(--border-color)',
                        fontSize: '12px',
                        minWidth: 0,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '10px', marginBottom: '6px' }}>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 'bold', color: 'var(--color-primary)', wordBreak: 'normal', overflowWrap: 'anywhere' }}>
                            [{(doc.fileType || 'txt').toUpperCase()}] {displayTitle}
                          </div>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '4px', fontSize: '10.5px', color: 'var(--text-muted)' }}>
                            {doc.fileSizeBytes !== undefined && doc.fileSizeBytes > 0 && (
                              <span>{formatBytes(doc.fileSizeBytes)}</span>
                            )}
                            {doc.chunkCount !== undefined && (
                              <span>• {doc.chunkCount} chunk{doc.chunkCount === 1 ? '' : 's'}</span>
                            )}
                            {doc.storageProvider && (
                              <span>• {doc.storageProvider.toUpperCase()}</span>
                            )}
                            <span>• {new Date(doc.createdAt).toLocaleDateString()}</span>
                          </div>
                        </div>

                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm btn-icon"
                            onClick={() => void handleDownloadDocument(doc)}
                            disabled={isDownloading || isDeleting}
                            title={isDownloading ? 'Downloading...' : 'Download original document'}
                            aria-label="Download original document"
                          >
                            <Icon name={isDownloading ? 'spinner' : 'download'} size={14} className={isDownloading ? 'spin' : undefined} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm btn-icon"
                            onClick={() => void handleDeleteDocument(doc)}
                            disabled={isDeleting || isDownloading}
                            title={isDeleting ? 'Deleting...' : 'Delete file from R2 and knowledge base'}
                            aria-label="Delete file from R2 and knowledge base"
                          >
                            <Icon name={isDeleting ? 'spinner' : 'trash'} size={14} className={isDeleting ? 'spin' : undefined} />
                          </button>
                        </div>
                      </div>

                      {previewText && (
                        <div style={{ color: 'var(--text-secondary)', lineHeight: 1.45, wordBreak: 'normal', overflowWrap: 'anywhere' }}>
                          &ldquo;{previewText.substring(0, 160)}{previewText.length > 160 ? '...' : ''}&rdquo;
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* RAG Query Playground */
        <div style={{ background: 'var(--bg-secondary)', border: '1px solid var(--border-color)', borderRadius: '12px', padding: '28px', width: '100%' }}>
          <h3 style={{ margin: '0 0 16px 0', fontSize: '18px', fontWeight: 'bold', display: 'flex', alignItems: 'center', gap: '8px' }}>
            <Icon name="search" style={{ color: 'var(--accent)' }} />
            <span>Live Gemini RAG Grounding Playground</span>
          </h3>
          <p style={{ fontSize: '13px', color: 'var(--text-secondary)', marginBottom: '24px', lineHeight: 1.5 }}>
            Test your knowledge base vector search. The query will be embedded using <code>gemini-embedding-001</code>, matched against MongoDB Atlas Vector Search / Cosine Similarity, and answered by <code>gemini-3.5-flash-lite</code>.
          </p>

          <form onSubmit={handleRunQuery} style={{ display: 'flex', gap: '12px', marginBottom: '24px' }}>
            <input
              type="text"
              placeholder="Ask any question regarding your workspace policies, pricing, or instructions..."
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              style={{ flex: 1, padding: '12px 16px', background: 'var(--bg-tertiary)', border: '1px solid var(--border-color)', color: 'var(--text-primary)', borderRadius: '8px', fontSize: '14px', outline: 'none' }}
              required
            />
            <button
              type="submit"
              disabled={querying}
              className="btn btn-primary"
            >
              {querying ? 'Searching Vector Space...' : 'Run RAG Query'}
            </button>
          </form>

          {queryResult && (
            <div style={{ background: 'var(--bg-tertiary)', border: '1px solid var(--accent)', borderRadius: '10px', padding: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <span style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--sentiment-positive)' }}>
                  Response Generated
                </span>
                <span style={{ fontSize: '12px', fontWeight: 'bold', color: 'var(--accent-light)' }}>
                  Confidence Score: {(queryResult.confidenceScore * 100).toFixed(1)}%
                </span>
              </div>

              <div style={{ fontSize: '14px', color: 'var(--text-primary)', lineHeight: 1.6, marginBottom: '16px' }}>
                {queryResult.answer}
              </div>

              {queryResult.sources.length > 0 && (
                <div>
                  <span style={{ fontSize: '11px', fontWeight: 'bold', color: 'var(--text-muted)', display: 'block', marginBottom: '6px' }}>
                    Grounded Source Documents:
                  </span>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {queryResult.sources.map((src, idx) => (
                      <span
                        key={idx}
                        style={{ padding: '4px 10px', borderRadius: '6px', backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border-color)', fontSize: '11px', color: 'var(--text-secondary)' }}
                      >
                        Source: {src}
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
