import { useApp } from '../context/AppContext';

export function Footer() {
  const {
    setPage,
    adminProfile,
    isAdminSessionActive,
    setAdminPortalUnlocked,
    setShowAdminLoginModal,
  } = useApp();

  const openAdminEntry = () => {
    setAdminPortalUnlocked(true);
    if (isAdminSessionActive && adminProfile) {
      setPage('admin-portal');
    } else {
      setShowAdminLoginModal(true);
    }
  };

  return (
    <footer className="border-t-2 border-[#22272C] bg-[#0E1012] mt-20">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="space-y-1.5">
          <p className="font-pixel text-sm text-[#ECEFF1]">The Lost Soles</p>
          <p className="text-xs text-[#8A97A3]">
            Private whitelisted Minecraft survival{' '}
            <button
              type="button"
              onClick={openAdminEntry}
              className="text-[#8A97A3] hover:text-[#FFB703] transition-colors cursor-pointer"
            >
              realm
            </button>
            . Not affiliated with Mojang AB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-6 text-xs text-[#9AA6B2]">
          <button
            type="button"
            onClick={() => setPage('home')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Home
          </button>
          <button
            type="button"
            onClick={() => setPage('news')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            News
          </button>
          <button
            type="button"
            onClick={() => setPage('community')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Community
          </button>
          <button
            type="button"
            onClick={() => setPage('auth')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            Whitelist Application
          </button>
        </div>
      </div>
    </footer>
  );
}
