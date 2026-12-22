import React, { useEffect, useState, useCallback } from 'react';
import {
  Search,
  ExternalLink,
  RefreshCw,
  Plus,
  Trash2,
  BookmarkPlus,
  Wand2,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Database,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { EmptyState, LoadingRows, scoreTextTone } from '../components/UiHelpers.tsx';
import type { PageRoute } from '../types.ts';

function formatComp(job: any): string {
  if (job.isInternship && (job.stipendMin || job.stipendMax)) {
    const c = job.salaryCurrency || 'USD';
    return `${c} ${job.stipendMin ?? job.stipendMax}${job.stipendMax && job.stipendMin !== job.stipendMax ? `–${job.stipendMax}` : ''}/mo`;
  }
  if (job.salaryMin || job.salaryMax) {
    const c = job.salaryCurrency || 'USD';
    return `${c} ${Number(job.salaryMin ?? job.salaryMax).toLocaleString()}${job.salaryMax && job.salaryMin !== job.salaryMax ? `–${Number(job.salaryMax).toLocaleString()}` : ''}`;
  }
  return 'Not disclosed';
}

export function JobDiscoveryPage({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isStaff = user?.role === 'admin' || user?.role === 'recruiter';

  const [jobs, setJobs] = useState<any[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, totalPages: 1 });
  const [duplicatesSkipped, setDuplicatesSkipped] = useState(0);
  const [sourceBreakdown, setSourceBreakdown] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);

  // Filters
  const [q, setQ] = useState('');
  const [source, setSource] = useState('all');
  const [location, setLocation] = useState('');
  const [skills, setSkills] = useState('');
  const [employmentType, setEmploymentType] = useState('all');
  const [minSalary, setMinSalary] = useState('');
  const [maxExp, setMaxExp] = useState('');
  const [page, setPage] = useState(1);

  // Authorized Sources (Recruiter/Admin)
  const [showSources, setShowSources] = useState(false);
  const [sources, setSources] = useState<any[]>([]);
  const [syncLogs, setSyncLogs] = useState<any[]>([]);
  const [syncingId, setSyncingId] = useState<number | null>(null);
  const [newSource, setNewSource] = useState({
    name: '',
    sourceKey: 'greenhouse',
    connectorType: 'greenhouse_api',
    boardToken: '',
    feedUrl: '',
    syncIntervalMinutes: 360,
  });

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const params: Record<string, any> = { page, limit: 15 };
      if (q.trim()) params.q = q.trim();
      if (source !== 'all') params.source = source;
      if (location.trim()) params.location = location.trim();
      if (skills.trim()) params.skills = skills.trim();
      if (employmentType !== 'all') params.employmentType = employmentType;
      if (minSalary.trim()) params.minSalary = minSalary.trim();
      if (maxExp.trim()) params.maxExp = maxExp.trim();
      const res = await api.get('/career/jobs', { params });
      setJobs(res.data.jobs || []);
      setPagination(res.data.pagination || { page: 1, limit: 15, total: 0, totalPages: 1 });
      setDuplicatesSkipped(res.data.duplicatesSkipped || 0);
      setSourceBreakdown(res.data.sourceBreakdown || {});
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [page, q, source, location, skills, employmentType, minSalary, maxExp, showToast]);

  const loadSources = useCallback(async () => {
    if (!isStaff) return;
    try {
      const [sRes, lRes] = await Promise.all([
        api.get('/career/sources'),
        api.get('/career/sync-logs'),
      ]);
      setSources(sRes.data.sources || []);
      setSyncLogs(lRes.data.logs || []);
    } catch {
      // ignore if forbidden
    }
  }, [isStaff]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  useEffect(() => {
    if (isStaff && showSources) loadSources();
  }, [isStaff, showSources, loadSources]);

  const handleTrackJob = async (job: any) => {
    try {
      await api.post('/career/applications', {
        sourceKey: job.sourceKey === 'custom_json' ? 'other' : job.sourceKey,
        externalJobId: job.origin === 'external' ? job.numericId : null,
        companyName: job.companyName,
        jobTitle: job.title,
        jobUrl: job.sourceUrl || null,
        location: job.location,
        employmentType: job.employmentType,
        compensation: formatComp(job) === 'Not disclosed' ? null : formatComp(job),
        appliedDate: new Date().toISOString().slice(0, 10),
        stage: 'saved',
      });
      showToast(`Saved "${job.title}" to your Application Tracker.`, 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/career/sources', {
        name: newSource.name,
        sourceKey: newSource.sourceKey,
        connectorType: newSource.connectorType,
        boardToken: newSource.boardToken || null,
        feedUrl: newSource.feedUrl || null,
        syncIntervalMinutes: Number(newSource.syncIntervalMinutes) || 360,
      });
      showToast('Authorized job source added.', 'success');
      setNewSource({
        name: '',
        sourceKey: 'greenhouse',
        connectorType: 'greenhouse_api',
        boardToken: '',
        feedUrl: '',
        syncIntervalMinutes: 360,
      });
      loadSources();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleSyncSource = async (id: number) => {
    setSyncingId(id);
    try {
      const res = await api.post(`/career/sources/${id}/sync`);
      showToast(
        `Synced: ${res.data.insertedCount} new, ${res.data.updatedCount} updated, ${res.data.duplicateCount} duplicates skipped.`,
        'success',
      );
      await Promise.all([loadSources(), loadJobs()]);
    } catch (err: any) {
      const msg = err?.response?.data?.error || extractApiError(err);
      showToast(msg, 'error');
      loadSources();
    } finally {
      setSyncingId(null);
    }
  };

  const handleDeleteSource = async (id: number) => {
    try {
      await api.delete(`/career/sources/${id}`);
      showToast('Source removed.', 'success');
      loadSources();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs text-slate-500">
            Showing {pagination.total} unique open listing(s) from Meridian Direct and authorized partner feeds.
            {duplicatesSkipped > 0 ? ` ${duplicatesSkipped} cross-source duplicate(s) automatically filtered.` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isStaff && (
            <button
              type="button"
              onClick={() => setShowSources((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <Database className="w-3.5 h-3.5" />
              {showSources ? 'Hide Authorized Feeds' : 'Authorized Feed Sources'}
            </button>
          )}
          <button
            type="button"
            onClick={() => loadJobs()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {isStaff && showSources && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Authorized Job Feed Connectors</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connect official public ATS boards (Greenhouse, Lever) or authorized HTTPS JSON/RSS partner feeds from LinkedIn, Naukri, Internshala, or company career pages. Zero scraping or anti-bot bypassing is performed.
            </p>
          </div>

          <form onSubmit={handleAddSource} className="grid md:grid-cols-5 gap-3 p-4 bg-slate-50 border border-slate-200 rounded-lg">
            <input
              required
              placeholder="Source / Company name"
              value={newSource.name}
              onChange={(e) => setNewSource({ ...newSource, name: e.target.value })}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            />
            <select
              value={newSource.sourceKey}
              onChange={(e) => setNewSource({ ...newSource, sourceKey: e.target.value })}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="greenhouse">Greenhouse ATS</option>
              <option value="lever">Lever ATS</option>
              <option value="company_career">Company Career Page</option>
              <option value="linkedin">LinkedIn (Partner Feed)</option>
              <option value="naukri">Naukri (Partner Feed)</option>
              <option value="internshala">Internshala (Partner Feed)</option>
              <option value="custom_json">Authorized JSON Feed</option>
            </select>
            <select
              value={newSource.connectorType}
              onChange={(e) => setNewSource({ ...newSource, connectorType: e.target.value })}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="greenhouse_api">Greenhouse Public API</option>
              <option value="lever_api">Lever Public API</option>
              <option value="json_feed">HTTPS JSON Feed</option>
              <option value="rss_feed">HTTPS RSS / Atom Feed</option>
              <option value="partner_oauth_pending">Partner API (Pending Credentials)</option>
            </select>
            {newSource.connectorType === 'greenhouse_api' || newSource.connectorType === 'lever_api' ? (
              <input
                required
                placeholder={newSource.connectorType === 'greenhouse_api' ? 'Board token (e.g. stripe)' : 'Company slug'}
                value={newSource.boardToken}
                onChange={(e) => setNewSource({ ...newSource, boardToken: e.target.value })}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              />
            ) : newSource.connectorType === 'partner_oauth_pending' ? (
              <input
                disabled
                placeholder="Requires partner API approval"
                className="px-3 py-2 text-xs bg-slate-100 border border-slate-200 rounded-md text-slate-400"
              />
            ) : (
              <input
                required
                placeholder="https://careers.example.com/jobs.json"
                value={newSource.feedUrl}
                onChange={(e) => setNewSource({ ...newSource, feedUrl: e.target.value })}
                className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
              />
            )}
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Source
            </button>
          </form>

          {sources.length === 0 ? (
            <p className="text-xs text-slate-500">No external feeds connected yet. Direct Meridian jobs are always listed automatically.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500">
                    <th className="py-2 pr-4">Name</th>
                    <th className="py-2 pr-4">Type</th>
                    <th className="py-2 pr-4">Last Sync</th>
                    <th className="py-2 pr-4">Imported / Dupes</th>
                    <th className="py-2 pr-4">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sources.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 pr-4 font-medium text-slate-900">
                        {s.name}
                        <p className="text-[11px] font-normal text-slate-500">{s.board_token || s.feed_url || 'Awaiting credentials'}</p>
                      </td>
                      <td className="py-2.5 pr-4 text-slate-600">{s.connector_type}</td>
                      <td className="py-2.5 pr-4 font-mono text-slate-500">{s.last_synced_at ? String(s.last_synced_at).slice(0, 16) : 'Never'}</td>
                      <td className="py-2.5 pr-4 font-mono tabular-nums">{s.imported_count} / {s.duplicate_count}</td>
                      <td className="py-2.5 pr-4">
                        <span className={s.last_sync_status === 'success' ? 'text-emerald-700 font-medium' : s.last_sync_status === 'failed' ? 'text-red-700 font-medium' : 'text-amber-700 font-medium'}>
                          {s.last_sync_status}
                        </span>
                        {s.last_error && <p className="text-[10px] text-red-600 max-w-xs truncate" title={s.last_error}>{s.last_error}</p>}
                      </td>
                      <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          disabled={syncingId === s.id}
                          onClick={() => handleSyncSource(s.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${syncingId === s.id ? 'animate-spin' : ''}`} />
                          Sync Now
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSource(s.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-red-600 border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {syncLogs.length > 0 && (
            <div className="pt-3 border-t border-slate-200">
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 mb-2">Recent Sync Logs</p>
              <div className="space-y-1 max-h-36 overflow-y-auto text-[11px]">
                {syncLogs.slice(0, 8).map((l) => (
                  <div key={l.id} className="flex items-center justify-between gap-2 text-slate-600">
                    <span>
                      <strong>{l.source_name}</strong> — {l.status === 'success' ? `${l.inserted_count} new, ${l.updated_count} updated, ${l.duplicate_count} dupes` : l.error_message}
                    </span>
                    <span className="font-mono text-slate-400 shrink-0">{String(l.synced_at).slice(0, 16)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            placeholder="Role, company, keyword..."
            value={q}
            onChange={(e) => { setQ(e.target.value); setPage(1); }}
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <select
          value={source}
          onChange={(e) => { setSource(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="all">All Sources ({Object.values(sourceBreakdown).reduce((a, b) => a + b, 0)})</option>
          <option value="direct">Meridian Direct ({sourceBreakdown.direct || 0})</option>
          <option value="linkedin">LinkedIn ({sourceBreakdown.linkedin || 0})</option>
          <option value="naukri">Naukri ({sourceBreakdown.naukri || 0})</option>
          <option value="internshala">Internshala ({sourceBreakdown.internshala || 0})</option>
          <option value="greenhouse">Greenhouse ATS ({sourceBreakdown.greenhouse || 0})</option>
          <option value="lever">Lever ATS ({sourceBreakdown.lever || 0})</option>
          <option value="company_career">Company Careers ({sourceBreakdown.company_career || 0})</option>
        </select>
        <input
          placeholder="Location (e.g. Remote, Bengaluru)"
          value={location}
          onChange={(e) => { setLocation(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-md"
        />
        <input
          placeholder="Skills (comma separated)"
          value={skills}
          onChange={(e) => { setSkills(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-md"
        />
        <select
          value={employmentType}
          onChange={(e) => { setEmploymentType(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
        >
          <option value="all">All Employment Types</option>
          <option value="full-time">Full-time</option>
          <option value="internship">Internship</option>
          <option value="contract">Contract</option>
          <option value="part-time">Part-time</option>
        </select>
        <input
          type="number"
          min="0"
          placeholder="Min Salary"
          value={minSalary}
          onChange={(e) => { setMinSalary(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-md"
        />
        <input
          type="number"
          min="0"
          placeholder="Max Min-Experience (yrs)"
          value={maxExp}
          onChange={(e) => { setMaxExp(e.target.value); setPage(1); }}
          className="px-3 py-2 text-xs border border-slate-300 rounded-md"
        />
        <button
          type="button"
          onClick={() => {
            setQ(''); setSource('all'); setLocation(''); setSkills('');
            setEmploymentType('all'); setMinSalary(''); setMaxExp(''); setPage(1);
          }}
          className="px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 cursor-pointer"
        >
          Clear Filters
        </button>
      </div>

      {loading ? (
        <LoadingRows count={4} />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No matching job listings found"
          description="Only real recruiter openings and authorized partner feeds are displayed. Adjust filters or connect an authorized ATS/feed source."
          actionLabel={isStaff ? 'Manage Job Openings' : 'Open Application Tracker'}
          onAction={() => onNavigate(isStaff ? 'jobs' : 'application-tracker')}
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((job) => (
            <div key={job.id} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row md:items-start justify-between gap-4">
              <div className="space-y-2 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-semibold text-slate-900">{job.title}</h3>
                  <span className="text-[11px] font-medium px-2 py-0.5 border border-slate-200 bg-slate-50 text-slate-700 rounded">
                    {job.sourceLabel}
                  </span>
                  {job.isInternship && (
                    <span className="text-[11px] font-medium text-emerald-700">Internship</span>
                  )}
                </div>
                <p className="text-xs text-slate-600">
                  <strong>{job.companyName}</strong> · {job.location} · {job.employmentType} ·{' '}
                  {job.minExperience === 0 ? 'Fresher / 0+ yrs' : `${job.minExperience}+ yrs`} · {formatComp(job)}
                </p>
                {job.skills.length > 0 && (
                  <p className="text-xs text-slate-500">
                    Skills: <span className="text-slate-800">{job.skills.slice(0, 10).join(' · ')}</span>
                  </p>
                )}
                <p className="text-xs text-slate-500 line-clamp-2 max-w-3xl">{job.description}</p>
              </div>
              <div className="flex flex-wrap md:flex-col items-end gap-2 shrink-0">
                {job.sourceUrl ? (
                  <a
                    href={job.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800"
                  >
                    Original Posting
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onNavigate('jobs')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                  >
                    View / Apply
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleTrackJob(job)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Save to Tracker
                </button>
              </div>
            </div>
          ))}

          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-600">
              <span>Page {pagination.page} of {pagination.totalPages}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" /> Prev
                </button>
                <button
                  type="button"
                  disabled={page >= pagination.totalPages}
                  onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
                  className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded disabled:opacity-40 cursor-pointer"
                >
                  Next <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function AiRecommendationsPage({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { showToast } = useToast();
  const [data, setData] = useState<{ hasResume: boolean; recommendations: any[]; resumeSkillsCount?: number; message?: string }>({
    hasResume: false,
    recommendations: [],
  });
  const [consents, setConsents] = useState<Record<string, { granted: boolean }>>({});
  const [loading, setLoading] = useState(true);
  const [minScore, setMinScore] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [recRes, conRes] = await Promise.all([
        api.get('/career/recommendations', { params: { minScore } }),
        api.get('/career/consents'),
      ]);
      setData(recRes.data);
      setConsents(conRes.data.consents || {});
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [minScore, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const toggleConsent = async (consentType: string, granted: boolean) => {
    try {
      await api.put('/career/consents', { consentType, granted });
      setConsents((prev) => ({ ...prev, [consentType]: { granted } }));
      showToast(`Consent preference updated.`, 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  if (loading) return <LoadingRows count={4} />;

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs text-slate-700">
          <ShieldCheck className="w-4 h-4 text-slate-600 mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold text-slate-900">Candidate Data &amp; AI Matching Consent</p>
            <p className="text-slate-500">
              Enable matching your parsed resume skills strictly inside Meridian Hire to rank legitimate opportunities.
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(consents.external_job_matching?.granted)}
            onChange={(e) => toggleConsent('external_job_matching', e.target.checked)}
            className="rounded border-slate-300"
          />
          Allow matching with authorized jobs
        </label>
      </div>

      {!data.hasResume ? (
        <EmptyState
          title="Upload your resume to unlock recommendations"
          description="Meridian Hire analyzes your actual uploaded resume skills, projects, and experience—never synthetic profiles."
          actionLabel="Upload Resume"
          onAction={() => onNavigate('resume-upload')}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Ranked against <strong>{data.resumeSkillsCount ?? 0}</strong> verified skill(s) extracted from your latest resume.
            </p>
            <select
              value={minScore}
              onChange={(e) => setMinScore(Number(e.target.value))}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-md bg-white"
            >
              <option value={0}>All Match Scores</option>
              <option value={50}>50%+ Compatibility</option>
              <option value={70}>70%+ Strong Fit</option>
            </select>
          </div>

          {data.recommendations.length === 0 ? (
            <EmptyState
              title="No matching opportunities above this threshold"
              description="Lower the minimum match filter or check Unified Job Discovery for newly added roles."
              actionLabel="Browse Job Discovery"
              onAction={() => onNavigate('job-discovery')}
            />
          ) : (
            <div className="space-y-3">
              {data.recommendations.map((rec) => (
                <div key={rec.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Sparkles className="w-4 h-4 text-blue-600" />
                        <h3 className="text-base font-semibold text-slate-900">{rec.title}</h3>
                        <span className="text-[11px] px-2 py-0.5 border border-slate-200 bg-slate-50 rounded text-slate-700">
                          {rec.sourceLabel}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {rec.companyName} · {rec.location} · {rec.employmentType}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className={`text-2xl font-mono font-semibold tabular-nums ${scoreTextTone(rec.compatibilityScore)}`}>
                        {rec.compatibilityScore}%
                      </p>
                      <p className="text-[10px] text-slate-400">Compatibility Score</p>
                    </div>
                  </div>
                  <div className="grid md:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 bg-emerald-50/70 border border-emerald-200 rounded-md">
                      <p className="font-semibold text-emerald-900 mb-1">Matching Skills ({rec.matchingSkills.length})</p>
                      <p className="text-emerald-800">{rec.matchingSkills.join(' · ') || 'None directly matched'}</p>
                    </div>
                    <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-md">
                      <p className="font-semibold text-amber-900 mb-1">Missing Skills to Build ({rec.missingSkills.length})</p>
                      <p className="text-amber-800">{rec.missingSkills.join(' · ') || 'No major gaps detected'}</p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate('career-gap')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      Plan Skill Gap
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('resume-tailoring')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      Tailor Resume
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function ApplicationTrackerPage() {
  const { showToast } = useToast();
  const [applications, setApplications] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    sourceKey: 'linkedin',
    companyName: '',
    jobTitle: '',
    jobUrl: '',
    location: '',
    employmentType: 'Full-time',
    compensation: '',
    appliedDate: new Date().toISOString().slice(0, 10),
    stage: 'applied',
    interviewDate: '',
    nextStep: '',
    notes: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, anRes] = await Promise.all([
        api.get('/career/applications'),
        api.get('/career/applications/analytics'),
      ]);
      setApplications(aRes.data.applications || []);
      setAnalytics(anRes.data);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/career/applications', {
        ...form,
        jobUrl: form.jobUrl || null,
        location: form.location || null,
        compensation: form.compensation || null,
        interviewDate: form.interviewDate || null,
        nextStep: form.nextStep || null,
        notes: form.notes || null,
      });
      showToast('Application added to tracker.', 'success');
      setShowAdd(false);
      setForm({
        sourceKey: 'linkedin',
        companyName: '',
        jobTitle: '',
        jobUrl: '',
        location: '',
        employmentType: 'Full-time',
        compensation: '',
        appliedDate: new Date().toISOString().slice(0, 10),
        stage: 'applied',
        interviewDate: '',
        nextStep: '',
        notes: '',
      });
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleStageChange = async (numericId: number, stage: string) => {
    try {
      await api.put(`/career/applications/${numericId}`, { stage });
      showToast('Stage updated.', 'success');
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleDelete = async (numericId: number) => {
    try {
      await api.delete(`/career/applications/${numericId}`);
      showToast('Removed application entry.', 'success');
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  if (loading) return <LoadingRows count={4} />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Total Tracked</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{analytics?.total ?? 0}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Interview / Offer Rate</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{analytics?.responseRate ?? 0}%</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Internships</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{analytics?.internshipCount ?? 0}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Full-Time Roles</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{analytics?.fullTimeCount ?? 0}</p>
        </div>
      </div>

      {analytics && analytics.total > 0 && (
        <div className="grid lg:grid-cols-2 gap-5">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Applications by Stage</h2>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.byStage}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="stage" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#2563EB" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-sm font-semibold text-slate-900 mb-3">Applications by Source</h2>
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.bySource}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="source" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0F172A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-900">All Applications ({applications.length})</h2>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add External Application
        </button>
      </div>

      {showAdd && (
        <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-lg p-5 grid md:grid-cols-3 gap-3">
          <input required placeholder="Company name" value={form.companyName} onChange={(e) => setForm({ ...form, companyName: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <input required placeholder="Job title" value={form.jobTitle} onChange={(e) => setForm({ ...form, jobTitle: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <select value={form.sourceKey} onChange={(e) => setForm({ ...form, sourceKey: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
            <option value="linkedin">LinkedIn</option>
            <option value="naukri">Naukri</option>
            <option value="internshala">Internshala</option>
            <option value="company_career">Company Career Page</option>
            <option value="greenhouse">Greenhouse</option>
            <option value="lever">Lever</option>
            <option value="other">Other</option>
          </select>
          <input placeholder="Original job URL (https://...)" value={form.jobUrl} onChange={(e) => setForm({ ...form, jobUrl: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <input placeholder="Location" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <select value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
            <option value="Full-time">Full-time</option>
            <option value="Internship">Internship</option>
            <option value="Contract">Contract</option>
            <option value="Part-time">Part-time</option>
          </select>
          <input type="date" required value={form.appliedDate} onChange={(e) => setForm({ ...form, appliedDate: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <select value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white">
            <option value="saved">Saved</option>
            <option value="applied">Applied</option>
            <option value="assessment">Assessment</option>
            <option value="interview">Interview</option>
            <option value="offer">Offer</option>
            <option value="rejected">Rejected</option>
            <option value="withdrawn">Withdrawn</option>
          </select>
          <input type="date" placeholder="Interview date" value={form.interviewDate} onChange={(e) => setForm({ ...form, interviewDate: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <input placeholder="Compensation / stipend" value={form.compensation} onChange={(e) => setForm({ ...form, compensation: e.target.value })} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <input placeholder="Notes / next step" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="md:col-span-2 px-3 py-2 text-xs border border-slate-300 rounded-md" />
          <div className="md:col-span-3 flex justify-end gap-2">
            <button type="button" onClick={() => setShowAdd(false)} className="px-3 py-1.5 text-xs border border-slate-300 rounded-md cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md cursor-pointer">Save Entry</button>
          </div>
        </form>
      )}

      {applications.length === 0 ? (
        <EmptyState
          title="No tracked applications yet"
          description="Apply to Meridian Hire roles directly or log applications submitted on LinkedIn, Naukri, Internshala, and company career pages."
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left font-medium text-slate-500">
                  <th className="py-3 px-4">Role &amp; Company</th>
                  <th className="py-3 px-4">Source</th>
                  <th className="py-3 px-4">Applied</th>
                  <th className="py-3 px-4">Interview</th>
                  <th className="py-3 px-4">Stage</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {applications.map((a) => (
                  <tr key={a.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{a.jobTitle}</p>
                      <p className="text-slate-500">{a.companyName}{a.location ? ` · ${a.location}` : ''}</p>
                    </td>
                    <td className="py-3 px-4">
                      <span className="text-slate-700 font-medium">{a.sourceLabel}</span>
                      {a.jobUrl && (
                        <a href={a.jobUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-0.5 ml-1.5 text-blue-600 hover:underline">
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-600 tabular-nums">{a.appliedDate}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 tabular-nums">{a.interviewDate ? String(a.interviewDate).slice(0, 10) : '—'}</td>
                    <td className="py-3 px-4">
                      {a.isDirect ? (
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-700 capitalize">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {a.rawStatus}
                        </span>
                      ) : (
                        <select
                          value={a.stage}
                          onChange={(e) => handleStageChange(a.numericId, e.target.value)}
                          className="px-2 py-1 border border-slate-300 rounded bg-white"
                        >
                          <option value="saved">Saved</option>
                          <option value="applied">Applied</option>
                          <option value="assessment">Assessment</option>
                          <option value="interview">Interview</option>
                          <option value="offer">Offer</option>
                          <option value="rejected">Rejected</option>
                          <option value="withdrawn">Withdrawn</option>
                        </select>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right">
                      {a.isDirect ? (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                          <AlertCircle className="w-3 h-3" /> Synced
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDelete(a.numericId)}
                          className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          title="Delete entry"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
