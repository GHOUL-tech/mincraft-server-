import React, { useState } from 'react';
import { KeyRound, ShieldAlert, X } from 'lucide-react';
import { useApp } from '../context/AppContext';

export function SecretAdminModal() {
  const {
    showAdminLoginModal,
    setShowAdminLoginModal,
    firebaseUser,
    adminProfile,
    setPage,
    signInWithGoogle,
    verifyAndUnlockAdmin,
  } = useApp();

  const [adminId, setAdminId] = useState('');
  const [password, setPassword] = useState('');
  const [statusMessage, setStatusMessage] = useState('');
  const [needsGoogle, setNeedsGoogle] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!showAdminLoginModal) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setStatusMessage('');
    try {
      const result = await verifyAndUnlockAdmin(adminId, password);
      if (!result.ok) {
        setStatusMessage(result.message);
        setNeedsGoogle(Boolean(result.needsGoogleAuth));
      } else {
        setAdminId('');
        setPassword('');
        setNeedsGoogle(false);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleConnect = async () => {
    setSubmitting(true);
    setStatusMessage('');
    try {
      await signInWithGoogle();
      setNeedsGoogle(false);
      // Automatically complete admin verification if credentials were already entered
      if (adminId.trim() && password) {
        const result = await verifyAndUnlockAdmin(adminId, password);
        if (!result.ok) {
          setStatusMessage(result.message);
        }
      } else {
        setStatusMessage('Firebase session connected. Click Unlock Admin Portal to continue.');
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Admin Portal Login"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
    >
      <div className="voxel-panel-elevated w-full max-w-md p-6 sm:p-7 border-2 border-[#FFB703]/70 shadow-[0_0_40px_rgba(255,183,3,0.18)] space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-[#FFB703]">
              <ShieldAlert className="w-5 h-5" />
              <span className="font-pixel text-base">Admin Portal</span>
            </div>
            <p className="text-xs text-[#9AA6B2]">
              Restricted staff command gate. All sign-ins are recorded in the staff audit log.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowAdminLoginModal(false)}
            aria-label="Close Admin Portal modal"
            className="p-1.5 text-[#9AA6B2] hover:text-white border border-transparent hover:border-[#3A4149] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {adminProfile && firebaseUser && (
          <div className="p-3 bg-[#38B000]/10 border border-[#38B000]/40 flex items-center justify-between gap-3">
            <div className="text-xs">
              <p className="font-semibold text-[#ECEFF1]">
                Recognized Staff: {adminProfile.username} ({adminProfile.role})
              </p>
              <p className="text-[#9AA6B2]">Active Firebase session detected.</p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowAdminLoginModal(false);
                setPage('admin-portal');
              }}
              className="voxel-btn-emerald px-3 py-1.5 text-xs font-bold shrink-0 cursor-pointer"
            >
              Enter Portal
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="admin-id-input" className="block text-xs font-semibold text-[#CBD5E1]">
              Admin ID
            </label>
            <input
              id="admin-id-input"
              type="text"
              required
              autoComplete="username"
              value={adminId}
              onChange={(e) => setAdminId(e.target.value)}
              placeholder="Enter Admin ID"
              className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="admin-pass-input" className="block text-xs font-semibold text-[#CBD5E1]">
              Admin Password
            </label>
            <input
              id="admin-pass-input"
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter staff password"
              className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
            />
          </div>

          {statusMessage && (
            <div className="p-3 text-xs bg-[#FFB703]/10 border border-[#FFB703]/40 text-[#FFE082] leading-relaxed">
              {statusMessage}
            </div>
          )}

          {(needsGoogle || !firebaseUser) && (
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleGoogleConnect()}
              className="voxel-btn-slate w-full py-2.5 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-[#FFB703]" />
              {firebaseUser ? 'Switch / Re-verify Google Session' : 'Step 1: Connect Firebase Google Session'}
            </button>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="voxel-btn-gold w-full py-2.5 px-4 text-sm font-bold cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Verifying Credentials...' : 'Unlock Admin Portal'}
          </button>
        </form>
      </div>
    </div>
  );
}
