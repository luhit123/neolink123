import React, { useEffect, useMemo, useState } from 'react';
import { UserRole } from '../types';
import {
  createInstitutionStaffAccount,
  deleteInstitutionStaffAccount,
  InstitutionOption,
  listAllLoginAccounts,
  listInstitutionStaff,
  LoginAccount,
  LoginAccountRole,
  resetInstitutionStaffPassword,
  updateInstitutionStaffAccount,
} from '../services/institutionStaffService';
import CredentialsModal from './CredentialsModal';
import { confirmDialog } from '../utils/confirmDialog';
import { KeyRound, Pencil, Search, Trash2, UserPlus, Users } from 'lucide-react';
import { Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, Select, cn } from './ui';
import type { Tone } from './ui';

/**
 * Add / edit / disable / reset / remove NeoLink logins.
 *
 *  - mode 'institution': one hospital (hospital admins, or the SuperAdmin viewing it)
 *  - mode 'all':         every hospital, grouped hospital-wise (SuperAdmin)
 *
 * Who may manage what is enforced by the server; rows the viewer may not manage
 * are shown read-only. Removing a login erases it completely.
 */
type Mode = { kind: 'institution'; institutionId: string; institutionName: string } | { kind: 'all' };

interface Props {
  mode: Mode;
  /** Reports the number of accounts (used for the dashboard stat). */
  onCountChange?: (count: number) => void;
}

const STAFF_ROLES: LoginAccountRole[] = [UserRole.Doctor, UserRole.Nurse, UserRole.DataOperator];
const OFFICIALS_GROUP = '__officials__';

const ROLE_TONE: Record<string, Tone> = {
  Admin: 'primary',
  Doctor: 'primary',
  Nurse: 'success',
  'Data Operator': 'warning',
  Official: 'neutral',
};

