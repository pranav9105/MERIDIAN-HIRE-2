import React, { useEffect, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { ArrowRight, Upload, FilePlus2 } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { LoadingRows, formatStatusLabel, scoreTextTone } from '../components/UiHelpers.tsx';
import type { PageRoute } from '../types.ts';

const CHART_COLORS = ['#0F172A', '#334155', '#475569', '#64748B', '#2563EB', '#059669'];

export function RecruiterDashboard({
  onNavigate,
  onSelectJob,
}: {
  onNavigate: (r: PageRoute) => void;
  onSelectJob: (jobId: number) => void;
}) {
  const { showToast } = useToast();
  const [data, setData] = useState<any>(null);
  const [extended, setExtended] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.get('/analytics/overview'), api.get('/analytics/extended')])
      .then(([oRes, eRes]) => {
        setData(oRes.data);
        setExtended(eRes.data);
      })
      .catch((err) => showToast(extractApiError(err), 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  if (loading) return <LoadingRows count={6} />;
  if (!data) return null;

  const { stats, charts } = data;
  const kpis = [
    { label: 'Total jobs', value: stats.totalJobs, note: `${stats.openJobs} open` },
    { label: 'Total candidates', value: extended?.totalCandidates ?? stats.totalApplications, note: `${stats.totalApplications} applications` },
    { label: 'Resumes processed', value: extended?.parsedResumes ?? stats.resumesProcessed, note: `${extended?.totalResumes ?? stats.resumesProcessed} uploaded` },
    { label: 'Shortlisted', value: stats.shortlistedCandidates, note: `${extended?.conversionRate ?? 0}% conversion` },
    { label: 'Pending review', value: stats.pendingApplications, note: 'Awaiting decision' },
    { label: 'Avg match score', value: `${stats.averageMatchingScore}`, note: 'Out of 100' },
  ];

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="bg-white border border-slate-200 rounded-lg p-4">
            <p className="text-xs font-medium text-slate-500">{kpi.label}</p>
            <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums font-mono">
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-400">{kpi.note}</p>
          </div>
        ))}
      </div>

      {/* Quick workflow actions */}
      <div className="flex flex-wrap items-center gap-3 bg-white border border-slate-200 rounded-lg px-5 py-3.5">
        <span className="text-sm text-slate-600 mr-auto">
          Run resume parsing and weighted job matching from live database records.
        </span>
        <button
          type="button"
          onClick={() => onNavigate('create-job')}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap cursor-pointer"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          Create job
        </button>
        <button
          type="button"
          onClick={() => onNavigate('resume-upload')}
          className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Upload className="w-3.5 h-3.5" />
          Upload resumes
        </button>
      </div>

      {/* Primary Charts */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Applications over time</h2>
            <p className="text-xs text-slate-500 mt-0.5">Daily application volume recorded in database</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={charts.applicationsOverTime}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip />
                <Area type="monotone" dataKey="count" stroke="#0F172A" fill="#E2E8F0" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <div className="mb-4">
            <h2 className="text-base font-semibold text-slate-900">Top candidate skills</h2>
            <p className="text-xs text-slate-500 mt-0.5">Normalized skills extracted across parsed resumes</p>
          </div>
          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={charts.skillDistribution} layout="vertical" margin={{ left: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" horizontal={false} />
                <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <YAxis type="category" dataKey="skill" width={105} tick={{ fontSize: 11, fill: '#334155' }} />
                <Tooltip />
                <Bar dataKey="count" fill="#1E293B" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Funnel + Status + Job-wise table */}
      <div className="grid lg:grid-cols-3 gap-6">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-1">Recruitment funnel</h2>
          <p className="text-xs text-slate-500 mb-4">Candidate progression across stages</p>
          <div className="space-y-3">
            {charts.funnel.map((step: { stage: string; count: number }) => {
              const max = Math.max(1, charts.funnel[0]?.count || 1);
              const pct = Math.round((step.count / max) * 100);
              return (
                <div key={step.stage}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-slate-700">{step.stage}</span>
                    <span className="font-mono tabular-nums text-slate-600">{step.count}</span>
                  </div>
                  <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div className="h-full bg-slate-900 rounded-full" style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-1">Application status</h2>
          <p className="text-xs text-slate-500 mb-4">Distribution by current workflow state</p>
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={charts.statusDistribution.map((s: any) => ({
                    name: formatStatusLabel(s.status),
                    value: s.count,
                  }))}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={45}
                  outerRadius={78}
                  paddingAngle={2}
                >
                  {charts.statusDistribution.map((_: any, idx: number) => (
                    <Cell key={idx} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 justify-center">
            {charts.statusDistribution.map((s: any, idx: number) => (
              <span key={s.status} className="flex items-center gap-1.5">
                <span
                  className="inline-block w-2 h-2 rounded-sm"
                  style={{ backgroundColor: CHART_COLORS[idx % CHART_COLORS.length] }}
                />
                {formatStatusLabel(s.status)} ({s.count})
              </span>
            ))}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-1">Open roles overview</h2>
          <p className="text-xs text-slate-500 mb-4">Click a job to inspect ranked candidates</p>
          <div className="divide-y divide-slate-100">
            {charts.jobWiseApplications.map((j: any) => (
              <button
                key={j.id}
                type="button"
                onClick={() => {
                  onSelectJob(j.id);
                  onNavigate('matching-results');
                }}
                className="w-full py-2.5 flex items-center justify-between text-left hover:bg-slate-50 px-1.5 rounded transition-colors cursor-pointer"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-medium text-slate-900 truncate">{j.title}</p>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {j.applications} applicants · avg{' '}
                    <span className={scoreTextTone(j.avg_score)}>{j.avg_score}</span>
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AdminDashboard({
  onNavigate,
  onSelectJob,
}: {
  onNavigate: (r: PageRoute) => void;
  onSelectJob: (jobId: number) => void;
}) {
  const { showToast } = useToast();
  const [users, setUsers] = useState<any[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([api.get('/users'), api.get('/audit-logs')])
      .then(([uRes, lRes]) => {
        setUsers(uRes.data.users);
        setLogs(lRes.data.logs);
      })
      .catch((err) => showToast(extractApiError(err), 'error'))
      .finally(() => setLoading(false));
  }, [showToast]);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Total accounts</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">{users.length}</p>
          <p className="mt-1 text-xs text-slate-400">
            {users.filter((u) => u.role === 'recruiter').length} recruiters ·{' '}
            {users.filter((u) => u.role === 'candidate').length} candidates
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Active accounts</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {users.filter((u) => u.is_active === 1).length}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('users')}
            className="mt-1 text-xs font-medium text-slate-700 underline underline-offset-4 cursor-pointer"
          >
            Manage accounts
          </button>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Recorded audit events</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">{logs.length}</p>
          <p className="mt-1 text-xs text-slate-400">Auth, jobs, uploads &amp; matching</p>
        </div>
      </div>

      <RecruiterDashboard onNavigate={onNavigate} onSelectJob={onSelectJob} />

      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-3">Recent system activity</h2>
        {loading ? (
          <LoadingRows count={4} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                  <th className="py-2.5 pr-4">Action</th>
                  <th className="py-2.5 pr-4">Actor</th>
                  <th className="py-2.5 pr-4">Details</th>
                  <th className="py-2.5 text-right">Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.slice(0, 12).map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2.5 pr-4 font-mono text-xs text-slate-800 whitespace-nowrap">{l.action}</td>
                    <td className="py-2.5 pr-4 text-slate-700 whitespace-nowrap">{l.actor_name || 'System'}</td>
                    <td className="py-2.5 pr-4 text-slate-600">{l.details}</td>
                    <td className="py-2.5 text-right font-mono text-xs text-slate-400 whitespace-nowrap tabular-nums">
                      {l.created_at}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function CandidateDashboard({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [applications, setApplications] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [emailHistory, setEmailHistory] = useState<any[]>([]);
  const [profile, setProfile] = useState<any>(null);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([
      api.get('/applications/me'),
      api.get('/notifications'),
      api.get('/emails/notifications').catch(() => ({ data: { notifications: [] } })),
      user?.candidateId ? api.get(`/candidates/${user.candidateId}`) : Promise.resolve({ data: { candidate: null } }),
    ])
      .then(([aRes, nRes, eRes, pRes]) => {
        setApplications(aRes.data.applications);
        setNotifications(nRes.data.notifications);
        setEmailHistory(eRes.data.notifications || []);
        setProfile(pRes.data.candidate);
      })
      .catch((err) => showToast(extractApiError(err), 'error'))
      .finally(() => setLoading(false));
  }, [user, showToast]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setSaving(true);
    try {
      await api.put('/candidates/me', {
        fullName: profile.full_name,
        phone: profile.phone || '',
        headline: profile.headline || '',
        location: profile.location || '',
        yearsExperience: Number(profile.years_experience || 0),
        college: profile.college || '',
        educationSummary: profile.education_summary || '',
        summary: profile.summary || '',
      });
      showToast('Candidate profile saved.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <LoadingRows count={5} />;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Applications submitted</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {applications.length}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('jobs')}
            className="mt-1 text-xs font-medium text-slate-700 underline underline-offset-4 cursor-pointer"
          >
            Browse open positions
          </button>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Shortlisted / Interviewing</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {applications.filter((a) => ['shortlisted', 'interview', 'offered'].includes(a.status)).length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <p className="text-xs font-medium text-slate-500">Resume status</p>
          <p className="mt-2 text-base font-semibold text-slate-900">
            {profile?.resume ? profile.resume.original_filename : 'No resume uploaded'}
          </p>
          <button
            type="button"
            onClick={() => onNavigate('resume-upload')}
            className="mt-1 text-xs font-medium text-slate-700 underline underline-offset-4 cursor-pointer"
          >
            {profile?.resume ? 'Update resume' : 'Upload resume'}
          </button>
        </div>
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">My applications</h2>
          {applications.length === 0 ? (
            <p className="text-sm text-slate-500 py-6">
              You have not applied to any roles yet. Visit Open Positions to apply.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                    <th className="py-2.5 pr-4">Role</th>
                    <th className="py-2.5 pr-4">Location</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 text-right">Applied</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {applications.map((a) => {
                    const isPositive = ['shortlisted', 'offered'].includes(a.status);
                    return (
                      <tr key={a.id}>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-slate-900">{a.job_title}</p>
                          <p className="text-xs text-slate-500">
                            {a.company_name ? `${a.company_name} · ` : ''}
                            {a.department}
                          </p>
                        </td>
                        <td className="py-3 pr-4 text-slate-600">{a.location}</td>
                        <td className="py-3 pr-4">
                          <span
                            className={`font-medium ${
                              isPositive
                                ? 'text-emerald-700'
                                : a.status === 'rejected'
                                  ? 'text-red-700'
                                  : 'text-slate-800'
                            }`}
                          >
                            {formatStatusLabel(a.status)}
                          </span>
                        </td>
                        <td className="py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                          {String(a.applied_at).slice(0, 10)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-lg p-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Notification history</h2>
          <div className="space-y-3">
            {notifications.length === 0 && emailHistory.length === 0 ? (
              <p className="text-sm text-slate-500">No recent notifications.</p>
            ) : (
              <>
                {notifications.map((n) => (
                  <div key={`app-${n.id}`} className="pb-3 border-b border-slate-100 last:border-0">
                    <p className="text-sm font-medium text-slate-900">{n.title}</p>
                    <p className="text-xs text-slate-600 mt-0.5">{n.message}</p>
                    {n.created_at && (
                      <p className="text-[11px] text-slate-400 font-mono mt-1 tabular-nums">
                        {String(n.created_at).slice(0, 16).replace('T', ' ')}
                      </p>
                    )}
                  </div>
                ))}
                {emailHistory.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 space-y-2.5">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Email updates
                    </p>
                    {emailHistory.map((e) => (
                      <div key={`mail-${e.id}`} className="pb-2.5 border-b border-slate-100 last:border-0">
                        <p className="text-xs font-medium text-slate-900">{e.subject}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {e.company_name || 'Meridian Hire'}
                          {e.job_title ? ` · ${e.job_title}` : ''}
                        </p>
                        <div className="flex items-center justify-between mt-1 text-[11px]">
                          <span
                            className={`font-medium ${
                              e.status === 'sent'
                                ? 'text-emerald-700'
                                : e.status === 'failed'
                                  ? 'text-red-700'
                                  : 'text-amber-700'
                            }`}
                          >
                            Email {e.status === 'sent' ? 'Sent' : e.status === 'failed' ? 'Pending retry' : 'Queued'}
                          </span>
                          <span className="font-mono text-slate-400 tabular-nums">
                            {String(e.sent_at || e.created_at).slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {profile && (
        <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900">Edit candidate profile</h2>
          <div className="grid md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Full name</label>
              <input
                value={profile.full_name || ''}
                onChange={(e) => setProfile({ ...profile, full_name: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Headline</label>
              <input
                value={profile.headline || ''}
                onChange={(e) => setProfile({ ...profile, headline: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Location</label>
              <input
                value={profile.location || ''}
                onChange={(e) => setProfile({ ...profile, location: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Years of experience</label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={profile.years_experience || 0}
                onChange={(e) => setProfile({ ...profile, years_experience: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">Professional summary</label>
            <textarea
              rows={3}
              value={profile.summary || ''}
              onChange={(e) => setProfile({ ...profile, summary: e.target.value })}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save profile'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
