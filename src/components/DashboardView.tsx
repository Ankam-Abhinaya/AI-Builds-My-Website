import { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  ExternalLink,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { WebsiteProject } from '../types';
import type { DashboardStats } from '../lib/api';
import { formatFriendlyFirebaseError } from '../lib/firestoreErrors';

interface DashboardViewProps {
  projects: WebsiteProject[];
  stats: DashboardStats;
  loading: boolean;
  onCreateWebsite: (initialName?: string, initialCity?: string, initialCategory?: string) => Promise<void>;
  onSelectProject: (project: WebsiteProject, nextTab?: 'business' | 'analysis' | 'editor' | 'publish') => void;
  onDeleteProject: (projectId: string) => Promise<void>;
  onOpenPublicSite: (slug: string) => void;
}

export function DashboardView({
  projects,
  stats,
  loading,
  onCreateWebsite,
  onSelectProject,
  onDeleteProject,
  onOpenPublicSite,
}: DashboardViewProps) {
  const [filter, setFilter] = useState<'all' | 'published' | 'draft'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCity, setNewCity] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [modalError, setModalError] = useState('');

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (filter !== 'all' && p.status !== filter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.businessInfo.businessName.toLowerCase().includes(q) ||
        p.businessInfo.city.toLowerCase().includes(q) ||
        p.businessInfo.category.toLowerCase().includes(q) ||
        p.slug.toLowerCase().includes(q)
      );
    });
  }, [projects, filter, searchQuery]);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setModalError('');
    setActionError('');
    try {
      await onCreateWebsite(newName.trim(), newCity.trim(), newCategory.trim());
      setShowNewModal(false);
      setNewName('');
      setNewCity('');
      setNewCategory('');
    } catch (err) {
      setModalError(formatFriendlyFirebaseError(err));
    } finally {
      setCreating(false);
    }
  };

  const handleDelete = async (projectId: string) => {
    setDeletingId(projectId);
    setActionError('');
    try {
      await onDeleteProject(projectId);
    } catch (err) {
      setActionError(formatFriendlyFirebaseError(err));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage business profiles, AI website builds, and published sites.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setModalError('');
            setShowNewModal(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Create Website</span>
        </button>
      </div>

      {actionError && (
        <div className="px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
          {actionError}
        </div>
      )}

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Websites</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {stats.total}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Published Websites</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-emerald-700 tabular-nums">
            {stats.published}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Draft Websites</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900 tabular-nums">
            {stats.draft}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Visitor Inquiries</p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-blue-700 tabular-nums">
            {stats.totalInquiries}
          </p>
        </div>
      </div>

      {/* Recent Projects */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <h2 className="text-base font-semibold text-slate-900 whitespace-nowrap">
              Recent Projects
            </h2>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(['all', 'published', 'draft'] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setFilter(tab)}
                  className={`px-3 py-1 text-xs font-medium rounded-md capitalize transition-colors whitespace-nowrap ${
                    filter === tab
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search projects..."
              className="w-full pl-9 pr-3 py-1.5 text-sm border border-slate-200 rounded-lg bg-slate-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((row) => (
              <div key={row} className="h-12 bg-slate-100 rounded-lg" />
            ))}
          </div>
        ) : filteredProjects.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-md mx-auto">
            <div className="w-11 h-11 rounded-xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto text-slate-500">
              <Building2 className="w-5 h-5" />
            </div>
            <h3 className="mt-4 text-base font-semibold text-slate-900">
              {projects.length === 0 ? 'No website projects yet' : 'No matching projects'}
            </h3>
            <p className="mt-1.5 text-sm text-slate-600">
              {projects.length === 0
                ? 'Start by creating a website project, entering your business information, and uploading brochures, price lists, or photos.'
                : 'Try adjusting your search query or status filter.'}
            </p>
            {projects.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setModalError('');
                  setShowNewModal(true);
                }}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors"
              >
                <Plus className="w-4 h-4" />
                <span>Create First Website</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <th className="py-3 px-6">Business</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Website URL</th>
                  <th className="py-3 px-4">Assets</th>
                  <th className="py-3 px-4">Updated</th>
                  <th className="py-3 px-6 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredProjects.map((project) => {
                  const title =
                    project.businessInfo.businessName ||
                    project.website?.siteTitle ||
                    project.title ||
                    'Untitled Business';
                  const metaParts = [
                    project.businessInfo.category,
                    project.businessInfo.city,
                  ].filter(Boolean);
                  const themeLabel = project.website?.theme.presetId
                    ? project.website.theme.presetId
                        .split('-')
                        .map((w) => w[0].toUpperCase() + w.slice(1))
                        .join(' ')
                    : 'Not generated';
                  const updatedStr = new Date(project.updatedAt).toLocaleDateString(
                    undefined,
                    { month: 'short', day: 'numeric', year: 'numeric' }
                  );

                  return (
                    <tr
                      key={project.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-3.5 px-6 max-w-xs">
                        <button
                          type="button"
                          onClick={() =>
                            onSelectProject(
                              project,
                              project.website ? 'editor' : 'business'
                            )
                          }
                          className="text-left group w-full"
                        >
                          <div className="font-semibold text-slate-900 group-hover:text-blue-600 transition-colors truncate">
                            {title}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5 truncate">
                            {metaParts.length > 0 ? metaParts.join(' · ') : 'No category or city'} · {themeLabel}
                          </div>
                          {project.description && (
                            <div className="text-xs text-slate-400 mt-0.5 truncate">
                              {project.description}
                            </div>
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`text-xs font-semibold ${
                            project.status === 'published'
                              ? 'text-emerald-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {project.status === 'published' ? 'Published' : 'Draft'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-mono text-xs text-slate-600">
                          {project.publishedUrl || `/site/${project.slug}`}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-600 tabular-nums">
                        {project.files.length} files · {project.inquiries.length} inquiries
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap text-xs text-slate-500 tabular-nums">
                        {updatedStr}
                      </td>
                      <td className="py-3.5 px-6 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              onSelectProject(
                                project,
                                project.website ? 'editor' : 'business'
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50"
                          >
                            <span>Open</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                          {project.status === 'published' && (
                            <>
                              <button
                                type="button"
                                onClick={() => onOpenPublicSite(project.slug)}
                                title="Open live published site"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
                              >
                                <span>Live</span>
                              </button>
                              <a
                                href={`/site/${project.slug}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Open in new tab"
                                className="p-1.5 text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100"
                                aria-label={`Open ${title} in new tab`}
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </>
                          )}
                          <button
                            type="button"
                            disabled={deletingId === project.id}
                            onClick={() => handleDelete(project.id)}
                            aria-label={`Delete ${title}`}
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors disabled:opacity-50"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Website Modal */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6 shadow-lg">
            <h2 className="text-lg font-bold text-slate-900">
              Create Website Project
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Enter initial business details or leave fields blank to extract them from uploaded PDFs.
            </p>
            <form onSubmit={handleCreateSubmit} className="mt-5 space-y-4">
              {modalError && (
                <div className="px-3.5 py-2.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
                  {modalError}
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Business Name
                </label>
                <input
                  type="text"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g., Harbor Dental Studio"
                  className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    City
                  </label>
                  <input
                    type="text"
                    value={newCity}
                    onChange={(e) => setNewCity(e.target.value)}
                    placeholder="e.g., Seattle"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <input
                    type="text"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                    placeholder="e.g., Dental Clinic"
                    className="w-full px-3.5 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
              <div className="pt-2 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setModalError('');
                    setShowNewModal(false);
                  }}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60"
                >
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
