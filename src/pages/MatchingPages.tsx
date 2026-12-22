import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  RefreshCw,
  Download,
  BookmarkCheck,
  GitCompareArrows,
  X,
  Sparkles,
  CheckSquare,
  Filter,
  Mail,
  CheckCircle2,
  Clock,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  Legend,
} from 'recharts';
import { api, extractApiError, downloadProtectedCsv } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';
import {
  EmptyState,
  LoadingRows,
  formatCategoryLabel,
  formatStatusLabel,
  scoreTextTone,
} from '../components/UiHelpers.tsx';
import type { Job, MatchResultRow, PageRoute } from '../types.ts';

const COMPARE_COLORS = ['#101828', '#5577F2', '#059669', '#D97706'];

export function MatchingResultsPage({
  selectedJobId,
  onSelectJob,
  onSelectCandidate,
  compareIds,
  onToggleCompare,
  onNavigate,
}: {
  selectedJobId: number | null;
  onSelectJob: (id: number) => void;
  onSelectCandidate: (id: number) => void;
  compareIds: number[];
  onToggleCompare: (id: number) => void;
  onNavigate: (r: PageRoute) => void;
}) {
  const { showToast } = useToast();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [job, setJob] = useState<Job | null>(null);
  const [results, setResults] = useState<MatchResultRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [useEmbeddings, setUseEmbeddings] = useState(true);
  const [sort, setSort] = useState('highest');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [skillFilter, setSkillFilter] = useState('');
  const [minScoreFilter, setMinScoreFilter] = useState('');
  const [minExpFilter, setMinExpFilter] = useState('');
  const [expandedCandidateId, setExpandedCandidateId] = useState<number | null>(null);
  const [noteInput, setNoteInput] = useState('');

  // Bulk selection & recommendations
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [recThreshold, setRecThreshold] = useState(75);
  const [recLoading, setRecLoading] = useState(false);
  const [recommendations, setRecommendations] = useState<any[] | null>(null);

  useEffect(() => {
    api.get('/jobs').then((res) => {
      setJobs(res.data.jobs);
      if (!selectedJobId && res.data.jobs.length > 0) {
        onSelectJob(res.data.jobs[0].id);
      }
    });
  }, [selectedJobId, onSelectJob]);

  const loadResults = useCallback(async () => {
    if (!selectedJobId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const res = await api.get(`/matching/results/${selectedJobId}`, {
        params: { sort, category: categoryFilter },
      });
      setJob(res.data.job);
      setResults(res.data.results);
      if (res.data.job?.threshold_high) {
        setRecThreshold(res.data.job.threshold_high);
      }
      setSelectedIds([]);
      setRecommendations(null);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedJobId, sort, categoryFilter, showToast]);

  useEffect(() => {
    loadResults();
  }, [loadResults]);

  const filteredResults = useMemo(() => {
    const q = skillFilter.trim().toLowerCase();
    const minScore = minScoreFilter !== '' ? Number(minScoreFilter) : null;
    const minExp = minExpFilter !== '' ? Number(minExpFilter) : null;
    return results.filter((r) => {
      if (minScore !== null && r.overall_score < minScore) return false;
      if (minExp !== null && (r.years_experience || 0) < minExp) return false;
      if (q) {
        const hay = [
          r.full_name,
          ...(r.explanation.matchingSkills || []),
          ...(r.explanation.missingMandatorySkills || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [results, skillFilter, minScoreFilter, minExpFilter]);

  const handleRunMatching = async () => {
    if (!selectedJobId) return;
    setRunning(true);
    try {
      const res = await api.post(`/matching/analyze/${selectedJobId}`, { useEmbeddings });
      showToast(
        `Ranked ${res.data.count} candidates (${
          res.data.matchingMethod === 'hybrid_gemini_embeddings_tfidf'
            ? 'Hybrid semantic embeddings + TF-IDF'
            : 'TF-IDF + skill taxonomy'
        }).`,
        'success',
      );
      await loadResults();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setRunning(false);
    }
  };

  const handleShortlist = async (
    row: MatchResultRow,
    status: 'shortlisted' | 'on_hold' | 'rejected',
  ) => {
    try {
      const res = await api.post('/shortlist', {
        jobId: row.job_id,
        candidateId: row.candidate_id,
        category: row.category,
        status,
        notes: noteInput || row.shortlist_notes || `Updated to ${status} from ranking view.`,
      });
      const em = res.data?.emailNotification as
        | { recipientEmail?: string; status?: string; skippedDuplicate?: boolean }
        | null
        | undefined;
      if (status === 'shortlisted' && em?.recipientEmail) {
        if (em.skippedDuplicate) {
          showToast(
            `${row.full_name} marked as Shortlisted (notification already ${em.status || 'queued'} for ${em.recipientEmail}).`,
            'info',
          );
        } else if (em.status === 'failed') {
          showToast(
            `${row.full_name} shortlisted, but email to ${em.recipientEmail} failed — check Shortlisted to retry.`,
            'error',
          );
        } else {
          showToast(
            `${row.full_name} shortlisted. Email queued for ${em.recipientEmail}.`,
            'success',
          );
        }
      } else {
        showToast(`${row.full_name} marked as ${formatStatusLabel(status)}.`, 'success');
      }
      setNoteInput('');
      await loadResults();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const toggleSelect = (candidateId: number) => {
    setSelectedIds((prev) =>
      prev.includes(candidateId) ? prev.filter((id) => id !== candidateId) : [...prev, candidateId],
    );
  };

  const toggleSelectAll = () => {
    const visibleIds = filteredResults.map((r) => r.candidate_id);
    if (visibleIds.length > 0 && visibleIds.every((id) => selectedIds.includes(id))) {
      setSelectedIds([]);
    } else {
      setSelectedIds(visibleIds);
    }
  };

  const handleBulkAction = async (status: 'shortlisted' | 'on_hold' | 'rejected') => {
    if (!selectedJobId || selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await api.post('/shortlist/bulk', {
        jobId: selectedJobId,
        candidateIds: selectedIds,
        status,
        notes: noteInput || `Bulk updated to ${status}.`,
      });
      const sum = res.data?.emailSummary as
        | { queued?: number; skippedDuplicate?: number; failed?: number }
        | undefined;
      const emailHint =
        status === 'shortlisted' && sum
          ? ` (${sum.queued || 0} email(s) queued${sum.skippedDuplicate ? `, ${sum.skippedDuplicate} duplicate skipped` : ''}${sum.failed ? `, ${sum.failed} failed` : ''})`
          : '';
      showToast(`Updated ${res.data.count} candidate(s) to ${formatStatusLabel(status)}${emailHint}.`, 'success');
      setNoteInput('');
      await loadResults();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleLoadRecommendations = async () => {
    if (!selectedJobId) return;
    setRecLoading(true);
    try {
      const res = await api.get(`/matching/recommendations/${selectedJobId}`, {
        params: { minScore: recThreshold },
      });
      const list = res.data.recommendations || [];
      setRecommendations(list);
      if (list.length > 0) {
        setSelectedIds(list.map((x: any) => x.candidate_id));
        showToast(
          `Found ${list.length} recommended candidate(s) scoring ≥ ${recThreshold}. Selected for review.`,
          'success',
        );
      } else {
        showToast(`No unshortlisted candidates score ≥ ${recThreshold} yet.`, 'info');
      }
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setRecLoading(false);
    }
  };

  const allVisibleSelected =
    filteredResults.length > 0 &&
    filteredResults.every((r) => selectedIds.includes(r.candidate_id));

  return (
    <div className="space-y-5">
      {/* Controls bar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3 justify-between">
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={selectedJobId ?? ''}
              onChange={(e) => onSelectJob(Number(e.target.value))}
              className="px-3 py-2 text-sm font-medium bg-white border border-slate-300 rounded-md min-w-[240px]"
            >
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title}
                </option>
              ))}
            </select>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="highest">Highest match first</option>
              <option value="lowest">Lowest match first</option>
              <option value="experience">Most experienced</option>
              <option value="date">Most recent application</option>
            </select>

            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-2 text-xs bg-white border border-slate-300 rounded-md"
            >
              <option value="all">All categories</option>
              <option value="highly_relevant">Strong Match</option>
              <option value="moderately_relevant">Moderate Match</option>
              <option value="needs_manual_review">Needs Review</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={useEmbeddings}
                onChange={(e) => setUseEmbeddings(e.target.checked)}
              />
              Semantic embeddings
            </label>
            <button
              type="button"
              onClick={handleRunMatching}
              disabled={running}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${running ? 'animate-spin' : ''}`} />
              {running ? 'Running engine...' : 'Re-run matching'}
            </button>
            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => onNavigate('candidate-comparison')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-900 bg-slate-100 border border-slate-300 rounded-md hover:bg-slate-200 cursor-pointer"
              >
                <GitCompareArrows className="w-3.5 h-3.5" />
                Compare ({compareIds.length}/4)
              </button>
            )}
          </div>
        </div>

        {/* Fine filters & auto-recommend */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            <input
              value={skillFilter}
              onChange={(e) => setSkillFilter(e.target.value)}
              placeholder="Filter by skill or name..."
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-48"
            />
            <input
              type="number"
              min={0}
              max={100}
              value={minScoreFilter}
              onChange={(e) => setMinScoreFilter(e.target.value)}
              placeholder="Min score"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-24 font-mono"
            />
            <input
              type="number"
              min={0}
              max={40}
              step="0.5"
              value={minExpFilter}
              onChange={(e) => setMinExpFilter(e.target.value)}
              placeholder="Min yrs"
              className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-md w-24 font-mono"
            />
            {(skillFilter || minScoreFilter || minExpFilter) && (
              <button
                type="button"
                onClick={() => {
                  setSkillFilter('');
                  setMinScoreFilter('');
                  setMinExpFilter('');
                }}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-slate-500">Recommend score ≥</span>
            <input
              type="number"
              min={10}
              max={100}
              value={recThreshold}
              onChange={(e) => setRecThreshold(Number(e.target.value))}
              className="w-16 px-2 py-1 text-xs border border-slate-300 rounded-md font-mono tabular-nums"
            />
            <button
              type="button"
              onClick={handleLoadRecommendations}
              disabled={recLoading}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5577F2] bg-slate-50 border border-slate-300 rounded-md hover:bg-slate-100 cursor-pointer disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {recLoading ? 'Finding...' : 'Auto-recommend shortlist'}
            </button>
          </div>
        </div>
      </div>

      {/* Recommendations banner */}
      {recommendations && recommendations.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-semibold text-slate-900">
              {recommendations.length} recommended candidate{recommendations.length === 1 ? '' : 's'}
            </span>{' '}
            <span className="text-slate-600">
              scoring ≥ {recThreshold} (not yet shortlisted):{' '}
              {recommendations.map((r) => `${r.full_name} (${Number(r.overall_score).toFixed(1)})`).join(', ')}
            </span>
          </div>
          <button
            type="button"
            onClick={() => handleBulkAction('shortlisted')}
            disabled={bulkBusy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
          >
            <BookmarkCheck className="w-3.5 h-3.5" />
            Shortlist all recommended
          </button>
        </div>
      )}

      {/* Bulk action toolbar */}
      {filteredResults.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <label className="inline-flex items-center gap-2 cursor-pointer font-medium text-slate-800">
              <input
                type="checkbox"
                checked={allVisibleSelected}
                onChange={toggleSelectAll}
              />
              <CheckSquare className="w-3.5 h-3.5 text-slate-500" />
              Select visible ({filteredResults.length})
            </label>
            {job && (
              <span className="hidden md:inline text-slate-500">
                Weights: Skills {job.weight_skills}% · Exp {job.weight_experience}% · Projects{' '}
                {job.weight_projects}% · Edu {job.weight_education}% · Pref {job.weight_preferred}%
              </span>
            )}
          </div>

          {selectedIds.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 bg-slate-900 text-white px-3 py-1.5 rounded-md text-xs">
              <span className="font-medium mr-1">{selectedIds.length} selected</span>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => handleBulkAction('shortlisted')}
                className="px-2.5 py-1 bg-white text-slate-900 font-medium rounded hover:bg-slate-100 cursor-pointer disabled:opacity-60"
              >
                Shortlist selected
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => handleBulkAction('on_hold')}
                className="px-2.5 py-1 bg-slate-800 text-white border border-slate-700 rounded hover:bg-slate-700 cursor-pointer disabled:opacity-60"
              >
                Hold
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => handleBulkAction('rejected')}
                className="px-2.5 py-1 bg-red-600 text-white rounded hover:bg-red-700 cursor-pointer disabled:opacity-60"
              >
                Reject
              </button>
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="p-1 text-slate-300 hover:text-white cursor-pointer"
                aria-label="Clear selection"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <LoadingRows count={5} />
      ) : results.length === 0 ? (
        <EmptyState
          title="No scored candidates for this job yet"
          description="Upload candidate resumes linked to this job or click Re-run matching."
          actionLabel="Upload resumes"
          onAction={() => onNavigate('resume-upload')}
        />
      ) : filteredResults.length === 0 ? (
        <EmptyState
          title="No candidates match current filters"
          description="Broaden your skill, minimum score, or experience filters to see ranked candidates."
        />
      ) : (
        <div className="space-y-3">
          {filteredResults.map((r, index) => {
            const expanded = expandedCandidateId === r.candidate_id;
            const inCompare = compareIds.includes(r.candidate_id);
            const checked = selectedIds.includes(r.candidate_id);
            return (
              <div
                key={r.id}
                className={`bg-white border rounded-lg overflow-hidden transition-colors ${
                  checked ? 'border-slate-900' : 'border-slate-200'
                }`}
              >
                <div className="p-5 flex flex-wrap items-center gap-4 justify-between">
                  <div className="flex items-start gap-3 min-w-[260px] flex-1">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleSelect(r.candidate_id)}
                      className="mt-1.5 cursor-pointer"
                      aria-label={`Select ${r.full_name}`}
                    />
                    <span className="font-mono text-xs text-slate-400 tabular-nums pt-1 w-6">
                      #{index + 1}
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectCandidate(r.candidate_id);
                            onNavigate('candidate-profile');
                          }}
                          className="text-base font-semibold text-slate-900 hover:underline cursor-pointer"
                        >
                          {r.full_name}
                        </button>
                        <span className="text-xs text-slate-500">
                          {r.years_experience} yrs · {r.education_summary || 'Education unavailable'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        {formatCategoryLabel(r.category)} · Status:{' '}
                        {formatStatusLabel(r.application_status || 'pending')} · Method:{' '}
                        {r.matching_method === 'hybrid_gemini_embeddings_tfidf'
                          ? 'Hybrid embeddings + TF-IDF'
                          : 'TF-IDF + skill taxonomy'}
                      </p>
                      <p className="text-xs text-slate-700 mt-2">
                        <span className="font-medium">Matched mandatory:</span>{' '}
                        {r.explanation.matchingSkills.join(', ') || 'None'}
                        {r.explanation.missingMandatorySkills.length > 0 && (
                          <span className="text-amber-700">
                            {' '}
                            · Missing: {r.explanation.missingMandatorySkills.join(', ')}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-6 shrink-0">
                    <div className="hidden md:grid grid-cols-4 gap-4 text-right text-xs font-mono tabular-nums text-slate-600">
                      <div>
                        <p className="text-[11px] font-sans text-slate-400">Skills</p>
                        <p>{r.skills_score.toFixed(0)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-sans text-slate-400">Exp</p>
                        <p>{r.experience_score.toFixed(0)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-sans text-slate-400">Projects</p>
                        <p>{r.projects_score.toFixed(0)}</p>
                      </div>
                      <div>
                        <p className="text-[11px] font-sans text-slate-400">Edu</p>
                        <p>{r.education_score.toFixed(0)}</p>
                      </div>
                    </div>

                    <div className="text-right min-w-[60px]">
                      <p className="text-[11px] text-slate-400">Match</p>
                      <p className={`text-2xl font-semibold font-mono tabular-nums ${scoreTextTone(r.overall_score)}`}>
                        {r.overall_score.toFixed(1)}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="px-5 py-2.5 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCandidateId(expanded ? null : r.candidate_id)
                      }
                      className="font-medium text-slate-800 hover:underline cursor-pointer"
                    >
                      {expanded ? 'Hide explanation' : 'Why this score?'}
                    </button>
                    <label className="flex items-center gap-1.5 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={inCompare}
                        onChange={() => onToggleCompare(r.candidate_id)}
                      />
                      Compare
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleShortlist(r, 'shortlisted')}
                      className="px-2.5 py-1 font-medium text-white bg-slate-900 rounded hover:bg-slate-800 cursor-pointer"
                    >
                      Shortlist
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShortlist(r, 'on_hold')}
                      className="px-2.5 py-1 font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-100 cursor-pointer"
                    >
                      Hold
                    </button>
                    <button
                      type="button"
                      onClick={() => handleShortlist(r, 'rejected')}
                      className="px-2.5 py-1 font-medium text-red-700 bg-white border border-red-200 rounded hover:bg-red-50 cursor-pointer"
                    >
                      Reject
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="px-5 py-4 border-t border-slate-200 bg-white grid md:grid-cols-2 gap-5 text-xs">
                    <div className="space-y-2.5">
                      <p className="font-semibold text-slate-900">Evidence supporting score</p>
                      <ul className="list-disc pl-4 space-y-1 text-slate-700">
                        {r.explanation.reasonsSupportingScore.map((reason, idx) => (
                          <li key={idx}>{reason}</li>
                        ))}
                      </ul>
                      <p className="text-slate-600 pt-1">
                        <span className="font-medium text-slate-800">Experience:</span>{' '}
                        {r.explanation.experienceAssessment}
                      </p>
                      <p className="text-slate-600">
                        <span className="font-medium text-slate-800">Education:</span>{' '}
                        {r.explanation.educationAssessment}
                      </p>
                    </div>
                    <div className="space-y-2.5">
                      <p className="font-semibold text-slate-900">Areas requiring recruiter verification</p>
                      <ul className="list-disc pl-4 space-y-1 text-amber-800">
                        {r.explanation.areasForVerification.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                      <div className="pt-2">
                        <label className="block text-slate-500 mb-1">Add recruiter note before shortlisting</label>
                        <input
                          value={noteInput}
                          onChange={(e) => setNoteInput(e.target.value)}
                          placeholder="e.g. Strong ML systems depth, verify Kubernetes..."
                          className="w-full px-3 py-1.5 border border-slate-300 rounded text-xs"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function CandidateComparisonPage({
  compareIds,
  onToggleCompare,
  selectedJobId,
  onNavigate,
}: {
  compareIds: number[];
  onToggleCompare: (id: number) => void;
  selectedJobId: number | null;
  onNavigate: (r: PageRoute) => void;
}) {
  const { showToast } = useToast();
  const [candidates, setCandidates] = useState<any[]>([]);
  const [matchMap, setMatchMap] = useState<Record<number, MatchResultRow>>({});
  const [jobs, setJobs] = useState<Job[]>([]);
  const [activeJobId, setActiveJobId] = useState<number | null>(selectedJobId);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get('/jobs').then((res) => {
      setJobs(res.data.jobs || []);
      if (!activeJobId && res.data.jobs?.length > 0) {
        setActiveJobId(res.data.jobs[0].id);
      }
    });
  }, [activeJobId]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        let ids = compareIds;
        if (ids.length === 0) {
          const allRes = await api.get('/candidates');
          ids = allRes.data.candidates.slice(0, 3).map((c: any) => c.id);
        }
        const details = await Promise.all(
          ids.slice(0, 4).map((id) => api.get(`/candidates/${id}`).then((r) => r.data.candidate)),
        );
        setCandidates(details);

        if (activeJobId) {
          try {
            const mRes = await api.get(`/matching/results/${activeJobId}`);
            const map: Record<number, MatchResultRow> = {};
            for (const row of mRes.data.results || []) {
              map[row.candidate_id] = row;
            }
            setMatchMap(map);
          } catch {
            setMatchMap({});
          }
        }
      } catch (err) {
        showToast(extractApiError(err), 'error');
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [compareIds, activeJobId, showToast]);

  const chartData = useMemo(() => {
    const dims: Array<{ label: string; key: keyof MatchResultRow }> = [
      { label: 'Overall', key: 'overall_score' },
      { label: 'Skills', key: 'skills_score' },
      { label: 'Experience', key: 'experience_score' },
      { label: 'Projects', key: 'projects_score' },
      { label: 'Education', key: 'education_score' },
    ];
    return dims.map((d) => {
      const point: Record<string, string | number> = { metric: d.label };
      candidates.forEach((c) => {
        const m = matchMap[c.id];
        if (m) {
          point[c.full_name] = Number(Number(m[d.key] || 0).toFixed(1));
        } else {
          const fallbackApp =
            (activeJobId && c.applications?.find((a: any) => a.job_id === activeJobId)) ||
            c.applications?.[0];
          point[c.full_name] = d.key === 'overall_score' ? Number(fallbackApp?.overall_score || 0) : 0;
        }
      });
      return point;
    });
  }, [candidates, matchMap, activeJobId]);

  const exportComparisonCsv = () => {
    const rows = [
      ['Candidate', 'Experience (yrs)', 'Education', 'College', 'Match Score', 'Matched Mandatory', 'Missing Mandatory', 'Skills'],
      ...candidates.map((c) => {
        const m = matchMap[c.id];
        const best = m ? m.overall_score : Math.max(0, ...(c.applications || []).map((a: any) => Number(a.overall_score || 0)));
        return [
          c.full_name,
          String(c.years_experience || 0),
          c.education_summary || 'Unavailable',
          c.college || 'Unavailable',
          Number(best).toFixed(1),
          (m?.explanation?.matchingSkills || []).join('; '),
          (m?.explanation?.missingMandatorySkills || []).join('; '),
          (c.skills || []).map((s: any) => s.skill_name).join('; '),
        ];
      }),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'candidate_comparison.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingRows count={4} />;
  if (candidates.length === 0) {
    return (
      <EmptyState
        title="No candidates selected for comparison"
        description="Select up to four candidates in Match Results to compare their profiles side by side."
        actionLabel="Go to match results"
        onAction={() => onNavigate('matching-results')}
      />
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm text-slate-600">
            Comparing {candidates.length} candidate{candidates.length === 1 ? '' : 's'} side by side (max 4).
          </p>
          {jobs.length > 0 && (
            <select
              value={activeJobId ?? ''}
              onChange={(e) => setActiveJobId(Number(e.target.value))}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 rounded-md"
            >
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  Score context: {j.title}
                </option>
              ))}
            </select>
          )}
        </div>
        <button
          type="button"
          onClick={exportComparisonCsv}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Export comparison CSV
        </button>
      </div>

      {/* Visual Score Breakdown Chart */}
      <div className="bg-white border border-slate-200 rounded-lg p-5">
        <h2 className="text-base font-semibold text-slate-900 mb-1">Dimensional score comparison</h2>
        <p className="text-xs text-slate-500 mb-4">
          Component scores (0–100) against the selected job opening
        </p>
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
              <XAxis dataKey="metric" tick={{ fontSize: 12, fill: '#334155' }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748B' }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              {candidates.map((c, idx) => (
                <Bar
                  key={c.id}
                  dataKey={c.full_name}
                  fill={COMPARE_COLORS[idx % COMPARE_COLORS.length]}
                  radius={[3, 3, 0, 0]}
                />
              ))}
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
        <table className="w-full text-sm border-collapse min-w-[700px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50">
              <th className="py-3.5 px-4 text-left text-xs font-medium text-slate-500 w-44">Criterion</th>
              {candidates.map((c) => (
                <th key={c.id} className="py-3.5 px-4 text-left align-top">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-slate-900">{c.full_name}</p>
                      <p className="text-xs font-normal text-slate-500">{c.location || 'Unavailable'}</p>
                    </div>
                    {compareIds.includes(c.id) && (
                      <button
                        type="button"
                        onClick={() => onToggleCompare(c.id)}
                        className="text-slate-400 hover:text-slate-700 cursor-pointer"
                        aria-label={`Remove ${c.full_name}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Match score</td>
              {candidates.map((c) => {
                const m = matchMap[c.id];
                const app =
                  (activeJobId && c.applications?.find((a: any) => a.job_id === activeJobId)) ||
                  c.applications?.[0];
                const score = m?.overall_score ?? app?.overall_score ?? 0;
                return (
                  <td key={c.id} className="py-3 px-4 font-mono text-lg font-semibold tabular-nums">
                    <span className={scoreTextTone(score)}>{score ? Number(score).toFixed(1) : '—'}</span>
                    {m ? (
                      <p className="font-sans text-[11px] font-normal text-slate-500">
                        {formatCategoryLabel(m.category)}
                      </p>
                    ) : app ? (
                      <p className="font-sans text-[11px] font-normal text-slate-500">{app.job_title}</p>
                    ) : null}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Matched mandatory</td>
              {candidates.map((c) => {
                const list = matchMap[c.id]?.explanation?.matchingSkills || [];
                return (
                  <td key={c.id} className="py-3 px-4 text-xs text-emerald-800 leading-relaxed">
                    {list.length > 0 ? list.join(' · ') : '—'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Missing mandatory</td>
              {candidates.map((c) => {
                const list = matchMap[c.id]?.explanation?.missingMandatorySkills || [];
                return (
                  <td key={c.id} className="py-3 px-4 text-xs text-amber-800 leading-relaxed">
                    {matchMap[c.id] ? (list.length > 0 ? list.join(' · ') : 'None missing') : '—'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Preferred matched</td>
              {candidates.map((c) => {
                const list = matchMap[c.id]?.explanation?.preferredSkillsMatched || [];
                return (
                  <td key={c.id} className="py-3 px-4 text-xs text-slate-700 leading-relaxed">
                    {list.length > 0 ? list.join(' · ') : '—'}
                  </td>
                );
              })}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Experience</td>
              {candidates.map((c) => (
                <td key={c.id} className="py-3 px-4 font-mono text-xs tabular-nums text-slate-800">
                  {c.years_experience || 0} years
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Education</td>
              {candidates.map((c) => (
                <td key={c.id} className="py-3 px-4 text-xs text-slate-700">
                  <p className="font-medium text-slate-900">{c.education_summary || 'Unavailable'}</p>
                  <p className="text-slate-500 mt-0.5">{c.college || 'Unavailable'}</p>
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">All technical skills</td>
              {candidates.map((c) => (
                <td key={c.id} className="py-3 px-4 text-xs text-slate-700 leading-relaxed">
                  {(c.skills || []).map((s: any) => s.skill_name).join(' · ') || 'Unavailable'}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Key projects</td>
              {candidates.map((c) => (
                <td key={c.id} className="py-3 px-4 text-xs text-slate-700 align-top">
                  {(c.resume?.structured?.projects || []).length > 0 ? (
                    <ul className="list-disc pl-4 space-y-1">
                      {c.resume.structured.projects.slice(0, 3).map((p: string, idx: number) => (
                        <li key={idx}>{p}</li>
                      ))}
                    </ul>
                  ) : (
                    'Unavailable'
                  )}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-3 px-4 text-xs font-medium text-slate-500">Certifications</td>
              {candidates.map((c) => (
                <td key={c.id} className="py-3 px-4 text-xs text-slate-700">
                  {(c.resume?.structured?.certifications || []).join(' · ') || 'Unavailable'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

const EMAIL_EVENT_LABELS: Record<string, string> = {
  application_submitted: 'Application Submitted',
  candidate_shortlisted: 'Shortlisted',
  candidate_rejected: 'Status Update (Rejected)',
  interview_scheduled: 'Interview Scheduled',
  interview_rescheduled: 'Interview Rescheduled',
  interview_cancelled: 'Interview Cancelled',
  status_changed: 'Application Status Update',
  final_selection: 'Final Selection',
};

function formatTimestamp(ts?: string | null): string {
  if (!ts) return '—';
  const normalized = ts.includes('T') ? ts : `${ts.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return String(ts).slice(0, 16);
  return parsed.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function EmailStatusIndicator({ status }: { status?: string | null }) {
  if (status === 'sent') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Sent
      </span>
    );
  }
  if (status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        Pending
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
        Failed
      </span>
    );
  }
  return <span className="text-xs text-slate-400">Not queued</span>;
}

export function ShortlistedPage({
  onSelectCandidate,
  onNavigate,
}: {
  onSelectCandidate: (id: number) => void;
  onNavigate: (r: PageRoute) => void;
}) {
  const { showToast } = useToast();
  const [items, setItems] = useState<any[]>([]);
  const [emailNotifications, setEmailNotifications] = useState<any[]>([]);
  const [emailCounts, setEmailCounts] = useState<{ sent: number; pending: number; failed: number }>({
    sent: 0,
    pending: 0,
    failed: 0,
  });
  const [emailConfig, setEmailConfig] = useState<{
    configured: boolean;
    provider: string | null;
    host?: string | null;
    port?: number | null;
    starttls?: boolean;
    from: string | null;
    isGmailSmtp?: boolean;
    gmailUserConfigured?: boolean;
    appPasswordConfigured?: boolean;
    missingFields?: string[];
    configIssue?: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');
  const [emailFilter, setEmailFilter] = useState<'all' | 'sent' | 'pending' | 'failed'>('all');
  const [retryingId, setRetryingId] = useState<number | null>(null);
  const [verifyingSmtp, setVerifyingSmtp] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, statusRes, notifRes] = await Promise.all([
        api.get('/shortlist'),
        api.get('/emails/status'),
        api.get('/emails/notifications'),
      ]);
      setItems(sRes.data.shortlists || []);
      setEmailConfig(statusRes.data);
      setEmailNotifications(notifRes.data.notifications || []);
      setEmailCounts(notifRes.data.counts || { sent: 0, pending: 0, failed: 0 });
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const updateStatus = async (id: number, status: string) => {
    try {
      const res = await api.put(`/shortlist/${id}`, { status });
      const em = res.data?.emailNotification as
        | { recipientEmail?: string; status?: string; skippedDuplicate?: boolean }
        | null
        | undefined;
      if (status === 'shortlisted' && em?.recipientEmail) {
        if (em.skippedDuplicate) {
          showToast(`Status updated to Shortlisted (email already ${em.status || 'queued'} for ${em.recipientEmail}).`, 'info');
        } else {
          showToast(`Status updated to Shortlisted. Email queued for ${em.recipientEmail}.`, 'success');
        }
      } else {
        showToast(`Updated status to ${formatStatusLabel(status)}.`, 'success');
      }
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleRetryEmail = async (notificationId: number) => {
    setRetryingId(notificationId);
    try {
      await api.post(`/emails/notifications/${notificationId}/retry`);
      showToast('Email accepted by provider and marked Sent.', 'success');
      await load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
      await load();
    } finally {
      setRetryingId(null);
    }
  };

  const handleVerifySmtp = async () => {
    setVerifyingSmtp(true);
    try {
      const res = await api.post('/emails/verify');
      showToast(res.data.message || 'SMTP connection verified.', 'success');
    } catch (err: any) {
      const msg = err?.response?.data?.message || extractApiError(err);
      showToast(msg, 'error');
    } finally {
      setVerifyingSmtp(false);
    }
  };

  const visible =
    filterStatus === 'all' ? items : items.filter((item) => item.status === filterStatus);

  const visibleNotifications =
    emailFilter === 'all'
      ? emailNotifications
      : emailNotifications.filter((n) => n.status === emailFilter);

  return (
    <div className="space-y-6">
      {emailConfig && !emailConfig.configured && (
        <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-lg text-amber-900">
          <AlertCircle className="w-4 h-4 mt-0.5 shrink-0 text-amber-600" />
          <div className="text-xs leading-relaxed">
            <p className="font-semibold">
              {emailConfig.gmailUserConfigured && !emailConfig.appPasswordConfigured
                ? 'GMAIL_APP_PASSWORD is missing'
                : 'Gmail SMTP is not configured yet'}
            </p>
            <p className="mt-0.5 text-amber-800">
              {emailConfig.configIssue ? (
                <>
                  {emailConfig.configIssue}{' '}
                </>
              ) : (
                <>
                  Add <code className="font-mono bg-amber-100 px-1 rounded">GMAIL_USER</code> and a 16-character{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">GMAIL_APP_PASSWORD</code> (uses{' '}
                  <code className="font-mono bg-amber-100 px-1 rounded">smtp.gmail.com:587</code> STARTTLS) in your
                  server <code className="font-mono bg-amber-100 px-1 rounded">.env</code> or{' '}
                  <strong>Settings → Secrets</strong>.{' '}
                </>
              )}
              Shortlisting emails are never faked as sent — they are saved as <strong>Failed</strong> until Gmail SMTP
              accepts the recipient. After updating credentials and restarting the backend, click{' '}
              <strong>Verify connection</strong> or <strong>Retry</strong> on any failed row below.
            </p>
          </div>
        </div>
      )}

      {emailConfig && emailConfig.configured && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-900">
          <div className="flex items-center gap-2 text-xs">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>
              Outbound provider:{' '}
              <strong>{emailConfig.provider === 'gmail_smtp' ? 'Gmail SMTP' : emailConfig.provider}</strong>
              {emailConfig.host ? ` (${emailConfig.host}:${emailConfig.port}${emailConfig.starttls ? ' · STARTTLS' : ''})` : ''}
              {emailConfig.from ? ` · From ${emailConfig.from}` : ''}
            </span>
          </div>
          <button
            type="button"
            disabled={verifyingSmtp}
            onClick={handleVerifySmtp}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-900 bg-white border border-emerald-300 rounded-md hover:bg-emerald-100/50 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${verifyingSmtp ? 'animate-spin' : ''}`} />
            {verifyingSmtp ? 'Verifying…' : 'Verify connection'}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          {['all', 'shortlisted', 'advanced', 'on_hold', 'rejected'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setFilterStatus(st)}
              className={`px-3 py-1 text-xs font-medium rounded-md cursor-pointer ${
                filterStatus === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              {formatStatusLabel(st)}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() =>
              downloadProtectedCsv('/exports/shortlist.csv', 'meridian_shortlist_report.csv').catch((err) =>
                showToast(extractApiError(err), 'error'),
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {loading ? (
        <LoadingRows count={4} />
      ) : visible.length === 0 ? (
        <EmptyState
          title="No shortlisted candidates in this view"
          description="Review matching results and manually shortlist candidates to keep all hiring decisions human-approved."
          actionLabel="Open match results"
          onAction={() => onNavigate('matching-results')}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Candidate</th>
                  <th className="py-3 px-4">Job Opening</th>
                  <th className="py-3 px-4 text-right">Score</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Email Status</th>
                  <th className="py-3 px-4">Recruiter Note</th>
                  <th className="py-3 px-4 text-right">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visible.map((item) => (
                  <tr key={item.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectCandidate(item.candidate_id);
                          onNavigate('candidate-profile');
                        }}
                        className="font-semibold text-slate-900 hover:underline cursor-pointer"
                      >
                        {item.full_name}
                      </button>
                      <p className="text-xs text-slate-500">{item.years_experience} yrs exp</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      <p className="font-medium text-slate-900">{item.job_title}</p>
                      <p className="text-slate-500">
                        {item.company_name ? `${item.company_name} · ` : ''}
                        {item.department}
                      </p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-sm font-semibold tabular-nums">
                      <span className={scoreTextTone(item.overall_score || 0)}>
                        {item.overall_score ? Number(item.overall_score).toFixed(1) : '—'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-700">
                      {formatCategoryLabel(item.category)}
                    </td>
                    <td className="py-3 px-4">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-2">
                          <EmailStatusIndicator status={item.email_status} />
                          {item.email_status === 'failed' && item.email_notification_id && (
                            <button
                              type="button"
                              disabled={retryingId === item.email_notification_id}
                              onClick={() => handleRetryEmail(item.email_notification_id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                            >
                              <RotateCcw className={`w-3 h-3 ${retryingId === item.email_notification_id ? 'animate-spin' : ''}`} />
                              Retry
                            </button>
                          )}
                        </div>
                        {item.email_recipient && (
                          <p className="text-[11px] text-slate-500 truncate max-w-[180px]" title={item.email_recipient}>
                            {item.email_recipient}
                          </p>
                        )}
                        {(item.email_sent_at || item.email_updated_at) && (
                          <p className="text-[10px] text-slate-400 font-mono tabular-nums">
                            {formatTimestamp(item.email_sent_at || item.email_updated_at)}
                          </p>
                        )}
                        {item.email_status === 'sent' && item.email_response && (
                          <p className="text-[10px] text-emerald-700 truncate max-w-[200px]" title={item.email_response}>
                            {item.email_provider === 'gmail_smtp' ? 'Gmail SMTP · ' : ''}
                            {item.email_response}
                          </p>
                        )}
                        {item.email_status === 'failed' && item.email_error && (
                          <p className="text-[10px] text-red-600 line-clamp-2 max-w-[200px]" title={item.email_error}>
                            {item.email_error}
                          </p>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 max-w-xs">
                      {item.notes || '—'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <select
                        value={item.status}
                        onChange={(e) => updateStatus(item.id, e.target.value)}
                        className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
                      >
                        <option value="shortlisted">Shortlisted</option>
                        <option value="advanced">Advanced</option>
                        <option value="on_hold">On Hold</option>
                        <option value="rejected">Rejected</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Mail className="w-4 h-4 text-slate-600" />
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Email notification history</h2>
              <p className="text-xs text-slate-500">
                Sent: {emailCounts.sent} · Pending: {emailCounts.pending} · Failed: {emailCounts.failed}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'sent', 'pending', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setEmailFilter(st)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                  emailFilter === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {st === 'all' ? 'All' : st.charAt(0).toUpperCase() + st.slice(1)}
              </button>
            ))}
          </div>
        </div>

        {visibleNotifications.length === 0 ? (
          <p className="text-xs text-slate-500 p-6 text-center">
            No email notification records match this filter yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left font-medium text-slate-500">
                  <th className="py-2.5 px-4">Recipient</th>
                  <th className="py-2.5 px-4">Event &amp; Subject</th>
                  <th className="py-2.5 px-4">Job / Company</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4">Timestamp</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibleNotifications.map((n) => (
                  <tr key={n.id} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4">
                      <p className="font-medium text-slate-900">{n.recipient_name || 'Candidate'}</p>
                      <p className="text-slate-500">{n.recipient_email}</p>
                    </td>
                    <td className="py-2.5 px-4 max-w-xs">
                      <p className="font-medium text-slate-800">
                        {EMAIL_EVENT_LABELS[n.event_type] || n.event_type}
                      </p>
                      <p className="text-slate-500 truncate" title={n.subject}>
                        {n.subject}
                      </p>
                      {n.provider_response && (
                        <p className="text-[10px] text-emerald-700 mt-0.5 truncate max-w-[220px]" title={n.provider_response}>
                          {n.provider_response}
                        </p>
                      )}
                      {n.error_message && (
                        <p className="text-red-600 mt-0.5 line-clamp-2" title={n.error_message}>
                          {n.error_message}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-4 text-slate-700">
                      <p className="font-medium">{n.job_title || '—'}</p>
                      <p className="text-slate-500">{n.company_name || 'Meridian Hire'}</p>
                    </td>
                    <td className="py-2.5 px-4">
                      <EmailStatusIndicator status={n.status} />
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Attempts: {n.attempt_count ?? 0}
                        {n.provider && n.provider !== 'unconfigured'
                          ? ` · ${n.provider === 'gmail_smtp' ? 'Gmail SMTP' : n.provider}`
                          : ''}
                      </p>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                      {formatTimestamp(n.sent_at || n.updated_at || n.created_at)}
                    </td>
                    <td className="py-2.5 px-4 text-right whitespace-nowrap">
                      {n.status !== 'sent' ? (
                        <button
                          type="button"
                          disabled={retryingId === n.id}
                          onClick={() => handleRetryEmail(n.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-800 bg-white border border-slate-300 rounded hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                        >
                          <RotateCcw className={`w-3 h-3 ${retryingId === n.id ? 'animate-spin' : ''}`} />
                          Retry
                        </button>
                      ) : (
                        <span className="text-[11px] text-emerald-700">Delivered</span>
                      )}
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
