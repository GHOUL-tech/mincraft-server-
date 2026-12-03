import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import {
  Flag,
  Heart,
  ImagePlus,
  MessageSquare,
  Send,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { OperationType, db, handleFirestoreError, storage } from '../lib/firebase';
import { CommunityPost, PostComment } from '../types';

function formatDate(ts: unknown): string {
  if (!ts) return 'Just now';
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
    });
  }
  return 'Just now';
}

function PostCard({
  post,
  canInteract,
  isAdminMode,
  userUid,
  displayName,
  onReport,
  onRequireAuth,
}: {
  post: CommunityPost;
  canInteract: boolean;
  isAdminMode: boolean;
  userUid: string | null;
  displayName: string;
  onReport: (post: CommunityPost) => void;
  onRequireAuth: () => void;
}) {
  const [liked, setLiked] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [busyLike, setBusyLike] = useState(false);
  const [busyComment, setBusyComment] = useState(false);

  useEffect(() => {
    if (!userUid) {
      setLiked(false);
      return;
    }
    let mounted = true;
    getDoc(doc(db, 'community_posts', post.id, 'likes', userUid))
      .then((snap) => {
        if (mounted) setLiked(snap.exists());
      })
      .catch(() => {
        // Ignore read error if offline
      });
    return () => {
      mounted = false;
    };
  }, [post.id, userUid]);

  useEffect(() => {
    if (!commentsOpen) return;
    const q = query(
      collection(db, 'community_posts', post.id, 'comments'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setComments(snap.docs.map((d) => ({ id: d.id, ...d.data() } as PostComment)));
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, `community_posts/${post.id}/comments`);
      }
    );
    return () => unsub();
  }, [commentsOpen, post.id]);

  const handleToggleLike = async () => {
    if (!canInteract || !userUid) {
      onRequireAuth();
      return;
    }
    if (busyLike) return;
    setBusyLike(true);
    try {
      const likeRef = doc(db, 'community_posts', post.id, 'likes', userUid);
      const postRef = doc(db, 'community_posts', post.id);
      const batch = writeBatch(db);
      if (liked) {
        batch.delete(likeRef);
        batch.update(postRef, {
          likesCount: Math.max(0, post.likesCount - 1),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(likeRef, {
          uid: userUid,
          createdAt: serverTimestamp(),
        });
        batch.update(postRef, {
          likesCount: post.likesCount + 1,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setLiked(!liked);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `community_posts/${post.id}`);
    } finally {
      setBusyLike(false);
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInteract || !userUid) {
      onRequireAuth();
      return;
    }
    const clean = commentText.trim();
    if (!clean) return;
    setBusyComment(true);
    try {
      const commentId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const commentRef = doc(db, 'community_posts', post.id, 'comments', commentId);
      const postRef = doc(db, 'community_posts', post.id);
      const batch = writeBatch(db);
      batch.set(commentRef, {
        authorUid: userUid,
        authorName: isAdminMode ? 'Admin Team' : displayName,
        authorBadge: isAdminMode ? 'Admin Team' : 'Member',
        text: clean.slice(0, 800),
        createdAt: serverTimestamp(),
      });
      batch.update(postRef, {
        commentsCount: post.commentsCount + 1,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setCommentText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `community_posts/${post.id}/comments`);
    } finally {
      setBusyComment(false);
    }
  };

  return (
    <article className="voxel-panel overflow-hidden flex flex-col">
      <div className="relative aspect-[4/3] bg-[#14171A] overflow-hidden">
        <img
          src={post.imageUrl}
          alt={post.title}
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover"
        />
      </div>

      <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              {post.authorBadge === 'Admin Team' ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FFB703]/15 border border-[#FFB703]/60 text-[#FFB703] font-bold shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Admin Team
                </span>
              ) : (
                <span className="font-semibold text-[#ECEFF1] truncate">{post.authorName}</span>
              )}
              <span className="text-[#788591] font-mono truncate">@{post.authorIgn}</span>
            </div>
            <span className="text-[#8A97A3] shrink-0">{formatDate(post.createdAt)}</span>
          </div>

          <h2 className="font-pixel text-base text-white leading-snug">{post.title}</h2>
          <p className="text-sm text-[#B0BEC5] leading-relaxed">{post.caption}</p>
        </div>

        <div className="pt-3 border-t border-[#262B31] space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => void handleToggleLike()}
                disabled={busyLike}
                className={`inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer transition-colors ${
                  liked ? 'text-[#38B000]' : 'text-[#9AA6B2] hover:text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${liked ? 'fill-[#38B000]' : ''}`} />
                <span className="tabular-nums">{post.likesCount}</span>
              </button>

              <button
                type="button"
                onClick={() => setCommentsOpen(!commentsOpen)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9AA6B2] hover:text-white cursor-pointer"
              >
                <MessageSquare className="w-4 h-4" />
                <span className="tabular-nums">{post.commentsCount}</span>
              </button>
            </div>

            {canInteract && (
              <button
                type="button"
                onClick={() => onReport(post)}
                className="inline-flex items-center gap-1 text-xs text-[#8A97A3] hover:text-[#FFB703] cursor-pointer"
                title="Report inappropriate post"
              >
                <Flag className="w-3.5 h-3.5" />
                Report
              </button>
            )}
          </div>

          {commentsOpen && (
            <div className="pt-3 border-t border-[#23282E] space-y-3">
              {comments.length === 0 ? (
                <p className="text-xs text-[#788591]">No comments yet. Start the discussion.</p>
              ) : (
                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                  {comments.map((c) => (
                    <div key={c.id} className="bg-[#14171A] p-2.5 border border-[#24292F] space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        {c.authorBadge === 'Admin Team' ? (
                          <span className="inline-flex items-center gap-1 text-[#FFB703] font-bold">
                            <ShieldCheck className="w-3 h-3" />
                            Admin Team
                          </span>
                        ) : (
                          <span className="font-semibold text-[#ECEFF1]">{c.authorName}</span>
                        )}
                        <span className="text-[#788591]">{formatDate(c.createdAt)}</span>
                      </div>
                      <p className="text-xs text-[#CFD8DC] leading-relaxed">{c.text}</p>
                    </div>
                  ))}
                </div>
              )}

              {canInteract ? (
                <form onSubmit={handleAddComment} className="flex gap-2">
                  <input
                    type="text"
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={isAdminMode ? 'Comment as Admin Team...' : 'Write a comment...'}
                    maxLength={800}
                    className="voxel-input flex-1 px-3 py-1.5 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busyComment || !commentText.trim()}
                    className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                  </button>
                </form>
              ) : (
                <p className="text-xs text-[#8A97A3]">
                  Only approved logged-in members can post comments.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

export function CommunityPage() {
  const {
    communityPosts,
    firebaseUser,
    playerProfile,
    adminProfile,
    isAdminSessionActive,
    setPage,
  } = useApp();

  const [showUploadModal, setShowUploadModal] = useState(false);
  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  const [reportingPost, setReportingPost] = useState<CommunityPost | null>(null);
  const [reportReason, setReportReason] = useState('');
  const [reportNotice, setReportNotice] = useState('');

  const isActivePlayer = Boolean(firebaseUser && playerProfile && playerProfile.status === 'active');
  const isActiveAdmin = Boolean(firebaseUser && adminProfile && adminProfile.active);
  const canInteract = isActivePlayer || isActiveAdmin;
  const postAsAdminTeam = Boolean(isActiveAdmin && (isAdminSessionActive || !isActivePlayer));

  const displayName = postAsAdminTeam
    ? 'Admin Team'
    : playerProfile?.ocName || adminProfile?.username || 'Member';
  const displayIgn = postAsAdminTeam
    ? 'AdminTeam'
    : playerProfile?.ign || adminProfile?.adminId || 'Staff';

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canInteract || !firebaseUser) return;
    if (!file) {
      setUploadError('Please select a screenshot image to upload.');
      return;
    }

    setUploading(true);
    setUploadError('');
    try {
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
      const storagePath = `community/${firebaseUser.uid}/${Date.now()}_${safeName}`;
      const storageRef = ref(storage, storagePath);
      await uploadBytes(storageRef, file);
      const imageUrl = await getDownloadURL(storageRef);

      const postId = `post_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const batch = writeBatch(db);
      batch.set(doc(db, 'community_posts', postId), {
        authorUid: firebaseUser.uid,
        authorName: displayName,
        authorIgn: displayIgn,
        authorBadge: postAsAdminTeam ? 'Admin Team' : 'Member',
        title: title.trim().slice(0, 120),
        caption: caption.trim().slice(0, 1000),
        imageUrl,
        storagePath,
        likesCount: 0,
        commentsCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();

      setTitle('');
      setCaption('');
      setFile(null);
      setShowUploadModal(false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Upload failed.';
      if (msg.includes('storage/')) {
        setUploadError(
          `Firebase Storage upload failed (${msg}). Ensure Firebase Storage is enabled in Firebase Console and storage.rules are deployed.`
        );
      } else {
        setUploadError(msg);
      }
    } finally {
      setUploading(false);
    }
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportingPost || !firebaseUser || !canInteract) return;
    if (reportReason.trim().length < 5) {
      setReportNotice('Please describe the issue in at least 5 characters.');
      return;
    }

    try {
      const reportId = `rep_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const batch = writeBatch(db);
      batch.set(doc(db, 'reports', reportId), {
        postId: reportingPost.id,
        postTitle: reportingPost.title.slice(0, 120),
        postAuthorName: reportingPost.authorName.slice(0, 60),
        postImageUrl: reportingPost.imageUrl.slice(0, 1000),
        postStoragePath: (reportingPost.storagePath || '').slice(0, 300),
        reporterUid: firebaseUser.uid,
        reporterName: displayName.slice(0, 60),
        reason: reportReason.trim().slice(0, 500),
        status: 'open',
        resolvedBy: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      setReportingPost(null);
      setReportReason('');
      setReportNotice('Report sent to the Admin moderation queue.');
      setTimeout(() => setReportNotice(''), 4000);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'reports');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 border-b border-[#262B31] pb-6">
        <div className="space-y-2">
          <p className="text-xs font-mono text-[#38B000]">PLAYER SHOWCASE</p>
          <h1 className="font-pixel text-3xl sm:text-4xl text-white">Community Gallery</h1>
          <p className="text-sm text-[#9AA6B2] max-w-xl">
            Browse survival bases, redstone monuments, and town builds across The Lost Soles. Approved members can upload screenshots, like, comment, and flag posts.
          </p>
        </div>

        {canInteract ? (
          <button
            type="button"
            onClick={() => setShowUploadModal(true)}
            className="voxel-btn-emerald px-5 py-2.5 text-sm font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <ImagePlus className="w-4 h-4" />
            Upload Build
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setPage('auth')}
            className="voxel-btn-slate px-5 py-2.5 text-xs font-semibold shrink-0 cursor-pointer"
          >
            Sign in as Approved Member to Post
          </button>
        )}
      </div>

      {reportNotice && (
        <div className="p-3.5 bg-[#38B000]/15 border border-[#38B000]/50 text-xs text-[#B9F6CA]">
          {reportNotice}
        </div>
      )}

      {communityPosts.length === 0 ? (
        <div className="space-y-6">
          <div className="voxel-panel p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-pixel text-lg text-white">Community Feed Ready for Screenshots</h2>
              <p className="text-sm text-[#9AA6B2]">
                No player builds have been uploaded to Firestore yet. Approved members can share the first realm screenshot above.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="voxel-panel overflow-hidden">
              <img
                src="/src/assets/images/showcase_harbor_town_1796288622830.jpg"
                alt="Dawnbreak Harbor featured realm build"
                referrerPolicy="no-referrer"
                className="w-full aspect-[4/3] object-cover"
              />
              <div className="p-5 space-y-1.5">
                <p className="text-xs text-[#FFB703]">Featured Realm Landmark</p>
                <h3 className="font-pixel text-base text-white">Dawnbreak Harbor</h3>
                <p className="text-sm text-[#9AA6B2]">
                  Community trading port built during Season IV opening week.
                </p>
              </div>
            </div>
            <div className="voxel-panel overflow-hidden">
              <img
                src="/src/assets/images/showcase_star_observatory_1796288622715.jpg"
                alt="Starfall Observatory featured realm build"
                referrerPolicy="no-referrer"
                className="w-full aspect-[4/3] object-cover"
              />
              <div className="p-5 space-y-1.5">
                <p className="text-xs text-[#38B000]">Featured Realm Landmark</p>
                <h3 className="font-pixel text-base text-white">Starfall Copper Observatory</h3>
                <p className="text-sm text-[#9AA6B2]">
                  Oxidized copper and gilded dome monument on the northern ridge.
                </p>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {communityPosts.map((post) => (
            <PostCard
              key={post.id}
              post={post}
              canInteract={canInteract}
              isAdminMode={postAsAdminTeam}
              userUid={firebaseUser?.uid || null}
              displayName={displayName}
              onReport={(p) => setReportingPost(p)}
              onRequireAuth={() => setPage('auth')}
            />
          ))}
        </div>
      )}

      {/* Upload Build Modal */}
      {showUploadModal && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="voxel-panel-elevated w-full max-w-lg p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="font-pixel text-lg text-white">Share Screenshot</h2>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="p-1.5 text-[#9AA6B2] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]">Build Title</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={120}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g., Deepslate Bastion Gatehouse"
                  className="voxel-input w-full px-3.5 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]">Caption</label>
                <textarea
                  required
                  rows={3}
                  maxLength={1000}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Tell fellow players about your build, coordinates, or shaders used..."
                  className="voxel-input w-full px-3.5 py-2 text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#CBD5E1]">
                  Screenshot Image (Firebase Storage)
                </label>
                <label className="flex items-center justify-center gap-2 border-2 border-dashed border-[#323840] bg-[#14171A] hover:border-[#38B000] p-5 cursor-pointer text-xs text-[#B0BEC5]">
                  <Upload className="w-4 h-4 text-[#38B000]" />
                  <span>{file ? file.name : 'Choose PNG / JPG / WebP screenshot'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              </div>

              {uploadError && (
                <div className="p-3 text-xs bg-[#DC2626]/15 border border-[#DC2626]/50 text-[#FCA5A5]">
                  {uploadError}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowUploadModal(false)}
                  className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="voxel-btn-emerald px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {uploading ? 'Uploading...' : 'Publish Screenshot'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportingPost && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="voxel-panel-elevated w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-pixel text-base text-[#FFB703]">Report Post</h2>
              <button
                type="button"
                onClick={() => setReportingPost(null)}
                className="p-1 text-[#9AA6B2] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#9AA6B2]">
              Flagging <strong className="text-white">{reportingPost.title}</strong> by{' '}
              {reportingPost.authorName} for admin review.
            </p>
            <form onSubmit={handleReportSubmit} className="space-y-4">
              <textarea
                required
                minLength={5}
                maxLength={500}
                rows={3}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Explain why this post violates community guidelines..."
                className="voxel-input w-full px-3.5 py-2 text-sm"
              />
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setReportingPost(null)}
                  className="voxel-btn-slate px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="voxel-btn-gold px-4 py-2 text-xs font-bold cursor-pointer"
                >
                  Submit Report
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
