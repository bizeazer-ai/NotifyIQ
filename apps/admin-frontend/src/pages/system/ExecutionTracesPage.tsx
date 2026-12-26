import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Check,
  Filter,
  GitBranch,
  Layers,
  RefreshCw,
  Search,
  SkipForward,
  XCircle,
  ChevronsDown,
  ChevronsUp,
} from 'lucide-react';
import { adminFetch } from '../../lib/api';

interface ExecutionStep {
  stepIndex: number;
  stepId: string;
  parentStepId?: string | null;
  stage: string;
  name: string;
  component: string;
  status: 'running' | 'success' | 'failed' | 'skipped' | 'warning';
  startedAt: string;
  completedAt?: string | null;
  durationMs?: number | null;
  summary?: string | null;
  input?: any;
  output?: any;
  metadata?: Record<string, any> | null;
  error?: {
    message?: string;
    code?: string | number | null;
    stack?: string | null;
    details?: any;
  } | null;
}

interface ExecutionTrace {
  _id?: string;
  traceId: string;
  correlationId?: string | null;
  workspaceId?: string | null;
  workspaceName?: string | null;
  workspaceSlug?: string | null;
  category: string;
  operation: string;
  title: string;
  status: 'running' | 'success' | 'partial' | 'failed' | 'skipped';
  source?: string | null;
  actorPhone?: string | null;
  messageId?: string | null;
  waMessageId?: string | null;
  conversationId?: string | null;
  flowId?: string | null;
  campaignId?: string | null;
  httpMethod?: string | null;
  endpoint?: string | null;
  requestPayload?: any;
  responsePayload?: any;
  errorMessage?: string | null;
  tags?: string[];
  startedAt: string;
  completedAt?: string | null;
  durationMs?: number | null;
  stepCount: number;
  steps: ExecutionStep[];
}

const CATEGORY_OPTIONS = [
  { value: '', label: 'All Categories' },
  { value: 'inbound_message', label: 'Inbound Message' },
  { value: 'outbound_message', label: 'Outbound Message' },
  { value: 'webhook_inbound', label: 'Inbound Webhook (Meta)' },
  { value: 'webhook_outbound', label: 'Outbound Webhook' },
  { value: 'flow_execution', label: 'Automation Flow' },
  { value: 'whatsapp_flow', label: 'WhatsApp Flow' },
  { value: 'campaign', label: 'Campaign' },
  { value: 'ai_operation', label: 'AI Operation' },
  { value: 'error_retry', label: 'Error Retry' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'success', label: 'Success' },
  { value: 'failed', label: 'Failed' },
  { value: 'partial', label: 'Partial' },
  { value: 'running', label: 'Running' },
  { value: 'skipped', label: 'Skipped' },
];

const CATEGORY_LABELS: Record<string, string> = {
  inbound_message: 'Inbound Msg',
  outbound_message: 'Outbound Msg',
  webhook_inbound: 'Meta Webhook',
  webhook_outbound: 'Outbound Hook',
  flow_execution: 'Auto Flow',
  whatsapp_flow: 'WA Flow',
  campaign: 'Campaign',
  ai_operation: 'AI Op',
  error_retry: 'Retry',
  system: 'System',
};

function getStatusStyle(status: string): {
  bg: string;
  color: string;
  border: string;
  dot: string;
} {
  switch (status) {
    case 'success':
      return {
        bg: 'var(--status-success-bg)',
        color: 'var(--status-success-text)',
        border: 'var(--status-success-border)',
        dot: 'var(--status-success-text)',
      };
    case 'failed':
      return {
        bg: 'var(--status-error-bg)',
        color: 'var(--status-error-text)',
        border: 'var(--status-error-border)',
        dot: 'var(--status-error-text)',
      };
    case 'partial':
    case 'warning':
      return {
        bg: 'var(--status-warning-bg)',
        color: 'var(--status-warning-text)',
        border: 'var(--status-warning-border)',
        dot: 'var(--status-warning-dot)',
      };
    case 'running':
      return {
        bg: 'var(--status-info-bg)',
        color: 'var(--status-info-text)',
        border: 'var(--status-info-border)',
        dot: 'var(--status-info-text)',
      };
    default:
      return {
        bg: 'var(--status-neutral-bg)',
        color: 'var(--status-neutral-text)',
        border: 'var(--status-neutral-border)',
        dot: 'var(--status-neutral-dot)',
      };
  }
}

