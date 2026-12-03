import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { CheckCircle2, KeyRound, ShieldAlert, UserPlus } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ALL_COUNTRIES } from '../lib/countries';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';

export function AuthPage() {
  const {
    firebaseUser,
    playerProfile,
    signInWithGoogle,
    signInPlayerWithEmail,
    setPage,
  } = useApp();

  const [tab, setTab] = useState<'register' | 'login'>('register');

  // Registration state
  const [ocName, setOcName] = useState('');
  const [ign, setIgn] = useState('');
  const [email, setEmail] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState('Prefer not to say');
  const [country, setCountry] = useState('United States');
  const [password, setPassword] = useState('');
  const [regError, setRegError] = useState('');
  const [regSuccess, setRegSuccess] = useState(false);
  const [regBusy, setRegBusy] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginMessage, setLoginMessage] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);

  if (firebaseUser && playerProfile) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="voxel-panel p-8 space-y-4 text-center">
          <CheckCircle2 className="w-10 h-10 text-[#38B000] mx-auto" />
          <h1 className="font-pixel text-xl text-white">Signed In as {playerProfile.ocName}</h1>
          <p className="text-sm text-[#9AA6B2]">
            Your player session is active. Head to your Profile to view your private Server Code and realm policies.
          </p>
          <button
            type="button"
            onClick={() => setPage('profile')}
            className="voxel-btn-emerald px-6 py-2.5 text-sm font-bold cursor-pointer"
          >
            Go to My Profile
          </button>
        </div>
      </div>
    );
  }

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegError('');

    const cleanOc = ocName.trim();
    const cleanIgn = ign.trim();
    const cleanEmail = email.trim();
    const numericAge = Number(age);

    if (cleanOc.length < 2 || cleanOc.length > 50) {
      setRegError('OC Name must be between 2 and 50 characters.');
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,32}$/.test(cleanIgn)) {
      setRegError('In-Game Name (IGN) must be 3–32 characters using letters, numbers, or underscores.');
      return;
    }
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      setRegError('Please provide a valid email address.');
      return;
    }
    if (!Number.isFinite(numericAge) || numericAge < 13 || numericAge > 120) {
      setRegError('Age must be between 13 and 120.');
      return;
    }
    if (password.length < 6) {
      setRegError('Password must be at least 6 characters.');
      return;
    }

    setRegBusy(true);
    try {
      const hashRes = await fetch('/api/auth/hash-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const hashJson = (await hashRes.json()) as { passwordHash?: string; error?: string };
      if (!hashRes.ok || !hashJson.passwordHash) {
        throw new Error(hashJson.error || 'Could not hash password safely.');
      }

      const pendingId = `pending_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      try {
        await setDoc(doc(db, 'pending_users', pendingId), {
          ocName: cleanOc,
          ign: cleanIgn,
          email: cleanEmail,
          emailLower: cleanEmail.toLowerCase(),
          age: numericAge,
          gender,
          country,
          passwordHash: hashJson.passwordHash,
          status: 'pending',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `pending_users/${pendingId}`);
      }

      setRegSuccess(true);
      setOcName('');
      setIgn('');
      setEmail('');
      setAge('');
      setPassword('');
    } catch (err) {
      setRegError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setRegBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginBusy(true);
    setLoginMessage('');
    try {
      const result = await signInPlayerWithEmail(loginEmail, loginPassword);
      setLoginMessage(result.message);
      if (result.ok) {
        setPage('profile');
      }
    } catch (err) {
      setLoginMessage(err instanceof Error ? err.message : 'Login error.');
    } finally {
      setLoginBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setLoginBusy(true);
    setLoginMessage('');
    try {
      await signInWithGoogle();
      setPage('profile');
    } catch (err) {
      setLoginMessage(err instanceof Error ? err.message : 'Google Sign-In failed.');
    } finally {
      setLoginBusy(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="space-y-2 text-center">
        <p className="text-xs font-mono text-[#38B000]">WHITELIST PORTAL</p>
        <h1 className="font-pixel text-2xl sm:text-3xl text-white">Join The Lost Soles</h1>
        <p className="text-sm text-[#9AA6B2] max-w-xl mx-auto">
          Submit your player application for admin review or sign in to access your private Server Code.
        </p>
      </div>

      {/* Mode Switcher */}
      <div className="grid grid-cols-2 bg-[#16191D] border-2 border-[#2B3036] p-1 max-w-md mx-auto">
        <button
          type="button"
          onClick={() => setTab('register')}
          className={`py-2.5 text-xs font-bold cursor-pointer transition-colors ${
            tab === 'register'
              ? 'bg-[#38B000] text-[#091404]'
              : 'text-[#B0BEC5] hover:text-white'
          }`}
        >
          Register Now
        </button>
        <button
          type="button"
          onClick={() => setTab('login')}
          className={`py-2.5 text-xs font-bold cursor-pointer transition-colors ${
            tab === 'login'
              ? 'bg-[#FFB703] text-[#1A1200]'
              : 'text-[#B0BEC5] hover:text-white'
          }`}
        >
          Member Login
        </button>
      </div>

      {tab === 'register' ? (
        <div className="voxel-panel p-6 sm:p-8">
          {regSuccess ? (
            <div className="py-6 space-y-5 text-center">
              <CheckCircle2 className="w-12 h-12 text-[#38B000] mx-auto" />
              <h2 className="font-pixel text-xl text-white">Application Received</h2>
              <p className="text-sm sm:text-base text-[#CFD8DC] max-w-lg mx-auto leading-relaxed bg-[#14171A] border border-[#38B000]/40 p-5">
                Your application is currently under review by the admins. Within 1 to 5 working hours, your account will be ready. An admin will confirm your ID via the email you provided.
              </p>
              <button
                type="button"
                onClick={() => setRegSuccess(false)}
                className="voxel-btn-slate px-5 py-2 text-xs font-semibold cursor-pointer"
              >
                Submit Another Application
              </button>
            </div>
          ) : (
            <form onSubmit={handleRegisterSubmit} className="space-y-5">
              <div className="flex items-center gap-2 text-sm font-semibold text-white border-b border-[#262B31] pb-3">
                <UserPlus className="w-4 h-4 text-[#38B000]" />
                <span>Player Whitelist Application</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">
                    OC Name (Display Name)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={50}
                    value={ocName}
                    onChange={(e) => setOcName(e.target.value)}
                    placeholder="e.g., Thorne Vale"
                    className="voxel-input w-full px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">
                    In-Game Name (IGN)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={32}
                    value={ign}
                    onChange={(e) => setIgn(e.target.value)}
                    placeholder="Minecraft_Username"
                    className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">
                    Email Address
                  </label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="player@example.com"
                    className="voxel-input w-full px-3.5 py-2.5 text-sm"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Age</label>
                  <input
                    type="number"
                    required
                    min={13}
                    max={120}
                    value={age}
                    onChange={(e) => setAge(e.target.value)}
                    placeholder="18"
                    className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Gender</label>
                  <select
                    value={gender}
                    onChange={(e) => setGender(e.target.value)}
                    className="voxel-input w-full px-3.5 py-2.5 text-sm"
                  >
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Non-binary">Non-binary</option>
                    <option value="Prefer not to say">Prefer not to say</option>
                  </select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">Country</label>
                  <select
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="voxel-input w-full px-3.5 py-2.5 text-sm"
                  >
                    {ALL_COUNTRIES.map((c) => (
                      <option key={c.code} value={c.name}>
                        {c.flag} {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <label className="block text-xs font-semibold text-[#CBD5E1]">
                    Set Password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    maxLength={128}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
                  />
                </div>
              </div>

              {regError && (
                <div className="p-3 text-xs bg-[#DC2626]/15 border border-[#DC2626]/50 text-[#FCA5A5]">
                  {regError}
                </div>
              )}

              <button
                type="submit"
                disabled={regBusy}
                className="voxel-btn-emerald w-full py-3 text-sm font-bold cursor-pointer disabled:opacity-60"
              >
                {regBusy ? 'Submitting Application...' : 'Submit Whitelist Application'}
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="voxel-panel p-6 sm:p-8 max-w-lg mx-auto space-y-6">
          <div className="space-y-1 border-b border-[#262B31] pb-3">
            <h2 className="font-pixel text-lg text-white">Approved Player Sign In</h2>
            <p className="text-xs text-[#9AA6B2]">
              Only players approved by an Admin can access their private Server Code and Community uploads.
            </p>
          </div>

          <form onSubmit={handleLoginSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">
                Registered Email Address
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="player@example.com"
                className="voxel-input w-full px-3.5 py-2.5 text-sm"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#CBD5E1]">Password</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter your password"
                className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
              />
            </div>

            {loginMessage && (
              <div className="p-3 text-xs bg-[#FFB703]/10 border border-[#FFB703]/40 text-[#FFE082] flex items-start gap-2">
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{loginMessage}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loginBusy}
              className="voxel-btn-gold w-full py-2.5 text-sm font-bold cursor-pointer disabled:opacity-60"
            >
              {loginBusy ? 'Signing In...' : 'Sign In'}
            </button>
          </form>

          <div className="border-t border-[#262B31] pt-4 space-y-3">
            <p className="text-xs text-[#8A97A3] text-center">
              Verify your approved account directly with Google Sign-In
            </p>
            <button
              type="button"
              disabled={loginBusy}
              onClick={() => void handleGoogleSignIn()}
              className="voxel-btn-slate w-full py-2.5 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <KeyRound className="w-4 h-4 text-[#38B000]" />
              Continue with Google
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
