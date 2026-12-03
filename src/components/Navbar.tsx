import { useRef } from 'react';
import { LogOut, Shield, User } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { AppPage } from '../types';

export function Navbar() {
  const {
    page,
    setPage,
    firebaseUser,
    playerProfile,
    adminProfile,
    isAdminSessionActive,
    adminPortalUnlocked,
    setAdminPortalUnlocked,
    setShowAdminLoginModal,
    logoutAll,
  } = useApp();

  const tapCountRef = useRef(0);
  const lastTapRef = useRef(0);

  const handleBrandClick = () => {
    setPage('home');
    const now = Date.now();
    if (now - lastTapRef.current < 1500) {
      tapCountRef.current += 1;
    } else {
      tapCountRef.current = 1;
    }
    lastTapRef.current = now;
    if (tapCountRef.current >= 5) {
      tapCountRef.current = 0;
      setAdminPortalUnlocked(true);
      setShowAdminLoginModal(true);
    }
  };

  const navItems: { id: AppPage; label: string }[] = [
    { id: 'home', label: 'Home' },
    { id: 'news', label: 'News' },
    { id: 'community', label: 'Community' },
  ];

  const isSignedIn = Boolean(firebaseUser && (playerProfile || adminProfile));

  return (
    <header className="sticky top-0 z-40 bg-[#121212]/95 backdrop-blur border-b-2 border-[#262B31]">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4 sm:gap-8">
        {/* Zone 1: Brand wordmark */}
        <button
          type="button"
          onClick={handleBrandClick}
          className="flex items-center gap-3 text-left whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#38B000]"
        >
          <span
            aria-hidden="true"
            className="w-8 h-8 bg-[#1E2328] border-2 border-[#38B000] grid grid-cols-2 grid-rows-2 p-1 gap-0.5 shrink-0"
          >
            <span className="bg-[#38B000]" />
            <span className="bg-[#FFB703]" />
            <span className="bg-[#2B3138]" />
            <span className="bg-[#38B000]" />
          </span>
          <span className="font-pixel text-sm sm:text-base text-[#F5F7FA] tracking-tight whitespace-nowrap shrink-0">
            The Lost Soles
          </span>
        </button>

        {/* Zone 2: Primary navigation links */}
        <nav className="flex items-center gap-5 sm:gap-7 overflow-x-auto">
          {navItems.map((item) => {
            const active = page === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setPage(item.id)}
                className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'text-[#38B000] border-[#38B000]'
                    : 'text-[#B0BEC5] border-transparent hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}

          {isSignedIn && playerProfile && (
            <button
              type="button"
              onClick={() => setPage('profile')}
              className={`text-sm font-medium whitespace-nowrap shrink-0 pb-0.5 border-b-2 transition-colors cursor-pointer ${
                page === 'profile' || page === 'join-admin'
                  ? 'text-[#38B000] border-[#38B000]'
                  : 'text-[#B0BEC5] border-transparent hover:text-white'
              }`}
            >
              My Profile
            </button>
          )}

          {/* Secret Admin Portal button ONLY revealed after Ctrl + Shift + M or active Admin session */}
          {(adminPortalUnlocked || isAdminSessionActive) && (
            <button
              type="button"
              onClick={() => {
                if (isAdminSessionActive && adminProfile) {
                  setPage('admin-portal');
                } else {
                  setShowAdminLoginModal(true);
                }
              }}
              className={`text-sm font-medium whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 border transition-all cursor-pointer ${
                page === 'admin-portal'
                  ? 'bg-[#FFB703]/20 text-[#FFB703] border-[#FFB703]'
                  : 'bg-[#FFB703]/10 text-[#FFB703] border-[#FFB703]/60 shadow-[0_0_14px_rgba(255,183,3,0.28)] hover:bg-[#FFB703]/20'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              Admin Portal
            </button>
          )}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          {isSignedIn ? (
            <div className="flex items-center gap-2">
              {!playerProfile && adminProfile && (
                <button
                  type="button"
                  onClick={() => setPage('admin-portal')}
                  className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[#202428] border border-[#FFB703]/50 text-[#FFB703] whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5" />
                  {adminProfile.username}
                </button>
              )}
              <button
                type="button"
                onClick={() => void logoutAll()}
                className="voxel-btn-slate px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Logout
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setPage('auth')}
              className="voxel-btn-emerald px-4 py-2 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
            >
              Login / Register
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
