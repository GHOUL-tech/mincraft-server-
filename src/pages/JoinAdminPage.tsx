import React, { useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { ArrowLeft, CheckCircle2, Lock, ShieldCheck } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ALL_COUNTRIES } from '../lib/countries';
import { OperationType, db, handleFirestoreError } from '../lib/firebase';

export function JoinAdminPage() {
  const { firebaseUser, playerProfile, serverConfigPublic, setPage } = useApp();

  const [realFullName, setRealFullName] = useState('');
  const [languagesSpoken, setLanguagesSpoken] = useState('English');
  const [fluentEnglish, setFluentEnglish] = useState(false);
  const [age, setAge] = useState(playerProfile ? String(playerProfile.age) : '');
  const [country, setCountry] = useState(playerProfile?.country || 'United States');
  const [professionalEmail, setProfessionalEmail] = useState(playerProfile?.email || '');
  const [ign, setIgn] = useState(playerProfile?.ign || '');
  const [primaryDevice, setPrimaryDevice] = useState<'PC' | 'Mobile' | 'Console'>('PC');
  const [whyAdmin, setWhyAdmin] = useState('');
  const [education, setEducation] = useState('');
  const [desiredAdminUsername, setDesiredAdminUsername] = useState('');
  const [desiredPassword, setDesiredPassword] = useState('');
  const [moderationExperience, setModerationExperience] = useState('');
  const [hoursPerWeek, setHoursPerWeek] = useState('');
  const [scenarioResponse, setScenarioResponse] = useState('');

  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  if (!serverConfigPublic.recruitmentOpen) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="voxel-panel p-8 text-center space-y-4">
          <Lock className="w-10 h-10 text-[#FFB703] mx-auto" />
          <h1 className="font-pixel text-xl text-white">Staff Recruitment Currently Closed</h1>
          <p className="text-sm text-[#9AA6B2]">
            The Admin Team has temporarily closed staff applications. Check back when recruitment reopens.
          </p>
          <button
            type="button"
            onClick={() => setPage('profile')}
            className="voxel-btn-slate px-5 py-2.5 text-xs font-semibold cursor-pointer"
          >
            Back to Profile
          </button>
        </div>
      </div>
    );
  }

  if (!firebaseUser || !playerProfile || playerProfile.status !== 'active') {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="voxel-panel p-8 text-center space-y-4">
          <h1 className="font-pixel text-xl text-white">Active Membership Required</h1>
          <p className="text-sm text-[#9AA6B2]">
            Only approved active members of The Lost Soles may apply for a staff position.
          </p>
          <button
            type="button"
            onClick={() => setPage('auth')}
            className="voxel-btn-emerald px-5 py-2.5 text-xs font-bold cursor-pointer"
          >
            Sign In
          </button>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!fluentEnglish) {
      setError('Applicant must confirm fluent English proficiency to proceed.');
      return;
    }
    if (!/^[a-zA-Z0-9_-]{3,40}$/.test(desiredAdminUsername.trim())) {
      setError(
        'Desired Admin Username / ID must be 3–40 characters using only letters, numbers, underscores, or hyphens.'
      );
      return;
    }
    if (desiredPassword.length < 6) {
      setError('Desired Admin Password must be at least 6 characters.');
      return;
    }
    if (whyAdmin.trim().length < 20 || scenarioResponse.trim().length < 20) {
      setError('Please provide thorough answers (at least 20 characters) to the essay and scenario questions.');
      return;
    }

    setBusy(true);
    try {
      const hashRes = await fetch('/api/auth/hash-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: desiredPassword }),
      });
      const hashJson = (await hashRes.json()) as { passwordHash?: string; error?: string };
      if (!hashRes.ok || !hashJson.passwordHash) {
        throw new Error(hashJson.error || 'Could not hash admin password.');
      }

      const appId = `app_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      try {
        await setDoc(doc(db, 'admin_applications', appId), {
          applicantUid: firebaseUser.uid,
          realFullName: realFullName.trim(),
          languagesSpoken: languagesSpoken.trim(),
          fluentEnglish: true,
          age: Number(age),
          country,
          professionalEmail: professionalEmail.trim(),
          ign: ign.trim(),
          primaryDevice,
          whyAdmin: whyAdmin.trim(),
          education: education.trim(),
          desiredAdminUsername: desiredAdminUsername.trim(),
          desiredPasswordHash: hashJson.passwordHash,
          moderationExperience: moderationExperience.trim(),
          hoursPerWeek: hoursPerWeek.trim(),
          scenarioResponse: scenarioResponse.trim(),
          status: 'pending',
          assignedRole: '',
          reviewedBy: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `admin_applications/${appId}`);
      }

      setSubmitted(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit application.');
    } finally {
      setBusy(false);
    }
  };

  if (submitted) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <div className="voxel-panel p-8 text-center space-y-5">
          <CheckCircle2 className="w-12 h-12 text-[#38B000] mx-auto" />
          <h1 className="font-pixel text-2xl text-white">Staff Application Submitted</h1>
          <p className="text-sm text-[#CFD8DC] leading-relaxed">
            Your application has been recorded for review by the HR Admin Supervisor and Super Admin team. You will be contacted at{' '}
            <strong className="text-white">{professionalEmail}</strong> if selected for onboarding.
          </p>
          <button
            type="button"
            onClick={() => setPage('profile')}
            className="voxel-btn-emerald px-6 py-2.5 text-sm font-bold cursor-pointer"
          >
            Return to My Profile
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
      <div className="flex items-center justify-between gap-4 border-b border-[#262B31] pb-5">
        <div className="space-y-1.5">
          <button
            type="button"
            onClick={() => setPage('profile')}
            className="inline-flex items-center gap-1.5 text-xs text-[#9AA6B2] hover:text-white mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Profile
          </button>
          <h1 className="font-pixel text-2xl sm:text-3xl text-white">Join as Admin on Server</h1>
          <p className="text-sm text-[#9AA6B2]">
            Complete all vetting fields below honestly. Applications are reviewed by HR Admin Supervision.
          </p>
        </div>
        <ShieldCheck className="w-9 h-9 text-[#FFB703] shrink-0 hidden sm:block" />
      </div>

      <form onSubmit={handleSubmit} className="voxel-panel p-6 sm:p-8 space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#CBD5E1]">Real Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={100}
              value={realFullName}
              onChange={(e) => setRealFullName(e.target.value)}
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Professional Email Address
            </label>
            <input
              type="email"
              required
              value={professionalEmail}
              onChange={(e) => setProfessionalEmail(e.target.value)}
              placeholder="Where we can reach you professionally"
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
              className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
            />
          </div>

          <div className="space-y-1.5">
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
              className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Primary Gaming Device
            </label>
            <select
              value={primaryDevice}
              onChange={(e) => setPrimaryDevice(e.target.value as 'PC' | 'Mobile' | 'Console')}
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            >
              <option value="PC">PC (Java / Bedrock)</option>
              <option value="Mobile">Mobile</option>
              <option value="Console">Console</option>
            </select>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">Languages Spoken</label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={languagesSpoken}
              onChange={(e) => setLanguagesSpoken(e.target.value)}
              placeholder="e.g., English (Fluent), Spanish"
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
            <label className="flex items-start gap-2.5 pt-2 cursor-pointer text-xs text-[#FFE082]">
              <input
                type="checkbox"
                checked={fluentEnglish}
                onChange={(e) => setFluentEnglish(e.target.checked)}
                className="mt-0.5 accent-[#38B000]"
              />
              <span>
                <strong>Mandatory Requirement:</strong> Applicant must be a fluent English speaker. I confirm I read, write, and moderate fluently in English.
              </span>
            </label>
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Educational Background / Current Education
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={200}
              value={education}
              onChange={(e) => setEducation(e.target.value)}
              placeholder="e.g., Undergraduate in Computer Science / High School Senior"
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Desired Admin Username / ID
            </label>
            <input
              type="text"
              required
              minLength={3}
              maxLength={40}
              value={desiredAdminUsername}
              onChange={(e) => setDesiredAdminUsername(e.target.value)}
              placeholder="e.g., warden_alex"
              className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Desired Admin Password
            </label>
            <input
              type="password"
              required
              minLength={6}
              maxLength={128}
              value={desiredPassword}
              onChange={(e) => setDesiredPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              className="voxel-input w-full px-3.5 py-2.5 text-sm font-mono"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Why do you want to become an Admin?
            </label>
            <textarea
              required
              minLength={20}
              maxLength={3000}
              rows={4}
              value={whyAdmin}
              onChange={(e) => setWhyAdmin(e.target.value)}
              placeholder="Describe your motivation and what you bring to The Lost Soles leadership..."
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Previous moderation or server management experience?
            </label>
            <textarea
              required
              minLength={5}
              maxLength={2000}
              rows={3}
              value={moderationExperience}
              onChange={(e) => setModerationExperience(e.target.value)}
              placeholder="Detail any Discord, Minecraft, or community moderation background..."
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              How many hours per week can you dedicate to server moderation?
            </label>
            <input
              type="text"
              required
              maxLength={50}
              value={hoursPerWeek}
              onChange={(e) => setHoursPerWeek(e.target.value)}
              placeholder="e.g., 12–15 hours per week"
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="space-y-1.5 sm:col-span-2">
            <label className="block text-xs font-semibold text-[#CBD5E1]">
              Scenario Question: How would you handle a close friend caught breaking the server code-sharing or griefing rules?
            </label>
            <textarea
              required
              minLength={20}
              maxLength={3000}
              rows={4}
              value={scenarioResponse}
              onChange={(e) => setScenarioResponse(e.target.value)}
              placeholder="Explain the exact steps you would take, evidence preservation, and impartiality..."
              className="voxel-input w-full px-3.5 py-2.5 text-sm"
            />
          </div>
        </div>

        {error && (
          <div className="p-3.5 text-xs bg-[#DC2626]/15 border border-[#DC2626]/50 text-[#FCA5A5]">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className="voxel-btn-gold w-full py-3 text-sm font-bold cursor-pointer disabled:opacity-60"
        >
          {busy ? 'Submitting Application...' : 'Submit Admin Application'}
        </button>
      </form>
    </div>
  );
}
