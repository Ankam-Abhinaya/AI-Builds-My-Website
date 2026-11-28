import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Plus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  BusinessInfo,
  UploadedFileCategory,
  UploadedFileRecord,
  WebsiteProject,
} from '../types';
import {
  deleteProjectFileFromStorageAndFirestore,
  downloadUploadedFile,
  isUploadCanceledError,
  updateFirestoreProject,
  uploadProjectFilesToStorage,
} from '../lib/firebaseProjects';
import type { UploadProgressInfo } from '../lib/firebaseProjects';
import { formatFriendlyFirebaseError } from '../lib/firestoreErrors';
import { SafeMediaImage } from './SafeMediaImage';

interface BusinessInfoViewProps {
  project: WebsiteProject;
  existingProjects: WebsiteProject[];
  onProjectUpdated: (project: WebsiteProject) => void;
  onProceedToAnalysis: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function BusinessInfoView({
  project,
  existingProjects,
  onProjectUpdated,
  onProceedToAnalysis,
}: BusinessInfoViewProps) {
  const [form, setForm] = useState<BusinessInfo>(project.businessInfo);
  const [newWebsiteLink, setNewWebsiteLink] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [uploadingCategory, setUploadingCategory] = useState<UploadedFileCategory | null>(null);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [uploadFeedback, setUploadFeedback] = useState<{
    category: UploadedFileCategory;
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [deletingFileId, setDeletingFileId] = useState<string | null>(null);
  const uploadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    setForm(project.businessInfo);
  }, [project.id, project.businessInfo]);

  useEffect(() => {
    uploadAbortRef.current?.abort();
    uploadAbortRef.current = null;
    setNewWebsiteLink('');
    setSavedAt(null);
    setError('');
    setUploadingCategory(null);
    setUploadProgress(null);
    setUploadFeedback(null);
  }, [project.id]);

