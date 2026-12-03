import { useState } from 'react';
import { Calendar, Newspaper, ShieldCheck, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { NewsPost } from '../types';

function formatDate(ts: unknown): string {
  if (!ts) return 'Recent';
  if (typeof ts === 'number') {
    return new Date(ts).toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return 'Recent';
}

const CATEGORIES = ['All', 'Announcement', 'Patch Notes', 'Event', 'Maintenance'] as const;

export function NewsPage() {
  const { newsList, loadingPublicData } = useApp();
  const [filter, setFilter] = useState<(typeof CATEGORIES)[number]>('All');
  const [selectedPost, setSelectedPost] = useState<NewsPost | null>(null);

  const filteredNews =
    filter === 'All' ? newsList : newsList.filter((item) => item.category === filter);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#262B31] pb-6">
        <div className="space-y-2">
          <p className="text-xs font-mono text-[#FFB703]">REALM CHRONICLE</p>
          <h1 className="font-pixel text-3xl sm:text-4xl text-white">Server News &amp; Patch Notes</h1>
          <p className="text-sm text-[#9AA6B2] max-w-xl">
            Official updates, biome releases, maintenance notices, and community event schedules from the Admin Team.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-[#181B1F] p-1 border border-[#2B3036]">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer transition-colors ${
                filter === cat
                  ? 'bg-[#38B000] text-[#081203] font-bold'
                  : 'text-[#B0BEC5] hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {loadingPublicData ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {[1, 2].map((n) => (
            <div key={n} className="voxel-panel h-72 animate-pulse bg-[#1A1D20]" />
          ))}
        </div>
      ) : filteredNews.length === 0 ? (
        <div className="voxel-panel p-12 text-center space-y-3">
          <Newspaper className="w-10 h-10 text-[#607D8B] mx-auto" />
          <h2 className="font-pixel text-lg text-white">No Dispatches in This Category</h2>
          <p className="text-sm text-[#9AA6B2]">
            Check back soon for new official announcements from The Lost Soles staff team.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredNews.map((post) => (
            <article
              key={post.id}
              onClick={() => setSelectedPost(post)}
              className="voxel-panel overflow-hidden flex flex-col cursor-pointer hover:border-[#FFB703]/70 transition-colors"
            >
              {post.imageUrl && (
                <div className="h-52 bg-[#14171A] overflow-hidden">
                  <img
                    src={post.imageUrl}
                    alt={post.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <div className="p-6 space-y-3 flex-1 flex flex-col justify-between">
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2 text-xs text-[#8A97A3]">
                    <span className="text-[#FFB703] font-semibold">{post.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3.5 h-3.5" />
                      {formatDate(post.createdAt)}
                    </span>
                  </div>
                  <h2 className="font-pixel text-xl text-white leading-snug">{post.title}</h2>
                  <p className="text-sm text-[#B0BEC5] leading-relaxed">{post.summary}</p>
                </div>

                <div className="pt-4 border-t border-[#262B31] flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 text-[#38B000] font-medium">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {post.authorName}
                  </span>
                  <span className="text-[#ECEFF1] font-semibold">Read dispatch →</span>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedPost && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="voxel-panel-elevated max-w-2xl w-full max-h-[88vh] overflow-y-auto">
            {selectedPost.imageUrl && (
              <div className="h-56 sm:h-64 bg-[#14171A] overflow-hidden relative">
                <img
                  src={selectedPost.imageUrl}
                  alt={selectedPost.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              </div>
            )}
            <div className="p-6 sm:p-8 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-xs text-[#8A97A3]">
                    <span className="text-[#FFB703] font-semibold">{selectedPost.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{formatDate(selectedPost.createdAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{selectedPost.authorName}</span>
                  </div>
                  <h2 className="font-pixel text-xl sm:text-2xl text-white leading-snug">
                    {selectedPost.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPost(null)}
                  aria-label="Close article"
                  className="p-1.5 text-[#9AA6B2] hover:text-white border border-[#323840] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="text-sm sm:text-base text-[#CFD8DC] leading-relaxed whitespace-pre-line">
                {selectedPost.content}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
