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

const inputClass =
  'mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 font-normal text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-400/20';

const roleBadge: Record<string, string> = {
  Admin: 'bg-sky-50 text-sky-700',
  Doctor: 'bg-violet-50 text-violet-700',
  Nurse: 'bg-emerald-50 text-emerald-700',
  'Data Operator': 'bg-amber-50 text-amber-700',
  Official: 'bg-slate-100 text-slate-700',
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
        <div key={key} className="grid gap-3 rounded-xl border border-sky-200 bg-sky-50/40 p-4 md:grid-cols-[1fr_200px_auto] md:items-end">
          <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
            Name
            <input type="text" value={editing.displayName} onChange={(e) => setEditing({ ...editing, displayName: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900 outline-none focus:border-sky-500" />
          </label>
          {account.collection === 'approved_users' ? (
            <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
              Role
              <select value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value as LoginAccountRole })} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900 outline-none focus:border-sky-500">
                {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
              </select>
            </label>
          ) : <div />}
          <div className="flex gap-2">
            <button type="button" disabled={saving} onClick={() => handleSaveEdit(account)} className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50">Save</button>
            <button type="button" disabled={saving} onClick={() => setEditing(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">Cancel</button>
          </div>
        </div>
      );
    }

    return (
      <div key={key} className="flex flex-col gap-3 rounded-xl border border-slate-200 p-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-center gap-3">
          <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${account.enabled ? 'bg-sky-100 text-sky-700' : 'bg-rose-100 text-rose-700'}`}>
            {account.displayName.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="truncate font-bold text-slate-900">{account.displayName}</p>
            <p className="truncate text-sm text-slate-500">{account.email}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${roleBadge[account.role] || 'bg-slate-100 text-slate-700'}`}>{account.role}</span>
          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${account.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{account.enabled ? 'Active' : 'Disabled'}</span>
          {account.canManage ? (
            <>
              {account.collection !== 'institutions' && (
                <button type="button" disabled={saving} onClick={() => handleToggle(account)} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{account.enabled ? 'Disable' : 'Enable'}</button>
              )}
              <button type="button" disabled={saving} onClick={() => setEditing({ key, displayName: account.displayName, role: account.role })} className="rounded-lg border border-sky-200 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-50">Edit</button>
              <button type="button" disabled={saving} onClick={() => handleReset(account)} className="rounded-lg border border-teal-200 px-3 py-1.5 text-xs font-bold text-teal-700 hover:bg-teal-50 disabled:opacity-50">Reset password</button>
              <button type="button" disabled={saving} onClick={() => handleRemove(account)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Remove</button>
            </>
          ) : (
            <span className="text-xs text-slate-500">Managed by the NeoLink SuperAdmin</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {message && (
        <p role={message.kind === 'err' ? 'alert' : 'status'} className={`rounded-xl border px-4 py-3 text-sm font-semibold ${message.kind === 'err' ? 'border-red-300 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
          {message.text}
        </p>
      )}

      {/* ---------------- add ---------------- */}
      <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
        <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-600">Access management</p>
        <h2 className="mt-1 text-lg font-bold text-slate-900">Add a login</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-500">
          One login per person, with their real email. NeoLink creates the first password and shows it to you once.
          {isAllMode && ' Officials are added from Users → Officials.'}
        </p>

        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">
            Full name
            <input type="text" value={form.displayName} onChange={(e) => setForm((prev) => ({ ...prev, displayName: e.target.value }))} className={inputClass} />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Email
            <input type="email" value={form.email} onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))} autoComplete="off" className={inputClass} />
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Role
            <select value={form.role} onChange={(e) => setForm((prev) => ({ ...prev, role: e.target.value as LoginAccountRole }))} className={inputClass}>
              {roleOptions.map((role) => <option key={role} value={role}>{role}</option>)}
            </select>
          </label>
          {isAllMode ? (
            <label className="text-sm font-semibold text-slate-700">
              Hospital
              <select value={form.institutionId} onChange={(e) => setForm((prev) => ({ ...prev, institutionId: e.target.value }))} className={inputClass}>
                <option value="">Choose a hospital…</option>
                {institutions.filter((inst) => inst.isActive).map((inst) => <option key={inst.id} value={inst.id}>{inst.name}</option>)}
              </select>
            </label>
          ) : (
            <div className="text-sm font-semibold text-slate-700">
              Hospital
              <p className="mt-1.5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 font-normal text-slate-700">{mode.kind === 'institution' ? mode.institutionName : ''}</p>
            </div>
          )}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span>Give the password to the person directly. They can change it to their own anytime.</span>
          <button type="button" onClick={handleCreate} disabled={saving} className="rounded-xl bg-sky-600 px-5 py-2.5 font-semibold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50">
            {saving ? 'Saving…' : 'Create login'}
          </button>
        </div>
      </section>

      {/* ---------------- list ---------------- */}
      <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Authorised login accounts</h2>
            <p className="mt-1 text-sm text-slate-500">Disable access, change a role, reset a forgotten password, or remove a login for good.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{filtered.length} of {accounts.length}</span>
        </div>

        <div className="mb-4 grid gap-3 md:grid-cols-[1fr_260px]">
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email" className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:bg-white" />
          {isAllMode && (
            <select value={institutionFilter} onChange={(e) => setInstitutionFilter(e.target.value)} className="w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-500 focus:bg-white">
              <option value="all">All hospitals</option>
              {institutions.map((inst) => <option key={inst.id} value={inst.id}>{inst.name}</option>)}
              <option value={OFFICIALS_GROUP}>Officials</option>
            </select>
          )}
        </div>

        {loading ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">Loading login accounts…</div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">No login accounts found.</div>
        ) : isAllMode ? (
          <div className="space-y-6">
            {groups.map(([groupKey, group]) => (
              <div key={groupKey}>
                <h3 className="mb-2 flex items-center justify-between text-sm font-bold text-slate-800">
                  <span>{group.title}</span>
                  <span className="text-xs font-semibold text-slate-500">{group.rows.length} login{group.rows.length === 1 ? '' : 's'}</span>
                </h3>
                <div className="space-y-2">{group.rows.map(renderRow)}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2">{filtered.map(renderRow)}</div>
        )}
      </section>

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
