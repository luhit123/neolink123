import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { BedCapacity, ReportRequest, ReportRequestStatus, ReportResponse, UserRole } from '../types';
import { SCHEDULED_LANGUAGES } from '../utils/dischargeLanguageService';
import {
  createInstitutionStaffAccount,
  deleteInstitutionStaffAccount,
  InstitutionStaffAccount,
  InstitutionStaffRole,
  listInstitutionStaff,
  updateInstitutionStaffAccount,
} from '../services/institutionStaffService';

interface AdminDashboardProps {
  institutionId: string;
  institutionName: string;
  adminEmail: string;
  onBack: () => void;
}

type AdminTab = 'overview' | 'beds' | 'staff' | 'settings' | 'requests';

const BED_UNITS: Array<{ key: keyof BedCapacity; label: string; hint?: string }> = [
  { key: 'PICU', label: 'PICU', hint: 'Pediatric Intensive Care' },
  { key: 'NICU_INBORN', label: 'NICU Inborn', hint: 'Born in this hospital' },
  { key: 'NICU_OUTBORN', label: 'NICU Outborn', hint: 'Referred from outside' },
  { key: 'SNCU', label: 'SNCU', hint: 'Special Newborn Care' },
  { key: 'HDU', label: 'HDU', hint: 'High Dependency Unit' },
  { key: 'GENERAL_WARD', label: 'General Ward' },
];

