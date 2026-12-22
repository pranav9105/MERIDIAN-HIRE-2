import React, { useEffect, useState, useCallback } from 'react';
import {
  Wand2,
  Map,
  GraduationCap,
  TrendingUp,
  ExternalLink,
  CheckCircle2,
  Clock,
  BookmarkPlus,
  AlertCircle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import { api, extractApiError } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';
import { EmptyState, LoadingRows, scoreTextTone } from '../components/UiHelpers.tsx';
import type { PageRoute } from '../types.ts';

export function ResumeTailoringPage({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { showToast } = useToast();
  const [targetTitle, setTargetTitle] = useState('');
  const [targetCompany, setTargetCompany] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<any>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/career/tailored-resumes');
      setHistory(res.data.items || []);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    loadHistory();
  }, [loadHistory]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.post('/career/tailor-resume', {
        targetTitle,
        targetCompany,
        jobDescription,
      });
      setResult(res.data);
      showToast('Tailored summary and cover letter generated strictly from your verified resume.', 'success');
      loadHistory();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 p-4 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
        <AlertCircle className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
        <p>
          <strong>Strict Anti-Fabrication Guarantee:</strong> Meridian Hire only highlights skills, projects, and experience verified in your uploaded resume. Missing job requirements are separated into a transparent learning list and are never fabricated.
        </p>
      </div>

      <form onSubmit={handleGenerate} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Job Title</label>
            <input required value={targetTitle} onChange={(e) => setTargetTitle(e.target.value)} placeholder="e.g. Full-Stack Software Engineer" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Target Company (optional)</label>
            <input value={targetCompany} onChange={(e) => setTargetCompany(e.target.value)} placeholder="e.g. Acme Technologies" className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
          </div>
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Job Description</label>
          <textarea required rows={5} value={jobDescription} onChange={(e) => setJobDescription(e.target.value)} placeholder="Paste the real job description to analyze verified alignment..." className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md" />
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={() => onNavigate('resume-upload')} className="text-xs text-slate-600 underline underline-offset-4 cursor-pointer">
            Update uploaded resume
          </button>
          <button type="submit" disabled={submitting} className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
            <Wand2 className="w-3.5 h-3.5" />
            {submitting ? 'Analyzing & Tailoring…' : 'Tailor Resume & Cover Letter'}
          </button>
        </div>
      </form>

      {result && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">{result.targetTitle}{result.targetCompany ? ` — ${result.targetCompany}` : ''}</h2>
              <p className="text-[11px] text-slate-500">{result.groundingNotice} · Engine: {result.method}</p>
            </div>
          </div>
          <div className="grid md:grid-cols-2 gap-3 text-xs">
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-md">
              <p className="font-semibold text-emerald-900 mb-1">Verified Matching Keywords</p>
              <p className="text-emerald-800">{(result.matchingKeywords || []).join(' · ') || 'None detected'}</p>
            </div>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-md">
              <p className="font-semibold text-amber-900 mb-1">Missing Keywords (Do NOT claim)</p>
              <p className="text-amber-800">{(result.missingKeywordsToLearn || []).join(' · ') || 'None'}</p>
            </div>
          </div>
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Tailored Professional Summary</h3>
            <p className="text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-3.5">{result.tailoredSummary}</p>
          </div>
          {(result.bulletImprovements || []).length > 0 && (
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-2">Resume Improvement Suggestions</h3>
              <div className="space-y-2">
                {result.bulletImprovements.map((b: any, idx: number) => (
                  <div key={idx} className="p-3 border border-slate-200 rounded-md text-xs space-y-0.5">
                    <p className="font-semibold text-slate-900">{b.originalContext}</p>
                    <p className="text-slate-700">{b.suggestion}</p>
                    <p className="text-slate-500">Why: {b.reason}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Grounded Cover Letter Draft</h3>
            <pre className="whitespace-pre-wrap font-sans text-sm text-slate-800 leading-relaxed bg-slate-50 border border-slate-200 rounded-md p-4">{result.coverLetter}</pre>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-sm font-semibold text-slate-900 mb-3">Saved Tailoring History</h2>
        {loading ? (
          <LoadingRows count={2} />
        ) : history.length === 0 ? (
          <p className="text-xs text-slate-500">No tailored summaries generated yet.</p>
        ) : (
          <div className="space-y-2">
            {history.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => setResult(h)}
                className="w-full text-left p-3 border border-slate-200 rounded-md hover:bg-slate-50 flex items-center justify-between text-xs cursor-pointer"
              >
                <span>
                  <strong className="text-slate-900">{h.targetTitle}</strong>
                  {h.targetCompany ? ` · ${h.targetCompany}` : ''}
                </span>
                <span className="font-mono text-slate-400">{String(h.createdAt).slice(0, 10)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function CareerGapAnalyzerPage({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { showToast } = useToast();
  const [targetRole, setTargetRole] = useState('');
  const [skillsInput, setSkillsInput] = useState('');
  const [roadmaps, setRoadmaps] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/career/roadmaps');
      setRoadmaps(res.data.roadmaps || []);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    const requiredSkills = skillsInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (requiredSkills.length === 0) {
      showToast('Enter at least one target skill separated by commas.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/career/gap-analyzer', {
        targetRole,
        requiredSkills,
      });
      showToast('Personalized learning roadmap generated.', 'success');
      setTargetRole('');
      setSkillsInput('');
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const updateItemStatus = async (itemId: number, status: 'not_started' | 'in_progress' | 'completed') => {
    try {
      await api.put(`/career/roadmaps/items/${itemId}`, { status });
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleAnalyze} className="bg-white border border-slate-200 rounded-lg p-5 grid md:grid-cols-3 gap-3 items-end">
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Target Role</label>
          <input required placeholder="e.g. Backend Engineer" value={targetRole} onChange={(e) => setTargetRole(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Required Skills (comma-separated)</label>
          <input required placeholder="e.g. TypeScript, PostgreSQL, Docker, AWS" value={skillsInput} onChange={(e) => setSkillsInput(e.target.value)} className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md" />
        </div>
        <button type="submit" disabled={submitting} className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 cursor-pointer">
          <Map className="w-3.5 h-3.5" />
          {submitting ? 'Generating…' : 'Generate Roadmap'}
        </button>
      </form>

      {loading ? (
        <LoadingRows count={3} />
      ) : roadmaps.length === 0 ? (
        <EmptyState
          title="No career roadmaps yet"
          description="Upload a resume and enter a target role + skill set to identify real skill gaps and track your learning progress."
          actionLabel="Upload Resume"
          onAction={() => onNavigate('resume-upload')}
        />
      ) : (
        <div className="space-y-5">
          {roadmaps.map((rm) => (
            <div key={rm.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">{rm.targetRole}</h2>
                  <p className="text-xs text-slate-500">
                    Initial Resume Readiness: <strong className={scoreTextTone(rm.readinessPct)}>{rm.readinessPct}%</strong> · Roadmap Progress: <strong>{rm.progressPct}%</strong>
                  </p>
                </div>
                <div className="w-40 h-2 bg-slate-100 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${rm.progressPct}%` }} />
                </div>
              </div>
              <div className="grid md:grid-cols-2 gap-3 text-xs">
                <div className="p-3 bg-emerald-50 border border-emerald-200 rounded">
                  <strong>Verified Skills:</strong> {rm.matchedSkills.join(' · ') || 'None yet'}
                </div>
                <div className="p-3 bg-amber-50 border border-amber-200 rounded">
                  <strong>Missing Skills:</strong> {rm.missingSkills.join(' · ') || 'None — ready to apply!'}
                </div>
              </div>
              {rm.items.length > 0 && (
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {rm.items.map((item: any) => (
                    <div key={item.id} className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900">{item.skill_name}</span>
                          <span className="text-[11px] uppercase tracking-wide text-slate-500">{item.priority} priority</span>
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <Clock className="w-3 h-3" /> {item.estimated_hours}h
                          </span>
                        </div>
                        <p className="text-slate-700">
                          Resource:{' '}
                          {item.resource_url ? (
                            <a href={item.resource_url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline inline-flex items-center gap-0.5">
                              {item.resource_title} <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            item.resource_title
                          )}
                        </p>
                        <p className="text-slate-500">Project: {item.project_idea}</p>
                      </div>
                      <select
                        value={item.status}
                        onChange={(e) => updateItemStatus(item.id, e.target.value as any)}
                        className="px-2.5 py-1.5 border border-slate-300 rounded bg-white shrink-0"
                      >
                        <option value="not_started">Not Started</option>
                        <option value="in_progress">In Progress</option>
                        <option value="completed">Completed</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function InternshipsPage({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'listings' | 'pathways'>('listings');
  const [opportunities, setOpportunities] = useState<any[]>([]);
  const [pathwaysData, setPathwaysData] = useState<{ hasResume: boolean; pathways: any[]; internshipCountOnResume?: number }>({ hasResume: false, pathways: [] });
  const [q, setQ] = useState('');
  const [minStipend, setMinStipend] = useState('');
  const [maxDuration, setMaxDuration] = useState('');
  const [includeFresher, setIncludeFresher] = useState(true);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [oRes, pRes] = await Promise.all([
        api.get('/career/internships', {
          params: {
            q: q || undefined,
            minStipend: minStipend || undefined,
            maxDuration: maxDuration || undefined,
            includeFresher,
          },
        }),
        api.get('/career/internships/pathways'),
      ]);
      setOpportunities(oRes.data.opportunities || []);
      setPathwaysData(pRes.data);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [q, minStipend, maxDuration, includeFresher, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleTrack = async (job: any) => {
    try {
      await api.post('/career/applications', {
        sourceKey: job.sourceKey === 'custom_json' ? 'other' : job.sourceKey,
        externalJobId: job.origin === 'external' ? job.numericId : null,
        companyName: job.companyName,
        jobTitle: job.title,
        jobUrl: job.sourceUrl || null,
        location: job.location,
        employmentType: 'Internship',
        compensation: job.stipendMin || job.stipendMax ? `${job.salaryCurrency || 'USD'} ${job.stipendMin ?? job.stipendMax}` : null,
        appliedDate: new Date().toISOString().slice(0, 10),
        stage: 'saved',
      });
      showToast('Saved internship to Application Tracker.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button type="button" onClick={() => setTab('listings')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'listings' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-600'}`}>
            Internships &amp; Fresher Roles ({opportunities.length})
          </button>
          <button type="button" onClick={() => setTab('pathways')} className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${tab === 'pathways' ? 'bg-white shadow-sm text-slate-900' : 'text-slate-600'}`}>
            Internship-to-Full-Time Pathways
          </button>
        </div>
      </div>

      {tab === 'listings' ? (
        <>
          <div className="bg-white border border-slate-200 rounded-lg p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-3 items-center">
            <input placeholder="Search role, company, skill..." value={q} onChange={(e) => setQ(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
            <input type="number" min="0" placeholder="Min Stipend / Salary" value={minStipend} onChange={(e) => setMinStipend(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
            <input type="number" min="1" max="24" placeholder="Max Duration (months)" value={maxDuration} onChange={(e) => setMaxDuration(e.target.value)} className="px-3 py-2 text-xs border border-slate-300 rounded-md" />
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input type="checkbox" checked={includeFresher} onChange={(e) => setIncludeFresher(e.target.checked)} />
              Include Fresher (0–1 yr) roles
            </label>
          </div>
          {loading ? (
            <LoadingRows count={3} />
          ) : opportunities.length === 0 ? (
            <EmptyState
              title="No internships or fresher openings match"
              description="Connect authorized Internshala/ATS feeds or create Internship openings in Job Management."
              actionLabel="Open Job Discovery"
              onAction={() => onNavigate('job-discovery')}
            />
          ) : (
            <div className="space-y-3">
              {opportunities.map((job) => (
                <div key={job.id} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <GraduationCap className="w-4 h-4 text-emerald-700" />
                      <h3 className="text-sm font-semibold text-slate-900">{job.title}</h3>
                      <span className="text-[11px] px-2 py-0.5 bg-slate-50 border border-slate-200 rounded text-slate-700">{job.sourceLabel}</span>
                    </div>
                    <p className="text-xs text-slate-600">
                      <strong>{job.companyName}</strong> · {job.location}
                      {job.durationMonths ? ` · ${job.durationMonths} mo` : ''}
                      {job.stipendMin || job.stipendMax ? ` · Stipend: ${job.salaryCurrency || 'USD'} ${job.stipendMin ?? job.stipendMax}` : ''}
                    </p>
                    {job.skills.length > 0 && <p className="text-xs text-slate-500">{job.skills.slice(0, 8).join(' · ')}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => handleTrack(job)} className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-slate-300 rounded hover:bg-slate-50 cursor-pointer">
                      <BookmarkPlus className="w-3.5 h-3.5" /> Track
                    </button>
                    {job.sourceUrl && (
                      <a href={job.sourceUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 px-3 py-1.5 text-xs text-white bg-slate-900 rounded hover:bg-slate-800">
                        Apply <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      ) : !pathwaysData.hasResume ? (
        <EmptyState
          title="Upload a resume for full-time conversion insights"
          description="We evaluate your real verified skills and internship experience against entry-level full-time roles."
          actionLabel="Upload Resume"
          onAction={() => onNavigate('resume-upload')}
        />
      ) : pathwaysData.pathways.length === 0 ? (
        <EmptyState title="No entry-level full-time roles available yet" description="Once full-time roles requiring 0–2 years are posted or synced, conversion readiness appears here." />
      ) : (
        <div className="space-y-3">
          {pathwaysData.pathways.map((p) => (
            <div key={p.id} className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col md:flex-row justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-900">{p.title}</h3>
                <p className="text-xs text-slate-500">{p.companyName} · {p.location} · {p.sourceLabel}</p>
                <p className="text-xs text-emerald-700">Matched: {p.matchingSkills.join(' · ') || '—'}</p>
                <p className="text-xs text-amber-700">Build next: {p.skillsToAcquire.join(' · ') || 'Ready'}</p>
              </div>
              <div className="text-right shrink-0">
                <p className={`text-xl font-mono font-semibold tabular-nums ${scoreTextTone(p.readinessScore)}`}>{p.readinessScore}%</p>
                <p className="text-[10px] text-slate-400">Conversion Readiness</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MarketIntelligencePage() {
  const { showToast } = useToast();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get('/career/market-intelligence')
      .then((res) => setData(res.data))
      .catch((err) => showToast(extractApiError(err), 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  if (loading) return <LoadingRows count={4} />;
  if (!data) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 p-4 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-600">
        <TrendingUp className="w-4 h-4 text-slate-600 shrink-0 mt-0.5" />
        <p>{data.disclaimer}</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Active Unique Jobs</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{data.totalActiveJobs}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Internships Listed</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{data.internshipCount}</p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Avg Disclosed Salary</p>
          <p className="text-xl font-semibold font-mono tabular-nums mt-1">
            {data.salaryInsights ? data.salaryInsights.avg.toLocaleString() : 'N/A'}
          </p>
          <p className="text-[10px] text-slate-400">
            {data.salaryInsights ? `n=${data.salaryInsights.sampleSize} (${data.salaryInsights.min.toLocaleString()}–${data.salaryInsights.max.toLocaleString()})` : 'No salary data disclosed'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs text-slate-500">Duplicates Filtered</p>
          <p className="text-2xl font-semibold font-mono tabular-nums mt-1">{data.duplicatesDetected}</p>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Trending Skills (Live Demand)</h2>
          {data.trendingSkills.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">No skill data available yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.trendingSkills} layout="vertical" margin={{ left: 24 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                  <YAxis type="category" dataKey="name" width={95} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#2563EB" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Location-wise Opportunities</h2>
          {data.locations.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">No location data available yet.</p>
          ) : (
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.locations}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#0F172A" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Hiring Trends Over Time</h2>
          {data.hiringTrends.length === 0 ? (
            <p className="text-xs text-slate-500 py-10 text-center">No timestamped postings yet.</p>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.hiringTrends}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Line type="monotone" dataKey="openings" stroke="#059669" strokeWidth={2} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">Top Roles &amp; Sources</h2>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <p className="font-semibold text-slate-700 mb-2">Top Roles</p>
              <div className="space-y-1.5">
                {data.topRoles.length === 0 ? <p className="text-slate-400">None yet</p> : data.topRoles.map((r: any) => (
                  <div key={r.name} className="flex justify-between gap-2">
                    <span className="truncate text-slate-700">{r.name}</span>
                    <span className="font-mono text-slate-900">{r.count}</span>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="font-semibold text-slate-700 mb-2">Source Breakdown</p>
              <div className="space-y-1.5">
                {data.sources.length === 0 ? <p className="text-slate-400">None yet</p> : data.sources.map((s: any) => (
                  <div key={s.name} className="flex justify-between gap-2">
                    <span className="inline-flex items-center gap-1 truncate text-slate-700">
                      <CheckCircle2 className="w-3 h-3 text-emerald-600 shrink-0" />
                      {s.name}
                    </span>
                    <span className="font-mono text-slate-900">{s.count}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
