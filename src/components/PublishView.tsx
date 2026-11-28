import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Inbox,
  RefreshCw,
} from 'lucide-react';
import type { WebsiteProject } from '../types';
import {
  publishFirestoreProject,
  unpublishFirestoreProject,
  updateFirestoreProject,
} from '../lib/firebaseProjects';
import { formatFriendlyFirebaseError } from '../lib/firestoreErrors';
import { WebsiteRenderer } from './WebsiteRenderer';

interface PublishViewProps {
  project: WebsiteProject;
  existingProjects: WebsiteProject[];
  onProjectUpdated: (project: WebsiteProject) => void;
  onOpenPublicSite: (slug: string) => void;
}

export function PublishView({
  project,
  existingProjects,
  onProjectUpdated,
  onOpenPublicSite,
}: PublishViewProps) {
  const [slugInput, setSlugInput] = useState(project.slug);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setSlugInput(project.slug);
    setError('');
    setCopied(false);
    setShowPreview(false);
  }, [project.id, project.slug]);

  const publicUrl = `${window.location.origin}/site/${project.slug}`;

  const handleSaveSlug = async () => {
    setBusy(true);
    setError('');
    try {
      const updated = await updateFirestoreProject(
        project,
        { slug: slugInput },
        existingProjects
      );
      onProjectUpdated(updated);
      setSlugInput(updated.slug);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    } finally {
      setBusy(false);
    }
  };

  const handlePublish = async () => {
    setBusy(true);
    setError('');
    try {
      const updated = await publishFirestoreProject(
        project,
        slugInput,
        existingProjects
      );
      onProjectUpdated(updated);
      setSlugInput(updated.slug);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleUnpublish = async () => {
    setBusy(true);
    setError('');
    try {
      const updated = await unpublishFirestoreProject(project);
      onProjectUpdated(updated);
    } catch (err) {
      setError(formatFriendlyFirebaseError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Publishing & Live Site
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage your public website URL, publish updates, and review visitor inquiries.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {project.website && (
            <button
              type="button"
              onClick={() => setShowPreview(true)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
            >
              Preview Draft
            </button>
          )}
          {project.status === 'published' ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={handleUnpublish}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
              >
                Unpublish
              </button>
              <button
                type="button"
                disabled={busy || !project.website}
                onClick={handlePublish}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{busy ? 'Publishing...' : 'Publish Updates'}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy || !project.website}
              onClick={handlePublish}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-50 whitespace-nowrap"
            >
              <Globe className="w-4 h-4" />
              <span>{busy ? 'Publishing...' : 'Publish Website'}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {error}
        </div>
      )}

      {!project.website && (
        <div className="px-4 py-3 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg">
          Generate your website in the <strong>AI Analysis</strong> or <strong>Website Editor</strong> tab before publishing.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Left: URL & Status */}
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Website Address
              </h2>
              <span
                className={`text-xs font-semibold ${
                  project.status === 'published' ? 'text-emerald-700' : 'text-slate-600'
                }`}
              >
                {project.status === 'published' ? 'Published Live' : 'Draft Only'}
              </span>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5">
                Unique URL Slug
              </label>
              <div className="flex gap-2">
                <div className="flex-1 flex items-center border border-slate-200 rounded-lg overflow-hidden bg-slate-50">
                  <span className="px-3 text-xs font-mono text-slate-500 border-r border-slate-200 py-2">
                    /site/
                  </span>
                  <input
                    type="text"
                    value={slugInput}
                    onChange={(e) => setSlugInput(e.target.value)}
                    className="flex-1 px-3 py-2 text-sm font-mono bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveSlug}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                >
                  Save Slug
                </button>
              </div>
            </div>

            {project.status === 'published' && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
                <div className="text-xs font-medium text-slate-500">
                  Public Website URL
                </div>
                <div className="font-mono text-xs text-slate-800 break-all">
                  {publicUrl}
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyUrl}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy URL'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenPublicSite(project.slug)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800"
                  >
                    <span>Open Live Site</span>
                  </button>
                  <a
                    href={`/site/${project.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                  >
                    <span>New Tab</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
                {project.publishedAt && (
                  <p className="text-xs text-slate-500 tabular-nums">
                    Last published {new Date(project.publishedAt).toLocaleString()}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: Customer Inquiries */}
        <div className="lg:col-span-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <Inbox className="w-4 h-4 text-blue-600" />
                <span>Visitor Inquiries ({project.inquiries.length})</span>
              </h2>
            </div>

            {project.inquiries.length === 0 ? (
              <p className="text-sm text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-lg">
                Messages submitted through your published website's Contact Us form will appear here.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                {project.inquiries.map((inq) => (
                  <div key={inq.id} className="p-4 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {inq.name}
                      </span>
                      <span className="text-xs text-slate-400 tabular-nums">
                        {new Date(inq.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">
                      {inq.email}
                      {inq.phone ? ` · ${inq.phone}` : ''}
                    </div>
                    <p className="text-sm text-slate-700 pt-1 whitespace-pre-line">
                      {inq.message}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {showPreview && project.website && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex flex-col">
          <div className="bg-white border-b border-slate-200 px-6 py-3 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-900">
              Preview: {project.website.siteTitle}
            </span>
            <button
              type="button"
              onClick={() => setShowPreview(false)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200"
            >
              Close Preview
            </button>
          </div>
          <div className="flex-1 overflow-y-auto bg-white">
            <WebsiteRenderer
              website={project.website}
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
