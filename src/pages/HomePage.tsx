import { ArrowRight, Compass, Lock, Newspaper, ShieldCheck, Sparkles, Users } from 'lucide-react';
import { useApp } from '../context/AppContext';

function formatTimestamp(ts: unknown): string {
  if (!ts) return 'Recent';
  if (typeof ts === 'number') {
    return new Date(ts).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  if (typeof ts === 'object' && ts !== null && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return 'Recent';
}

export function HomePage() {
  const {
    setPage,
    serverConfigPublic,
    newsList,
    playerProfile,
    firebaseUser,
    adminProfile,
    isAdminSessionActive,
    setAdminPortalUnlocked,
    setShowAdminLoginModal,
  } = useApp();
  const latestNews = newsList.slice(0, 3);

  const openAdminEntry = () => {
    setAdminPortalUnlocked(true);
    if (isAdminSessionActive && adminProfile) {
      setPage('admin-portal');
    } else {
      setShowAdminLoginModal(true);
    }
  };

  return (
    <div className="space-y-20 pb-8">
      {/* Hero Banner */}
      <section className="relative overflow-hidden border-b-2 border-[#262B31] bg-[#0E1012]">
        <div className="relative min-h-[540px] lg:min-h-[600px] flex items-end">
          <img
            src="/src/assets/images/hero_lost_soles_1796288622878.jpg"
            alt="The Lost Soles deepslate citadel at twilight"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#121212] via-[#121212]/70 to-[#121212]/30"
          />

          <div className="relative z-10 max-w-6xl mx-auto w-full px-4 sm:px-6 py-12 sm:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-end">
            <div className="lg:col-span-8 space-y-5">
              <p className="text-xs font-mono tracking-wider text-[#FFB703]">
                SEASON IV · SURVIVAL{' '}
                <button
                  type="button"
                  onClick={openAdminEntry}
                  className="font-mono tracking-wider text-[#FFB703] hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:underline"
                >
                  REALM
                </button>{' '}
                · WHITELISTED ACCESS
              </p>
              <h1 className="font-pixel text-3xl sm:text-5xl lg:text-[54px] leading-[1.12] text-white text-balance">
                The Lost Soles
              </h1>
              <p className="text-base sm:text-lg text-[#CFD8DC] max-w-2xl leading-relaxed">
                A curated semi-vanilla Minecraft survival world built around deep underground expeditions, guild-crafted towns, and strict whitelist stewardship.
              </p>

              <div className="flex flex-wrap items-center gap-4 pt-2">
                {firebaseUser && playerProfile ? (
                  <button
                    type="button"
                    onClick={() => setPage('profile')}
                    className="voxel-btn-emerald px-6 py-3 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    Open My Profile
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPage('auth')}
                    className="voxel-btn-emerald px-6 py-3 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    Register Now
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPage('community')}
                  className="voxel-btn-slate px-5 py-3 text-sm font-semibold cursor-pointer"
                >
                  Explore Builds
                </button>
              </div>
            </div>

            {/* Live Server Status Widget */}
            <div className="lg:col-span-4">
              <div className="voxel-panel p-5 space-y-4 bg-[#16191D]/95 backdrop-blur">
                <div className="flex items-center justify-between gap-3 border-b border-[#2A3038] pb-3">
                  <span className="text-xs font-semibold text-[#9AA6B2]">Server Status</span>
                  <span
                    className={`inline-flex items-center gap-2 px-2.5 py-1 text-xs font-bold border ${
                      serverConfigPublic.serverOnline
                        ? 'bg-[#38B000]/15 text-[#66E32B] border-[#38B000]/60'
                        : 'bg-[#DC2626]/15 text-[#FCA5A5] border-[#DC2626]/60'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 ${
                        serverConfigPublic.serverOnline ? 'bg-[#38B000]' : 'bg-[#DC2626]'
                      }`}
                    />
                    {serverConfigPublic.serverOnline ? 'ONLINE' : 'OFFLINE'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <p className="text-xs text-[#8A97A3]">Active Players</p>
                    <p className="font-mono text-2xl font-bold text-white tabular-nums mt-0.5">
                      {serverConfigPublic.serverOnline ? serverConfigPublic.onlinePlayers : 0}
                      <span className="text-sm font-normal text-[#788591]">
                        /{serverConfigPublic.maxPlayers}
                      </span>
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-[#8A97A3]">Access Policy</p>
                    <p className="font-mono text-sm font-semibold text-[#FFB703] mt-1.5">
                      Private Code
                    </p>
                  </div>
                </div>

                <p className="text-xs text-[#9AA6B2] leading-relaxed border-t border-[#2A3038] pt-3">
                  {serverConfigPublic.motd}
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Feature Showcase Bento */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#252A30] pb-5">
          <div className="space-y-1.5">
            <p className="text-xs font-mono text-[#38B000]">REALM ARCHITECTURE</p>
            <h2 className="font-pixel text-2xl sm:text-3xl text-white">
              Crafted for Long-Term Survival
            </h2>
          </div>
          <p className="text-sm text-[#9AA6B2] max-w-md">
            Every player passes manual staff review before receiving their personal server access code.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Primary Wide Biome Card */}
          <div className="lg:col-span-7 voxel-panel overflow-hidden flex flex-col">
            <div className="relative h-64 sm:h-72 overflow-hidden bg-[#16191D]">
              <img
                src="/src/assets/images/biome_crystal_cavern_1796288621670.jpg"
                alt="Custom lush crystal cavern biome in The Lost Soles"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#1A1D20] via-transparent to-transparent" />
            </div>
            <div className="p-6 space-y-3 flex-1 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-xs text-[#38B000] font-semibold">
                  <Compass className="w-4 h-4" />
                  <span>01. Custom Biomes &amp; Deep Frontiers</span>
                </div>
                <h3 className="font-pixel text-lg text-white">
                  Bespoke Overworld &amp; Subterranean Generation
                </h3>
                <p className="text-sm text-[#B0BEC5] leading-relaxed">
                  Venture beneath ancient deepslate ridges into luminous crystal caverns, terraced timber valleys, and custom dungeon ruins engineered for cooperative exploration without pay-to-win shortcuts.
                </p>
              </div>
              <div className="pt-2 text-xs text-[#8A97A3] flex items-center gap-2">
                <span>1.21+ Survival Core</span>
                <span aria-hidden="true">·</span>
                <span>Zero Griefing</span>
                <span aria-hidden="true">·</span>
                <span>Player-Driven Economy</span>
              </div>
            </div>
          </div>

          {/* Right Column Stacked Feature Modules */}
          <div className="lg:col-span-5 flex flex-col gap-6">
            <div className="voxel-panel p-6 space-y-3 flex-1">
              <div className="flex items-center gap-2 text-xs text-[#FFB703] font-semibold">
                <Sparkles className="w-4 h-4" />
                <span>02. Balanced Survival Gameplay</span>
              </div>
              <h3 className="font-pixel text-base text-white">Fair Play &amp; Guild Territory</h3>
              <p className="text-sm text-[#B0BEC5] leading-relaxed">
                Build towns, trade at Dawnbreak Harbor, and form protected guilds. X-Ray, hacked clients, and unauthorized PvP result in immediate removal.
              </p>
            </div>

            <div className="voxel-panel p-6 space-y-3 flex-1">
              <div className="flex items-center gap-2 text-xs text-[#38B000] font-semibold">
                <Users className="w-4 h-4" />
                <span>03. Weekly Community Events</span>
              </div>
              <h3 className="font-pixel text-base text-white">Seasonal Build Expos &amp; Trials</h3>
              <p className="text-sm text-[#B0BEC5] leading-relaxed">
                Compete in architectural showcases, boss raids, and map-art exhibitions curated by our Guild Master and Reception staff.
              </p>
            </div>

            <div className="voxel-panel p-6 space-y-3 flex-1">
              <div className="flex items-center gap-2 text-xs text-[#FFB703] font-semibold">
                <Lock className="w-4 h-4" />
                <span>04. Whitelist &amp; Code Security</span>
              </div>
              <h3 className="font-pixel text-base text-white">Personal Secret Server Codes</h3>
              <p className="text-sm text-[#B0BEC5] leading-relaxed">
                Approved players receive a unique Server Code tied to their IGN and email. Zero-tolerance policy protects the realm against unauthorized sharing.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Latest 3 News Posts from Firestore */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 space-y-8">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#252A30] pb-5">
          <div className="space-y-1.5">
            <p className="text-xs font-mono text-[#FFB703]">OFFICIAL DISPATCH</p>
            <h2 className="font-pixel text-2xl sm:text-3xl text-white">Latest Server News</h2>
          </div>
          <button
            type="button"
            onClick={() => setPage('news')}
            className="text-sm font-semibold text-[#38B000] hover:text-[#52D119] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            View all announcements
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {latestNews.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {latestNews.map((item) => (
              <article
                key={item.id}
                onClick={() => setPage('news')}
                className="voxel-panel overflow-hidden flex flex-col cursor-pointer hover:border-[#38B000]/70 transition-colors"
              >
                <div className="h-44 bg-[#14171A] overflow-hidden relative">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-[#1C2126] to-[#121417]">
                      <Newspaper className="w-8 h-8 text-[#38B000]/60" />
                    </div>
                  )}
                </div>
                <div className="p-5 space-y-2.5 flex-1 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div className="flex items-center gap-2 text-xs text-[#8A97A3]">
                      <span className="text-[#FFB703] font-medium">{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatTimestamp(item.createdAt)}</span>
                    </div>
                    <h3 className="font-pixel text-base text-white leading-snug">{item.title}</h3>
                    <p className="text-sm text-[#B0BEC5] line-clamp-3 leading-relaxed">
                      {item.summary}
                    </p>
                  </div>
                  <div className="pt-2 text-xs text-[#9AA6B2] flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#38B000]" />
                    <span>Posted by {item.authorName}</span>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="voxel-panel p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-pixel text-base text-white">No Server Dispatches Published Yet</h3>
              <p className="text-sm text-[#9AA6B2]">
                Official patch notes and event schedules appear here as soon as the Admin Team publishes them.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPage('news')}
              className="voxel-btn-slate px-4 py-2 text-xs font-semibold shrink-0 cursor-pointer"
            >
              Open News Feed
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
