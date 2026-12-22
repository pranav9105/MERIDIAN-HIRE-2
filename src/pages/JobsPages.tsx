import React, { useEffect, useState, useCallback } from 'react';
import { Search, Plus, Trash2, Sparkles, ArrowRight, Pencil, Wand2, X } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ConfirmDialog, EmptyState, LoadingRows, formatStatusLabel } from '../components/UiHelpers.tsx';
import type { Job, PageRoute } from '../types.ts';

export function JobsListPage({
  onNavigate,
  onSelectJob,
}: {
  onNavigate: (r: PageRoute) => void;
  onSelectJob: (jobId: number) => void;
}) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deleteTarget, setDeleteTarget] = useState<Job | null>(null);
  const [editTarget, setEditTarget] = useState<Job | null>(null);
  const [editForm, setEditForm] = useState({
    title: '',
    location: '',
    status: 'open',
    salaryMin: '',
    salaryMax: '',
    applicationDeadline: '',
    mandatoryText: '',
    preferredText: '',
  });
  const [savingEdit, setSavingEdit] = useState(false);

  const isStaff = user?.role === 'admin' || user?.role === 'recruiter';

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/jobs', { params: { search, status: statusFilter } });
      setJobs(res.data.jobs);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, showToast]);

  useEffect(() => {
    loadJobs();
  }, [loadJobs]);

  const openEdit = (job: any) => {
    setEditTarget(job);
    setEditForm({
      title: job.title || '',
      location: job.location || '',
      status: job.status || 'open',
      salaryMin: job.salary_min ? String(job.salary_min) : '',
      salaryMax: job.salary_max ? String(job.salary_max) : '',
      applicationDeadline: job.application_deadline || '',
      mandatoryText: (job.mandatory_skills || []).join(', '),
      preferredText: (job.preferred_skills || []).join(', '),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setSavingEdit(true);
    try {
      await api.put(`/jobs/${editTarget.id}`, {
        title: editForm.title,
        location: editForm.location,
        status: editForm.status,
        mandatorySkills: editForm.mandatoryText.split(',').map((s) => s.trim()).filter(Boolean),
        preferredSkills: editForm.preferredText.split(',').map((s) => s.trim()).filter(Boolean),
      });
      await api.put(`/jobs/${editTarget.id}/metadata`, {
        salaryMin: editForm.salaryMin ? Number(editForm.salaryMin) : null,
        salaryMax: editForm.salaryMax ? Number(editForm.salaryMax) : null,
        applicationDeadline: editForm.applicationDeadline || null,
        status: editForm.status,
      });
      showToast('Job opening updated.', 'success');
      setEditTarget(null);
      loadJobs();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/jobs/${deleteTarget.id}`);
      showToast(`Deleted "${deleteTarget.title}".`, 'success');
      setDeleteTarget(null);
      loadJobs();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleApply = async (job: Job) => {
    try {
      await api.post('/applications', { jobId: job.id });
      showToast(`Applied for ${job.title}.`, 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const toggleStatus = async (job: Job, nextStatus: 'open' | 'paused' | 'closed') => {
    try {
      await api.put(`/jobs/${job.id}/metadata`, { status: nextStatus });
      showToast(`Job status updated to ${formatStatusLabel(nextStatus)}.`, 'success');
      loadJobs();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search title, skill, or location..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md focus:outline-none focus:border-slate-900"
            />
          </div>
          {isStaff && (
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {['all', 'open', 'paused', 'closed'].map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`px-3 py-1 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    statusFilter === s ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {formatStatusLabel(s)}
                </button>
              ))}
            </div>
          )}
        </div>
        {isStaff && (
          <button
            type="button"
            onClick={() => onNavigate('create-job')}
            className="flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create job
          </button>
        )}
      </div>

      {loading ? (
        <LoadingRows count={4} />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No job openings found"
          description="Adjust your search filter or create a new opening to start screening resumes."
          actionLabel={isStaff ? 'Create job' : undefined}
          onAction={isStaff ? () => onNavigate('create-job') : undefined}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Role &amp; Department</th>
                  <th className="py-3 px-4">Location &amp; Comp</th>
                  <th className="py-3 px-4">Core Skills</th>
                  <th className="py-3 px-4 text-right">Experience</th>
                  {isStaff && <th className="py-3 px-4 text-right">Applicants</th>}
                  {isStaff && <th className="py-3 px-4">Status</th>}
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {jobs.map((job: any) => (
                  <tr key={job.id} className="hover:bg-slate-50/70">
                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-slate-900">{job.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {job.department} · {job.vacancies} vacanc{job.vacancies === 1 ? 'y' : 'ies'}
                        {job.application_deadline && ` · Due ${job.application_deadline}`}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-slate-600 whitespace-nowrap">
                      <p>{job.location} · {job.employment_type}</p>
                      <p className="text-xs text-slate-500 font-mono">
                        {job.salary_min || job.salary_max
                          ? `${job.salary_currency || 'USD'} ${job.salary_min?.toLocaleString() || '—'} – ${job.salary_max?.toLocaleString() || '—'}`
                          : 'Compensation unlisted'}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 max-w-xs">
                      <p className="text-xs text-slate-700 leading-relaxed">
                        {job.mandatory_skills.slice(0, 5).join(' · ')}
                        {job.mandatory_skills.length > 5 && ` · +${job.mandatory_skills.length - 5}`}
                      </p>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                      {job.min_experience}–{job.max_experience} yrs
                    </td>
                    {isStaff && (
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-800">
                        {job.application_count}
                      </td>
                    )}
                    {isStaff && (
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <select
                          value={job.status}
                          onChange={(e) => toggleStatus(job, e.target.value as any)}
                          className="px-2 py-1 text-xs border border-slate-300 rounded bg-white"
                        >
                          <option value="open">Open</option>
                          <option value="paused">Paused</option>
                          <option value="closed">Closed</option>
                        </select>
                      </td>
                    )}
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      {isStaff ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectJob(job.id);
                              onNavigate('matching-results');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                          >
                            Matches
                            <ArrowRight className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(job)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                            aria-label={`Edit ${job.title}`}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(job)}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                            aria-label={`Delete ${job.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleApply(job)}
                          className="px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                        >
                          Apply now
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

      {/* Edit Job Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 px-4">
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg bg-white border border-slate-200 rounded-lg p-6 shadow-lg space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900">Edit job opening</h3>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Title</label>
                <input
                  required
                  value={editForm.title}
                  onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Location</label>
                <input
                  required
                  value={editForm.location}
                  onChange={(e) => setEditForm({ ...editForm, location: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Application deadline</label>
                <input
                  type="date"
                  value={editForm.applicationDeadline}
                  onChange={(e) => setEditForm({ ...editForm, applicationDeadline: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Salary min (USD)</label>
                <input
                  type="number"
                  value={editForm.salaryMin}
                  onChange={(e) => setEditForm({ ...editForm, salaryMin: e.target.value })}
                  placeholder="90000"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Salary max (USD)</label>
                <input
                  type="number"
                  value={editForm.salaryMax}
                  onChange={(e) => setEditForm({ ...editForm, salaryMax: e.target.value })}
                  placeholder="140000"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Mandatory skills</label>
                <input
                  value={editForm.mandatoryText}
                  onChange={(e) => setEditForm({ ...editForm, mandatoryText: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-slate-600 mb-1">Preferred skills</label>
                <input
                  value={editForm.preferredText}
                  onChange={(e) => setEditForm({ ...editForm, preferredText: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
              >
                {savingEdit ? 'Saving...' : 'Save changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete job opening"
        description={`Are you sure you want to delete "${deleteTarget?.title}"? Associated applications and matching results for this job will also be removed.`}
        confirmLabel="Delete job"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export function CreateJobPage({
  onNavigate,
  onSelectJob,
}: {
  onNavigate: (r: PageRoute) => void;
  onSelectJob: (jobId: number) => void;
}) {
  const { showToast } = useToast();
  const [title, setTitle] = useState('');
  const [department, setDepartment] = useState('Engineering');
  const [location, setLocation] = useState('Remote');
  const [employmentType, setEmploymentType] = useState<'Full-time' | 'Part-time' | 'Contract' | 'Internship'>('Full-time');
  const [vacancies, setVacancies] = useState(1);
  const [minExp, setMinExp] = useState(2);
  const [maxExp, setMaxExp] = useState(6);
  const [salaryMin, setSalaryMin] = useState('');
  const [salaryMax, setSalaryMax] = useState('');
  const [deadline, setDeadline] = useState('');
  const [educationReq, setEducationReq] = useState("Bachelor's degree in Computer Science or related field");
  const [description, setDescription] = useState('');
  const [mandatoryText, setMandatoryText] = useState('');
  const [preferredText, setPreferredText] = useState('');
  const [weights, setWeights] = useState({ skills: 40, experience: 25, projects: 20, education: 10, preferred: 5 });
  const [analyzing, setAnalyzing] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);

  const handleGenerateJd = async () => {
    if (!title.trim()) {
      showToast('Enter a job title first to generate a description.', 'error');
      return;
    }
    setGenerating(true);
    try {
      const res = await api.post('/jobs/generate-jd', {
        title,
        department,
        location,
        employmentType,
        minExperience: Number(minExp),
        maxExperience: Number(maxExp),
        keySkills: mandatoryText.split(',').map((s) => s.trim()).filter(Boolean),
      });
      const g = res.data.generated;
      setDescription(g.description);
      setMandatoryText(g.mandatorySkills.join(', '));
      setPreferredText(g.preferredSkills.join(', '));
      setEducationReq(g.educationRequirement);
      showToast(
        `Generated job description (${g.method === 'gemini_ai' ? 'Gemini AI' : 'Structured template'}).`,
        'success',
      );
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleAnalyze = async () => {
    if (!title || description.length < 20) {
      showToast('Enter a job title and description (20+ chars) first.', 'error');
      return;
    }
    setAnalyzing(true);
    try {
      const res = await api.post('/jobs/analyze-jd', {
        title,
        description,
        requiredSkills: mandatoryText.split(',').map((s) => s.trim()).filter(Boolean),
        preferredSkills: preferredText.split(',').map((s) => s.trim()).filter(Boolean),
        useAi: true,
      });
      const a = res.data.analysis;
      setMandatoryText(a.mandatorySkills.join(', '));
      setPreferredText(a.preferredSkills.join(', '));
      setMinExp(a.minExperience);
      setMaxExp(a.maxExperience);
      setEducationReq(a.educationRequirement);
      showToast(
        `Extracted ${a.mandatorySkills.length} mandatory and ${a.preferredSkills.length} preferred skills.`,
        'success',
      );
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.post('/jobs', {
        title,
        department,
        location,
        employmentType,
        vacancies: Number(vacancies),
        minExperience: Number(minExp),
        maxExperience: Number(maxExp),
        educationRequirement: educationReq,
        description,
        mandatorySkills: mandatoryText.split(',').map((s) => s.trim()).filter(Boolean),
        preferredSkills: preferredText.split(',').map((s) => s.trim()).filter(Boolean),
        weights,
      });
      const jobId = res.data.job.id;
      if (salaryMin || salaryMax || deadline) {
        await api.put(`/jobs/${jobId}/metadata`, {
          salaryMin: salaryMin ? Number(salaryMin) : null,
          salaryMax: salaryMax ? Number(salaryMax) : null,
          applicationDeadline: deadline || null,
        });
      }
      showToast('Job opening created.', 'success');
      onSelectJob(jobId);
      onNavigate('jobs');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const totalWeight = weights.skills + weights.experience + weights.projects + weights.education + weights.preferred;

  return (
    <form onSubmit={handleSubmit} className="max-w-4xl space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Job details</h2>
            <p className="text-xs text-slate-500 mt-0.5">Define role scope, compensation, deadline, and requirements.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleGenerateJd}
              disabled={generating}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              {generating ? 'Generating...' : 'AI generate JD'}
            </button>
            <button
              type="button"
              onClick={handleAnalyze}
              disabled={analyzing}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-900 bg-slate-100 border border-slate-200 rounded-md hover:bg-slate-200 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {analyzing ? 'Analyzing...' : 'Extract requirements'}
            </button>
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Job title *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Backend Python Engineer"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Department</label>
            <input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Location *</label>
            <input
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Type</label>
              <select
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value as any)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md bg-white"
              >
                <option>Full-time</option>
                <option>Part-time</option>
                <option>Contract</option>
                <option>Internship</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Vacancies</label>
              <input
                type="number"
                min={1}
                value={vacancies}
                onChange={(e) => setVacancies(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Min exp (yrs)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={minExp}
                onChange={(e) => setMinExp(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Max exp (yrs)</label>
              <input
                type="number"
                min={0}
                step="0.5"
                value={maxExp}
                onChange={(e) => setMaxExp(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Salary min (USD)</label>
              <input
                type="number"
                value={salaryMin}
                onChange={(e) => setSalaryMin(e.target.value)}
                placeholder="90000"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Salary max (USD)</label>
              <input
                type="number"
                value={salaryMax}
                onChange={(e) => setSalaryMax(e.target.value)}
                placeholder="140000"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Education requirement</label>
            <input
              value={educationReq}
              onChange={(e) => setEducationReq(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Application deadline</label>
            <input
              type="date"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700 mb-1">Job description *</label>
          <textarea
            required
            rows={7}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Paste full responsibilities or click AI generate JD above..."
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Mandatory skills (comma separated)</label>
            <input
              value={mandatoryText}
              onChange={(e) => setMandatoryText(e.target.value)}
              placeholder="Python, FastAPI, PostgreSQL, Docker"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">Preferred skills (comma separated)</label>
            <input
              value={preferredText}
              onChange={(e) => setPreferredText(e.target.value)}
              placeholder="Redis, Kubernetes, AWS"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
            />
          </div>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Matching weights</h2>
            <p className="text-xs text-slate-500">Weights are automatically normalized to 100% during scoring.</p>
          </div>
          <span className="font-mono text-xs tabular-nums text-slate-700">Raw sum: {totalWeight}%</span>
        </div>
        <div className="grid sm:grid-cols-5 gap-4">
          {([
            ['skills', 'Technical skills'],
            ['experience', 'Experience'],
            ['projects', 'Projects'],
            ['education', 'Education'],
            ['preferred', 'Preferred skills'],
          ] as const).map(([key, label]) => (
            <div key={key}>
              <label className="block text-xs font-medium text-slate-600 mb-1">{label}</label>
              <input
                type="number"
                min={0}
                max={100}
                value={weights[key]}
                onChange={(e) => setWeights({ ...weights, [key]: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md font-mono tabular-nums"
              />
            </div>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-end gap-3">
        <button
          type="button"
          onClick={() => onNavigate('jobs')}
          className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={saving}
          className="px-5 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
        >
          {saving ? 'Publishing...' : 'Publish job opening'}
        </button>
      </div>
    </form>
  );
}

export function JdAnalysisPage() {
  const { showToast } = useToast();
  const [title, setTitle] = useState('Machine Learning Engineer');
  const [description, setDescription] = useState(
    `We are seeking a Machine Learning Engineer with 3+ years of experience building production NLP systems.
Build end-to-end training and serving pipelines in Python using PyTorch, Scikit-learn, and FastAPI.
Experience with SQL databases (PostgreSQL or MySQL), Docker, and REST APIs is required.
Bachelor's degree in Computer Science or related engineering field.
Preferred: hands-on familiarity with Sentence Transformers, spaCy, Kubernetes, and AWS.`,
  );
  const [useAi, setUseAi] = useState(false);
  const [loading, setLoading] = useState(false);
  const [analysis, setAnalysis] = useState<any>(null);

  const runAnalysis = async () => {
    setLoading(true);
    try {
      const res = await api.post('/jobs/analyze-jd', { title, description, useAi });
      setAnalysis(res.data.analysis);
      showToast('Job description analyzed.', 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
        <h2 className="text-base font-semibold text-slate-900">Input job description</h2>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Job title</label>
          <input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1">Description text</label>
          <textarea
            rows={10}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
          />
        </div>
        <label className="flex items-center gap-2 text-xs text-slate-600">
          <input type="checkbox" checked={useAi} onChange={(e) => setUseAi(e.target.checked)} />
          Enhance extraction with Gemini server-side NLP when configured
        </label>
        <button
          type="button"
          onClick={runAnalysis}
          disabled={loading}
          className="px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
        >
          {loading ? 'Analyzing...' : 'Analyze job description'}
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-slate-900">Extracted requirements</h2>
          {analysis && (
            <span className="text-xs text-slate-500 font-mono">
              {analysis.analysisMethod === 'gemini_enhanced' ? 'Gemini enhanced' : 'Deterministic NLP'}
            </span>
          )}
        </div>
        {!analysis ? (
          <p className="text-sm text-slate-500 py-8">
            Run the analyzer to inspect extracted mandatory skills, preferred skills, experience range, education requirements, and responsibilities.
          </p>
        ) : (
          <div className="space-y-4 text-sm">
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Mandatory skills</p>
              <p className="text-slate-900">{analysis.mandatorySkills.join(' · ') || 'None detected'}</p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500 mb-1">Preferred skills</p>
              <p className="text-slate-700">{analysis.preferredSkills.join(' · ') || 'None detected'}</p>
            </div>
            <div className="grid grid-cols-2 gap-4 pt-2 border-t border-slate-100">
              <div>
                <p className="text-xs font-medium text-slate-500">Experience range</p>
                <p className="mt-0.5 font-mono tabular-nums text-slate-900">
                  {analysis.minExperience}–{analysis.maxExperience} years
                </p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500">Education</p>
                <p className="mt-0.5 text-slate-900">{analysis.educationRequirement}</p>
              </div>
            </div>
            <div className="pt-2 border-t border-slate-100">
              <p className="text-xs font-medium text-slate-500 mb-1.5">Responsibilities</p>
              <ul className="list-disc pl-5 space-y-1 text-slate-700">
                {analysis.responsibilities.map((r: string, i: number) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