const LoginAccountsManager: React.FC<Props> = ({ mode, onCountChange }) => {
  const isAllMode = mode.kind === 'all';
  const fixedInstitutionId = mode.kind === 'institution' ? mode.institutionId : '';

  const [accounts, setAccounts] = useState<LoginAccount[]>([]);
  const [institutions, setInstitutions] = useState<InstitutionOption[]>([]);
  const [viewerIsSuperAdmin, setViewerIsSuperAdmin] = useState(isAllMode);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; kind: 'ok' | 'err' } | null>(null);

  const [form, setForm] = useState<{ displayName: string; email: string; role: LoginAccountRole; institutionId: string }>({
    displayName: '',
    email: '',
    role: UserRole.Doctor,
    institutionId: fixedInstitutionId,
  });
  const [editing, setEditing] = useState<{ key: string; displayName: string; role: LoginAccountRole } | null>(null);
  const [issued, setIssued] = useState<{ userName: string; userEmail: string; password: string; userType: string } | null>(null);

  const [institutionFilter, setInstitutionFilter] = useState('all');
  const [search, setSearch] = useState('');

  const flash = (text: string, kind: 'ok' | 'err' = 'ok') => {
    setMessage({ text, kind });
    if (kind === 'ok') setTimeout(() => setMessage(null), 4000);
  };

  const keyOf = (account: LoginAccount) => `${account.collection}/${account.id}`;

  const load = async () => {
    setLoading(true);
    try {
      if (isAllMode) {
        const result = await listAllLoginAccounts();
        setAccounts(result.accounts);
        setInstitutions(result.institutions);
        setViewerIsSuperAdmin(true);
      } else {
        const result = await listInstitutionStaff(fixedInstitutionId);
        setAccounts(result.staff);
        setViewerIsSuperAdmin(result.viewerIsSuperAdmin);
      }
    } catch (err: any) {
      flash('Failed to load login accounts: ' + (err?.message || 'Please try again'), 'err');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAllMode, fixedInstitutionId]);

  useEffect(() => {
    onCountChange?.(accounts.length);
  }, [accounts.length, onCountChange]);

  const roleOptions = viewerIsSuperAdmin ? [UserRole.Admin as LoginAccountRole, ...STAFF_ROLES] : STAFF_ROLES;

  // ---------------------------------------------------------------- actions
  const handleCreate = async () => {
    const displayName = form.displayName.trim();
    const email = form.email.trim().toLowerCase();
    if (!displayName || !/^\S+@\S+\.\S+$/.test(email)) {
      flash('Enter the person’s name and a valid email address', 'err');
      return;
    }
    if (!form.institutionId) {
      flash('Choose the hospital this login belongs to', 'err');
      return;
    }
    setSaving(true);
    try {
      const { initialPassword } = await createInstitutionStaffAccount({
        institutionId: form.institutionId,
        displayName,
        email,
        role: form.role,
      });
      setIssued({ userName: displayName, userEmail: email, password: initialPassword, userType: form.role });
      setForm((prev) => ({ ...prev, displayName: '', email: '' }));
      await load();
      flash(`${displayName} can now sign in as ${form.role}.`);
    } catch (err: any) {
      flash(err?.message || 'Failed to create login', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (account: LoginAccount) => {
    if (!editing) return;
    setSaving(true);
    try {
      await updateInstitutionStaffAccount({
        id: account.id,
        collection: account.collection,
        displayName: editing.displayName.trim(),
        ...(account.collection === 'approved_users' ? { role: editing.role } : {}),
      });
      setEditing(null);
      await load();
      flash(`${account.displayName}'s login updated`);
    } catch (err: any) {
      flash(err?.message || 'Failed to update login', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (account: LoginAccount) => {
    const verb = account.enabled ? 'Disable' : 'Enable';
    if (account.enabled && !(await confirmDialog({
      title: `Disable ${account.displayName}'s login?`,
      message: 'They will be signed out and cannot sign in until you enable the login again.',
      confirmLabel: 'Disable',
      tone: 'danger',
    }))) return;
    setSaving(true);
    try {
      await updateInstitutionStaffAccount({ id: account.id, collection: account.collection, enabled: !account.enabled });
      await load();
      flash(`${account.displayName}'s login ${account.enabled ? 'disabled' : 'enabled'}`);
    } catch (err: any) {
      flash(err?.message || `Failed to ${verb.toLowerCase()} login`, 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (account: LoginAccount) => {
    if (!(await confirmDialog({
      title: `Give ${account.displayName} a new password?`,
      message: 'Their current password stops working and they are signed out on all devices. NeoLink shows you the new password once.',
      confirmLabel: 'Reset password',
    }))) return;
    setSaving(true);
    try {
      const { initialPassword } = await resetInstitutionStaffPassword(account.id, account.collection);
      setIssued({ userName: account.displayName, userEmail: account.email, password: initialPassword, userType: `${account.role} (password reset)` });
      flash(`${account.displayName} has a new password`);
    } catch (err: any) {
      flash(err?.message || 'Failed to reset password', 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (account: LoginAccount) => {
    const ok = await confirmDialog({
      title: `Permanently remove ${account.displayName}?`,
      message: `${account.email}\n\n` +
        'This ERASES their sign-in account: they cannot sign in or use "Forgot password" again. ' +
        'To give access again you must add them as a new login.\n\n' +
        'Patient records they wrote are kept.',
      confirmLabel: 'Remove permanently',
      tone: 'danger',
    });
    if (!ok) return;
    setSaving(true);
    try {
      await deleteInstitutionStaffAccount(account.id, account.collection);
      await load();
      flash(`${account.displayName}'s login was erased`);
    } catch (err: any) {
      flash(err?.message || 'Failed to remove login', 'err');
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------- view
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return accounts.filter((account) => {
      if (isAllMode && institutionFilter !== 'all') {
        if (institutionFilter === OFFICIALS_GROUP ? account.institutionId : account.institutionId !== institutionFilter) return false;
      }
      return !q || account.displayName.toLowerCase().includes(q) || account.email.includes(q);
    });
  }, [accounts, search, institutionFilter, isAllMode]);

  // Hospital-wise groups (all mode); one group in institution mode.
  const groups = useMemo(() => {
    const byGroup = new Map<string, { title: string; rows: LoginAccount[] }>();
    filtered.forEach((account) => {
      const key = account.institutionId || OFFICIALS_GROUP;
      const title = account.institutionId ? (account.institutionName || 'Hospital') : 'Officials (all hospitals)';
      if (!byGroup.has(key)) byGroup.set(key, { title, rows: [] });
      byGroup.get(key)!.rows.push(account);
    });
    return [...byGroup.entries()]
      .sort(([a, ga], [b, gb]) => (a === OFFICIALS_GROUP ? 1 : b === OFFICIALS_GROUP ? -1 : ga.title.localeCompare(gb.title)));
  }, [filtered]);

  const renderRow = (account: LoginAccount) => {
    const key = keyOf(account);
    if (editing?.key === key) {
      return (
        <li key={key} className="bg-primary-50/40 px-4 py-4">
          <form
            className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_200px_auto] md:items-end"
            onSubmit={(e) => { e.preventDefault(); handleSaveEdit(account); }}
          >
            <Field label="Name">
              {(control) => <Input {...control} value={editing.displayName} onChange={(e) => setEditing({ ...editing, displayName: e.target.value })} autoFocus />}
            </Field>
            {account.collection === 'approved_users' ? (
              <Field label="Role">
                {(control) => (
                  <Select {...control} value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as LoginAccountRole })}>
                    {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
                  </Select>
                )}
              </Field>
            ) : <div className="hidden md:block" />}
            <div className="flex gap-2">
              <Button type="submit" disabled={saving}>Save</Button>
              <Button variant="secondary" disabled={saving} onClick={() => setEditing(null)}>Cancel</Button>
            </div>
          </form>
        </li>
      );
    }

    return (
      <li key={key} className="flex flex-col gap-3 px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <span className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-semibold', account.enabled ? 'bg-primary-50 text-primary-700' : 'bg-slate-100 text-slate-500')}>
            {account.displayName.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
          </span>
          <div className="min-w-0">
            <p className={cn('truncate text-sm font-semibold', account.enabled ? 'text-ink' : 'text-ink-muted')}>{account.displayName}</p>
            <p className="truncate text-sm text-ink-muted">{account.email}</p>
            <div className="mt-1 flex flex-wrap gap-1.5">
              <Badge tone={ROLE_TONE[account.role] || 'neutral'}>{account.role}</Badge>
              {!account.enabled && <Badge tone="critical" dot>Disabled</Badge>}
            </div>
          </div>
        </div>
        {account.canManage ? (
          <div className="-ml-2 flex flex-wrap items-center gap-1 lg:ml-0 lg:justify-end">
            <Button size="sm" variant="ghost" disabled={saving} leadingIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditing({ key, displayName: account.displayName, role: account.role })}>Edit</Button>
            <Button size="sm" variant="ghost" disabled={saving} leadingIcon={<KeyRound className="h-4 w-4" />} onClick={() => handleReset(account)}>Reset password</Button>
            {account.collection !== 'institutions' && (
              <Button size="sm" variant="ghost" disabled={saving} onClick={() => handleToggle(account)}>{account.enabled ? 'Disable' : 'Enable'}</Button>
            )}
            <Button size="sm" variant="ghost" disabled={saving} leadingIcon={<Trash2 className="h-4 w-4" />} onClick={() => handleRemove(account)} className="text-critical-700 hover:bg-critical-50 hover:text-critical-700">Remove</Button>
          </div>
        ) : (
          <p className="text-xs text-ink-subtle">Managed by the NeoLink SuperAdmin</p>
        )}
      </li>
    );
  };

  return (
    <div className="space-y-6">
      {message && <Alert tone={message.kind === 'err' ? 'critical' : 'success'}>{message.text}</Alert>}

      {/* ---------------- add ---------------- */}
      <Card padding="lg" as="section">
        <CardHeader
          icon={<UserPlus className="h-5 w-5" />}
          title="Add a login"
          description={<>One login per person, using their own email. NeoLink makes the first password and shows it to you once.{isAllMode && ' Officials are added from Users → Officials.'}</>}
        />

        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => { e.preventDefault(); handleCreate(); }}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field label="Full name" required>
              {(control) => <Input {...control} value={form.displayName} onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))} autoComplete="off" />}
            </Field>
            <Field label="Email" required>
              {(control) => <Input {...control} type="email" inputMode="email" value={form.email} onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))} autoComplete="off" />}
            </Field>
            <Field label="Role" required>
              {(control) => (
                <Select {...control} value={form.role} onChange={(e) => setForm((prev) => ({ ...prev, role: e.target.value as LoginAccountRole }))}>
                  {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
                </Select>
              )}
            </Field>
            {isAllMode ? (
              <Field label="Hospital" required>
                {(control) => (
                  <Select {...control} value={form.institutionId} onChange={(e) => setForm((prev) => ({ ...prev, institutionId: e.target.value }))}>
                    <option value="">Choose a hospital…</option>
                    {institutions.filter((inst) => inst.isActive).map((inst) => <option key={inst.id} value={inst.id}>{inst.name}</option>)}
                  </Select>
                )}
              </Field>
            ) : (
              <div className="space-y-1.5">
                <p className="text-sm font-medium text-ink">Hospital</p>
                <p className="flex h-11 items-center rounded-lg border border-line bg-surface-muted px-3.5 text-sm text-ink-muted">{mode.kind === 'institution' ? mode.institutionName : ''}</p>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink-muted">Give the password to the person yourself. They can change it any time.</p>
            <Button type="submit" loading={saving} disabled={saving} leadingIcon={<UserPlus className="h-4 w-4" />} className="shrink-0">
              {saving ? 'Saving…' : 'Create login'}
            </Button>
          </div>
        </form>
      </Card>

      {/* ---------------- list ---------------- */}
      <Card padding="none" as="section">
        <div className="space-y-4 border-b border-line px-5 py-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink">Login accounts</h2>
              <p className="mt-0.5 text-sm text-ink-muted">Edit a role, reset a forgotten password, turn access off, or remove a login.</p>
            </div>
            <Badge className="shrink-0 tabular-nums">{filtered.length === accounts.length ? accounts.length : `${filtered.length} of ${accounts.length}`}</Badge>
          </div>
          <div className={cn('grid grid-cols-1 gap-3', isAllMode && 'md:grid-cols-[1fr_260px]')}>
            <label htmlFor="login-search" className="sr-only">Search logins</label>
            <Input id="login-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" leadingIcon={<Search className="h-4 w-4" />} />
            {isAllMode && (
              <>
                <label htmlFor="login-hospital" className="sr-only">Hospital</label>
                <Select id="login-hospital" value={institutionFilter} onChange={(e) => setInstitutionFilter(e.target.value)}>
                  <option value="all">All hospitals</option>
                  {institutions.map((inst) => <option key={inst.id} value={inst.id}>{inst.name}</option>)}
                  <option value={OFFICIALS_GROUP}>Officials</option>
                </Select>
              </>
            )}
          </div>
        </div>

        {loading ? (
          <ul className="divide-y divide-line" aria-label="Loading login accounts">
            {[0, 1, 2].map((i) => (
              <li key={i} className="flex items-center gap-3 px-4 py-4">
                <span className="h-10 w-10 animate-pulse rounded-full bg-slate-100" />
                <span className="flex-1 space-y-2">
                  <span className="block h-3 w-40 animate-pulse rounded bg-slate-100" />
                  <span className="block h-3 w-56 animate-pulse rounded bg-slate-100" />
                </span>
              </li>
            ))}
          </ul>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title={search ? 'No logins match your search' : 'No logins yet'}
            description={search ? 'Try a different name or email.' : 'Add the first login above.'}
          />
        ) : isAllMode ? (
          <div>
            {groups.map(([groupKey, group]) => (
              <div key={groupKey} className="border-b border-line last:border-b-0">
                <h3 className="flex items-center justify-between bg-surface-muted px-4 py-2 text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  <span className="truncate">{group.title}</span>
                  <span className="shrink-0 tabular-nums">{group.rows.length}</span>
                </h3>
                <ul className="divide-y divide-line">{group.rows.map(renderRow)}</ul>
              </div>
            ))}
          </div>
        ) : (
          <ul className="divide-y divide-line">{filtered.map(renderRow)}</ul>
        )}
      </Card>

      <CredentialsModal
        isOpen={issued !== null}
        onClose={() => setIssued(null)}
        userName={issued?.userName || ''}
        userEmail={issued?.userEmail || ''}
        password={issued?.password || ''}
        userType={issued?.userType || ''}
      />
    </div>
  );
};

export default LoginAccountsManager;