  const handleSave = async (nextInfo: BusinessInfo = form): Promise<boolean> => {
    setSaving(true);
    setError('');
    try {
      const updated = await updateFirestoreProject(
        project,
        { businessInfo: nextInfo },
        existingProjects
      );
      onProjectUpdated(updated);
      setSavedAt(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
      return true;
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleAddWebsiteLink = () => {
    const trimmed = newWebsiteLink.trim();
    if (!trimmed) return;
    let normalized = trimmed;
    if (!/^https?:\/\//i.test(normalized)) {
      normalized = `https://${normalized}`;
    }
    const next = {
      ...form,
      websiteLinks: [...form.websiteLinks, normalized],
    };
    setForm(next);
    setNewWebsiteLink('');
    void handleSave(next);
  };

  const handleRemoveWebsiteLink = (idx: number) => {
    const next = {
      ...form,
      websiteLinks: form.websiteLinks.filter((_, i) => i !== idx),
    };
    setForm(next);
    void handleSave(next);
  };

  const handleFileUpload = async (
    category: UploadedFileCategory,
    selectedFiles: File[]
  ) => {
    if (selectedFiles.length === 0) return;
    uploadAbortRef.current?.abort();
    const controller = new AbortController();
    uploadAbortRef.current = controller;

    setUploadingCategory(category);
    setUploadProgress({
      percent: 1,
      fileName: selectedFiles[0].name,
      fileIndex: 0,
      totalFiles: selectedFiles.length,
      bytesTransferred: 0,
      totalBytes: selectedFiles.reduce((s, f) => s + f.size, 0),
      phase: 'validating',
    });
    setUploadFeedback(null);
    setError('');

    try {
      const res = await uploadProjectFilesToStorage(
        project.ownerId,
        project,
        category,
        selectedFiles,
        {
          signal: controller.signal,
          onProgress: (progress) => {
            if (!controller.signal.aborted) {
              setUploadProgress(progress);
            }
          },
        }
      );
      onProjectUpdated(res.project);
      const count = res.files.length;
      setUploadFeedback({
        category,
        type: 'success',
        message:
          count === 1
            ? `"${res.files[0].originalName}" uploaded and saved.`
            : `${count} files uploaded and saved.`,
      });
    } catch (err) {
      if (isUploadCanceledError(err) || controller.signal.aborted) {
        setUploadFeedback({
          category,
          type: 'error',
          message: 'Upload canceled. No files were saved.',
        });
      } else {
        const friendly = formatFriendlyFirebaseError(err);
        setUploadFeedback({
          category,
          type: 'error',
          message: friendly,
        });
      }
    } finally {
      if (uploadAbortRef.current === controller) {
        uploadAbortRef.current = null;
      }
      setUploadingCategory(null);
      setUploadProgress(null);
    }
  };

  const handleCancelUpload = () => {
    uploadAbortRef.current?.abort();
  };

  const handleDeleteFile = async (fileId: string, category: UploadedFileCategory) => {
    setError('');
    setDeletingFileId(fileId);
    try {
      const updated = await deleteProjectFileFromStorageAndFirestore(project, fileId);
      onProjectUpdated(updated);
      setUploadFeedback({
        category,
        type: 'success',
        message: 'File removed from project.',
      });
    } catch (err) {
      setUploadFeedback({
        category,
        type: 'error',
        message: formatFriendlyFirebaseError(err),
      });
    } finally {
      setDeletingFileId(null);
    }
  };

  const handleDownloadFile = async (file: UploadedFileRecord) => {
    try {
      await downloadUploadedFile(file);
    } catch (err) {
      setUploadFeedback({
        category: file.category,
        type: 'error',
        message: formatFriendlyFirebaseError(err),
      });
    }
  };

  const renderUploadStatus = (category: UploadedFileCategory) => {
    const isUploadingThis = uploadingCategory === category;
    const feedback =
      uploadFeedback && uploadFeedback.category === category ? uploadFeedback : null;

    return (
      <>
        {isUploadingThis && uploadProgress && (
          <div className="p-3 bg-blue-50/80 border border-blue-200 rounded-lg space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-blue-900 truncate">
                {uploadProgress.phase === 'validating'
                  ? `Validating ${uploadProgress.fileName}...`
                  : uploadProgress.phase === 'saving'
                  ? 'Saving file metadata...'
                  : `Uploading ${uploadProgress.fileName} (${uploadProgress.fileIndex + 1}/${uploadProgress.totalFiles})`}
              </span>
              <span className="font-semibold text-blue-700 tabular-nums shrink-0">
                {uploadProgress.percent}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-150"
                style={{ width: `${uploadProgress.percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-blue-700 tabular-nums">
                {formatBytes(uploadProgress.bytesTransferred)} / {formatBytes(uploadProgress.totalBytes)}
              </span>
              <button
                type="button"
                onClick={handleCancelUpload}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50"
              >
                <X className="w-3 h-3" />
                <span>Cancel Upload</span>
              </button>
            </div>
          </div>
        )}

        {feedback && !isUploadingThis && (
          <div
            className={`px-3 py-2 text-xs rounded-lg border flex items-start justify-between gap-2 ${
              feedback.type === 'success'
                ? 'text-emerald-800 bg-emerald-50 border-emerald-200'
                : 'text-red-700 bg-red-50 border-red-200'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              )}
              <span className="break-words">{feedback.message}</span>
            </div>
            <button
              type="button"
              onClick={() => setUploadFeedback(null)}
              className="opacity-60 hover:opacity-100 shrink-0"
              aria-label="Dismiss message"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </>
    );
  };

  const pdfFiles = project.files.filter((f) => f.category === 'pdf');
  const priceFiles = project.files.filter((f) => f.category === 'pricelist');
  const photoFiles = project.files.filter((f) => f.category === 'photo');

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Business Information & Uploads
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Provide real business details, accessible links, PDFs, price lists, and photos.
          </p>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={() => handleSave()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            {saving ? 'Saving...' : savedAt ? `Saved ${savedAt}` : 'Save Information'}
          </button>
          <button
            type="button"
            onClick={async () => {
              await handleSave();
              onProceedToAnalysis();
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 whitespace-nowrap"
          >
            <span>Analyze with AI</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: Structured Business Profile */}
        <div className="lg:col-span-7 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">
              Core Business Details
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Business Name
                </label>
                <input
                  type="text"
                  value={form.businessName}
                  onChange={(e) => setForm({ ...form, businessName: e.target.value })}
                  placeholder="Exact registered or trading name"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  City
                </label>
                <input
                  type="text"
                  value={form.city}
                  onChange={(e) => setForm({ ...form, city: e.target.value })}
                  placeholder="e.g., Austin, TX"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Business Category
                </label>
                <input
                  type="text"
                  value={form.category}
                  onChange={(e) => setForm({ ...form, category: e.target.value })}
                  placeholder="e.g., Specialty Bakery, Plumbing, Architecture"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="+1 (512) 555-0140"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Business Email
                </label>
                <input
                  type="email"
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="hello@yourbusiness.com"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Street Address
                </label>
                <input
                  type="text"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                  placeholder="123 Main St, Suite 200"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Business Description
              </label>
              <textarea
                rows={4}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder="Describe what your business does, who you serve, and what sets your work apart."
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Opening Hours
                </label>
                <input
                  type="text"
                  value={form.hours}
                  onChange={(e) => setForm({ ...form, hours: e.target.value })}
                  placeholder="Mon-Fri 9:00 AM - 6:00 PM"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Google Business URL
                </label>
                <input
                  type="url"
                  value={form.googleBusinessUrl}
                  onChange={(e) =>
                    setForm({ ...form, googleBusinessUrl: e.target.value })
                  }
                  placeholder="https://maps.google.com/..."
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>
          </div>

          {/* Links & Social Media */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <h2 className="text-base font-semibold text-slate-900">
              Website & Social Media Links
            </h2>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Accessible Website Links for AI Analysis
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={newWebsiteLink}
                  onChange={(e) => setNewWebsiteLink(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddWebsiteLink();
                    }
                  }}
                  placeholder="https://existing-site.com/menu"
                  className="flex-1 px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
                <button
                  type="button"
                  onClick={handleAddWebsiteLink}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>Add Link</span>
                </button>
              </div>
              {form.websiteLinks.length > 0 && (
                <ul className="mt-3 divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {form.websiteLinks.map((link, idx) => (
                    <li
                      key={`${link}-${idx}`}
                      className="px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                    >
                      <span className="font-mono text-slate-700 truncate">{link}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveWebsiteLink(idx)}
                        className="text-slate-400 hover:text-red-600 shrink-0"
                        aria-label="Remove link"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {(
                [
                  ['instagram', 'Instagram URL'],
                  ['facebook', 'Facebook URL'],
                  ['linkedin', 'LinkedIn URL'],
                  ['x', 'X (Twitter) URL'],
                  ['youtube', 'YouTube URL'],
                  ['website', 'Primary Website URL'],
                ] as const
              ).map(([key, label]) => (
                <div key={key}>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    {label}
                  </label>
                  <input
                    type="url"
                    value={form.socialLinks[key] || ''}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        socialLinks: {
                          ...form.socialLinks,
                          [key]: e.target.value,
                        },
                      })
                    }
                    placeholder="https://..."
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              ))}
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Additional Facts & Notes
              </label>
              <textarea
                rows={3}
                value={form.customNotes}
                onChange={(e) => setForm({ ...form, customNotes: e.target.value })}
                placeholder="Any verified certifications, founding year, service areas, or special instructions."
                className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSave()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50"
              >
                <Check className="w-4 h-4" />
                <span>{saving ? 'Saving...' : 'Save Business Profile'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Right: Document & Media Uploads */}
        <div className="lg:col-span-5 space-y-6">
          {/* PDF Documents */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-600" />
                  <span>PDF Documents</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Brochures, company profiles, catalogs (.pdf, max 15 MB)
                </p>
              </div>
              <label
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap ${
                  uploadingCategory !== null
                    ? 'opacity-50 cursor-not-allowed'
                    : 'hover:bg-slate-200 cursor-pointer'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingCategory === 'pdf' ? 'Uploading...' : 'Upload PDF'}</span>
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  multiple
                  className="hidden"
                  disabled={uploadingCategory !== null}
                  onChange={(e) => {
                    const picked = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    void handleFileUpload('pdf', picked);
                  }}
                />
              </label>
            </div>
            {renderUploadStatus('pdf')}
            {pdfFiles.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 border border-dashed border-slate-200 rounded-lg text-center">
                No PDF documents uploaded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {pdfFiles.map((f) => (
                  <li key={f.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{f.originalName}</p>
                      <p className="text-slate-500 tabular-nums">{formatBytes(f.sizeBytes)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleDownloadFile(f)}
                        className="text-slate-400 hover:text-blue-600"
                        title={`Download ${f.originalName}`}
                        aria-label={`Download ${f.originalName}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingFileId === f.id}
                        onClick={() => void handleDeleteFile(f.id, 'pdf')}
                        className="text-slate-400 hover:text-red-600 disabled:opacity-40"
                        aria-label={`Delete ${f.originalName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Price Lists */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 text-blue-600" />
                  <span>Price Lists & Menus</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Service menus or product pricing (.pdf, .csv, .txt, .json)
                </p>
              </div>
              <label
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap ${
                  uploadingCategory !== null
                    ? 'opacity-50 cursor-not-allowed'
                    : 'hover:bg-slate-200 cursor-pointer'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploadingCategory === 'pricelist' ? 'Uploading...' : 'Upload List'}
                </span>
                <input
                  type="file"
                  accept=".pdf,.csv,.txt,.md,.json,application/pdf,text/csv,text/plain,text/markdown,application/json"
                  multiple
                  className="hidden"
                  disabled={uploadingCategory !== null}
                  onChange={(e) => {
                    const picked = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    void handleFileUpload('pricelist', picked);
                  }}
                />
              </label>
            </div>
            {renderUploadStatus('pricelist')}
            {priceFiles.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 border border-dashed border-slate-200 rounded-lg text-center">
                No price lists uploaded yet.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {priceFiles.map((f) => (
                  <li key={f.id} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-slate-800 truncate">{f.originalName}</p>
                      <p className="text-slate-500 tabular-nums">{formatBytes(f.sizeBytes)}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleDownloadFile(f)}
                        className="text-slate-400 hover:text-blue-600"
                        title={`Download ${f.originalName}`}
                        aria-label={`Download ${f.originalName}`}
                      >
                        <Download className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={deletingFileId === f.id}
                        onClick={() => void handleDeleteFile(f.id, 'pricelist')}
                        className="text-slate-400 hover:text-red-600 disabled:opacity-40"
                        aria-label={`Delete ${f.originalName}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Business Photos */}
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-blue-600" />
                  <span>Business Photos</span>
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Real storefront, team, or product photos (.jpg, .png, .webp)
                </p>
              </div>
              <label
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 border border-slate-200 rounded-lg whitespace-nowrap ${
                  uploadingCategory !== null
                    ? 'opacity-50 cursor-not-allowed'
                    : 'hover:bg-slate-200 cursor-pointer'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{uploadingCategory === 'photo' ? 'Uploading...' : 'Upload Photos'}</span>
                <input
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  multiple
                  className="hidden"
                  disabled={uploadingCategory !== null}
                  onChange={(e) => {
                    const picked = e.target.files ? Array.from(e.target.files) : [];
                    e.target.value = '';
                    void handleFileUpload('photo', picked);
                  }}
                />
              </label>
            </div>
            {renderUploadStatus('photo')}
            {photoFiles.length === 0 ? (
              <p className="text-xs text-slate-500 py-3 border border-dashed border-slate-200 rounded-lg text-center">
                No business photos uploaded yet.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {photoFiles.map((f) => (
                  <div
                    key={f.id}
                    className="relative group rounded-lg border border-slate-200 overflow-hidden bg-slate-50"
                  >
                    <div className="aspect-[4/3] w-full overflow-hidden">
                      <SafeMediaImage
                        src={f.url}
                        alt={f.originalName}
                        isPublic={project.status === 'published'}
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate text-slate-700">{f.originalName}</span>
                      <button
                        type="button"
                        disabled={deletingFileId === f.id}
                        onClick={() => void handleDeleteFile(f.id, 'photo')}
                        className="text-slate-400 hover:text-red-600 shrink-0 disabled:opacity-40"
                        aria-label={`Delete ${f.originalName}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
