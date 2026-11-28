import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Loader2,
  Maximize2,
  Monitor,
  Palette,
  Plus,
  RefreshCw,
  Smartphone,
  Tablet,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  FontPairId,
  ThemePresetId,
  WebsiteContent,
  WebsiteProject,
  WebsiteSectionId,
} from '../types';
import {
  generateWebsiteAiApi,
  regenerateSectionAiApi,
} from '../lib/api';
import {
  isUploadCanceledError,
  publishFirestoreProject,
  updateFirestoreProject,
  uploadProjectFilesToStorage,
} from '../lib/firebaseProjects';
import type { UploadProgressInfo } from '../lib/firebaseProjects';
import { formatFriendlyFirebaseError } from '../lib/firestoreErrors';
import { WebsiteRenderer } from './WebsiteRenderer';

interface WebsiteEditorViewProps {
  project: WebsiteProject;
  existingProjects: WebsiteProject[];
  onProjectUpdated: (project: WebsiteProject) => void;
  onOpenPublishView: () => void;
}

const SECTION_LABELS: Record<WebsiteSectionId, string> = {
  hero: 'Homepage Hero',
  about: 'About Us',
  services: 'Services',
  products: 'Products',
  gallery: 'Gallery',
  contact: 'Contact Us',
};

const THEME_SWATCHES: Record<
  ThemePresetId,
  { primaryColor: string; backgroundColor: string; surfaceColor: string; textColor: string; label: string }
> = {
  'studio-light': {
    label: 'Studio Light',
    primaryColor: '#2563EB',
    backgroundColor: '#FFFFFF',
    surfaceColor: '#F8FAFC',
    textColor: '#0F172A',
  },
  'editorial-warm': {
    label: 'Editorial Warm',
    primaryColor: '#B45309',
    backgroundColor: '#FAF8F5',
    surfaceColor: '#F3EFEA',
    textColor: '#1C1917',
  },
  'slate-executive': {
    label: 'Slate Executive',
    primaryColor: '#0EA5E9',
    backgroundColor: '#0F172A',
    surfaceColor: '#1E293B',
    textColor: '#F8FAFC',
  },
  'botanical-sage': {
    label: 'Botanical Sage',
    primaryColor: '#15803D',
    backgroundColor: '#F9FBF9',
    surfaceColor: '#EFF5F0',
    textColor: '#14261C',
  },
  'cobalt-modern': {
    label: 'Cobalt Modern',
    primaryColor: '#1D4ED8',
    backgroundColor: '#F8FAFC',
    surfaceColor: '#FFFFFF',
    textColor: '#0F172A',
  },
};

