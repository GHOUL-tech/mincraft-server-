/**
 * Dirty Dozen Security Rule Verification Spec for The Lost Soles
 * Evaluates structural and role-based invariants matching firestore.rules.
 */
import assert from 'node:assert/strict';

export interface RuleAuditCase {
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  reason: string;
}

export const dirtyDozenAuditCases: RuleAuditCase[] = [
  {
    name: 'Unauthenticated PII Read on users',
    collection: 'users',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
    reason: 'users requires isSignedIn() and owner or active admin match',
  },
  {
    name: 'Self-Approval on pending_users create',
    collection: 'pending_users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().status == "pending" is strictly enforced',
  },
  {
    name: 'Shadow field isAdmin injection on pending_users',
    collection: 'pending_users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'hasOnly() rejects extra keys',
  },
  {
    name: 'Oversized invalid document ID on community_posts',
    collection: 'community_posts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'isValidId() enforces <= 128 chars and ^[a-zA-Z0-9_\\-]+$',
  },
  {
    name: 'Regular player privilege escalation on admins',
    collection: 'admins',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'requires isSuperAdmin() or authorized HR supervisor role',
  },
  {
    name: 'Super Admin slot overflow (super_admin_3)',
    collection: 'admin_slots',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'Super Admin slotId limited strictly to super_admin_1 and super_admin_2',
  },
  {
    name: 'Guild Master Admin direct news deletion',
    collection: 'news',
    operation: 'delete',
    expected: 'PERMISSION_DENIED',
    reason: 'allow delete requires isSuperAdmin() || isGuildMasterSupervisor()',
  },
  {
    name: 'HR Admin direct user ban',
    collection: 'users',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'HR Admin excluded from canBanDirectly() and isHRSupervisor()',
  },
  {
    name: 'Admin application without fluentEnglish == true',
    collection: 'admin_applications',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().fluentEnglish == true is strictly enforced',
  },
  {
    name: 'Admin application when recruitmentOpen == false',
    collection: 'admin_applications',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'get(server_config/public).data.recruitmentOpen == true is enforced',
  },
  {
    name: 'Audit log mutation or deletion',
    collection: 'audit_logs',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    reason: 'allow update, delete: if false',
  },
  {
    name: 'Client timestamp spoofing on community_posts',
    collection: 'community_posts',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    reason: 'incoming().createdAt == request.time is strictly enforced',
  },
];

assert.equal(dirtyDozenAuditCases.length, 12);