const AdminDashboard: React.FC<AdminDashboardProps> = ({
  institutionId,
  institutionName,
  adminEmail,
  onBack,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const [bedCapacity, setBedCapacity] = useState<BedCapacity>({
    PICU: 0,
    NICU: 0,
    NICU_INBORN: 0,
    NICU_OUTBORN: 0,
    SNCU: 0,
    HDU: 0,
    GENERAL_WARD: 0,
  });
  const [editingBeds, setEditingBeds] = useState(false);

  const [doctors, setDoctors] = useState<string[]>([]);
  const [newDoctorName, setNewDoctorName] = useState('');
  const [editingDoctorIndex, setEditingDoctorIndex] = useState<number | null>(null);
  const [editDoctorName, setEditDoctorName] = useState('');

  const [institutionStaff, setInstitutionStaff] = useState<InstitutionStaffAccount[]>([]);
  const [loadingInstitutionStaff, setLoadingInstitutionStaff] = useState(false);
  const [savingInstitutionStaff, setSavingInstitutionStaff] = useState(false);
  const [staffForm, setStaffForm] = useState<{
    displayName: string;
    email: string;
    password: string;
    role: InstitutionStaffRole;
  }>({
    displayName: '',
    email: '',
    password: '',
    role: UserRole.Doctor,
  });
  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editingStaffName, setEditingStaffName] = useState('');
  const [editingStaffRole, setEditingStaffRole] = useState<InstitutionStaffRole>(UserRole.Doctor);
  const [editingStaffPassword, setEditingStaffPassword] = useState('');

  const [dischargeLanguage, setDischargeLanguage] = useState('english');
  const [shiftStartTime, setShiftStartTime] = useState('00:00');

  const [reportRequests, setReportRequests] = useState<ReportRequest[]>([]);
  const [loadingReportRequests, setLoadingReportRequests] = useState(false);
  const [selectedReportRequest, setSelectedReportRequest] = useState<ReportRequest | null>(null);
  const [responseNote, setResponseNote] = useState('');
  const [responsePdfFile, setResponsePdfFile] = useState<File | null>(null);
  const [submittingResponse, setSubmittingResponse] = useState(false);

  useEffect(() => {
    loadBedCapacity();
    loadDoctors();
    loadInstitutionStaff();
    loadDischargeLanguage();
    loadReportRequests();
  }, [institutionId]);

  const loadInstitutionStaff = async () => {
    setLoadingInstitutionStaff(true);
    try {
      setInstitutionStaff(await listInstitutionStaff(institutionId));
    } catch (err: any) {
      flash('Failed to load login accounts: ' + (err?.message || 'Please try again'), 'err');
    } finally {
      setLoadingInstitutionStaff(false);
    }
  };

  const resetStaffForm = () => {
    setStaffForm({ displayName: '', email: '', password: '', role: UserRole.Doctor });
  };

  const handleCreateInstitutionStaff = async () => {
    const displayName = staffForm.displayName.trim();
    const email = staffForm.email.trim().toLowerCase();
    if (!displayName || !/^\S+@\S+\.\S+$/.test(email)) {
      flash('Enter the staff member name and a valid email address', 'err');
      return;
    }
    if (staffForm.password.length < 12) {
      flash('Use a temporary password of at least 12 characters', 'err');
      return;
    }

    setSavingInstitutionStaff(true);
    try {
      await createInstitutionStaffAccount({
        institutionId,
        displayName,
        email,
        password: staffForm.password,
        role: staffForm.role,
      });
      resetStaffForm();
      await loadInstitutionStaff();
      flash(`${displayName} can now sign in as ${staffForm.role}. They will choose their own password at first sign-in.`);
    } catch (err: any) {
      flash(err?.message || 'Failed to create login account', 'err');
    } finally {
      setSavingInstitutionStaff(false);
    }
  };

  const handleUpdateInstitutionStaff = async (staff: InstitutionStaffAccount, changes: {
    enabled?: boolean;
    role?: InstitutionStaffRole;
    displayName?: string;
  }) => {
    setSavingInstitutionStaff(true);
    try {
      await updateInstitutionStaffAccount({
        id: staff.id,
        ...changes,
        ...(editingStaffPassword ? { newPassword: editingStaffPassword } : {}),
      });
      setEditingStaffId(null);
      setEditingStaffName('');
      setEditingStaffRole(UserRole.Doctor);
      setEditingStaffPassword('');
      await loadInstitutionStaff();
      flash(editingStaffPassword
        ? `${staff.displayName} has a new temporary password and was signed out everywhere. They will choose their own at next sign-in.`
        : `${staff.displayName} account updated`);
    } catch (err: any) {
      flash(err?.message || 'Failed to update login account', 'err');
    } finally {
      setSavingInstitutionStaff(false);
    }
  };

  const handleRemoveInstitutionStaff = async (staff: InstitutionStaffAccount) => {
    if (!window.confirm(`Remove ${staff.displayName}'s login permanently? They will no longer be able to sign in.`)) return;
    setSavingInstitutionStaff(true);
    try {
      await deleteInstitutionStaffAccount(staff.id);
      await loadInstitutionStaff();
      flash(`${staff.displayName}'s login was removed`);
    } catch (err: any) {
      flash(err?.message || 'Failed to remove login account', 'err');
    } finally {
      setSavingInstitutionStaff(false);
    }
  };

  const totalBeds = useMemo(
    () =>
      (bedCapacity.PICU || 0) +
      (bedCapacity.NICU_INBORN || 0) +
      (bedCapacity.NICU_OUTBORN || 0) +
      (bedCapacity.SNCU || 0) +
      (bedCapacity.HDU || 0) +
      (bedCapacity.GENERAL_WARD || 0),
    [bedCapacity]
  );

  const pendingRequests = useMemo(
    () => reportRequests.filter((r) => r.status === ReportRequestStatus.Pending).length,
    [reportRequests]
  );

  const selectedLanguage = SCHEDULED_LANGUAGES.find((l) => l.code === dischargeLanguage);

  const flash = (message: string, kind: 'ok' | 'err' = 'ok') => {
    if (kind === 'ok') {
      setSuccess(message);
      setError('');
      setTimeout(() => setSuccess(''), 3000);
    } else {
      setError(message);
      setSuccess('');
    }
  };

  const loadDischargeLanguage = async () => {
    try {
      const institutionDoc = await getDoc(doc(db, 'institutions', institutionId));
      if (!institutionDoc.exists()) return;
      const data = institutionDoc.data();
      setDischargeLanguage(data.dischargeLanguage || 'english');
      setShiftStartTime(data.shiftStartTime || '00:00');
    } catch (err: any) {
      console.error('Error loading institution settings:', err);
    }
  };

  const saveDischargeLanguage = async (language: string) => {
    try {
      await updateDoc(doc(db, 'institutions', institutionId), { dischargeLanguage: language });
      setDischargeLanguage(language);
      flash('Discharge language updated');
    } catch (err: any) {
      flash('Failed to save discharge language: ' + err.message, 'err');
    }
  };

  const saveShiftStartTime = async (time: string) => {
    if (!institutionId) {
      flash('Institution ID is missing', 'err');
      return;
    }
    try {
      await updateDoc(doc(db, 'institutions', institutionId), { shiftStartTime: time });
      setShiftStartTime(time);
      flash(`Shift start time set to ${time}`);
    } catch (err: any) {
      flash('Failed to save shift start time: ' + err.message, 'err');
    }
  };

  const loadReportRequests = async () => {
    setLoadingReportRequests(true);
    try {
      const snapshot = await getDocs(
        query(collection(db, 'reportRequests'), where('institutionId', '==', institutionId))
      );
      const requests = snapshot.docs.map((d) => ({ id: d.id, ...d.data() } as ReportRequest));
      requests.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setReportRequests(requests);
    } catch (err: any) {
      flash('Failed to load report requests: ' + err.message, 'err');
    } finally {
      setLoadingReportRequests(false);
    }
  };

  const updateReportRequestStatus = async (requestId: string, status: ReportRequestStatus) => {
    try {
      const updatedAt = new Date().toISOString();
      await updateDoc(doc(db, 'reportRequests', requestId), { status, updatedAt });
      setReportRequests((prev) =>
        prev.map((req) => (req.id === requestId ? { ...req, status, updatedAt } : req))
      );
      if (selectedReportRequest?.id === requestId) {
        setSelectedReportRequest((prev) => (prev ? { ...prev, status, updatedAt } : prev));
      }
    } catch (err: any) {
      flash('Failed to update request status: ' + err.message, 'err');
    }
  };

  const submitReportResponse = async () => {
    if (!selectedReportRequest) return;
    if (!responseNote.trim() && !responsePdfFile) {
      flash('Provide a note or upload a PDF', 'err');
      return;
    }

    setSubmittingResponse(true);
    setError('');
    try {
      let pdfUrl = '';
      let pdfFileName = '';
      let pdfSize = 0;

      if (responsePdfFile) {
        const { getStorage, ref, uploadBytes, getDownloadURL } = await import('firebase/storage');
        const storage = getStorage();
        const fileName = `report_responses/${institutionId}/${Date.now()}_${responsePdfFile.name}`;
        const storageRef = ref(storage, fileName);
        const snapshot = await uploadBytes(storageRef, responsePdfFile);
        pdfUrl = await getDownloadURL(snapshot.ref);
        pdfFileName = responsePdfFile.name;
        pdfSize = responsePdfFile.size;
      }

      const responseData: Omit<ReportResponse, 'id'> = {
        requestId: selectedReportRequest.id,
        responderId: institutionId,
        responderEmail: adminEmail,
        responderName: `${institutionName} Admin`,
        responderRole: UserRole.Admin,
        responseType: responsePdfFile && responseNote.trim() ? 'Both' : responsePdfFile ? 'PDF' : 'Note',
        note: responseNote.trim() || undefined,
        pdfUrl: pdfUrl || undefined,
        pdfFileName: pdfFileName || undefined,
        pdfSize: pdfSize || undefined,
        createdAt: new Date().toISOString(),
        isRead: false,
      };

      await addDoc(collection(db, 'reportResponses'), responseData);
      await updateReportRequestStatus(selectedReportRequest.id, ReportRequestStatus.Completed);
      setSelectedReportRequest(null);
      setResponseNote('');
      setResponsePdfFile(null);
      await loadReportRequests();
      flash('Response sent successfully');
    } catch (err: any) {
      flash('Failed to submit response: ' + err.message, 'err');
    } finally {
      setSubmittingResponse(false);
    }
  };

  const loadBedCapacity = async () => {
    try {
      const institutionDoc = await getDoc(doc(db, 'institutions', institutionId));
      if (!institutionDoc.exists()) return;
      const data = institutionDoc.data();
      if (data.bedCapacity) {
        setBedCapacity({
          ...data.bedCapacity,
          NICU_INBORN: data.bedCapacity.NICU_INBORN || 0,
          NICU_OUTBORN: data.bedCapacity.NICU_OUTBORN || 0,
        });
      }
    } catch (err: any) {
      console.error('Error loading bed capacity:', err);
    }
  };

  const loadDoctors = async () => {
    try {
      const institutionDoc = await getDoc(doc(db, 'institutions', institutionId));
      if (!institutionDoc.exists()) return;
      const data = institutionDoc.data();
      setDoctors(Array.isArray(data.doctors) ? data.doctors : []);
    } catch (err: any) {
      console.error('Error loading staff:', err);
    }
  };

  const handleAddDoctor = async () => {
    if (!newDoctorName.trim()) {
      flash('Staff member name is required', 'err');
      return;
    }
    if (doctors.some((d) => d.toLowerCase() === newDoctorName.trim().toLowerCase())) {
      flash('This staff member already exists', 'err');
      return;
    }
    try {
      const updatedDoctors = [...doctors, newDoctorName.trim()];
      await updateDoc(doc(db, 'institutions', institutionId), { doctors: updatedDoctors });
      setDoctors(updatedDoctors);
      setNewDoctorName('');
      flash(`Added ${newDoctorName.trim()}`);
    } catch (err: any) {
      flash('Failed to add staff member: ' + err.message, 'err');
    }
  };

  const handleUpdateDoctor = async (index: number) => {
    if (!editDoctorName.trim()) {
      flash('Staff member name is required', 'err');
      return;
    }
    if (doctors.some((d, i) => i !== index && d.toLowerCase() === editDoctorName.trim().toLowerCase())) {
      flash('This staff member already exists', 'err');
      return;
    }
    try {
      const updatedDoctors = [...doctors];
      updatedDoctors[index] = editDoctorName.trim();
      await updateDoc(doc(db, 'institutions', institutionId), { doctors: updatedDoctors });
      setDoctors(updatedDoctors);
      setEditingDoctorIndex(null);
      setEditDoctorName('');
      flash('Staff member updated');
    } catch (err: any) {
      flash('Failed to update staff member: ' + err.message, 'err');
    }
  };

  const handleDeleteDoctor = async (index: number) => {
    const doctorName = doctors[index];
    if (!confirm(`Remove "${doctorName}" from the staff list?`)) return;
    try {
      const updatedDoctors = doctors.filter((_, i) => i !== index);
      await updateDoc(doc(db, 'institutions', institutionId), { doctors: updatedDoctors });
      setDoctors(updatedDoctors);
      flash(`Removed ${doctorName}`);
    } catch (err: any) {
      flash('Failed to remove staff member: ' + err.message, 'err');
    }
  };

  const handleUpdateBedCapacity = async () => {
    const allCapacities = [
      bedCapacity.PICU,
      bedCapacity.NICU_INBORN || 0,
      bedCapacity.NICU_OUTBORN || 0,
      bedCapacity.SNCU || 0,
      bedCapacity.HDU || 0,
      bedCapacity.GENERAL_WARD || 0,
    ];
    if (allCapacities.some((cap) => cap < 0)) {
      flash('Bed capacity cannot be negative', 'err');
      return;
    }
    try {
      const totalNICU = (bedCapacity.NICU_INBORN || 0) + (bedCapacity.NICU_OUTBORN || 0);
      await updateDoc(doc(db, 'institutions', institutionId), {
        bedCapacity: { ...bedCapacity, NICU: totalNICU },
      });
      setEditingBeds(false);
      flash('Bed capacity saved');
    } catch (err: any) {
      flash('Failed to update bed capacity: ' + err.message, 'err');
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; badge?: number }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'beds', label: 'Beds' },
    { id: 'staff', label: 'Staff' },
    { id: 'settings', label: 'Settings' },
    { id: 'requests', label: 'Requests', badge: pendingRequests || undefined },
  ];

  const statusTone = (status: ReportRequestStatus) => {
    switch (status) {
      case ReportRequestStatus.Pending:
        return 'bg-amber-50 text-amber-800 border-amber-200';
      case ReportRequestStatus.InProgress:
        return 'bg-sky-50 text-sky-800 border-sky-200';
      case ReportRequestStatus.Completed:
        return 'bg-emerald-50 text-emerald-800 border-emerald-200';
      default:
        return 'bg-rose-50 text-rose-800 border-rose-200';
    }
  };

  return (
    <div className="min-h-screen neolink-app">
      <header className="sticky top-0 z-40 border-b border-sky-100 bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-6xl px-4 py-4 sm:px-6">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-600">Institution admin</p>
              <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">Admin dashboard</h1>
              <p className="mt-1 truncate text-sm text-slate-500">
                {institutionName} · {adminEmail}
              </p>
            </div>
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-700 transition hover:bg-sky-100"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 19l-7-7m0 0l7-7m-7 7h18" />
              </svg>
              Back
            </button>
          </div>

          <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  setSelectedReportRequest(null);
                  if (tab.id === 'requests') loadReportRequests();
                }}
                className={`relative inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                  activeTab === tab.id
                    ? 'bg-sky-500 text-white shadow-md shadow-sky-500/20'
                    : 'bg-slate-50 text-slate-600 hover:bg-sky-50 hover:text-sky-700 border border-slate-200'
                }`}
              >
                {tab.label}
                {tab.badge ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-rose-500 text-white'
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 pb-24">
        {success && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{success}</span>
            <button type="button" onClick={() => setSuccess('')} className="font-semibold">
              Dismiss
            </button>
          </div>
        )}
        {error && (
          <div className="mb-4 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
            <span>{error}</span>
            <button type="button" onClick={() => setError('')} className="font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-5">
            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                { label: 'Configured beds', value: totalBeds, hint: 'Across all units' },
                { label: 'Login accounts', value: institutionStaff.length, hint: 'Doctors, nurses & data operators' },
                { label: 'Pending requests', value: pendingRequests, hint: 'Official report asks' },
                { label: 'Shift start', value: shiftStartTime, hint: 'Reporting day boundary' },
              ].map((stat) => (
                <div key={stat.label} className="rounded-2xl border border-sky-100 bg-white p-4 shadow-sm">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{stat.label}</p>
                  <p className="mt-2 text-3xl font-bold tracking-tight text-slate-900">{stat.value}</p>
                  <p className="mt-1 text-xs text-slate-500">{stat.hint}</p>
                </div>
              ))}
            </section>

            <section className="grid gap-3 md:grid-cols-2">
              <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm">
                <h2 className="text-base font-bold text-slate-900">Quick actions</h2>
                <p className="mt-1 text-sm text-slate-500">Configure the essentials for daily clinical operations.</p>
                <div className="mt-4 grid gap-2">
                  {[
                    { id: 'beds' as const, title: 'Manage bed capacity', desc: 'PICU, NICU, SNCU, HDU, ward' },
                    { id: 'staff' as const, title: 'Manage staff access', desc: 'Create, disable or remove logins' },
                    { id: 'settings' as const, title: 'Institution settings', desc: 'Language & shift timing' },
                    { id: 'requests' as const, title: 'Official report requests', desc: pendingRequests ? `${pendingRequests} pending` : 'No pending items' },
                  ].map((action) => (
                    <button
                      key={action.id}
                      type="button"
                      onClick={() => setActiveTab(action.id)}
                      className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-left transition hover:border-sky-300 hover:bg-sky-50"
                    >
                      <p className="text-sm font-semibold text-slate-900">{action.title}</p>
                      <p className="text-xs text-slate-500">{action.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm">
                <h2 className="text-base font-bold text-slate-900">Current configuration</h2>
                <dl className="mt-4 space-y-3 text-sm">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <dt className="text-slate-500">Discharge language</dt>
                    <dd className="font-semibold text-slate-900">
                      {selectedLanguage?.nativeName || 'English'}
                      <span className="ml-1 text-xs font-normal text-slate-500">({selectedLanguage?.name || 'English'})</span>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
                    <dt className="text-slate-500">Access model</dt>
                    <dd className="font-semibold text-slate-900">Shared admin login</dd>
                  </div>
                  <div className="flex items-start justify-between gap-3">
                    <dt className="text-slate-500">Staff records</dt>
                    <dd className="max-w-[60%] text-right text-slate-700">
                      Individual email/password accounts with role-based clinical access
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'beds' && (
          <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Bed capacity</h2>
                <p className="mt-1 text-sm text-slate-500">Used for occupancy tracking across units.</p>
              </div>
              {!editingBeds ? (
                <button
                  type="button"
                  onClick={() => setEditingBeds(true)}
                  className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-sky-500/20 hover:bg-sky-600"
                >
                  Edit capacity
                </button>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleUpdateBedCapacity}
                    className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-600"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBeds(false);
                      loadBedCapacity();
                    }}
                    className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                </div>
              )}
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {BED_UNITS.map((unit) => (
                <div key={unit.key} className="rounded-xl border border-sky-100 bg-sky-50/40 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-slate-900">{unit.label}</p>
                      {unit.hint && <p className="text-xs text-slate-500">{unit.hint}</p>}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <input
                      type="number"
                      min={0}
                      disabled={!editingBeds}
                      value={bedCapacity[unit.key] || 0}
                      onChange={(e) =>
                        setBedCapacity({ ...bedCapacity, [unit.key]: parseInt(e.target.value, 10) || 0 })
                      }
                      className="w-24 rounded-xl border border-sky-200 bg-white px-3 py-2 text-center text-lg font-bold text-slate-900 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 disabled:opacity-60"
                    />
                    <span className="text-sm text-slate-500">beds</span>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-4 text-sm text-slate-500">
              Total configured capacity: <span className="font-semibold text-slate-800">{totalBeds}</span> beds
            </p>
          </section>
        )}

        {activeTab === 'staff' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-sky-600">Access management</p>
                    <h2 className="mt-1 text-lg font-bold text-slate-900">Create a staff login</h2>
                    <p className="mt-1 max-w-2xl text-sm text-slate-500">
                      Create one email/password account per authorised staff member. Passwords are used only by Firebase Authentication and are never stored in NeoLink.
                    </p>
                  </div>
                  <span className="rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">Institution-scoped</span>
                </div>
              </div>

              <div className="grid gap-3 md:grid-cols-2">
                <label className="text-sm font-semibold text-slate-700">
                  Staff name
                  <input
                    type="text"
                    value={staffForm.displayName}
                    onChange={(e) => setStaffForm((prev) => ({ ...prev, displayName: e.target.value }))}
                    placeholder="e.g. Dr. Ananya Sharma"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 font-normal text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-400/20"
                  />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Login email
                  <input
                    type="email"
                    value={staffForm.email}
                    onChange={(e) => setStaffForm((prev) => ({ ...prev, email: e.target.value }))}
                    placeholder="staff@institution.org"
                    autoComplete="off"
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 font-normal text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-400/20"
                  />
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Role
                  <select
                    value={staffForm.role}
                    onChange={(e) => setStaffForm((prev) => ({ ...prev, role: e.target.value as InstitutionStaffRole }))}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 font-normal text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-400/20"
                  >
                    <option value={UserRole.Doctor}>Doctor — clinical notes, diagnosis and treatment</option>
                    <option value={UserRole.Nurse}>Nurse — patient and bedside data, no clinical notes</option>
                    <option value={UserRole.DataOperator}>Data Operator — demographic/data entry only</option>
                  </select>
                </label>
                <label className="text-sm font-semibold text-slate-700">
                  Temporary password
                  <input
                    type="password"
                    value={staffForm.password}
                    onChange={(e) => setStaffForm((prev) => ({ ...prev, password: e.target.value }))}
                    placeholder="At least 12 characters"
                    autoComplete="new-password"
                    minLength={12}
                    className="mt-1.5 w-full rounded-xl border border-slate-300 bg-slate-50 px-4 py-2.5 font-normal text-slate-900 outline-none focus:border-sky-500 focus:bg-white focus:ring-2 focus:ring-sky-400/20"
                  />
                </label>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                <span>Share the temporary password in person or by phone. They will be asked to choose their own password the first time they sign in. Do not write it into patient records or notes.</span>
                <button
                  type="button"
                  onClick={handleCreateInstitutionStaff}
                  disabled={savingInstitutionStaff}
                  className="rounded-xl bg-sky-600 px-5 py-2.5 font-semibold text-white shadow-sm hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {savingInstitutionStaff ? 'Saving…' : 'Create login'}
                </button>
              </div>
            </section>

            <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Authorised login accounts</h2>
                  <p className="mt-1 text-sm text-slate-500">Disable access temporarily, change a role, set a new password, or permanently remove the account.</p>
                </div>
                <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{institutionStaff.length} account{institutionStaff.length === 1 ? '' : 's'}</span>
              </div>

              {loadingInstitutionStaff ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center text-sm text-slate-500">Loading authorised accounts…</div>
              ) : institutionStaff.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-10 text-center">
                  <p className="font-medium text-slate-700">No individual staff logins yet</p>
                  <p className="mt-1 text-sm text-slate-500">Create the first Doctor, Nurse, or Data Operator account above.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {institutionStaff.map((staff) => {
                    const isEditing = editingStaffId === staff.id;
                    return (
                      <div key={staff.id} className={`rounded-xl border p-4 ${staff.enabled ? 'border-slate-200 bg-white' : 'border-rose-200 bg-rose-50/40'}`}>
                        {isEditing ? (
                          <div className="grid gap-3 md:grid-cols-[1.2fr_1fr_1.2fr_auto] md:items-end">
                            <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                              Name
                              <input value={editingStaffName} onChange={(e) => setEditingStaffName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900 outline-none focus:border-sky-500" />
                            </label>
                            <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                              Role
                              <select value={editingStaffRole} onChange={(e) => setEditingStaffRole(e.target.value as InstitutionStaffRole)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900 outline-none focus:border-sky-500">
                                <option value={UserRole.Doctor}>Doctor</option>
                                <option value={UserRole.Nurse}>Nurse</option>
                                <option value={UserRole.DataOperator}>Data Operator</option>
                              </select>
                            </label>
                            <label className="text-xs font-bold uppercase tracking-wide text-slate-500">
                              New temporary password (forgot password)
                              <input type="password" value={editingStaffPassword} onChange={(e) => setEditingStaffPassword(e.target.value)} placeholder="At least 12 characters" title="Signs them out everywhere; they choose their own password at next sign-in" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-normal normal-case tracking-normal text-slate-900 outline-none focus:border-sky-500" />
                            </label>
                            <div className="flex gap-2">
                              <button type="button" disabled={savingInstitutionStaff} onClick={() => handleUpdateInstitutionStaff(staff, { displayName: editingStaffName.trim(), role: editingStaffRole })} className="rounded-lg bg-sky-600 px-3 py-2 text-xs font-bold text-white hover:bg-sky-700 disabled:opacity-50">Save</button>
                              <button type="button" disabled={savingInstitutionStaff} onClick={() => { setEditingStaffId(null); setEditingStaffPassword(''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">Cancel</button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                            <div className="flex min-w-0 items-center gap-3">
                              <div className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold ${staff.enabled ? 'bg-sky-100 text-sky-700' : 'bg-rose-100 text-rose-700'}`}>
                                {staff.displayName.split(' ').map((part) => part[0]).join('').slice(0, 2).toUpperCase()}
                              </div>
                              <div className="min-w-0">
                                <p className="truncate font-bold text-slate-900">{staff.displayName}</p>
                                <p className="truncate text-sm text-slate-500">{staff.email}</p>
                              </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-full bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-700">{staff.role}</span>
                              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${staff.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>{staff.enabled ? 'Active' : 'Disabled'}</span>
                              <button type="button" disabled={savingInstitutionStaff} onClick={() => handleUpdateInstitutionStaff(staff, { enabled: !staff.enabled })} className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">{staff.enabled ? 'Disable' : 'Enable'}</button>
                              <button type="button" disabled={savingInstitutionStaff} onClick={() => { setEditingStaffId(staff.id); setEditingStaffName(staff.displayName); setEditingStaffRole(staff.role); setEditingStaffPassword(''); }} className="rounded-lg border border-sky-200 px-3 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-50 disabled:opacity-50">Edit</button>
                              <button type="button" disabled={savingInstitutionStaff} onClick={() => handleRemoveInstitutionStaff(staff)} className="rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50 disabled:opacity-50">Remove</button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-sky-100 bg-sky-50/60 p-5">
              <h2 className="text-base font-bold text-slate-900">Role boundaries</h2>
              <div className="mt-3 grid gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-violet-200 bg-white p-3 text-sm"><p className="font-bold text-violet-800">Doctor</p><p className="mt-1 text-slate-600">Can document clinical notes, diagnosis, treatment, referrals, and mortality records.</p></div>
                <div className="rounded-xl border border-emerald-200 bg-white p-3 text-sm"><p className="font-bold text-emerald-800">Nurse</p><p className="mt-1 text-slate-600">Can enter patient and bedside data, but cannot create or edit clinical notes.</p></div>
                <div className="rounded-xl border border-amber-200 bg-white p-3 text-sm"><p className="font-bold text-amber-800">Data Operator</p><p className="mt-1 text-slate-600">Can enter administrative and demographic data only; no clinical documentation.</p></div>
              </div>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6">
              <div className="mb-5">
                <h2 className="text-lg font-bold text-slate-900">Clinical form names</h2>
                <p className="mt-1 text-sm text-slate-500">Optional display names used in doctor-in-charge and discharge dropdowns. These do not grant access.</p>
              </div>

              <div className="mb-5 flex flex-col gap-2 sm:flex-row">
                <input type="text" value={newDoctorName} onChange={(e) => setNewDoctorName(e.target.value)} placeholder="e.g. Dr. Ananya Sharma" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddDoctor(); } }} className="flex-1 rounded-xl border border-sky-200 px-4 py-2.5 text-sm text-slate-900 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20" />
                <button type="button" onClick={handleAddDoctor} disabled={!newDoctorName.trim()} className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-50">Add name</button>
              </div>

              {doctors.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">No clinical form names added.</div>
              ) : (
                <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                  {doctors.map((doctor, index) => (
                    <div key={`${doctor}-${index}`} className="flex items-center justify-between gap-3 px-4 py-3">
                      {editingDoctorIndex === index ? (
                        <div className="flex flex-1 items-center gap-2"><input type="text" value={editDoctorName} onChange={(e) => setEditDoctorName(e.target.value)} className="flex-1 rounded-lg border border-sky-200 px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-sky-400/20" autoFocus /><button type="button" onClick={() => handleUpdateDoctor(index)} className="rounded-lg bg-sky-500 px-3 py-2 text-xs font-semibold text-white">Save</button><button type="button" onClick={() => { setEditingDoctorIndex(null); setEditDoctorName(''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600">Cancel</button></div>
                      ) : (
                        <><div className="flex min-w-0 items-center gap-3"><div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-sky-100 text-xs font-bold text-sky-700">{doctor.split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}</div><p className="truncate font-semibold text-slate-900">{doctor}</p></div><div className="flex gap-1"><button type="button" onClick={() => { setEditingDoctorIndex(index); setEditDoctorName(doctor); }} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-50">Edit</button><button type="button" onClick={() => handleDeleteDoctor(index)} className="rounded-lg px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50">Remove</button></div></>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-5 rounded-xl border border-sky-100 bg-sky-50/60 p-4 text-sm text-slate-600"><p className="font-semibold text-slate-800">Where these names appear</p><ul className="mt-2 space-y-1 text-slate-600"><li>Admission form — doctor in charge</li><li>Discharge summary — prepared / verified by</li><li>Progress notes and death certificate</li></ul></div>
            </section>
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="space-y-5">
            <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-lg font-bold text-slate-900">Discharge advice language</h2>
              <p className="mt-1 text-sm text-slate-500">
                AI discharge advice is generated in English plus the selected scheduled language of India.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {SCHEDULED_LANGUAGES.map((lang) => (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => saveDischargeLanguage(lang.code)}
                    className={`rounded-xl border p-3 text-left transition ${
                      dischargeLanguage === lang.code
                        ? 'border-sky-400 bg-sky-50 ring-1 ring-sky-200'
                        : 'border-slate-200 bg-white hover:border-sky-300'
                    }`}
                  >
                    <p className="text-sm font-bold text-slate-900">{lang.nativeName}</p>
                    <p className="text-xs text-slate-500">{lang.name}</p>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
              <h2 className="text-lg font-bold text-slate-900">Shift start time</h2>
              <p className="mt-1 text-sm text-slate-500">
                Defines the reporting-day boundary for Today / Yesterday admission and discharge metrics.
              </p>
              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
                <input
                  type="time"
                  value={shiftStartTime}
                  onChange={(e) => setShiftStartTime(e.target.value)}
                  className="rounded-xl border border-sky-200 bg-white px-4 py-2.5 font-mono text-lg text-slate-900 outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                />
                <button
                  type="button"
                  onClick={() => saveShiftStartTime(shiftStartTime)}
                  className="rounded-xl bg-sky-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-600"
                >
                  Save shift time
                </button>
              </div>
            </section>
          </div>
        )}

        {activeTab === 'requests' && (
          <section className="rounded-2xl border border-sky-100 bg-white p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Official report requests</h2>
                <p className="mt-1 text-sm text-slate-500">Respond to requests from government officials.</p>
              </div>
              <button
                type="button"
                onClick={loadReportRequests}
                className="rounded-xl border border-sky-100 bg-sky-50 px-3 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-100"
              >
                Refresh
              </button>
            </div>

            {loadingReportRequests ? (
              <div className="flex items-center justify-center py-16 text-sm text-slate-500">
                <div className="mr-3 h-6 w-6 animate-spin rounded-full border-2 border-sky-500 border-t-transparent" />
                Loading requests...
              </div>
            ) : reportRequests.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-12 text-center">
                <p className="font-medium text-slate-600">No report requests yet</p>
                <p className="mt-1 text-sm text-slate-500">New official requests will appear here.</p>
              </div>
            ) : !selectedReportRequest ? (
              <div className="space-y-3">
                {reportRequests.map((request) => (
                  <button
                    key={request.id}
                    type="button"
                    onClick={() => setSelectedReportRequest(request)}
                    className="w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-sky-300 hover:bg-sky-50/40"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="mb-2 flex flex-wrap gap-2">
                          <span className={`rounded-lg border px-2 py-0.5 text-xs font-semibold ${statusTone(request.status)}`}>
                            {request.status}
                          </span>
                          <span className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs font-medium text-slate-600">
                            {request.reportType}
                          </span>
                        </div>
                        <p className="font-semibold text-slate-900">{request.requesterName}</p>
                        <p className="text-sm text-slate-500">{request.requesterDesignation}</p>
                      </div>
                      <p className="text-xs text-slate-400">{new Date(request.createdAt).toLocaleDateString()}</p>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-5">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedReportRequest(null);
                    setResponseNote('');
                    setResponsePdfFile(null);
                  }}
                  className="text-sm font-semibold text-sky-700 hover:text-sky-800"
                >
                  ← Back to all requests
                </button>

                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <h3 className="font-bold text-slate-900">Request details</h3>
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <p className="text-slate-500">Requester</p>
                      <p className="font-semibold text-slate-900">{selectedReportRequest.requesterName}</p>
                      <p className="text-slate-600">{selectedReportRequest.requesterDesignation}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Type / unit</p>
                      <p className="font-semibold text-slate-900">{selectedReportRequest.reportType}</p>
                      <p className="text-slate-600">{selectedReportRequest.unit || 'All units'}</p>
                    </div>
                    <div>
                      <p className="text-slate-500">Period</p>
                      <p className="font-semibold text-slate-900">
                        {selectedReportRequest.dateRangeStart && selectedReportRequest.dateRangeEnd
                          ? `${new Date(selectedReportRequest.dateRangeStart).toLocaleDateString()} – ${new Date(selectedReportRequest.dateRangeEnd).toLocaleDateString()}`
                          : 'Not specified'}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Status</p>
                      <span className={`mt-1 inline-flex rounded-lg border px-2 py-0.5 text-xs font-semibold ${statusTone(selectedReportRequest.status)}`}>
                        {selectedReportRequest.status}
                      </span>
                    </div>
                  </div>
                  {selectedReportRequest.additionalNotes && (
                    <p className="mt-3 rounded-lg bg-white p-3 text-sm text-slate-700">{selectedReportRequest.additionalNotes}</p>
                  )}
                </div>

                {selectedReportRequest.status !== ReportRequestStatus.Completed && (
                  <div className="flex flex-wrap gap-2">
                    {selectedReportRequest.status === ReportRequestStatus.Pending && (
                      <button
                        type="button"
                        onClick={() => updateReportRequestStatus(selectedReportRequest.id, ReportRequestStatus.InProgress)}
                        className="rounded-xl bg-sky-500 px-4 py-2 text-sm font-semibold text-white hover:bg-sky-600"
                      >
                        Mark in progress
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => updateReportRequestStatus(selectedReportRequest.id, ReportRequestStatus.Rejected)}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      Reject
                    </button>
                  </div>
                )}

                {selectedReportRequest.status !== ReportRequestStatus.Completed &&
                  selectedReportRequest.status !== ReportRequestStatus.Rejected && (
                    <div className="rounded-xl border border-sky-100 bg-sky-50/50 p-4 space-y-4">
                      <h3 className="font-bold text-slate-900">Send response</h3>
                      <textarea
                        value={responseNote}
                        onChange={(e) => setResponseNote(e.target.value)}
                        rows={4}
                        placeholder="Optional note for the requester"
                        className="w-full rounded-xl border border-sky-200 bg-white px-4 py-3 text-sm outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                      />
                      <div className="flex flex-wrap items-center gap-3">
                        <input
                          id="pdf-upload"
                          type="file"
                          accept=".pdf"
                          className="hidden"
                          onChange={(e) => setResponsePdfFile(e.target.files?.[0] || null)}
                        />
                        <label
                          htmlFor="pdf-upload"
                          className="cursor-pointer rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          Choose PDF
                        </label>
                        {responsePdfFile && (
                          <span className="text-sm text-slate-600">
                            {responsePdfFile.name}
                            <button type="button" className="ml-2 text-rose-600" onClick={() => setResponsePdfFile(null)}>
                              Remove
                            </button>
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={submitReportResponse}
                        disabled={submittingResponse || (!responseNote.trim() && !responsePdfFile)}
                        className="w-full rounded-xl bg-sky-500 py-3 text-sm font-semibold text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {submittingResponse ? 'Sending…' : 'Send response'}
                      </button>
                    </div>
                  )}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};

export default AdminDashboard;