export function WebsiteEditorView({
  project,
  existingProjects,
  onProjectUpdated,
  onOpenPublishView,
}: WebsiteEditorViewProps) {
  const [draft, setDraft] = useState<WebsiteContent | null>(project.website);
  const [selectedSection, setSelectedSection] = useState<WebsiteSectionId>('hero');
  const [inspectorTab, setInspectorTab] = useState<'content' | 'theme' | 'ai'>('content');
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [fullscreenPreview, setFullscreenPreview] = useState(false);

  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveError, setSaveError] = useState('');
  const [regenInstruction, setRegenInstruction] = useState('');
  const [regenerating, setRegenerating] = useState(false);
  const [generatingInitial, setGeneratingInitial] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoUploadProgress, setPhotoUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [photoUploadSuccess, setPhotoUploadSuccess] = useState('');

  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ project: WebsiteProject; website: WebsiteContent } | null>(null);
  const latestProjectRef = useRef(project);
  const photoUploadAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    latestProjectRef.current = project;
  }, [project]);

  useEffect(() => {
    photoUploadAbortRef.current?.abort();
    photoUploadAbortRef.current = null;
    if (saveTimerRef.current && pendingSaveRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      const pending = pendingSaveRef.current;
      pendingSaveRef.current = null;
      void updateFirestoreProject(pending.project, { website: pending.website }).catch(() => {});
    }
    latestProjectRef.current = project;
    setDraft(project.website);
    setSelectedSection('hero');
    setRegenInstruction('');
    setSaveError('');
    setSaveState('saved');
    setUploadingPhoto(false);
    setPhotoUploadProgress(null);
    setPhotoUploadSuccess('');
  }, [project.id]);

  // Keep draft synced when Firestore snapshot or AI updates website
  useEffect(() => {
    if (project.website && !saveTimerRef.current) {
      setDraft(project.website);
    }
  }, [project.website]);

  const scheduleAutoSave = (nextWebsite: WebsiteContent) => {
    setDraft(nextWebsite);
    setSaveState('saving');
    setSaveError('');
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    const targetProject = latestProjectRef.current;
    pendingSaveRef.current = { project: targetProject, website: nextWebsite };
    saveTimerRef.current = window.setTimeout(async () => {
      saveTimerRef.current = null;
      pendingSaveRef.current = null;
      try {
        const updated = await updateFirestoreProject(
          targetProject,
          { website: nextWebsite },
          existingProjects
        );
        if (latestProjectRef.current.id === targetProject.id) {
          onProjectUpdated(updated);
          setSaveState('saved');
        }
      } catch (err) {
        if (latestProjectRef.current.id === targetProject.id) {
          setSaveState('error');
          setSaveError(formatFriendlyFirebaseError(err));
        }
      }
    }, 650);
  };

  const handleGenerateInitial = async () => {
    setGeneratingInitial(true);
    setSaveError('');
    try {
      const res = await generateWebsiteAiApi(project, 'studio-light', 'jakarta-dm');
      const updated = await updateFirestoreProject(
        project,
        { website: res.website },
        existingProjects
      );
      setDraft(updated.website);
      onProjectUpdated(updated);
    } catch (err) {
      setSaveError(formatFriendlyFirebaseError(err));
    } finally {
      setGeneratingInitial(false);
    }
  };

  const handleRegenerateSection = async () => {
    if (!draft) return;
    setRegenerating(true);
    setSaveError('');
    try {
      const projectWithDraft: WebsiteProject = { ...project, website: draft };
      const res = await regenerateSectionAiApi(
        projectWithDraft,
        selectedSection,
        regenInstruction
      );
      const updated = await updateFirestoreProject(
        project,
        { website: res.website },
        existingProjects
      );
      setDraft(updated.website);
      onProjectUpdated(updated);
      setRegenInstruction('');
    } catch (err) {
      setSaveError(formatFriendlyFirebaseError(err));
    } finally {
      setRegenerating(false);
    }
  };

  const handlePublishNow = async () => {
    if (!draft) return;
    setPublishing(true);
    setSaveError('');
    try {
      let projectToPublish = project;
      if (saveTimerRef.current) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        pendingSaveRef.current = null;
      }
      projectToPublish = await updateFirestoreProject(
        project,
        { website: draft },
        existingProjects
      );
      const published = await publishFirestoreProject(
        projectToPublish,
        undefined,
        existingProjects
      );
      onProjectUpdated(published);
      onOpenPublishView();
    } catch (err) {
      setSaveError(formatFriendlyFirebaseError(err));
    } finally {
      setPublishing(false);
    }
  };

  const handleInlinePhotoUpload = async (
    pickedFiles: File[],
    onPicked: (url: string) => void
  ) => {
    if (pickedFiles.length === 0) return;
    photoUploadAbortRef.current?.abort();
    const controller = new AbortController();
    photoUploadAbortRef.current = controller;

    setUploadingPhoto(true);
    setPhotoUploadProgress({
      percent: 1,
      fileName: pickedFiles[0].name,
      fileIndex: 0,
      totalFiles: pickedFiles.length,
      bytesTransferred: 0,
      totalBytes: pickedFiles.reduce((s, f) => s + f.size, 0),
      phase: 'validating',
    });
    setPhotoUploadSuccess('');
    setSaveError('');

    try {
      const res = await uploadProjectFilesToStorage(
        project.ownerId,
        project,
        'photo',
        pickedFiles,
        {
          signal: controller.signal,
          onProgress: (p) => {
            if (!controller.signal.aborted) {
              setPhotoUploadProgress(p);
            }
          },
        }
      );
      onProjectUpdated(res.project);
      if (res.files[0]) {
        onPicked(res.files[0].url);
        setPhotoUploadSuccess(`Uploaded "${res.files[0].originalName}".`);
      }
    } catch (err) {
      if (isUploadCanceledError(err) || controller.signal.aborted) {
        setSaveError('Photo upload canceled.');
      } else {
        setSaveError(formatFriendlyFirebaseError(err));
      }
    } finally {
      if (photoUploadAbortRef.current === controller) {
        photoUploadAbortRef.current = null;
      }
      setUploadingPhoto(false);
      setPhotoUploadProgress(null);
    }
  };

  const moveSection = (sectionId: WebsiteSectionId, dir: -1 | 1) => {
    if (!draft) return;
    const order = [...draft.sectionOrder];
    const idx = order.indexOf(sectionId);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= order.length) return;
    [order[idx], order[nextIdx]] = [order[nextIdx], order[idx]];
    scheduleAutoSave({ ...draft, sectionOrder: order });
  };

  const toggleSectionVisibility = (sectionId: WebsiteSectionId) => {
    if (!draft) return;
    const updated = structuredClone(draft);
    updated[sectionId].visible = !updated[sectionId].visible;
    scheduleAutoSave(updated);
  };

  if (!draft) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-xl mx-auto">
        <h1 className="text-xl font-bold text-slate-900">Website Editor</h1>
        <p className="mt-2 text-sm text-slate-600">
          This project does not have a generated website yet. Generate one directly from your business profile and uploaded assets.
        </p>
        {saveError && (
          <p className="mt-3 text-sm text-red-600">{saveError}</p>
        )}
        <button
          type="button"
          disabled={generatingInitial}
          onClick={handleGenerateInitial}
          className="mt-6 inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
        >
          {generatingInitial && <Loader2 className="w-4 h-4 animate-spin" />}
          <span>{generatingInitial ? 'Generating Website...' : 'Generate Website Now'}</span>
        </button>
      </div>
    );
  }

  const uploadedPhotos = project.files.filter((f) => f.category === 'photo');

  const previewWidthClass =
    viewport === 'mobile'
      ? 'max-w-[390px]'
      : viewport === 'tablet'
      ? 'max-w-[768px]'
      : 'max-w-full';

  return (
    <div className="space-y-4">
      {/* Studio Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <h1 className="text-base font-bold text-slate-900 whitespace-nowrap">
            Website Editor
          </h1>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {saveState === 'saving'
              ? 'Saving changes...'
              : saveState === 'error'
              ? 'Save error'
              : 'All changes saved'}
          </span>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setViewport('desktop')}
            aria-label="Desktop view"
            className={`p-1.5 rounded-md ${
              viewport === 'desktop' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <Monitor className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewport('tablet')}
            aria-label="Tablet view"
            className={`p-1.5 rounded-md ${
              viewport === 'tablet' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <Tablet className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setViewport('mobile')}
            aria-label="Mobile view"
            className={`p-1.5 rounded-md ${
              viewport === 'mobile' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'
            }`}
          >
            <Smartphone className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setFullscreenPreview(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>Preview</span>
          </button>
          <button
            type="button"
            disabled={publishing}
            onClick={handlePublishNow}
            className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
          >
            <span>
              {publishing
                ? 'Publishing...'
                : project.status === 'published'
                ? 'Publish Updates'
                : 'Publish Website'}
            </span>
          </button>
        </div>
      </div>

      {saveError && (
        <div className="px-4 py-2.5 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg flex items-center justify-between gap-2">
          <span>{saveError}</span>
          <button
            type="button"
            onClick={() => setSaveError('')}
            className="text-red-500 hover:text-red-700 shrink-0"
            aria-label="Dismiss error"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {uploadingPhoto && photoUploadProgress && (
        <div className="px-4 py-2.5 text-xs bg-blue-50 border border-blue-200 rounded-lg flex items-center justify-between gap-4">
          <div className="flex-1 min-w-0 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-blue-900 truncate">
                Uploading {photoUploadProgress.fileName}...
              </span>
              <span className="font-semibold text-blue-700 tabular-nums">
                {photoUploadProgress.percent}%
              </span>
            </div>
            <div className="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-600 transition-all duration-150"
                style={{ width: `${photoUploadProgress.percent}%` }}
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => photoUploadAbortRef.current?.abort()}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-red-700 bg-white border border-red-200 rounded-md hover:bg-red-50 shrink-0"
          >
            <X className="w-3 h-3" />
            <span>Cancel Upload</span>
          </button>
        </div>
      )}

      {photoUploadSuccess && !uploadingPhoto && (
        <div className="px-4 py-2.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg flex items-center justify-between gap-2">
          <span>{photoUploadSuccess}</span>
          <button
            type="button"
            onClick={() => setPhotoUploadSuccess('')}
            className="text-emerald-600 hover:text-emerald-800 shrink-0"
            aria-label="Dismiss message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {draft.aiNotices && draft.aiNotices.length > 0 && (
        <div className="px-4 py-3 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg space-y-1">
          <div className="font-semibold">AI Completeness Notes</div>
          <ul className="list-disc pl-4 space-y-0.5">
            {draft.aiNotices.map((n, i) => (
              <li key={i}>{n}</li>
            ))}
          </ul>
        </div>
      )}

      {/* Split Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Inspector */}
        <div className="xl:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-2 border-b border-slate-200 grid grid-cols-3 gap-1 bg-slate-50">
            {(
              [
                ['content', 'Sections'],
                ['theme', 'Colors & Layout'],
                ['ai', 'AI Regenerate'],
              ] as const
            ).map(([tabId, label]) => (
              <button
                key={tabId}
                type="button"
                onClick={() => setInspectorTab(tabId)}
                className={`py-1.5 px-2 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                  inspectorTab === tabId
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="p-5 space-y-6 max-h-[75vh] overflow-y-auto">
            {inspectorTab === 'content' && (
              <>
                {/* Section Selector & Ordering */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500">
                    Website Sections
                  </div>
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {draft.sectionOrder.map((secId, idx) => {
                      const isVisible = draft[secId].visible;
                      const active = selectedSection === secId;
                      return (
                        <div
                          key={secId}
                          className={`px-3 py-2 flex items-center justify-between gap-2 ${
                            active ? 'bg-blue-50/60' : 'bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => setSelectedSection(secId)}
                            className={`text-left text-xs font-semibold flex-1 truncate ${
                              active ? 'text-blue-700' : 'text-slate-800'
                            }`}
                          >
                            {SECTION_LABELS[secId]}
                          </button>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => moveSection(secId, -1)}
                              disabled={idx === 0}
                              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                              aria-label="Move up"
                            >
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveSection(secId, 1)}
                              disabled={idx === draft.sectionOrder.length - 1}
                              className="p-1 text-slate-400 hover:text-slate-700 disabled:opacity-30"
                              aria-label="Move down"
                            >
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleSectionVisibility(secId)}
                              className="p-1 text-slate-400 hover:text-slate-700"
                              aria-label={isVisible ? 'Hide section' : 'Show section'}
                            >
                              {isVisible ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5 text-slate-300" />
                              )}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Active Section Fields */}
                <div className="pt-4 border-t border-slate-200 space-y-4">
                  <div className="text-sm font-bold text-slate-900">
                    Edit {SECTION_LABELS[selectedSection]}
                  </div>

                  {selectedSection === 'hero' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Site Brand Title
                        </label>
                        <input
                          type="text"
                          value={draft.siteTitle}
                          onChange={(e) =>
                            scheduleAutoSave({ ...draft, siteTitle: e.target.value })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Eyebrow / City Label
                        </label>
                        <input
                          type="text"
                          value={draft.hero.eyebrow}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              hero: { ...draft.hero, eyebrow: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Headline
                        </label>
                        <input
                          type="text"
                          value={draft.hero.headline}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              hero: { ...draft.hero, headline: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Subheadline
                        </label>
                        <textarea
                          rows={3}
                          value={draft.hero.subheadline}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              hero: { ...draft.hero, subheadline: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Primary Button Text
                        </label>
                        <input
                          type="text"
                          value={draft.hero.ctaLabel}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              hero: { ...draft.hero, ctaLabel: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-xs font-medium text-slate-700">
                            Hero Photo
                          </label>
                          <label
                            className={`text-xs text-blue-600 font-medium inline-flex items-center gap-1 ${
                              uploadingPhoto ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:underline'
                            }`}
                          >
                            <Upload className="w-3 h-3" />
                            <span>
                              {uploadingPhoto && photoUploadProgress
                                ? `Uploading ${photoUploadProgress.percent}%`
                                : uploadingPhoto
                                ? 'Uploading...'
                                : 'Upload'}
                            </span>
                            <input
                              type="file"
                              accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                              disabled={uploadingPhoto}
                              className="hidden"
                              onChange={(e) => {
                                const picked = e.target.files ? Array.from(e.target.files) : [];
                                e.target.value = '';
                                void handleInlinePhotoUpload(picked, (url) =>
                                  scheduleAutoSave({
                                    ...draft,
                                    hero: { ...draft.hero, imageUrl: url },
                                  })
                                );
                              }}
                            />
                          </label>
                        </div>
                        <select
                          value={draft.hero.imageUrl || ''}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              hero: { ...draft.hero, imageUrl: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="">No image</option>
                          {uploadedPhotos.map((p) => (
                            <option key={p.id} value={p.url}>
                              {p.originalName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {selectedSection === 'about' && (
                    <div className="space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Section Title
                        </label>
                        <input
                          type="text"
                          value={draft.about.title}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              about: { ...draft.about, title: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Subtitle
                        </label>
                        <input
                          type="text"
                          value={draft.about.subtitle}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              about: { ...draft.about, subtitle: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Story / Body
                        </label>
                        <textarea
                          rows={5}
                          value={draft.about.body}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              about: { ...draft.about, body: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          About Photo
                        </label>
                        <select
                          value={draft.about.imageUrl || ''}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              about: { ...draft.about, imageUrl: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                        >
                          <option value="">No image</option>
                          {uploadedPhotos.map((p) => (
                            <option key={p.id} value={p.url}>
                              {p.originalName}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  {selectedSection === 'services' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Section Title
                        </label>
                        <input
                          type="text"
                          value={draft.services.title}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              services: { ...draft.services, title: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Subtitle
                        </label>
                        <input
                          type="text"
                          value={draft.services.subtitle}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              services: { ...draft.services, subtitle: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">
                            Services ({draft.services.items.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              scheduleAutoSave({
                                ...draft,
                                services: {
                                  ...draft.services,
                                  visible: true,
                                  items: [
                                    ...draft.services.items,
                                    {
                                      id: `srv_${Date.now()}`,
                                      title: 'New Service',
                                      description: 'Describe this service.',
                                      price: '',
                                    },
                                  ],
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Service</span>
                          </button>
                        </div>
                        {draft.services.items.map((item, idx) => (
                          <div key={item.id} className="p-3 border border-slate-200 rounded-lg space-y-2 bg-slate-50">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                type="text"
                                value={item.title}
                                onChange={(e) => {
                                  const items = [...draft.services.items];
                                  items[idx] = { ...item, title: e.target.value };
                                  scheduleAutoSave({
                                    ...draft,
                                    services: { ...draft.services, items },
                                  });
                                }}
                                className="flex-1 px-2.5 py-1 text-sm font-medium bg-white border border-slate-200 rounded"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const items = draft.services.items.filter((_, i) => i !== idx);
                                  scheduleAutoSave({
                                    ...draft,
                                    services: { ...draft.services, items },
                                  });
                                }}
                                className="text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              value={item.description}
                              onChange={(e) => {
                                const items = [...draft.services.items];
                                items[idx] = { ...item, description: e.target.value };
                                scheduleAutoSave({
                                  ...draft,
                                  services: { ...draft.services, items },
                                });
                              }}
                              className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                placeholder="Price"
                                value={item.price || ''}
                                onChange={(e) => {
                                  const items = [...draft.services.items];
                                  items[idx] = { ...item, price: e.target.value };
                                  scheduleAutoSave({
                                    ...draft,
                                    services: { ...draft.services, items },
                                  });
                                }}
                                className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                              />
                              <input
                                type="text"
                                placeholder="Duration"
                                value={item.duration || ''}
                                onChange={(e) => {
                                  const items = [...draft.services.items];
                                  items[idx] = { ...item, duration: e.target.value };
                                  scheduleAutoSave({
                                    ...draft,
                                    services: { ...draft.services, items },
                                  });
                                }}
                                className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedSection === 'products' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Section Title
                        </label>
                        <input
                          type="text"
                          value={draft.products.title}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              products: { ...draft.products, title: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-slate-700">
                            Products ({draft.products.items.length})
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              scheduleAutoSave({
                                ...draft,
                                products: {
                                  ...draft.products,
                                  visible: true,
                                  items: [
                                    ...draft.products.items,
                                    {
                                      id: `prd_${Date.now()}`,
                                      name: 'New Product',
                                      description: 'Product description.',
                                      price: '',
                                    },
                                  ],
                                },
                              })
                            }
                            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Add Product</span>
                          </button>
                        </div>
                        {draft.products.items.map((item, idx) => (
                          <div key={item.id} className="p-3 border border-slate-200 rounded-lg space-y-2 bg-slate-50">
                            <div className="flex items-center justify-between gap-2">
                              <input
                                type="text"
                                value={item.name}
                                onChange={(e) => {
                                  const items = [...draft.products.items];
                                  items[idx] = { ...item, name: e.target.value };
                                  scheduleAutoSave({
                                    ...draft,
                                    products: { ...draft.products, items },
                                  });
                                }}
                                className="flex-1 px-2.5 py-1 text-sm font-medium bg-white border border-slate-200 rounded"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const items = draft.products.items.filter((_, i) => i !== idx);
                                  scheduleAutoSave({
                                    ...draft,
                                    products: { ...draft.products, items },
                                  });
                                }}
                                className="text-slate-400 hover:text-red-600"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <textarea
                              rows={2}
                              value={item.description}
                              onChange={(e) => {
                                const items = [...draft.products.items];
                                items[idx] = { ...item, description: e.target.value };
                                scheduleAutoSave({
                                  ...draft,
                                  products: { ...draft.products, items },
                                });
                              }}
                              className="w-full px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                            />
                            <div className="grid grid-cols-2 gap-2">
                              <input
                                type="text"
                                placeholder="Price"
                                value={item.price || ''}
                                onChange={(e) => {
                                  const items = [...draft.products.items];
                                  items[idx] = { ...item, price: e.target.value };
                                  scheduleAutoSave({
                                    ...draft,
                                    products: { ...draft.products, items },
                                  });
                                }}
                                className="px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                              />
                              <select
                                value={item.imageUrl || ''}
                                onChange={(e) => {
                                  const items = [...draft.products.items];
                                  items[idx] = { ...item, imageUrl: e.target.value };
                                  scheduleAutoSave({
                                    ...draft,
                                    products: { ...draft.products, items },
                                  });
                                }}
                                className="px-2 py-1 text-xs bg-white border border-slate-200 rounded"
                              >
                                <option value="">No photo</option>
                                {uploadedPhotos.map((p) => (
                                  <option key={p.id} value={p.url}>
                                    {p.originalName}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedSection === 'gallery' && (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Section Title
                        </label>
                        <input
                          type="text"
                          value={draft.gallery.title}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              gallery: { ...draft.gallery, title: e.target.value },
                            })
                          }
                          className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                        />
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Photos ({draft.gallery.items.length})
                        </span>
                        <label
                          className={`inline-flex items-center gap-1 text-xs font-semibold text-blue-600 ${
                            uploadingPhoto ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:underline'
                          }`}
                        >
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {uploadingPhoto && photoUploadProgress
                              ? `Uploading ${photoUploadProgress.percent}%`
                              : uploadingPhoto
                              ? 'Uploading...'
                              : 'Upload Photo'}
                          </span>
                          <input
                            type="file"
                            accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                            disabled={uploadingPhoto}
                            className="hidden"
                            onChange={(e) => {
                              const picked = e.target.files ? Array.from(e.target.files) : [];
                              e.target.value = '';
                              void handleInlinePhotoUpload(picked, (url) =>
                                scheduleAutoSave({
                                  ...draft,
                                  gallery: {
                                    ...draft.gallery,
                                    visible: true,
                                    items: [
                                      ...draft.gallery.items,
                                      {
                                        id: `gal_${Date.now()}`,
                                        imageUrl: url,
                                        caption: 'Business photo',
                                        alt: 'Business photo',
                                      },
                                    ],
                                  },
                                })
                              );
                            }}
                          />
                        </label>
                      </div>
                      {draft.gallery.items.map((item, idx) => (
                        <div key={item.id} className="p-2.5 border border-slate-200 rounded-lg space-y-2 bg-slate-50">
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={item.caption}
                              onChange={(e) => {
                                const items = [...draft.gallery.items];
                                items[idx] = { ...item, caption: e.target.value, alt: e.target.value };
                                scheduleAutoSave({
                                  ...draft,
                                  gallery: { ...draft.gallery, items },
                                });
                              }}
                              placeholder="Caption"
                              className="flex-1 px-2.5 py-1 text-xs bg-white border border-slate-200 rounded"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const items = draft.gallery.items.filter((_, i) => i !== idx);
                                scheduleAutoSave({
                                  ...draft,
                                  gallery: { ...draft.gallery, items },
                                });
                              }}
                              className="text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {selectedSection === 'contact' && (
                    <div className="space-y-3">
                      {(
                        [
                          ['title', 'Section Title'],
                          ['subtitle', 'Subtitle'],
                          ['phone', 'Phone'],
                          ['email', 'Email'],
                          ['address', 'Address / City'],
                          ['hours', 'Opening Hours'],
                          ['googleBusinessUrl', 'Google Business URL'],
                        ] as const
                      ).map(([key, label]) => (
                        <div key={key}>
                          <label className="block text-xs font-medium text-slate-700 mb-1">
                            {label}
                          </label>
                          <input
                            type="text"
                            value={draft.contact[key]}
                            onChange={(e) =>
                              scheduleAutoSave({
                                ...draft,
                                contact: { ...draft.contact, [key]: e.target.value },
                              })
                            }
                            className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg"
                          />
                        </div>
                      ))}
                      <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-1">
                        <input
                          type="checkbox"
                          checked={draft.contact.showInquiryForm}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              contact: {
                                ...draft.contact,
                                showInquiryForm: e.target.checked,
                              },
                            })
                          }
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>Show visitor contact inquiry form</span>
                      </label>
                    </div>
                  )}
                </div>
              </>
            )}

            {inspectorTab === 'theme' && (
              <div className="space-y-5">
                <div>
                  <div className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5">
                    <Palette className="w-3.5 h-3.5" />
                    <span>Color Presets</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {(Object.keys(THEME_SWATCHES) as ThemePresetId[]).map((presetId) => {
                      const swatch = THEME_SWATCHES[presetId];
                      const active = draft.theme.presetId === presetId;
                      return (
                        <button
                          key={presetId}
                          type="button"
                          onClick={() =>
                            scheduleAutoSave({
                              ...draft,
                              theme: {
                                ...draft.theme,
                                presetId,
                                primaryColor: swatch.primaryColor,
                                backgroundColor: swatch.backgroundColor,
                                surfaceColor: swatch.surfaceColor,
                                textColor: swatch.textColor,
                              },
                            })
                          }
                          className={`px-3 py-2 rounded-lg border text-left flex items-center justify-between ${
                            active ? 'border-blue-600 bg-blue-50/50' : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <span className="text-xs font-semibold text-slate-800">
                            {swatch.label}
                          </span>
                          <span className="flex items-center gap-1">
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-slate-300"
                              style={{ backgroundColor: swatch.backgroundColor }}
                            />
                            <span
                              className="w-3.5 h-3.5 rounded-full border border-slate-300"
                              style={{ backgroundColor: swatch.primaryColor }}
                            />
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
                  {(
                    [
                      ['primaryColor', 'Accent Color'],
                      ['backgroundColor', 'Page Background'],
                      ['surfaceColor', 'Card Surface'],
                      ['textColor', 'Text Color'],
                    ] as const
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        {label}
                      </label>
                      <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-2 py-1">
                        <input
                          type="color"
                          value={draft.theme[key]}
                          onChange={(e) =>
                            scheduleAutoSave({
                              ...draft,
                              theme: { ...draft.theme, [key]: e.target.value },
                            })
                          }
                          className="w-6 h-6 rounded cursor-pointer border-0 p-0"
                        />
                        <span className="font-mono text-xs text-slate-600">
                          {draft.theme[key]}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-3 pt-2 border-t border-slate-200">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Typography Pairing
                    </label>
                    <select
                      value={draft.theme.fontPair}
                      onChange={(e) =>
                        scheduleAutoSave({
                          ...draft,
                          theme: {
                            ...draft.theme,
                            fontPair: e.target.value as FontPairId,
                          },
                        })
                      }
                      className="w-full px-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-white"
                    >
                      <option value="jakarta-dm">Plus Jakarta Sans + DM Sans</option>
                      <option value="fraunces-jakarta">Fraunces Serif + Jakarta</option>
                      <option value="outfit-manrope">Outfit + Manrope</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Hero Layout
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['split', 'centered'] as const).map((layout) => (
                        <button
                          key={layout}
                          type="button"
                          onClick={() =>
                            scheduleAutoSave({
                              ...draft,
                              theme: { ...draft.theme, heroLayout: layout },
                            })
                          }
                          className={`py-1.5 text-xs font-medium rounded-lg border capitalize ${
                            draft.theme.heroLayout === layout
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          {layout}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Services Layout
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      {(['grid', 'list'] as const).map((layout) => (
                        <button
                          key={layout}
                          type="button"
                          onClick={() =>
                            scheduleAutoSave({
                              ...draft,
                              theme: { ...draft.theme, cardsLayout: layout },
                            })
                          }
                          className={`py-1.5 text-xs font-medium rounded-lg border capitalize ${
                            draft.theme.cardsLayout === layout
                              ? 'border-blue-600 bg-blue-50 text-blue-700'
                              : 'border-slate-200 text-slate-700'
                          }`}
                        >
                          {layout}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {inspectorTab === 'ai' && (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Section to Regenerate
                  </label>
                  <select
                    value={selectedSection}
                    onChange={(e) =>
                      setSelectedSection(e.target.value as WebsiteSectionId)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {(Object.keys(SECTION_LABELS) as WebsiteSectionId[]).map((id) => (
                      <option key={id} value={id}>
                        {SECTION_LABELS[id]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Guidance for AI (optional)
                  </label>
                  <textarea
                    rows={4}
                    value={regenInstruction}
                    onChange={(e) => setRegenInstruction(e.target.value)}
                    placeholder="e.g., Make the headline more concise and emphasize local same-day appointments."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>

                <button
                  type="button"
                  disabled={regenerating}
                  onClick={handleRegenerateSection}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {regenerating ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <RefreshCw className="w-4 h-4" />
                  )}
                  <span>
                    {regenerating
                      ? 'Regenerating Section...'
                      : `Regenerate ${SECTION_LABELS[selectedSection]}`}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Live Preview Canvas */}
        <div className="xl:col-span-8 bg-slate-100 border border-slate-200 rounded-xl p-4 flex justify-center overflow-x-auto">
          <div
            className={`w-full ${previewWidthClass} bg-white border border-slate-200 rounded-lg overflow-hidden shadow-xs transition-all`}
          >
            <WebsiteRenderer
              website={draft}
              socialLinks={project.businessInfo.socialLinks}
              isPublic={false}
              editable={true}
              selectedSection={selectedSection}
              onSelectSection={(sec) => {
                setSelectedSection(sec);
                setInspectorTab('content');
              }}
            />
          </div>
        </div>
      </div>

      {/* Fullscreen Preview Modal */}
      {fullscreenPreview && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex flex-col">
          <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">
              Preview: {draft.siteTitle}
            </span>
            <button
              type="button"
              onClick={() => setFullscreenPreview(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              Close Preview
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-white">
            <WebsiteRenderer
              website={draft}
              socialLinks={project.businessInfo.socialLinks}
              isPublic={false}
              editable={false}
            />
          </div>
        </div>
      )}
    </div>
  );
}
