import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Upload,
  FileText,
  AlertCircle,
  CheckCircle2,
  Eye,
  Download,
  Trash2,
  Sparkles,
  X,
} from 'lucide-react';
import { api, extractApiError } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { useToast } from '../context/ToastContext.tsx';
import { ConfirmDialog, EmptyState, LoadingRows, formatStatusLabel } from '../components/UiHelpers.tsx';
import type { Job, PageRoute } from '../types.ts';

export function ResumeUploadPage({ onNavigate }: { onNavigate: (r: PageRoute) => void }) {
  const { user } = useAuth();
  const { showToast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);

  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>('');
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);
  const [results, setResults] = useState<any[]>([]);
  const [dragOver, setDragOver] = useState(false);

  const isStaff = user?.role === 'admin' || user?.role === 'recruiter';

  useEffect(() => {
    api
      .get('/jobs')
      .then((res) => setJobs(res.data.jobs))
      .catch(() => {});
  }, []);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    const valid = Array.from(incoming).filter((f) => /\.(pdf|docx|txt)$/i.test(f.name));
    if (valid.length < incoming.length) {
      showToast('Only PDF, DOCX, and TXT files are supported.', 'error');
    }
    setFiles((prev) => (isStaff ? [...prev, ...valid].slice(0, 100) : valid.slice(0, 1)));
  };

  const handleUpload = async () => {
    if (files.length === 0) return;
    setUploading(true);
    setResults([]);
    try {
      if (isStaff && files.length > 1) {
        const form = new FormData();
        files.forEach((f) => form.append('files', f));
        if (selectedJobId) form.append('jobId', selectedJobId);
        const res = await api.post('/resumes/bulk-upload', form);
        setResults(res.data.results);
        showToast(`Processed ${res.data.count} resumes.`, 'success');
      } else {
        const form = new FormData();
        form.append('file', files[0]);
        if (selectedJobId) form.append('jobId', selectedJobId);
        const res = await api.post('/resumes/upload', form);
        setResults([res.data.resume]);
        showToast(`Parsed ${files[0].name} (${res.data.resume.parseStatus}).`, 'success');
      }
      setFiles([]);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            {isStaff ? 'Upload candidate resumes (up to 100 files)' : 'Upload or update your resume'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Supported formats: PDF, DOCX, and TXT (up to 10 MB per file). Content is validated with magic bytes and hashed to detect duplicates.
          </p>
        </div>

        <div className="max-w-sm">
          <label className="block text-xs font-medium text-slate-700 mb-1">
            Link to job opening (optional)
          </label>
          <select
            value={selectedJobId}
            onChange={(e) => setSelectedJobId(e.target.value)}
            className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md"
          >
            <option value="">Parse only (no job link)</option>
            {jobs.map((j) => (
              <option key={j.id} value={String(j.id)}>
                {j.title}
              </option>
            ))}
          </select>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            addFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={`border-2 border-dashed rounded-lg px-6 py-12 text-center transition-colors cursor-pointer ${
            dragOver ? 'border-slate-900 bg-slate-50' : 'border-slate-300 hover:border-slate-400 bg-slate-50/50'
          }`}
        >
          <Upload className="w-6 h-6 text-slate-500 mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-900">
            Drop {isStaff ? 'resume files' : 'your resume'} here, or click to browse
          </p>
          <p className="text-xs text-slate-500 mt-1">
            PDF, DOCX, or TXT · Bulk batch up to 100 resumes · OCR fallback for scanned PDFs when configured
          </p>
          <input
            ref={inputRef}
            type="file"
            multiple={isStaff}
            accept=".pdf,.docx,.txt"
            onChange={(e) => addFiles(e.target.files)}
            className="hidden"
          />
        </div>

        {files.length > 0 && (
          <div className="space-y-2">
            <p className="text-xs font-medium text-slate-600">Queued files ({files.length})</p>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-md max-h-60 overflow-y-auto">
              {files.map((f, i) => (
                <div key={i} className="px-3.5 py-2.5 flex items-center justify-between text-sm">
                  <span className="flex items-center gap-2 truncate">
                    <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="truncate">{f.name}</span>
                  </span>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono text-slate-500 tabular-nums">
                      {(f.size / 1024).toFixed(1)} KB
                    </span>
                    <button
                      type="button"
                      onClick={() => setFiles((prev) => prev.filter((_, idx) => idx !== i))}
                      className="text-xs text-red-600 hover:underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={handleUpload}
                disabled={uploading}
                className="px-5 py-2 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
              >
                {uploading ? 'Extracting & parsing...' : 'Upload and parse'}
              </button>
            </div>
          </div>
        )}
      </div>

      {results.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-semibold text-slate-900">Extraction results</h3>
            <button
              type="button"
              onClick={() => onNavigate('resume-history')}
              className="text-xs font-medium text-slate-700 underline underline-offset-4 cursor-pointer"
            >
              View processing history
            </button>
          </div>
          <div className="space-y-4">
            {results.map((r, i) => (
              <div key={i} className="border border-slate-200 rounded-md p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    {r.parseStatus === 'failed' || r.parseStatus === 'needs_ocr' ? (
                      <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                    )}
                    <span className="font-medium text-sm text-slate-900">{r.originalFilename}</span>
                  </div>
                  <span className="text-xs font-mono text-slate-600">
                    {formatStatusLabel(r.parseStatus)} · {r.parseMethod}
                  </span>
                </div>
                <p className="text-xs text-slate-600">{r.parseNotes}</p>
                {r.duplicateDetected && (
                  <p className="text-xs font-medium text-amber-700">
                    Duplicate file content detected via SHA-256 checksum.
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ResumeHistoryPage({
  onNavigate,
  onSelectCandidate,
}: {
  onNavigate: (r: PageRoute) => void;
  onSelectCandidate: (candidateId: number) => void;
}) {
  const { showToast } = useToast();
  const [resumes, setResumes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [previewResume, setPreviewResume] = useState<any | null>(null);
  const [suggestionsData, setSuggestionsData] = useState<any | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/resumes');
      setResumes(res.data.resumes);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    load();
  }, [load]);

  const handlePreview = async (resumeId: number) => {
    try {
      setSuggestionsData(null);
      const res = await api.get(`/resumes/${resumeId}`);
      setPreviewResume(res.data.resume);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleDownload = async (r: any) => {
    try {
      const res = await api.get(`/resumes/${r.id}/download`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = r.original_filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  const handleGetSuggestions = async () => {
    if (!previewResume) return;
    setLoadingSuggestions(true);
    try {
      const res = await api.post(`/resumes/${previewResume.id}/suggestions`);
      setSuggestionsData(res.data);
    } catch (err) {
      showToast(extractApiError(err), 'error');
    } finally {
      setLoadingSuggestions(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await api.delete(`/resumes/${deleteTarget.id}`);
      showToast(`Deleted "${deleteTarget.original_filename}".`, 'success');
      setDeleteTarget(null);
      load();
    } catch (err) {
      showToast(extractApiError(err), 'error');
    }
  };

  if (loading) return <LoadingRows count={5} />;
  if (resumes.length === 0) {
    return (
      <EmptyState
        title="No resumes processed yet"
        description="Upload a PDF, DOCX, or TXT resume to inspect extraction details and history."
        actionLabel="Upload resume"
        onAction={() => onNavigate('resume-upload')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium text-slate-500">
                <th className="py-3 px-4">File</th>
                <th className="py-3 px-4">Candidate</th>
                <th className="py-3 px-4">Status &amp; Method</th>
                <th className="py-3 px-4 text-right">Size</th>
                <th className="py-3 px-4 text-right">Uploaded</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {resumes.map((r) => (
                <tr key={r.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900">{r.original_filename}</p>
                    <p className="text-xs text-slate-400 font-mono">{String(r.sha256_hash).slice(0, 12)}...</p>
                  </td>
                  <td className="py-3 px-4">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCandidate(r.candidate_id);
                        onNavigate('candidate-profile');
                      }}
                      className="text-slate-900 font-medium hover:underline cursor-pointer"
                    >
                      {r.full_name}
                    </button>
                    <p className="text-xs text-slate-500">{r.email}</p>
                  </td>
                  <td className="py-3 px-4">
                    <p className="text-xs font-medium text-slate-800">{formatStatusLabel(r.parse_status)}</p>
                    <p className="text-xs text-slate-500">{r.parse_method}</p>
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-600">
                    {(r.file_size_bytes / 1024).toFixed(1)} KB
                  </td>
                  <td className="py-3 px-4 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                    {String(r.created_at).slice(0, 16)}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handlePreview(r.id)}
                        className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                        aria-label={`Preview ${r.original_filename}`}
                      >
                        <Eye className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownload(r)}
                        className="p-1.5 text-slate-500 hover:text-slate-900 rounded cursor-pointer"
                        aria-label={`Download ${r.original_filename}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(r)}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded cursor-pointer"
                        aria-label={`Delete ${r.original_filename}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview & AI Resume Suggestions Modal */}
      {previewResume && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 px-4 py-6">
          <div className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-white border border-slate-200 rounded-lg shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900">{previewResume.original_filename}</h3>
                <p className="text-xs text-slate-500">
                  {previewResume.full_name} · {formatStatusLabel(previewResume.parse_status)} · {previewResume.parse_method}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleGetSuggestions}
                  disabled={loadingSuggestions}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {loadingSuggestions ? 'Analyzing...' : 'AI improvement tips'}
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewResume(null)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
              {suggestionsData && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-semibold text-slate-900">Resume improvement suggestions</p>
                    <span className="text-[11px] font-mono text-slate-500">
                      {suggestionsData.method === 'gemini_ai' ? 'Gemini AI' : 'Rule-based analysis'}
                    </span>
                  </div>
                  <div className="space-y-2">
                    {suggestionsData.suggestions.map((s: any, idx: number) => (
                      <div key={idx} className="text-xs">
                        <span className="font-semibold text-slate-900">{s.area}</span>
                        <span className="text-slate-500"> · {s.priority} priority — </span>
                        <span className="text-slate-700">{s.recommendation}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <p className="text-xs font-semibold text-slate-500 mb-2">Extracted text preview</p>
                <pre className="whitespace-pre-wrap font-mono text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded-md p-4 leading-relaxed">
                  {previewResume.raw_text || 'No extractable text available.'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete resume file"
        description={`Delete "${deleteTarget?.original_filename}" permanently from storage and database records?`}
        confirmLabel="Delete resume"
        destructive
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
