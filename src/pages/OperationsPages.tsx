import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from 'recharts';
import {
  CalendarPlus,
  Download,
  UserPlus,
  List,
  Calendar,
  Sparkles,
  MessageSquarePlus,
  X,
  Shield,
  Laptop,
  History,
  KeyRound,
  Palette,
  Unlink,
  CheckCircle2,
} from 'lucide-react';
import { api, extractApiError, downloadProtectedCsv } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { EmptyState, LoadingRows, formatStatusLabel } from '../components/UiHelpers.tsx';
import { BrandLogo, BrandMarkIcon, buildBrandSvg } from '../components/BrandLogo.tsx';
import { GoogleSignInButton } from '../components/GoogleSignInButton.tsx';
import { launchGoogleOAuthPopup } from '../utils/googleOAuthClient.ts';

export function InterviewsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [interviews, setInterviews] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [candidates, setCandidates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');

  const [jobId, setJobId] = useState('');
  const [candidateId, setCandidateId] = useState('');
  const [scheduledAt, setScheduledAt] = useState('');
  const [interviewType, setInterviewType] = useState('Technical');
  const [locationOrLink, setLocationOrLink] = useState('Google Meet');

  // AI Interview Questions Generator state
  const [showQuestions, setShowQuestions] = useState(false);
  const [qJobId, setQJobId] = useState('');
  const [qCandId, setQCandId] = useState('');
  const [qLoading, setQLoading] = useState(false);
  const [qResult, setQResult] = useState<{ questions: any[]; method: string } | null>(null);

  // Feedback modal state
  const [feedbackTarget, setFeedbackTarget] = useState<any | null>(null);
  const [fbRating, setFbRating] = useState(4);
  const [fbComment, setFbComment] = useState('');
  const [fbStatus, setFbStatus] = useState<'interview' | 'offered' | 'rejected' | 'on_hold'>('interview');
  const [fbSaving, setFbSaving] = useState(false);

  const isStaff = user?.role === 'admin' || user?.role === 'recruiter';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const iRes = await api.get('/interviews');
      setInterviews(iRes.data.interviews);
      if (isStaff) {
        const [jRes, cRes] = await Promise.all([api.get('/jobs'), api.get('/candidates')]);
        setJobs(jRes.data.jobs);
        setCandidates(cRes.data.candidates);
      }
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [isStaff, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const scheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/interviews', {
        jobId: Number(jobId),
        candidateId: Number(candidateId),
        scheduledAt,
        interviewType,
        locationOrLink,
      });
      showToast('Interview scheduled.', 'success');
      setShowForm(false);
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const updateStatus = async (id: number, status: string) => {
    try {
      await api.put(`/interviews/${id}`, { status });
      showToast(`Interview marked as ${status}.`, 'success');
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleGenerateQuestions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!qJobId || !qCandId) return;
    setQLoading(true);
    try {
      const res = await api.post('/interviews/generate-questions', {
        jobId: Number(qJobId),
        candidateId: Number(qCandId),
      });
      setQResult(res.data);
      showToast(
        `Generated ${res.data.questions.length} interview questions (${
          res.data.method === 'gemini_ai' ? 'Gemini AI' : 'rule-based template'
        }).`,
        'success',
      );
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setQLoading(false);
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackTarget) return;
    setFbSaving(true);
    try {
      await api.post(`/interviews/${feedbackTarget.id}/feedback`, {
        rating: Number(fbRating),
        comment: fbComment,
        finalStatus: fbStatus,
      });
      showToast('Interview feedback and outcome saved.', 'success');
      setFeedbackTarget(null);
      setFbComment('');
      setFbRating(4);
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setFbSaving(false);
    }
  };

  const groupedByDate = useMemo(() => {
    const groups: Record<string, any[]> = {};
    for (const item of interviews) {
      const day = String(item.scheduled_at).slice(0, 10) || 'Unscheduled';
      if (!groups[day]) groups[day] = [];
      groups[day].push(item);
    }
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [interviews]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            List
          </button>
          <button
            type="button"
            onClick={() => setViewMode('calendar')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              viewMode === 'calendar' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            Calendar
          </button>
        </div>

        {isStaff && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowQuestions(!showQuestions)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#5577F2] bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {showQuestions ? 'Hide question generator' : 'AI interview questions'}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(!showForm)}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              {showForm ? 'Close form' : 'Schedule interview'}
            </button>
          </div>
        )}
      </div>

      {/* AI Interview Questions Panel */}
      {showQuestions && isStaff && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">AI interview question generator</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Grounded in the selected job description, mandatory skills, and candidate resume.
              </p>
            </div>
            {qResult && (
              <span className="text-[11px] font-mono text-slate-500">
                Source: {qResult.method === 'gemini_ai' ? 'Gemini AI' : 'Structured rules'}
              </span>
            )}
          </div>
          <form onSubmit={handleGenerateQuestions} className="grid md:grid-cols-3 gap-3">
            <select
              required
              value={qJobId}
              onChange={(e) => setQJobId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select job opening...</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
            <select
              required
              value={qCandId}
              onChange={(e) => setQCandId(e.target.value)}
              className="px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select candidate...</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={qLoading}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#101828] rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              {qLoading ? 'Generating...' : 'Generate questions'}
            </button>
          </form>

          {qResult && (
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md">
              {qResult.questions.map((q, idx) => (
                <div key={idx} className="p-3.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                    <span className="font-semibold text-slate-800">{q.category}</span>
                    <span>·</span>
                    <span>{q.difficulty}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{q.question}</p>
                  <p className="text-slate-600">
                    <span className="font-medium text-slate-700">What to look for:</span>{' '}
                    {q.whatToLookFor}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showForm && isStaff && (
        <form
          onSubmit={scheduleInterview}
          className="bg-white border border-slate-200 rounded-lg p-5 grid md:grid-cols-2 gap-4"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Job opening</label>
            <select
              required
              value={jobId}
              onChange={(e) => setJobId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select job...</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Candidate</label>
            <select
              required
              value={candidateId}
              onChange={(e) => setCandidateId(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="">Select candidate...</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Date &amp; time</label>
            <input
              type="datetime-local"
              required
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Round type</label>
              <select
                value={interviewType}
                onChange={(e) => setInterviewType(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option>Screening</option>
                <option>Technical</option>
                <option>System Design</option>
                <option>Hiring Manager</option>
                <option>Final</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Location / link</label>
              <input
                value={locationOrLink}
                onChange={(e) => setLocationOrLink(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
          </div>
          <div className="md:col-span-2 flex justify-end">
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              Confirm schedule
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingRows count={4} />
      ) : interviews.length === 0 ? (
        <EmptyState
          title="No interviews scheduled"
          description="Upcoming technical and hiring manager interviews will appear here."
        />
      ) : viewMode === 'calendar' ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groupedByDate.map(([day, items]) => (
            <div key={day} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                  {day}
                </span>
                <span className="text-[11px] text-slate-500">
                  {items.length} interview{items.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((i) => (
                  <div key={i.id} className="p-4 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-900">{i.full_name}</p>
                        <p className="text-slate-500">{i.job_title}</p>
                      </div>
                      <span className="font-mono text-slate-600 tabular-nums">
                        {String(i.scheduled_at).slice(11, 16) || '--:--'}
                      </span>
                    </div>
                    <p className="text-slate-600">
                      {i.interview_type} · {i.duration_minutes}m · {i.location_or_link}
                    </p>
                    <div className="pt-1 flex items-center justify-between gap-2">
                      <span className="font-medium text-slate-700">
                        {formatStatusLabel(i.status)}
                      </span>
                      {isStaff && (
                        <button
                          type="button"
                          onClick={() => {
                            setFeedbackTarget(i);
                            setQJobId(String(i.job_id));
                            setQCandId(String(i.candidate_id));
                          }}
                          className="text-[#5577F2] font-medium hover:underline cursor-pointer"
                        >
                          Add feedback
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Candidate &amp; Role</th>
                  <th className="py-3 px-4">Round</th>
                  <th className="py-3 px-4">Scheduled</th>
                  <th className="py-3 px-4">Location</th>
                  <th className="py-3 px-4 text-right">Status &amp; Feedback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {interviews.map((i) => (
                  <tr key={i.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-slate-900">{i.full_name}</p>
                      <p className="text-xs text-slate-500">{i.job_title}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {i.interview_type} · {i.duration_minutes} min
                    </td>
                    <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {String(i.scheduled_at).replace('T', ' ').slice(0, 16)}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">{i.location_or_link}</td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      {isStaff ? (
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setFeedbackTarget(i)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                          >
                            <MessageSquarePlus className="w-3 h-3" />
                            Feedback
                          </button>
                          <select
                            value={i.status}
                            onChange={(e) => updateStatus(i.id, e.target.value)}
                            className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                          >
                            <option value="scheduled">Scheduled</option>
                            <option value="completed">Completed</option>
                            <option value="rescheduled">Rescheduled</option>
                            <option value="cancelled">Cancelled</option>
                          </select>
                        </div>
                      ) : (
                        <span className="text-xs font-medium text-slate-800">
                          {formatStatusLabel(i.status)}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Feedback & Final Outcome Modal */}
      {feedbackTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <form
            onSubmit={handleSubmitFeedback}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-lg p-6 shadow-lg space-y-4"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Interview feedback</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  {feedbackTarget.full_name} · {feedbackTarget.job_title} ({feedbackTarget.interview_type})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackTarget(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Rating (1–5)</label>
                <select
                  value={fbRating}
                  onChange={(e) => setFbRating(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value={5}>5 — Strong Hire</option>
                  <option value={4}>4 — Hire</option>
                  <option value={3}>3 — Mixed / Probe</option>
                  <option value={2}>2 — Lean No</option>
                  <option value={1}>1 — No Hire</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Application outcome</label>
                <select
                  value={fbStatus}
                  onChange={(e) => setFbStatus(e.target.value as any)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
                >
                  <option value="interview">Keep in Interview</option>
                  <option value="offered">Extend Offer</option>
                  <option value="on_hold">On Hold</option>
                  <option value="rejected">Reject</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Structured evaluation notes</label>
              <textarea
                required
                rows={4}
                minLength={3}
                value={fbComment}
                onChange={(e) => setFbComment(e.target.value)}
                placeholder="Document technical depth, communication, strengths, and areas to verify..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFeedbackTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={fbSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {fbSaving ? 'Saving...' : 'Submit feedback'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export function AnalyticsPage() {
  const { showToast } = useToast();
  const [overview, setOverview] = useState<any>(null);
  const [jobsReport, setJobsReport] = useState<any[]>([]);
  const [extended, setExtended] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/analytics/overview'),
      api.get('/analytics/jobs'),
      api.get('/analytics/extended'),
    ])
      .then(([oRes, jRes, eRes]) => {
        setOverview(oRes.data);
        setJobsReport(jRes.data.jobs);
        setExtended(eRes.data);
      })
      .catch((err) => showToast(extractApiError(err), 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  if (loading) return <LoadingRows count={5} />;
  if (!overview) return null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">
          All distributions and metrics are computed dynamically from live relational database records.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadProtectedCsv('/exports/jobs.csv', 'meridian_jobs_report.csv').catch((err) =>
                showToast(extractApiError(err), 'error'),
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download jobs CSV
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedCsv('/exports/shortlist.csv', 'meridian_recruitment_report.csv').catch((err) =>
                showToast(extractApiError(err), 'error'),
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Download shortlist CSV
          </button>
        </div>
      </div>

      {extended && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">Total candidates</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {extended.totalCandidates}
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">Parsed resumes</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {extended.parsedResumes}{' '}
              <span className="text-sm font-normal text-slate-400">/ {extended.totalResumes}</span>
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">Shortlist conversion</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {extended.conversionRate}%
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">Interviews logged</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
              {(extended.interviewStats || []).reduce((acc: number, s: any) => acc + Number(s.count || 0), 0)}
            </p>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-1">Score distribution</h2>
          <p className="text-xs text-slate-500 mb-4">Candidate match scores grouped by band</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.charts.scoreDistribution}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="bucket" tick={{ fontSize: 12, fill: '#334155' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#0F172A" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-1">Applications by job</h2>
          <p className="text-xs text-slate-500 mb-4">Applicant count per open role</p>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={overview.charts.jobWiseApplications} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis
                  type="category"
                  dataKey="title"
                  width={150}
                  tick={{ fontSize: 11, fill: '#334155' }}
                />
                <Tooltip />
                <Bar dataKey="applications" fill="#334155" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {extended && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-1">Most requested job skills</h2>
            <p className="text-xs text-slate-500 mb-4">Skills appearing most frequently across job openings</p>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={extended.mostRequestedSkills} layout="vertical" margin={{ left: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis
                    type="category"
                    dataKey="skill"
                    width={110}
                    tick={{ fontSize: 11, fill: '#334155' }}
                  />
                  <Tooltip />
                  <Bar dataKey="count" fill="#5577F2" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h2 className="text-base font-semibold text-slate-900 mb-1">Interview statistics</h2>
            <p className="text-xs text-slate-500 mb-4">Breakdown of scheduled, completed, and cancelled rounds</p>
            {extended.interviewStats?.length > 0 ? (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={extended.interviewStats.map((s: any) => ({
                      status: formatStatusLabel(s.status),
                      count: s.count,
                    }))}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis dataKey="status" tick={{ fontSize: 12, fill: '#334155' }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#059669" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-sm text-slate-500 py-10 text-center">No interview records yet.</p>
            )}
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-semibold text-slate-900">Job-wise performance summary</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="py-3 px-4">Job Title</th>
                <th className="py-3 px-4">Department</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Vacancies</th>
                <th className="py-3 px-4 text-right">Applicants</th>
                <th className="py-3 px-4 text-right">Shortlisted</th>
                <th className="py-3 px-4 text-right">Avg Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {jobsReport.map((j) => (
                <tr key={j.id}>
                  <td className="py-3 px-4 font-medium text-slate-900">{j.title}</td>
                  <td className="py-3 px-4 text-slate-600">{j.department}</td>
                  <td className="py-3 px-4 text-xs text-slate-700">{formatStatusLabel(j.status)}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{j.vacancies}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{j.applications}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{j.shortlisted}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                    {j.avg_score}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {extended?.recentActivity?.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h2 className="text-base font-semibold text-slate-900">Recent recruitment activity</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Action</th>
                  <th className="py-2.5 px-4">Actor</th>
                  <th className="py-2.5 px-4">Details</th>
                  <th className="py-2.5 px-4 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {extended.recentActivity.map((a: any) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-800 whitespace-nowrap">
                      {a.action}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                      {a.actor_name || 'System'}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{a.details}</td>
                    <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400 whitespace-nowrap tabular-nums">
                      {String(a.created_at).slice(0, 16)}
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

export function UsersManagementPage() {
  const { showToast } = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'recruiter' | 'admin' | 'candidate'>('recruiter');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/users');
      setUsers(res.data.users);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post('/users', { fullName, email, password, role });
      showToast(`Created ${role} account for ${email}.`, 'success');
      setFullName('');
      setEmail('');
      setPassword('');
      setShowCreate(false);
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const toggleActive = async (u: any) => {
    try {
      await api.put(`/users/${u.id}`, { isActive: u.is_active !== 1 });
      showToast(`Updated account status for ${u.email}.`, 'success');
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setShowCreate(!showCreate)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
        >
          <UserPlus className="w-4 h-4" />
          {showCreate ? 'Close form' : 'Add user account'}
        </button>
      </div>

      {showCreate && (
        <form onSubmit={handleCreate} className="bg-white border border-slate-200 rounded-lg p-5 grid md:grid-cols-4 gap-4">
          <input
            required
            placeholder="Full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <input
            required
            type="email"
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <input
            required
            type="password"
            minLength={8}
            placeholder="Temp password (8+ chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
          <div className="flex gap-2">
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as any)}
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
            >
              <option value="recruiter">Recruiter</option>
              <option value="admin">Admin</option>
              <option value="candidate">Candidate</option>
            </select>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <LoadingRows count={4} />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Last Login</th>
                <th className="py-3 px-4">Account State</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900">{u.full_name}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="py-3 px-4 capitalize text-slate-700">{u.role}</td>
                  <td className="py-3 px-4 font-mono text-xs tabular-nums text-slate-500">
                    {u.last_login_at ? String(u.last_login_at).slice(0, 16) : 'Never'}
                  </td>
                  <td className="py-3 px-4 text-xs font-medium">
                    <span className={u.is_active === 1 ? 'text-emerald-700' : 'text-red-700'}>
                      {u.is_active === 1 ? 'Active' : 'Deactivated'}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => toggleActive(u)}
                      className="px-3 py-1 text-xs font-medium text-slate-700 border border-slate-300 rounded hover:bg-slate-50 cursor-pointer"
                    >
                      {u.is_active === 1 ? 'Deactivate' : 'Reactivate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function SettingsPage() {
  const { user, refreshUser, unlinkGoogleAccount } = useAuth();
  const { showToast } = useToast();
  const isStaff = user?.role === 'admin' || user?.role === 'recruiter';
  const [activeTab, setActiveTab] = useState<'platform' | 'account' | 'security' | 'brand'>(
    isStaff ? 'platform' : 'account',
  );

  // Platform settings
  const [settings, setSettings] = useState<any>(null);
  const [capabilities, setCapabilities] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  // Account & Password
  const [fullName, setFullName] = useState(user?.fullName || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleError, setGoogleError] = useState('');

  // Sessions & Login History
  const [sessions, setSessions] = useState<any[]>([]);
  const [loginHistory, setLoginHistory] = useState<any[]>([]);
  const [secLoading, setSecLoading] = useState(false);

  useEffect(() => {
    setFullName(user?.fullName || '');
  }, [user?.fullName]);

  useEffect(() => {
    if (!isStaff) return;
    api
      .get('/settings')
      .then((res) => {
        setSettings(res.data.settings);
        setCapabilities(res.data.capabilities);
      })
      .catch((err) => showToast(extractApiError(err), 'error'));
  }, [isStaff, showToast]);

  const loadSecurity = useCallback(async () => {
    setSecLoading(true);
    try {
      const [sRes, hRes] = await Promise.all([
        api.get('/auth/sessions'),
        api.get('/auth/login-history'),
      ]);
      setSessions(sRes.data.sessions || []);
      setLoginHistory(hRes.data.history || []);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSecLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (activeTab === 'security') {
      loadSecurity();
    }
  }, [activeTab, loadSecurity]);

  const handleSavePlatform = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.put('/settings', {
        defaultWeights: settings.defaultWeights,
        thresholdHigh: Number(settings.thresholdHigh),
        thresholdModerate: Number(settings.thresholdModerate),
        enableSemanticEmbeddings: Boolean(settings.enableSemanticEmbeddings),
        blindScreeningMode: Boolean(settings.blindScreeningMode),
        requireHumanApproval: Boolean(settings.requireHumanApproval),
      });
      setSettings(res.data.settings);
      showToast('Platform matching settings saved.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      await api.put('/auth/profile', { fullName });
      if (refreshUser) await refreshUser();
      showToast('Display name updated.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwSaving(true);
    try {
      await api.post('/auth/change-password', {
        currentPassword: user?.hasPassword === false ? undefined : currentPassword,
        newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      await refreshUser();
      showToast(
        user?.hasPassword === false
          ? 'Local password set. You can now sign in with email or Google.'
          : 'Password updated successfully.',
        'success',
      );
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setPwSaving(false);
    }
  };

  const handleLinkGoogle = async () => {
    setGoogleError('');
    setGoogleBusy(true);
    try {
      const result = await launchGoogleOAuthPopup('link');
      if (!result) return;
      await refreshUser();
      showToast(`Linked Google account (${result.user.googleEmail || result.user.email}).`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to link Google account.';
      setGoogleError(msg);
      showToast(msg, 'error');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleUnlinkGoogle = async () => {
    setGoogleError('');
    setGoogleBusy(true);
    try {
      await unlinkGoogleAccount();
      showToast('Google account unlinked.', 'success');
    } catch (err) {
      const msg = extractApiError(err);
      setGoogleError(msg);
      showToast(msg, 'error');
    } finally {
      setGoogleBusy(false);
    }
  };

  const handleRevokeSession = async (jti: string) => {
    try {
      await api.delete(`/auth/sessions/${encodeURIComponent(jti)}`);
      showToast('Session revoked.', 'success');
      loadSecurity();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
        {isStaff && (
          <button
            type="button"
            onClick={() => setActiveTab('platform')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              activeTab === 'platform' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Shield className="w-3.5 h-3.5" />
            Platform &amp; Matching
          </button>
        )}
        <button
          type="button"
          onClick={() => setActiveTab('account')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            activeTab === 'account' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <KeyRound className="w-3.5 h-3.5" />
          Account &amp; Password
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('security')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
            activeTab === 'security' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
          }`}
        >
          <Laptop className="w-3.5 h-3.5" />
          Sessions &amp; History
        </button>
        {isStaff && (
          <button
            type="button"
            onClick={() => setActiveTab('brand')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
              activeTab === 'brand' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Palette className="w-3.5 h-3.5" />
            Brand Identity
          </button>
        )}
      </div>

      {activeTab === 'platform' && isStaff && (
        !settings ? (
          <LoadingRows count={4} />
        ) : (
          <form onSubmit={handleSavePlatform} className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Default matching weights</h2>
              <p className="text-xs text-slate-500">
                Normalized automatically to 100%. Protected characteristics are strictly excluded from scoring.
              </p>
              <div className="grid sm:grid-cols-5 gap-3">
                {([
                  ['skills', 'Technical skills'],
                  ['experience', 'Experience'],
                  ['projects', 'Projects'],
                  ['education', 'Education'],
                  ['preferred', 'Preferred'],
                ] as const).map(([key, label]) => (
                  <div key={key}>
                    <label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={settings.defaultWeights[key]}
                      onChange={(e) =>
                        setSettings({
                          ...settings,
                          defaultWeights: { ...settings.defaultWeights, [key]: Number(e.target.value) },
                        })
                      }
                      className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums"
                    />
                  </div>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Strong Match threshold (0–100)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={100}
                    value={settings.thresholdHigh}
                    onChange={(e) => setSettings({ ...settings, thresholdHigh: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Moderate Match threshold (0–100)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={99}
                    value={settings.thresholdModerate}
                    onChange={(e) => setSettings({ ...settings, thresholdModerate: Number(e.target.value) })}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums"
                  />
                </div>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-3 text-sm">
              <h2 className="text-base font-semibold text-slate-900">AI &amp; fairness controls</h2>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={Boolean(settings.enableSemanticEmbeddings)}
                  onChange={(e) => setSettings({ ...settings, enableSemanticEmbeddings: e.target.checked })}
                />
                <span>
                  <span className="font-medium text-slate-900">Enable semantic vector embeddings</span>
                  <span className="block text-xs text-slate-500">
                    Uses server-side Gemini embeddings alongside TF-IDF cosine similarity when configured.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={Boolean(settings.requireHumanApproval)}
                  onChange={(e) => setSettings({ ...settings, requireHumanApproval: e.target.checked })}
                />
                <span>
                  <span className="font-medium text-slate-900">Require human approval for rejections</span>
                  <span className="block text-xs text-slate-500">
                    Scores never automatically reject candidates; recruiters make every final decision.
                  </span>
                </span>
              </label>
              <div className="pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-1">
                <p>
                  Storage engine: <span className="text-slate-700">{capabilities?.databaseEngine}</span>
                </p>
                <p>
                  Server-side semantic API:{' '}
                  <span className="text-slate-700">
                    {capabilities?.geminiConfigured ? 'Configured' : 'Using deterministic TF-IDF + skill taxonomy'}
                  </span>
                </p>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save configuration'}
              </button>
            </div>
          </form>
        )
      )}

      {activeTab === 'account' && (
        <div className="space-y-6">
          <div className="grid md:grid-cols-2 gap-6">
            <form onSubmit={handleUpdateProfile} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Profile information</h2>
                <p className="text-xs text-slate-500 mt-0.5">{user?.email} · {formatStatusLabel(user?.role || '')}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Display name</label>
                <input
                  required
                  minLength={2}
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={profileSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                {profileSaving ? 'Saving...' : 'Update display name'}
              </button>
            </form>

            <form onSubmit={handleChangePassword} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  {user?.hasPassword === false ? 'Set account password' : 'Change password'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {user?.hasPassword === false
                    ? 'Add a password to enable email/password login or safely unlink Google.'
                    : 'Minimum 8 characters required.'}
                </p>
              </div>
              {user?.hasPassword !== false && (
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">Current password</label>
                  <input
                    type="password"
                    required
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">New password</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <button
                type="submit"
                disabled={pwSaving}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                {pwSaving ? 'Saving...' : user?.hasPassword === false ? 'Set password' : 'Update password'}
              </button>
            </form>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  Connected Google account
                  {user?.googleLinked && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Linked
                    </span>
                  )}
                </h2>
                <p className="text-xs text-slate-500">
                  {user?.googleLinked
                    ? `Signed in with Google (${user.googleEmail || user.email}).`
                    : 'Link your Google account for one-click verified sign-in.'}
                </p>
                {googleError && (
                  <p className="text-xs text-red-600 pt-1">{googleError}</p>
                )}
              </div>

              <div className="sm:w-64 shrink-0">
                {user?.googleLinked ? (
                  <button
                    type="button"
                    disabled={googleBusy}
                    onClick={handleUnlinkGoogle}
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 disabled:opacity-60 cursor-pointer transition-colors"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>{googleBusy ? 'Unlinking...' : 'Unlink Google account'}</span>
                  </button>
                ) : (
                  <GoogleSignInButton
                    onClick={handleLinkGoogle}
                    loading={googleBusy}
                    label="Link Google account"
                  />
                )}
              </div>
            </div>
            {user?.googleLinked && user?.hasPassword === false && (
              <p className="text-[11.5px] text-amber-700 mt-3">
                Set a password above before unlinking Google so you keep access to your account.
              </p>
            )}
          </div>
        </div>
      )}

      {activeTab === 'security' && (
        secLoading ? (
          <LoadingRows count={4} />
        ) : (
          <div className="space-y-6">
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <Laptop className="w-4 h-4 text-slate-600" />
                <h2 className="text-base font-semibold text-slate-900">Active &amp; recent sessions</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4">Device / Agent</th>
                      <th className="py-2.5 px-4">IP</th>
                      <th className="py-2.5 px-4">Created</th>
                      <th className="py-2.5 px-4">State</th>
                      <th className="py-2.5 px-4 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {sessions.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 px-4 text-xs text-slate-500 text-center">
                          No tracked sessions yet.
                        </td>
                      </tr>
                    ) : (
                      sessions.map((s) => (
                        <tr key={s.jti}>
                          <td className="py-2.5 px-4 text-xs text-slate-700 max-w-xs truncate">
                            {s.user_agent || 'Browser session'}
                            {s.isCurrent && (
                              <span className="ml-2 text-[#5577F2] font-medium">(Current)</span>
                            )}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{s.ip_address || '—'}</td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                            {String(s.created_at).slice(0, 16)}
                          </td>
                          <td className="py-2.5 px-4 text-xs font-medium">
                            <span className={s.revoked === 1 ? 'text-slate-400' : 'text-emerald-700'}>
                              {s.revoked === 1 ? 'Revoked' : 'Active'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            {s.revoked === 0 && (
                              <button
                                type="button"
                                onClick={() => handleRevokeSession(s.jti)}
                                className="px-2.5 py-1 text-xs font-medium text-red-700 border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                              >
                                Revoke
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
                <History className="w-4 h-4 text-slate-600" />
                <h2 className="text-base font-semibold text-slate-900">Login history</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                      <th className="py-2.5 px-4">Outcome</th>
                      <th className="py-2.5 px-4">Method</th>
                      <th className="py-2.5 px-4">IP</th>
                      <th className="py-2.5 px-4">Client</th>
                      <th className="py-2.5 px-4 text-right">Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {loginHistory.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 px-4 text-xs text-slate-500 text-center">
                          No login events recorded yet.
                        </td>
                      </tr>
                    ) : (
                      loginHistory.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2.5 px-4 text-xs font-medium">
                            <span className={h.success === 1 ? 'text-emerald-700' : 'text-red-700'}>
                              {h.success === 1 ? 'Signed in' : 'Failed attempt'}
                            </span>
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {h.auth_method === 'google' ? 'Google OAuth' : 'Password'}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-500">{h.ip_address || '—'}</td>
                          <td className="py-2.5 px-4 text-xs text-slate-600 max-w-xs truncate">
                            {h.user_agent || '—'}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                            {String(h.created_at).slice(0, 16)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )
      )}

      {activeTab === 'brand' && isStaff && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Logo system &amp; lockups</h2>
                <p className="text-xs text-slate-500 mt-0.5 max-w-xl">
                  Geometric &ldquo;M&rdquo; monogram fused with an ascending candidate-selection checkmark and connected AI matching nodes.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {([
                  ['icon', 'Meridian-Hire-Icon.svg', 'App Icon SVG'],
                  ['lockup-light', 'Meridian-Hire-Dark-BG.svg', 'Dark BG SVG'],
                  ['lockup-dark', 'Meridian-Hire-Light-BG.svg', 'Light BG SVG'],
                ] as const).map(([kind, filename, label]) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => {
                      const svg = buildBrandSvg(kind);
                      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = filename;
                      document.body.appendChild(a);
                      a.click();
                      a.remove();
                      URL.revokeObjectURL(url);
                      showToast(`Downloaded ${filename}.`, 'success');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-4">
              <div className="theme-locked-dark rounded-lg bg-[#0B1220] border border-slate-800 px-6 py-10 flex flex-col items-center justify-center gap-3">
                <BrandLogo variant="light" size="lg" />
                <span className="text-[11px] font-mono text-slate-400">Primary Dark Surface Lockup</span>
              </div>
              <div className="theme-locked-light rounded-lg bg-[#F8FAFC] border border-slate-200 px-6 py-10 flex flex-col items-center justify-center gap-3">
                <BrandLogo variant="dark" size="lg" />
                <span className="text-[11px] font-mono text-slate-500">Primary Light Surface Lockup</span>
              </div>
              <div className="theme-locked-light rounded-lg bg-white border border-slate-200 px-6 py-8 flex items-center justify-around gap-4">
                <div className="flex flex-col items-center gap-2">
                  <BrandMarkIcon size={48} variant="badge" />
                  <span className="text-[11px] font-mono text-slate-500">App Icon (48px)</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <BrandMarkIcon size={32} variant="badge" />
                  <span className="text-[11px] font-mono text-slate-500">Favicon (32px)</span>
                </div>
                <div className="flex flex-col items-center gap-2">
                  <BrandMarkIcon size={40} variant="monochrome-dark" />
                  <span className="text-[11px] font-mono text-slate-500">Mono Dark</span>
                </div>
              </div>
              <div className="theme-locked-dark rounded-lg bg-[#101828] border border-slate-800 px-6 py-8 flex items-center justify-around gap-4">
                <BrandLogo variant="monochrome-light" size="md" />
              </div>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Color palette</h2>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { name: 'Deep Navy', hex: '#0B1220', role: 'Primary brand mark' },
                  { name: 'Midnight', hex: '#101828', role: 'Hero & dark surfaces' },
                  { name: 'Electric Blue', hex: '#5577F2', role: 'AI matching accent' },
                  { name: 'Precision Teal', hex: '#14B8A6', role: 'Selection peak node' },
                ].map((c) => (
                  <div key={c.hex} className="flex items-center gap-3 p-2.5 border border-slate-200 rounded-md">
                    <span
                      className="w-9 h-9 rounded-md shrink-0 border border-black/10"
                      style={{ backgroundColor: c.hex }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900">{c.name}</p>
                      <p className="text-[11px] font-mono text-slate-500">{c.hex}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Typography</h2>
              <div className="space-y-3">
                <div className="pb-3 border-b border-slate-100">
                  <p className="text-xl font-bold tracking-tight text-[#0B1220]" style={{ fontFamily: 'var(--font-display)' }}>
                    Plus Jakarta Sans
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5">Wordmark, headings &amp; navigation titles</p>
                </div>
                <div className="pb-3 border-b border-slate-100">
                  <p className="text-base font-medium text-slate-800">DM Sans — Body &amp; UI controls</p>
                  <p className="text-xs text-slate-500 mt-0.5">Forms, descriptions, candidate cards</p>
                </div>
                <div>
                  <p className="text-sm font-mono tabular-nums text-slate-800">JetBrains Mono — 88.4 / 100</p>
                  <p className="text-xs text-slate-500 mt-0.5">Match scores, metrics &amp; timestamps</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
