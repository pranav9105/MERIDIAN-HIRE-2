import React, { useEffect, useState, useCallback } from 'react';
import { Search, Printer, ArrowLeft, Layers, Sparkles, AlertTriangle } from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useToast } from '../context/ToastContext.tsx';
import {
  EmptyState,
  LoadingRows,
  formatCategoryLabel,
  formatStatusLabel,
  scoreTextTone,
} from '../components/UiHelpers.tsx';
import type { PageRoute } from '../types.ts';

export function CandidatesListPage({
  onNavigate,
  onSelectCandidate,
}: {
  onNavigate: (r: PageRoute) => void;
  onSelectCandidate: (id: number) => void;
}) {
  const { showToast } = useToast();
  const [candidates, setCandidates] = useState<any[]>([]);
  const [duplicates, setDuplicates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [skillFilter, setSkillFilter] = useState('');
  const [minExp, setMinExp] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [cRes, dRes] = await Promise.all([
        api.get('/candidates', { params: { search, skill: skillFilter, minExp: minExp || 0 } }),
        api.get('/candidates-duplicates'),
      ]);
      setCandidates(cRes.data.candidates);
      setDuplicates(dRes.data.duplicates || []);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [search, skillFilter, minExp, showToast]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      {duplicates.length > 0 && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 flex items-start gap-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              {duplicates.length} potential duplicate candidate group{duplicates.length === 1 ? '' : 's'} detected
            </p>
            <p className="text-amber-800 mt-0.5">
              {duplicates.map((d) => `${d.match_type}: ${d.names}`).join(' · ')}
            </p>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search candidate, email, or headline..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          />
        </div>
        <input
          value={skillFilter}
          onChange={(e) => setSkillFilter(e.target.value)}
          placeholder="Filter by skill (e.g. Python)"
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md w-52"
        />
        <input
          type="number"
          min="0"
          step="0.5"
          value={minExp}
          onChange={(e) => setMinExp(e.target.value)}
          placeholder="Min yrs exp"
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-md w-32 font-mono"
        />
      </div>

      {loading ? (
        <LoadingRows count={5} />
      ) : candidates.length === 0 ? (
        <EmptyState
          title="No candidates match your filters"
          description="Try clearing filters or upload candidate resumes to build your talent pool."
          actionLabel="Upload resumes"
          onAction={() => onNavigate('resume-upload')}
        />
      ) : (
        <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="py-3 px-4">Candidate</th>
                  <th className="py-3 px-4">Education &amp; Location</th>
                  <th className="py-3 px-4">Extracted Skills</th>
                  <th className="py-3 px-4 text-right">Experience</th>
                  <th className="py-3 px-4 text-right">Top Match</th>
                  <th className="py-3 px-4 text-right">Applications</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {candidates.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectCandidate(c.id);
                          onNavigate('candidate-profile');
                        }}
                        className="font-semibold text-slate-900 hover:underline text-left cursor-pointer"
                      >
                        {c.full_name}
                      </button>
                      <p className="text-xs text-slate-500">{c.email}</p>
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600">
                      <p className="text-slate-800">{c.education_summary || 'Unavailable'}</p>
                      <p className="text-slate-500 mt-0.5">{c.location || 'Unavailable'}</p>
                    </td>
                    <td className="py-3 px-4 max-w-xs text-xs text-slate-700 leading-relaxed">
                      {(c.skills || []).slice(0, 6).join(' · ')}
                      {c.skills?.length > 6 && ` · +${c.skills.length - 6}`}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-800">
                      {c.years_experience || 0} yrs
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums font-semibold">
                      {c.top_score ? (
                        <span className={scoreTextTone(c.top_score)}>{Number(c.top_score).toFixed(1)}</span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-700">
                      {c.application_count}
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

export function CandidateProfilePage({
  candidateId,
  onNavigate,
}: {
  candidateId: number | null;
  onNavigate: (r: PageRoute) => void;
}) {
  const { showToast } = useToast();
  const [candidate, setCandidate] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [multiMatches, setMultiMatches] = useState<any[] | null>(null);
  const [matchingAll, setMatchingAll] = useState(false);
  const [suggestions, setSuggestions] = useState<any | null>(null);
  const [loadingTips, setLoadingTips] = useState(false);

  useEffect(() => {
    if (!candidateId) {
      setLoading(false);
      return;
    }
    setMultiMatches(null);
    setSuggestions(null);
    api
      .get(`/candidates/${candidateId}`)
      .then((res) => setCandidate(res.data.candidate))
      .catch((err) => showToast(extractApiError(err), 'error'))
      .finally(() => setLoading(false));
  }, [candidateId, showToast]);

  const handleMultiJobMatch = async () => {
    if (!candidateId) return;
    setMatchingAll(true);
    try {
      const res = await api.post(`/matching/candidate/${candidateId}/match-all`);
      setMultiMatches(res.data.matches);
      showToast(`Matched against ${res.data.matches.length} open positions.`, 'success');
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setMatchingAll(false);
    }
  };

  const handleResumeTips = async () => {
    if (!candidate?.resume?.id) return;
    setLoadingTips(true);
    try {
      const targetJobId = candidate.applications?.[0]?.job_id;
      const res = await api.post(`/resumes/${candidate.resume.id}/suggestions`, { jobId: targetJobId });
      setSuggestions(res.data);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoadingTips(false);
    }
  };

  if (loading) return <LoadingRows count={5} />;
  if (!candidate) {
    return (
      <EmptyState
        title="Select a candidate"
        description="Choose a candidate from the directory or matching results to inspect their structured profile."
        actionLabel="View candidates"
        onAction={() => onNavigate('candidates')}
      />
    );
  }

  const structured = candidate.resume?.structured;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <button
          type="button"
          onClick={() => onNavigate('candidates')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to candidates
        </button>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleMultiJobMatch}
            disabled={matchingAll}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            {matchingAll ? 'Matching...' : 'Match all open jobs'}
          </button>
          {candidate.resume?.id && (
            <button
              type="button"
              onClick={handleResumeTips}
              disabled={loadingTips}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              {loadingTips ? 'Analyzing...' : 'AI resume tips'}
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {/* Header card */}
      <div className="bg-white border border-slate-200 rounded-lg p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-2xl font-semibold text-slate-900">{candidate.full_name}</h2>
            <p className="text-sm text-slate-600 mt-0.5">{candidate.headline || 'Candidate Profile'}</p>
            <p className="text-xs text-slate-500 mt-2">
              {candidate.email} · {candidate.phone || 'Phone unavailable'} ·{' '}
              {candidate.location || 'Location unavailable'}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">Extracted experience</p>
            <p className="text-xl font-semibold font-mono tabular-nums text-slate-900">
              {candidate.years_experience || 0} yrs
            </p>
          </div>
        </div>
        {candidate.summary && (
          <p className="mt-4 pt-4 border-t border-slate-100 text-sm text-slate-700 leading-relaxed">
            {candidate.summary}
          </p>
        )}
      </div>

      {/* Multi-Job Matching Results */}
      {multiMatches && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <h3 className="text-base font-semibold text-slate-900">Multi-job match ranking</h3>
          <div className="grid md:grid-cols-2 gap-3">
            {multiMatches.map((m) => (
              <div key={m.jobId} className="border border-slate-200 rounded-md p-3.5 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{m.jobTitle}</p>
                  <p className="text-xs text-slate-500">{m.department} · {m.location}</p>
                  <p className="text-xs text-slate-600 mt-1.5">
                    Matched: {m.matchingSkills.join(', ') || 'None'}
                    {m.missingMandatorySkills.length > 0 && (
                      <span className="text-amber-700"> · Missing: {m.missingMandatorySkills.join(', ')}</span>
                    )}
                  </p>
                </div>
                <span className={`font-mono text-lg font-semibold tabular-nums ${scoreTextTone(m.overallScore)}`}>
                  {m.overallScore.toFixed(1)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* AI Resume Improvement Suggestions */}
      {suggestions && (
        <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Resume improvement suggestions</h3>
            <span className="text-xs font-mono text-slate-500">
              {suggestions.method === 'gemini_ai' ? 'Gemini AI' : 'Rule-based analysis'}
            </span>
          </div>
          <div className="space-y-2 text-sm">
            {suggestions.suggestions.map((s: any, idx: number) => (
              <div key={idx} className="pb-2 border-b border-slate-100 last:border-0">
                <span className="font-semibold text-slate-900">{s.area}</span>
                <span className="text-xs text-slate-500"> · {s.priority} priority</span>
                <p className="text-xs text-slate-700 mt-0.5">{s.recommendation}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Parsed skills &amp; education</h3>
            <div className="text-sm">
              <p className="text-xs font-medium text-slate-500 mb-1">Technical skills</p>
              <p className="text-slate-800 leading-relaxed">
                {(candidate.skills || []).map((s: any) => s.skill_name).join(' · ') || 'Unavailable'}
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-slate-100 text-sm">
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1">Degrees</p>
                <p className="text-slate-800">{candidate.education_summary || 'Unavailable'}</p>
              </div>
              <div>
                <p className="text-xs font-medium text-slate-500 mb-1">Institution</p>
                <p className="text-slate-800">{candidate.college || 'Unavailable'}</p>
              </div>
            </div>
          </div>

          {structured && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5 text-sm">
              <div>
                <h3 className="text-base font-semibold text-slate-900 mb-2">Experience highlights</h3>
                {structured.experienceHighlights?.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-700">
                    {structured.experienceHighlights.map((item: string, i: number) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">Unavailable in parsed resume.</p>
                )}
              </div>

              <div className="pt-4 border-t border-slate-100">
                <h3 className="text-base font-semibold text-slate-900 mb-2">Projects</h3>
                {structured.projects?.length > 0 ? (
                  <ul className="list-disc pl-5 space-y-1.5 text-slate-700">
                    {structured.projects.map((item: string, i: number) => (
                      <li key={i}>{item}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-500">Unavailable in parsed resume.</p>
                )}
              </div>
            </div>
          )}
        </div>

        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Job applications &amp; skill gaps</h3>
            {candidate.applications.length === 0 ? (
              <p className="text-sm text-slate-500">No applications recorded yet.</p>
            ) : (
              candidate.applications.map((a: any) => (
                <div key={a.id} className="pb-4 border-b border-slate-100 last:border-0 last:pb-0 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{a.job_title}</p>
                      <p className="text-xs text-slate-500">
                        {formatStatusLabel(a.status)} · {a.category ? formatCategoryLabel(a.category) : 'Unscored'}
                      </p>
                    </div>
                    {a.overall_score != null && (
                      <span className={`font-mono text-base font-semibold tabular-nums ${scoreTextTone(a.overall_score)}`}>
                        {Number(a.overall_score).toFixed(1)}
                      </span>
                    )}
                  </div>
                  {a.explanation?.matchingSkills && (
                    <p className="text-xs text-slate-600">
                      <span className="font-medium text-slate-700">Matched:</span>{' '}
                      {a.explanation.matchingSkills.join(', ') || 'None'}
                    </p>
                  )}
                  {a.explanation?.missingMandatorySkills?.length > 0 && (
                    <p className="text-xs text-amber-700">
                      <span className="font-medium">Skill gap:</span>{' '}
                      {a.explanation.missingMandatorySkills.join(', ')}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
            <h3 className="text-base font-semibold text-slate-900">Recruiter notes</h3>
            {candidate.feedback.length === 0 ? (
              <p className="text-sm text-slate-500">No recruiter feedback logged.</p>
            ) : (
              candidate.feedback.map((f: any) => (
                <div key={f.id} className="text-xs pb-3 border-b border-slate-100 last:border-0">
                  {f.rating && <p className="font-mono text-slate-600 mb-0.5">Rating: {f.rating}/5</p>}
                  <p className="text-slate-800 leading-relaxed">{f.comment}</p>
                  <p className="text-slate-400 mt-1">
                    {f.author_name || 'Recruiter'} · {String(f.created_at).slice(0, 10)}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
