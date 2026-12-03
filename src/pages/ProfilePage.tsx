import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertOctagon,
  Ban,
  Check,
  Copy,
  Eye,
  EyeOff,
  Key,
  MessageCircle,
  Send,
  Shield,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getCountryFlag } from '../lib/countries';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';
import { SupportMessage } from '../types';

export function ProfilePage() {
  const {
    firebaseUser,
    playerProfile,
    serverConfigPublic,
    serverConfigPrivate,
    setPage,
  } = useApp();

  const [copiedField, setCopiedField] = useState<'ip' | 'code' | null>(null);
  const [revealCode, setRevealCode] = useState(false);

  // Live Support Chat state
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sendingChat, setSendingChat] = useState(false);

  useEffect(() => {
    if (!firebaseUser || !playerProfile || playerProfile.status !== 'active') return;
    const threadId = firebaseUser.uid;
    const q = query(
      collection(db, 'support_threads', threadId, 'messages'),
      orderBy('createdAt', 'asc')
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() } as SupportMessage)));
      },
      (err) => {
        // Ignore if thread does not exist yet
        if (!err.message.includes('Missing or insufficient permissions')) {
          handleFirestoreError(err, OperationType.LIST, `support_threads/${threadId}/messages`);
        }
      }
    );
    return () => unsub();
  }, [firebaseUser, playerProfile]);

  if (!firebaseUser) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="voxel-panel p-8 text-center space-y-4">
          <h1 className="font-pixel text-xl text-white">Member Sign-In Required</h1>
          <p className="text-sm text-[#9AA6B2]">
            Please sign in with an approved player account to view your profile and private Server Code.
          </p>
          <button
            type="button"
            onClick={() => setPage('auth')}
            className="voxel-btn-emerald px-5 py-2.5 text-sm font-bold cursor-pointer"
          >
            Go to Login / Register
          </button>
        </div>
      </div>
    );
  }

  if (!playerProfile) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="voxel-panel p-8 text-center space-y-4">
          <Shield className="w-10 h-10 text-[#FFB703] mx-auto" />
          <h1 className="font-pixel text-xl text-white">Account Pending or Unregistered</h1>
          <p className="text-sm text-[#9AA6B2] leading-relaxed">
            No approved player profile was found for{' '}
            <span className="font-mono text-white">{firebaseUser.email}</span>. If you already submitted a whitelist application, an Admin will confirm your account within 1 to 5 working hours.
          </p>
          <button
            type="button"
            onClick={() => setPage('auth')}
            className="voxel-btn-slate px-5 py-2.5 text-xs font-semibold cursor-pointer"
          >
            Return to Registration
          </button>
        </div>
      </div>
    );
  }

  if (playerProfile.status === 'banned') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="voxel-panel p-8 border-2 border-[#DC2626] space-y-4">
          <div className="flex items-center gap-3 text-[#FCA5A5]">
            <Ban className="w-7 h-7 shrink-0" />
            <h1 className="font-pixel text-xl">Account Permanently Suspended</h1>
          </div>
          <p className="text-sm text-[#CFD8DC] leading-relaxed">
            Your access to The Lost Soles server and member portal has been revoked.
          </p>
          <div className="p-4 bg-[#14171A] border border-[#DC2626]/40 space-y-1">
            <p className="text-xs font-semibold text-[#FCA5A5]">Official Ban Reason</p>
            <p className="text-sm text-white">{playerProfile.banReason || 'Policy violation.'}</p>
          </div>
        </div>
      </div>
    );
  }

  const serverIpDisplay = serverConfigPrivate.serverIp || playerProfile.serverIp;

  const handleCopy = async (type: 'ip' | 'code', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(type);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Clipboard blocked fallback
    }
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = chatInput.trim();
    if (!clean || !firebaseUser) return;
    setSendingChat(true);
    try {
      const threadId = firebaseUser.uid;
      const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const batch = writeBatch(db);
      batch.set(
        doc(db, 'support_threads', threadId),
        {
          playerUid: firebaseUser.uid,
          playerName: playerProfile.ocName,
          playerIgn: playerProfile.ign,
          lastMessage: clean.slice(0, 300),
          unreadByAdmin: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      );
      batch.set(doc(db, 'support_threads', threadId, 'messages', msgId), {
        senderUid: firebaseUser.uid,
        senderName: playerProfile.ocName,
        senderType: 'player',
        text: clean.slice(0, 1500),
        createdAt: serverTimestamp(),
      });
      await batch.commit();
      setChatInput('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `support_threads/${firebaseUser.uid}/messages`);
    } finally {
      setSendingChat(false);
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
      {/* Player Identity Header */}
      <div className="voxel-panel p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold bg-[#38B000]/15 border border-[#38B000] text-[#66E32B]">
              <UserCheck className="w-3.5 h-3.5" />
              Active · Whitelisted
            </span>
            <span className="text-xs text-[#9AA6B2]">
              {getCountryFlag(playerProfile.country)} {playerProfile.country}
            </span>
          </div>
          <h1 className="font-pixel text-2xl sm:text-3xl text-white">{playerProfile.ocName}</h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#9AA6B2]">
            <span>
              Minecraft IGN:{' '}
              <strong className="font-mono text-[#ECEFF1]">{playerProfile.ign}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>{playerProfile.email}</span>
          </div>
        </div>

        {/* Hidden by default: only visible when toggled ON in Admin Panel */}
        {serverConfigPublic.recruitmentOpen && (
          <button
            type="button"
            onClick={() => setPage('join-admin')}
            className="voxel-btn-gold px-5 py-3 text-xs font-bold inline-flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            Join as Admin on Server
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Column: Private Server Access + Policies */}
        <div className="lg:col-span-7 space-y-8">
          {/* Private Server Access Box */}
          <section className="voxel-panel-elevated p-6 sm:p-7 space-y-5 border-2 border-[#38B000]/60">
            <div className="flex items-center justify-between gap-4 border-b border-[#2B3036] pb-3">
              <div className="flex items-center gap-2 text-[#66E32B]">
                <Key className="w-5 h-5" />
                <h2 className="font-pixel text-lg text-white">Private Server Access</h2>
              </div>
              <span className="text-xs font-mono text-[#9AA6B2]">
                {serverConfigPrivate.serverVersion}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-[#121417] border border-[#2B3036] p-4 space-y-2">
                <p className="text-xs text-[#8A97A3]">Official Server IP / ID</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-sm font-bold text-white truncate">
                    {serverIpDisplay}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopy('ip', serverIpDisplay)}
                    className="voxel-btn-slate px-2.5 py-1.5 text-xs inline-flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    {copiedField === 'ip' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[#38B000]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        Copy
                      </>
                    )}
                  </button>
                </div>
                <p className="text-xs text-[#788591] font-mono">
                  Port: {serverConfigPrivate.serverPort}
                </p>
              </div>

              <div className="bg-[#121417] border border-[#FFB703]/40 p-4 space-y-2">
                <p className="text-xs text-[#FFB703]">Personal Secret Server Code</p>
                <div className="flex items-center justify-between gap-2">
                  <code className="font-mono text-sm font-bold text-[#FFB703] truncate">
                    {revealCode ? playerProfile.serverCode : 'TLS-••••-••••'}
                  </code>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setRevealCode(!revealCode)}
                      aria-label={revealCode ? 'Hide server code' : 'Reveal server code'}
                      className="voxel-btn-slate p-1.5 cursor-pointer"
                    >
                      {revealCode ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy('code', playerProfile.serverCode)}
                      className="voxel-btn-gold px-2.5 py-1.5 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedField === 'code' ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[#788591]">Never share this code publicly.</p>
              </div>
            </div>
          </section>

          {/* Mandatory Server Policies & Terms */}
          <section className="voxel-panel p-6 sm:p-7 space-y-5">
            <div className="flex items-center gap-2 border-b border-[#2B3036] pb-3">
              <AlertOctagon className="w-5 h-5 text-[#FFB703]" />
              <h2 className="font-pixel text-lg text-white">Mandatory Server Policies &amp; Terms</h2>
            </div>

            <div className="p-4 bg-[#DC2626]/10 border-2 border-[#DC2626]/60 space-y-1.5">
              <p className="text-xs font-bold text-[#FCA5A5]">
                Zero-Tolerance Code Sharing Policy
              </p>
              <p className="text-sm text-white leading-relaxed">
                Sharing your Server ID, IP, or personal Server Code with any other player or third party will result in an immediate and PERMANENT BAN without appeal.
              </p>
            </div>

            <ul className="space-y-3 text-sm text-[#CFD8DC]">
              <li className="p-3.5 bg-[#14171A] border border-[#262B31]">
                <strong className="text-white block text-xs mb-1">
                  01. No Griefing, Stealing, or Unauthorized PvP
                </strong>
                Destroying player builds, taking items from chests without permission, or engaging in PvP outside designated zones is strictly forbidden.
              </li>
              <li className="p-3.5 bg-[#14171A] border border-[#262B31]">
                <strong className="text-white block text-xs mb-1">
                  02. No Cheating, X-Ray, Hacked Clients, or Exploits
                </strong>
                Fair survival play is mandatory. Any unauthorized client modifications, dupes, or world-seed exploits lead to immediate permanent suspension.
              </li>
              <li className="p-3.5 bg-[#14171A] border border-[#262B31]">
                <strong className="text-white block text-xs mb-1">
                  03. Respectful Community Conduct
                </strong>
                No hate speech, harassment, slurs, or NSFW content in in-game chat, support threads, or Community gallery uploads.
              </li>
              <li className="p-3.5 bg-[#14171A] border border-[#262B31]">
                <strong className="text-white block text-xs mb-1">
                  04. Account Responsibility
                </strong>
                You are strictly responsible for all actions taken on both your Minecraft account and your website account.
              </li>
            </ul>
          </section>
        </div>

        {/* Right Column: Live Player-Admin Support Chat */}
        <div className="lg:col-span-5">
          <section className="voxel-panel p-6 space-y-4 flex flex-col h-[560px]">
            <div className="flex items-center justify-between border-b border-[#2B3036] pb-3">
              <div className="flex items-center gap-2">
                <MessageCircle className="w-5 h-5 text-[#38B000]" />
                <h2 className="font-pixel text-base text-white">Live Admin Support</h2>
              </div>
              <span className="text-xs text-[#8A97A3]">Real-time</span>
            </div>

            <div className="flex-1 overflow-y-auto space-y-3 pr-1">
              {messages.length === 0 ? (
                <div className="h-full flex items-center justify-center text-center p-4">
                  <p className="text-xs text-[#8A97A3] leading-relaxed">
                    Need help with your whitelist code, guild claim, or reporting an in-game issue? Send a message directly to the Admin Team below.
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`p-3 border text-xs space-y-1 ${
                      m.senderType === 'admin'
                        ? 'bg-[#FFB703]/10 border-[#FFB703]/40 mr-6'
                        : 'bg-[#14171A] border-[#2C333A] ml-6'
                    }`}
                  >
                    <p
                      className={`font-bold ${
                        m.senderType === 'admin' ? 'text-[#FFB703]' : 'text-[#38B000]'
                      }`}
                    >
                      {m.senderName}
                    </p>
                    <p className="text-[#ECEFF1] leading-relaxed">{m.text}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={handleSendChat} className="flex gap-2 pt-2 border-t border-[#2B3036]">
              <input
                type="text"
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Message the Admin Team..."
                maxLength={1500}
                className="voxel-input flex-1 px-3 py-2 text-xs"
              />
              <button
                type="submit"
                disabled={sendingChat || !chatInput.trim()}
                className="voxel-btn-emerald px-3.5 py-2 text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </section>
        </div>
      </div>
    </div>
  );
}