function StatusIcon({ status, size = 16 }: { status: string; size?: number }) {
  switch (status) {
    case 'success':
      return <CheckCircle2 size={size} color="var(--status-success-text)" />;
    case 'failed':
      return <XCircle size={size} color="var(--status-error-text)" />;
    case 'partial':
    case 'warning':
      return <AlertTriangle size={size} color="var(--status-warning-text)" />;
    case 'running':
      return <Clock size={size} color="var(--status-info-text)" />;
    default:
      return <SkipForward size={size} color="var(--status-neutral-text)" />;
  }
}

function formatDuration(ms?: number | null): string {
  if (ms === null || ms === undefined) return '—';
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(2)}s`;
}

function formatOffset(stepStart: string, traceStart: string): string {
  const diff = new Date(stepStart).getTime() - new Date(traceStart).getTime();
  if (!Number.isFinite(diff) || diff < 0) return '+0ms';
  if (diff < 1000) return `+${diff}ms`;
  return `+${(diff / 1000).toFixed(2)}s`;
}

const CopyJsonButton: React.FC<{ value: any; label?: string }> = ({ value, label = 'Copy' }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = (e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '4px',
        padding: '3px 8px',
        fontSize: '11px',
        fontWeight: 600,
        borderRadius: '6px',
        border: '1px solid var(--color-slate-200)',
        backgroundColor: '#FFF',
        color: copied ? '#059669' : 'var(--color-slate-600)',
        cursor: 'pointer',
      }}
    >
      {copied ? <Check size={12} /> : <Copy size={12} />}
      {copied ? 'Copied' : label}
    </button>
  );
};

const JsonBlock: React.FC<{ title: string; data: any; accent?: string }> = ({
  title,
  data,
  accent = 'var(--color-slate-700)',
}) => {
  const isEmpty = data === null || data === undefined;
  const formatted = useMemo(() => {
    if (isEmpty) return 'null';
    if (typeof data === 'string') return data;
    try {
      return JSON.stringify(data, null, 2);
    } catch {
      return String(data);
    }
  }, [data, isEmpty]);

  return (
    <div
      style={{
        border: '1px solid var(--color-slate-200)',
        borderRadius: '8px',
        overflow: 'hidden',
        backgroundColor: '#FFF',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          backgroundColor: 'var(--color-slate-50)',
          borderBottom: '1px solid var(--color-slate-200)',
        }}
      >
        <span style={{ fontSize: '11px', fontWeight: 700, textTransform: 'uppercase', color: accent, letterSpacing: '0.4px' }}>
          {title}
        </span>
        {!isEmpty && <CopyJsonButton value={data} />}
      </div>
      <pre
        style={{
          margin: 0,
          padding: '10px 12px',
          fontSize: '12px',
          lineHeight: 1.5,
          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
          color: isEmpty ? 'var(--color-slate-400)' : '#0F172A',
          backgroundColor: '#F8FAFC',
          maxHeight: '280px',
          overflow: 'auto',
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {formatted}
      </pre>
    </div>
  );
};

export const ExecutionTracesPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  const [traces, setTraces] = useState<ExecutionTrace[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    success: 0,
    failed: 0,
    partial: 0,
    running: 0,
    avgDurationMs: 0,
  });
  const [meta, setMeta] = useState({ total: 0, page: 1, limit: 20, totalPages: 1 });
  const [workspaces, setWorkspaces] = useState<Array<{ id: string; name: string }>>([]);

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [category, setCategory] = useState(searchParams.get('category') || '');
  const [status, setStatus] = useState(searchParams.get('status') || '');
  const [workspaceId, setWorkspaceId] = useState(searchParams.get('workspaceId') || '');
  const [page, setPage] = useState(1);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(false);

  const [selectedTraceId, setSelectedTraceId] = useState<string | null>(
    searchParams.get('traceId'),
  );
  const [selectedTrace, setSelectedTrace] = useState<ExecutionTrace | null>(null);
  const [expandedSteps, setExpandedSteps] = useState<Record<string, boolean>>({});
  const [showRootPayloads, setShowRootPayloads] = useState(false);
  const [onlyFailedSteps, setOnlyFailedSteps] = useState(false);

  useEffect(() => {
    adminFetch('/api/admin/execution-traces/workspaces')
      .then((res) => {
        const list = res.data || res || [];
        if (Array.isArray(list)) setWorkspaces(list);
      })
      .catch(() => {});
  }, []);

  const fetchTraces = useCallback(async () => {
    setLoadingList(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      qs.set('page', String(page));
      qs.set('limit', '20');
      if (search.trim()) qs.set('search', search.trim());
      if (category) qs.set('category', category);
      if (status) qs.set('status', status);
      if (workspaceId) qs.set('workspaceId', workspaceId);

      const res = await adminFetch(`/api/admin/execution-traces?${qs.toString()}`);
      const payload = res.data || res;
      const items: ExecutionTrace[] = payload.items || payload.data || [];
      setTraces(items);
      if (payload.meta) setMeta(payload.meta);
      if (payload.summary) setSummary(payload.summary);

      if (!selectedTraceId && items.length > 0) {
        setSelectedTraceId(items[0].traceId);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load execution traces');
    } finally {
      setLoadingList(false);
    }
  }, [page, search, category, status, workspaceId, selectedTraceId]);

  const fetchTraceDetail = useCallback(async (traceId: string) => {
    setLoadingDetail(true);
    try {
      const res = await adminFetch(`/api/admin/execution-traces/${encodeURIComponent(traceId)}`);
      const detail: ExecutionTrace = res.data || res;
      setSelectedTrace(detail);

      // Auto-expand failed steps, or the first step if all succeeded
      const initialExpanded: Record<string, boolean> = {};
      const steps = detail.steps || [];
      let anyFailed = false;
      for (const s of steps) {
        if (s.status === 'failed' || s.status === 'warning') {
          initialExpanded[s.stepId] = true;
          anyFailed = true;
        }
      }
      if (!anyFailed && steps.length > 0) {
        initialExpanded[steps[0].stepId] = true;
      }
      setExpandedSteps(initialExpanded);
    } catch (err: any) {
      setError(err.message || 'Failed to load trace details');
    } finally {
      setLoadingDetail(false);
    }
  }, []);

  useEffect(() => {
    fetchTraces();
  }, [fetchTraces]);

  useEffect(() => {
    if (selectedTraceId) {
      fetchTraceDetail(selectedTraceId);
    } else {
      setSelectedTrace(null);
    }
  }, [selectedTraceId, fetchTraceDetail]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => {
      fetchTraces();
      if (selectedTraceId) fetchTraceDetail(selectedTraceId);
    }, 5000);
    return () => clearInterval(timer);
  }, [autoRefresh, fetchTraces, fetchTraceDetail, selectedTraceId]);

  const handleSelectTrace = (traceId: string) => {
    setSelectedTraceId(traceId);
    const next = new URLSearchParams(searchParams);
    next.set('traceId', traceId);
    setSearchParams(next, { replace: true });
  };

  const toggleStep = (stepId: string) => {
    setExpandedSteps((prev) => ({ ...prev, [stepId]: !prev[stepId] }));
  };

  const expandAll = () => {
    if (!selectedTrace) return;
    const next: Record<string, boolean> = {};
    for (const s of selectedTrace.steps) next[s.stepId] = true;
    setExpandedSteps(next);
  };

  const collapseAll = () => {
    setExpandedSteps({});
  };

  const visibleSteps = useMemo(() => {
    if (!selectedTrace?.steps) return [];
    if (!onlyFailedSteps) return selectedTrace.steps;
    return selectedTrace.steps.filter(
      (s) => s.status === 'failed' || s.status === 'warning',
    );
  }, [selectedTrace, onlyFailedSteps]);

  const successRate =
    summary.total > 0 ? Math.round((summary.success / summary.total) * 100) : 0;

  return (
    <div>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: '20px',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h1
            style={{
              fontSize: '24px',
              fontWeight: 700,
              color: 'var(--admin-text-primary)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <GitBranch size={24} color="var(--color-blue-600)" />
            Execution Flow Debugger
          </h1>
          <p style={{ fontSize: '14px', color: 'var(--admin-text-secondary)', marginTop: '4px' }}>
            Step-by-step execution timeline with input parameters, payloads, and responses for every message, webhook, flow, and job
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 14px',
              borderRadius: '8px',
              border: `1px solid ${autoRefresh ? 'var(--color-blue-600)' : 'var(--admin-card-border)'}`,
              backgroundColor: autoRefresh ? 'var(--color-blue-50)' : '#FFF',
              color: autoRefresh ? 'var(--color-blue-600)' : 'var(--admin-text-primary)',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <Activity size={14} />
            {autoRefresh ? 'Live Polling: ON (5s)' : 'Live Polling: OFF'}
          </button>

          <button
            type="button"
            onClick={() => {
              fetchTraces();
              if (selectedTraceId) fetchTraceDetail(selectedTraceId);
            }}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              padding: '8px 16px',
              borderRadius: '8px',
              border: 'none',
              backgroundColor: 'var(--color-blue-600)',
              color: '#FFF',
              fontWeight: 600,
              fontSize: '13px',
              cursor: 'pointer',
            }}
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
          gap: '16px',
          marginBottom: '20px',
        }}
      >
        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            padding: '16px 20px',
            boxShadow: 'var(--admin-card-shadow)',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--admin-text-secondary)', fontWeight: 600 }}>
            TOTAL TRACES
          </div>
          <div style={{ fontSize: '26px', fontWeight: 700, marginTop: '4px' }}>{summary.total}</div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            padding: '16px 20px',
            boxShadow: 'var(--admin-card-shadow)',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--admin-text-secondary)', fontWeight: 600 }}>
            SUCCESS RATE
          </div>
          <div
            style={{
              fontSize: '26px',
              fontWeight: 700,
              marginTop: '4px',
              color: 'var(--color-emerald-600)',
            }}
          >
            {successRate}%{' '}
            <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--admin-text-muted)' }}>
              ({summary.success} ok)
            </span>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            padding: '16px 20px',
            boxShadow: 'var(--admin-card-shadow)',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--admin-text-secondary)', fontWeight: 600 }}>
            FAILED / PARTIAL
          </div>
          <div
            style={{
              fontSize: '26px',
              fontWeight: 700,
              marginTop: '4px',
              color:
                summary.failed + summary.partial > 0
                  ? 'var(--color-red-600)'
                  : 'var(--admin-text-primary)',
            }}
          >
            {summary.failed + summary.partial}{' '}
            <span style={{ fontSize: '13px', fontWeight: 500, color: 'var(--admin-text-muted)' }}>
              ({summary.failed} failed)
            </span>
          </div>
        </div>

        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            padding: '16px 20px',
            boxShadow: 'var(--admin-card-shadow)',
          }}
        >
          <div style={{ fontSize: '12px', color: 'var(--admin-text-secondary)', fontWeight: 600 }}>
            AVG EXECUTION TIME
          </div>
          <div style={{ fontSize: '26px', fontWeight: 700, marginTop: '4px' }}>
            {formatDuration(summary.avgDurationMs)}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div
        style={{
          backgroundColor: 'var(--admin-card-bg)',
          border: '1px solid var(--admin-card-border)',
          borderRadius: '12px',
          padding: '14px 16px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          gap: '12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ position: 'relative', flex: '1 1 260px', minWidth: '220px' }}>
          <Search
            size={16}
            style={{
              position: 'absolute',
              left: '12px',
              top: '50%',
              transform: 'translateY(-50%)',
              color: 'var(--color-slate-400)',
            }}
          />
          <input
            type="text"
            placeholder="Search by phone (+91...), traceId, wamid, conversationId, or error..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
            style={{
              width: '100%',
              padding: '8px 12px 8px 36px',
              borderRadius: '8px',
              border: '1px solid var(--color-slate-200)',
              fontSize: '13px',
              outline: 'none',
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Filter size={14} color="var(--color-slate-400)" />
          <select
            value={category}
            onChange={(e) => {
              setPage(1);
              setCategory(e.target.value);
            }}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-slate-200)',
              fontSize: '13px',
              backgroundColor: '#FFF',
            }}
          >
            {CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={status}
            onChange={(e) => {
              setPage(1);
              setStatus(e.target.value);
            }}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-slate-200)',
              fontSize: '13px',
              backgroundColor: '#FFF',
            }}
          >
            {STATUS_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={workspaceId}
            onChange={(e) => {
              setPage(1);
              setWorkspaceId(e.target.value);
            }}
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              border: '1px solid var(--color-slate-200)',
              fontSize: '13px',
              backgroundColor: '#FFF',
              maxWidth: '210px',
            }}
          >
            <option value="">All Workspaces</option>
            {workspaces.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div
          style={{
            backgroundColor: 'var(--color-red-50)',
            padding: '12px 16px',
            borderRadius: '8px',
            marginBottom: '16px',
            color: 'var(--color-red-600)',
            fontSize: '13px',
            fontWeight: 500,
          }}
        >
          {error}
        </div>
      )}

      {/* Master-Detail Split Layout */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(340px, 420px) minmax(0, 1fr)',
          gap: '20px',
          alignItems: 'start',
        }}
      >
        {/* Left: Trace List */}
        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            overflow: 'hidden',
            boxShadow: 'var(--admin-card-shadow)',
          }}
        >
          <div
            style={{
              padding: '12px 16px',
              borderBottom: '1px solid var(--admin-card-border)',
              backgroundColor: 'var(--color-slate-50)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--admin-text-primary)' }}>
              Recent Execution Traces ({meta.total})
            </span>
            <span style={{ fontSize: '12px', color: 'var(--admin-text-muted)' }}>
              Page {meta.page} / {meta.totalPages}
            </span>
          </div>

          <div style={{ maxHeight: '72vh', overflowY: 'auto' }}>
            {loadingList && traces.length === 0 ? (
              <div style={{ padding: '32px', textAlign: 'center', color: 'var(--admin-text-muted)', fontSize: '13px' }}>
                Loading execution traces...
              </div>
            ) : traces.length === 0 ? (
              <div style={{ padding: '36px 20px', textAlign: 'center', color: 'var(--admin-text-muted)', fontSize: '13px' }}>
                No execution traces recorded yet matching your filters. Send/receive a WhatsApp message, trigger a webhook, or run a flow to see its step-by-step trace here.
              </div>
            ) : (
              traces.map((trace) => {
                const isSelected = trace.traceId === selectedTraceId;
                const st = getStatusStyle(trace.status);
                return (
                  <div
                    key={trace.traceId}
                    onClick={() => handleSelectTrace(trace.traceId)}
                    style={{
                      padding: '14px 16px',
                      borderBottom: '1px solid var(--color-slate-100)',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? 'var(--color-blue-50)' : '#FFF',
                      borderLeft: isSelected ? '3px solid var(--color-blue-600)' : '3px solid transparent',
                      transition: 'background-color 0.12s ease',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '8px',
                        marginBottom: '6px',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: st.bg,
                            color: st.color,
                            border: `1px solid ${st.border}`,
                            textTransform: 'uppercase',
                          }}
                        >
                          {trace.status}
                        </span>
                        <span
                          style={{
                            fontSize: '11px',
                            fontWeight: 600,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            backgroundColor: 'var(--color-slate-100)',
                            color: 'var(--color-slate-700)',
                          }}
                        >
                          {CATEGORY_LABELS[trace.category] || trace.category}
                        </span>
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--admin-text-muted)' }}>
                        {formatDuration(trace.durationMs)}
                      </span>
                    </div>

                    <div
                      style={{
                        fontSize: '13px',
                        fontWeight: 600,
                        color: 'var(--admin-text-primary)',
                        marginBottom: '4px',
                        lineHeight: 1.35,
                      }}
                    >
                      {trace.title}
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        fontSize: '11px',
                        color: 'var(--admin-text-secondary)',
                        gap: '8px',
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {trace.actorPhone || trace.workspaceName || trace.operation}
                      </span>
                      <span style={{ flexShrink: 0, color: 'var(--admin-text-muted)' }}>
                        {new Date(trace.startedAt).toLocaleTimeString()}
                      </span>
                    </div>

                    {/* Mini Horizontal Flow Step Dots */}
                    {Array.isArray(trace.steps) && trace.steps.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: '4px',
                          marginTop: '8px',
                          flexWrap: 'wrap',
                        }}
                      >
                        {trace.steps.map((step, idx) => {
                          const stepStyle = getStatusStyle(step.status);
                          return (
                            <React.Fragment key={step.stepId || idx}>
                              <span
                                title={`${idx + 1}. ${step.name} (${step.status})`}
                                style={{
                                  width: '10px',
                                  height: '10px',
                                  borderRadius: '50%',
                                  backgroundColor: stepStyle.dot,
                                  display: 'inline-block',
                                }}
                              />
                              {idx < trace.steps.length - 1 && (
                                <span
                                  style={{
                                    width: '6px',
                                    height: '1.5px',
                                    backgroundColor: 'var(--color-slate-300)',
                                    display: 'inline-block',
                                  }}
                                />
                              )}
                            </React.Fragment>
                          );
                        })}
                        <span style={{ fontSize: '11px', color: 'var(--admin-text-muted)', marginLeft: '4px' }}>
                          {trace.steps.length} step{trace.steps.length === 1 ? '' : 's'}
                        </span>
                      </div>
                    )}

                    {trace.errorMessage && (
                      <div
                        style={{
                          marginTop: '6px',
                          fontSize: '11px',
                          color: 'var(--color-red-600)',
                          backgroundColor: 'var(--color-red-50)',
                          padding: '4px 8px',
                          borderRadius: '6px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {trace.errorMessage}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          {/* Pagination */}
          {meta.totalPages > 1 && (
            <div
              style={{
                padding: '10px 14px',
                borderTop: '1px solid var(--admin-card-border)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                backgroundColor: 'var(--color-slate-50)',
              }}
            >
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={{
                  padding: '5px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '6px',
                  border: '1px solid var(--color-slate-200)',
                  backgroundColor: '#FFF',
                  cursor: page <= 1 ? 'not-allowed' : 'pointer',
                  opacity: page <= 1 ? 0.5 : 1,
                }}
              >
                Prev
              </button>
              <span style={{ fontSize: '12px', color: 'var(--admin-text-secondary)' }}>
                {page} / {meta.totalPages}
              </span>
              <button
                type="button"
                disabled={page >= meta.totalPages}
                onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                style={{
                  padding: '5px 10px',
                  fontSize: '12px',
                  fontWeight: 600,
                  borderRadius: '6px',
                  border: '1px solid var(--color-slate-200)',
                  backgroundColor: '#FFF',
                  cursor: page >= meta.totalPages ? 'not-allowed' : 'pointer',
                  opacity: page >= meta.totalPages ? 0.5 : 1,
                }}
              >
                Next
              </button>
            </div>
          )}
        </div>

        {/* Right: Step-by-Step Execution Flow Visualizer */}
        <div
          style={{
            backgroundColor: 'var(--admin-card-bg)',
            border: '1px solid var(--admin-card-border)',
            borderRadius: '12px',
            padding: '20px 24px',
            boxShadow: 'var(--admin-card-shadow)',
            minHeight: '420px',
          }}
        >
          {loadingDetail && !selectedTrace ? (
            <div style={{ padding: '48px', textAlign: 'center', color: 'var(--admin-text-muted)' }}>
              Loading execution flow diagram...
            </div>
          ) : !selectedTrace ? (
            <div style={{ padding: '64px 24px', textAlign: 'center', color: 'var(--admin-text-muted)' }}>
              <Layers size={36} style={{ marginBottom: '12px', opacity: 0.4 }} />
              <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--admin-text-secondary)' }}>
                Select an execution trace on the left
              </div>
              <p style={{ fontSize: '13px', marginTop: '6px' }}>
                Inspect every execution node, parameter payload, external HTTP response, and failure stack trace.
              </p>
            </div>
          ) : (
            <div>
              {/* Trace Detail Header */}
              <div
                style={{
                  borderBottom: '1px solid var(--admin-card-border)',
                  paddingBottom: '16px',
                  marginBottom: '18px',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', flexWrap: 'wrap' }}>
                      <StatusIcon status={selectedTrace.status} size={18} />
                      <h2 style={{ fontSize: '18px', fontWeight: 700, color: 'var(--admin-text-primary)' }}>
                        {selectedTrace.title}
                      </h2>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '12px', color: 'var(--admin-text-secondary)' }}>
                      <code>{selectedTrace.traceId}</code>
                      <span>•</span>
                      <code>{selectedTrace.operation}</code>
                      <span>•</span>
                      <span>{new Date(selectedTrace.startedAt).toLocaleString()}</span>
                      <span>•</span>
                      <strong>{formatDuration(selectedTrace.durationMs)}</strong>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <CopyJsonButton value={selectedTrace} label="Copy Full Trace" />
                    <button
                      type="button"
                      onClick={expandAll}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: '1px solid var(--color-slate-200)',
                        backgroundColor: '#FFF',
                        cursor: 'pointer',
                      }}
                    >
                      <ChevronsDown size={13} /> Expand All
                    </button>
                    <button
                      type="button"
                      onClick={collapseAll}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px',
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: '1px solid var(--color-slate-200)',
                        backgroundColor: '#FFF',
                        cursor: 'pointer',
                      }}
                    >
                      <ChevronsUp size={13} /> Collapse All
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyFailedSteps((v) => !v)}
                      style={{
                        padding: '6px 10px',
                        fontSize: '12px',
                        fontWeight: 600,
                        borderRadius: '6px',
                        border: `1px solid ${onlyFailedSteps ? '#FCA5A5' : 'var(--color-slate-200)'}`,
                        backgroundColor: onlyFailedSteps ? 'var(--color-red-50)' : '#FFF',
                        color: onlyFailedSteps ? 'var(--color-red-600)' : 'var(--admin-text-primary)',
                        cursor: 'pointer',
                      }}
                    >
                      Failures Only
                    </button>
                  </div>
                </div>

                {/* Metadata Chips */}
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    gap: '8px',
                    marginTop: '12px',
                  }}
                >
                  {selectedTrace.workspaceName && (
                    <span className="badge badge-blue">
                      Workspace: {selectedTrace.workspaceName}
                    </span>
                  )}
                  {selectedTrace.actorPhone && (
                    <span className="badge" style={{ backgroundColor: 'var(--color-slate-100)', color: 'var(--color-slate-700)' }}>
                      Phone: {selectedTrace.actorPhone}
                    </span>
                  )}
                  {selectedTrace.waMessageId && (
                    <span className="badge" style={{ backgroundColor: 'var(--color-slate-100)', color: 'var(--color-slate-700)' }}>
                      wamid: {selectedTrace.waMessageId}
                    </span>
                  )}
                  {selectedTrace.conversationId && (
                    <span className="badge" style={{ backgroundColor: 'var(--color-slate-100)', color: 'var(--color-slate-700)' }}>
                      Conv: {selectedTrace.conversationId}
                    </span>
                  )}
                  {selectedTrace.correlationId && (
                    <span className="badge" style={{ backgroundColor: 'var(--color-slate-100)', color: 'var(--color-slate-700)' }}>
                      Job/Corr: {selectedTrace.correlationId}
                    </span>
                  )}
                </div>

                {selectedTrace.errorMessage && (
                  <div
                    style={{
                      marginTop: '12px',
                      padding: '10px 14px',
                      borderRadius: '8px',
                      backgroundColor: 'var(--color-red-50)',
                      border: '1px solid #FECACA',
                      color: 'var(--color-red-600)',
                      fontSize: '13px',
                      fontWeight: 600,
                    }}
                  >
                    Error: {selectedTrace.errorMessage}
                  </div>
                )}

                {/* Collapsible Root Trigger Request & Final Response */}
                <div style={{ marginTop: '12px' }}>
                  <button
                    type="button"
                    onClick={() => setShowRootPayloads((v) => !v)}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      background: 'none',
                      border: 'none',
                      color: 'var(--color-blue-600)',
                      fontSize: '12px',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {showRootPayloads ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {showRootPayloads ? 'Hide Root Request & Final Response' : 'Inspect Root Request & Final Response'}
                  </button>

                  {showRootPayloads && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                        gap: '12px',
                        marginTop: '10px',
                      }}
                    >
                      <JsonBlock title="Root Request Payload" data={selectedTrace.requestPayload} accent="#2563EB" />
                      <JsonBlock title="Final Trace Response" data={selectedTrace.responsePayload} accent="#059669" />
                    </div>
                  )}
                </div>
              </div>

              {/* Step-by-Step Flow Graph */}
              <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--admin-text-secondary)', textTransform: 'uppercase', marginBottom: '12px', letterSpacing: '0.4px' }}>
                Step-by-Step Execution Flow ({visibleSteps.length} step{visibleSteps.length === 1 ? '' : 's'})
              </div>

              {visibleSteps.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--admin-text-muted)', fontSize: '13px' }}>
                  No steps to display for this filter.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch' }}>
                  {visibleSteps.map((step, idx) => {
                    const isExpanded = Boolean(expandedSteps[step.stepId]);
                    const stepStyle = getStatusStyle(step.status);
                    const isNested = Boolean(step.parentStepId);

                    return (
                      <React.Fragment key={step.stepId || idx}>
                        <div
                          style={{
                            marginLeft: isNested ? '28px' : '0px',
                            border: `1px solid ${isExpanded ? 'var(--color-blue-500)' : stepStyle.border}`,
                            borderRadius: '10px',
                            backgroundColor: '#FFF',
                            boxShadow: isExpanded
                              ? '0 4px 12px rgba(37, 99, 235, 0.08)'
                              : '0 1px 2px rgba(15, 23, 42, 0.03)',
                            overflow: 'hidden',
                          }}
                        >
                          {/* Step Node Header */}
                          <div
                            onClick={() => toggleStep(step.stepId)}
                            style={{
                              padding: '12px 16px',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: '12px',
                              cursor: 'pointer',
                              backgroundColor:
                                step.status === 'failed'
                                  ? '#FEF2F2'
                                  : isExpanded
                                    ? '#F8FAFC'
                                    : '#FFF',
                            }}
                          >
                            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                              <span
                                style={{
                                  width: '24px',
                                  height: '24px',
                                  borderRadius: '50%',
                                  backgroundColor: stepStyle.bg,
                                  color: stepStyle.color,
                                  border: `1px solid ${stepStyle.border}`,
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontSize: '11px',
                                  fontWeight: 700,
                                  flexShrink: 0,
                                }}
                              >
                                {step.stepIndex + 1}
                              </span>

                              <StatusIcon status={step.status} size={16} />

                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                                  <span style={{ fontSize: '14px', fontWeight: 700, color: 'var(--admin-text-primary)' }}>
                                    {step.name}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      padding: '1px 7px',
                                      borderRadius: '6px',
                                      backgroundColor: 'var(--color-slate-100)',
                                      color: 'var(--color-slate-700)',
                                    }}
                                  >
                                    {step.component}
                                  </span>
                                  <span
                                    style={{
                                      fontSize: '11px',
                                      fontWeight: 600,
                                      padding: '1px 7px',
                                      borderRadius: '6px',
                                      backgroundColor: 'var(--color-blue-50)',
                                      color: 'var(--color-blue-700)',
                                    }}
                                  >
                                    {step.stage}
                                  </span>
                                </div>
                                {step.summary && (
                                  <div
                                    style={{
                                      fontSize: '12px',
                                      color:
                                        step.status === 'failed'
                                          ? 'var(--color-red-600)'
                                          : 'var(--admin-text-secondary)',
                                      marginTop: '2px',
                                      wordBreak: 'break-word',
                                    }}
                                  >
                                    {step.summary}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                flexShrink: 0,
                                fontSize: '12px',
                                color: 'var(--admin-text-muted)',
                              }}
                            >
                              <span>{formatOffset(step.startedAt, selectedTrace.startedAt)}</span>
                              <span
                                style={{
                                  padding: '2px 8px',
                                  borderRadius: '999px',
                                  backgroundColor: 'var(--color-slate-100)',
                                  color: 'var(--color-slate-700)',
                                  fontWeight: 600,
                                  fontSize: '11px',
                                }}
                              >
                                {formatDuration(step.durationMs)}
                              </span>
                              {isExpanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                            </div>
                          </div>

                          {/* Step Expanded Payload / Response Inspector */}
                          {isExpanded && (
                            <div
                              style={{
                                padding: '14px 16px',
                                borderTop: '1px solid var(--color-slate-200)',
                                backgroundColor: '#FAFBFD',
                              }}
                            >
                              {step.error && (
                                <div
                                  style={{
                                    marginBottom: '12px',
                                    padding: '10px 12px',
                                    borderRadius: '8px',
                                    backgroundColor: 'var(--color-red-50)',
                                    border: '1px solid #FECACA',
                                    color: 'var(--color-red-600)',
                                    fontSize: '12px',
                                  }}
                                >
                                  <div style={{ fontWeight: 700 }}>
                                    Error{step.error.code ? ` (Code: ${step.error.code})` : ''}: {step.error.message}
                                  </div>
                                  {step.error.stack && (
                                    <pre
                                      style={{
                                        marginTop: '6px',
                                        fontSize: '11px',
                                        whiteSpace: 'pre-wrap',
                                        wordBreak: 'break-word',
                                        color: '#991B1B',
                                      }}
                                    >
                                      {step.error.stack}
                                    </pre>
                                  )}
                                  {step.error.details && (
                                    <pre
                                      style={{
                                        marginTop: '6px',
                                        fontSize: '11px',
                                        whiteSpace: 'pre-wrap',
                                        wordBreak: 'break-word',
                                        color: '#991B1B',
                                      }}
                                    >
                                      {JSON.stringify(step.error.details, null, 2)}
                                    </pre>
                                  )}
                                </div>
                              )}

                              <div
                                style={{
                                  display: 'grid',
                                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                                  gap: '12px',
                                }}
                              >
                                <JsonBlock
                                  title="Parameters / Input Payload"
                                  data={step.input}
                                  accent="#2563EB"
                                />
                                <JsonBlock
                                  title="Output / Response Returned"
                                  data={step.output}
                                  accent="#059669"
                                />
                              </div>

                              {step.metadata && Object.keys(step.metadata).length > 0 && (
                                <div style={{ marginTop: '12px' }}>
                                  <JsonBlock title="Step Metadata" data={step.metadata} accent="#475569" />
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        {/* Flow Connector Arrow */}
                        {idx < visibleSteps.length - 1 && (
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              paddingLeft: isNested ? '48px' : '22px',
                              height: '22px',
                              color: 'var(--color-slate-400)',
                            }}
                          >
                            <ArrowDown size={14} />
                          </div>
                        )}
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
