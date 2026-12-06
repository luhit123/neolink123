import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, getDoc, getDocs, query, updateDoc, where } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { BedCapacity, ReportRequest, ReportRequestStatus, ReportResponse, UserRole } from '../types';
import { SCHEDULED_LANGUAGES } from '../utils/dischargeLanguageService';
import LoginAccountsManager from './LoginAccountsManager';
import { confirmDialog } from '../utils/confirmDialog';
import { BedDouble, ChevronRight, Clock, FileText, Languages, Pencil, Plus, RefreshCw, Trash2, Upload, Users } from 'lucide-react';
import {
  Alert, Badge, Button, Card, CardHeader, EmptyState, Field, Input, PageContainer, PageHeader, PageLoader, StatTile, Tabs, Textarea, cn,
} from './ui';
import type { Tone } from './ui';

interface AdminDashboardProps {
  institutionId: string;
  institutionName: string;
  adminEmail: string;
  /** Optional: inside the app shell the sidebar / bottom bar handles leaving. */
  onBack?: () => void;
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

  // Number of login accounts (reported by LoginAccountsManager) for the overview stat.
  const [loginAccountCount, setLoginAccountCount] = useState<number | null>(null);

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
    loadDischargeLanguage();
    loadReportRequests();
  }, [institutionId]);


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
    if (!(await confirmDialog({ title: `Remove "${doctorName}" from the doctor names list?`, confirmLabel: 'Remove', tone: 'danger' }))) return;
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

  const tabs: Array<{ value: AdminTab; label: string; badge?: number }> = [
    { value: 'overview', label: 'Overview' },
    { value: 'beds', label: 'Beds' },
    { value: 'staff', label: 'Staff & logins' },
    { value: 'settings', label: 'Settings' },
    { value: 'requests', label: 'Report requests', badge: pendingRequests || undefined },
  ];

  const statusTone = (status: ReportRequestStatus): Tone => {
    switch (status) {
      case ReportRequestStatus.Pending:
        return 'warning';
      case ReportRequestStatus.InProgress:
        return 'primary';
      case ReportRequestStatus.Completed:
        return 'success';
      default:
        return 'critical';
    }
  };

  const openTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setSelectedReportRequest(null);
    if (tab === 'requests') loadReportRequests();
  };

  const ROLE_INFO = [
    { role: 'Doctor', tone: 'primary' as Tone, text: 'Writes clinical notes, diagnosis, treatment, referrals and mortality records.' },
    { role: 'Nurse', tone: 'success' as Tone, text: 'Enters patient and bedside data. Cannot create or edit clinical notes.' },
    { role: 'Data operator', tone: 'warning' as Tone, text: 'Enters administrative and demographic data only. No clinical notes.' },
  ];

  return (
    <PageContainer className="space-y-6">
      <PageHeader
        eyebrow="Hospital admin"
        title={institutionName}
        subtitle={<span className="block truncate">Signed in as {adminEmail}</span>}
        onBack={onBack}
      >
        <Tabs ariaLabel="Admin sections" tabs={tabs} value={activeTab} onChange={openTab} />
      </PageHeader>

      {success && <Alert tone="success" onDismiss={() => setSuccess('')}>{success}</Alert>}
      {error && <Alert tone="critical" onDismiss={() => setError('')}>{error}</Alert>}

      {activeTab === 'overview' && (
        <div className="space-y-6">
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="At a glance">
            <StatTile label="Beds configured" value={totalBeds} icon={<BedDouble className="h-4 w-4" />} hint="Across all units" onClick={() => openTab('beds')} />
            <StatTile label="Login accounts" value={loginAccountCount ?? '—'} icon={<Users className="h-4 w-4" />} tone="info" hint={loginAccountCount === null ? 'Open to count' : 'Staff who can sign in'} onClick={() => openTab('staff')} />
            <StatTile label="Report requests" value={pendingRequests} icon={<FileText className="h-4 w-4" />} tone={pendingRequests ? 'warning' : 'neutral'} hint={pendingRequests ? 'Waiting for a reply' : 'Nothing waiting'} onClick={() => openTab('requests')} />
            <StatTile label="Shift starts" value={shiftStartTime} icon={<Clock className="h-4 w-4" />} tone="neutral" hint="Start of the reporting day" onClick={() => openTab('settings')} />
          </section>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
            <Card padding="none" className="lg:col-span-3">
              <div className="border-b border-line px-5 py-4">
                <h2 className="text-base font-semibold text-ink">Set up your hospital</h2>
                <p className="mt-0.5 text-sm text-ink-muted">The few things every unit relies on each day.</p>
              </div>
              <ul className="divide-y divide-line">
                {[
                  { id: 'beds' as const, icon: <BedDouble className="h-5 w-5" />, title: 'Bed capacity', desc: `${totalBeds} beds across PICU, NICU, SNCU, HDU and ward` },
                  { id: 'staff' as const, icon: <Users className="h-5 w-5" />, title: 'Staff and logins', desc: 'Create, disable or remove sign-ins' },
                  { id: 'settings' as const, icon: <Languages className="h-5 w-5" />, title: 'Language and shift time', desc: `${selectedLanguage?.name || 'English'} discharge advice · shift starts ${shiftStartTime}` },
                  { id: 'requests' as const, icon: <FileText className="h-5 w-5" />, title: 'Report requests from officials', desc: pendingRequests ? `${pendingRequests} waiting for a reply` : 'Nothing waiting' },
                ].map((action) => (
                  <li key={action.id}>
                    <button
                      type="button"
                      onClick={() => openTab(action.id)}
                      className="flex min-h-[4rem] w-full items-center gap-4 px-5 py-3 text-left transition-colors hover:bg-surface-muted"
                    >
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700">{action.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold text-ink">{action.title}</span>
                        <span className="block truncate text-sm text-ink-muted">{action.desc}</span>
                      </span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="lg:col-span-2">
              <h2 className="text-base font-semibold text-ink">Who can do what</h2>
              <p className="mt-0.5 text-sm text-ink-muted">Each staff login has one role.</p>
              <ul className="mt-4 space-y-3">
                {ROLE_INFO.map((r) => (
                  <li key={r.role} className="flex flex-col items-start gap-1 sm:flex-row sm:gap-3">
                    <Badge tone={r.tone} className="sm:mt-0.5 sm:w-28 sm:justify-center">{r.role}</Badge>
                    <p className="text-sm text-ink-muted">{r.text}</p>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'beds' && (
        <Card padding="lg">
          <CardHeader
            title="Bed capacity"
            description="Used to show how full each unit is."
            action={!editingBeds ? (
              <Button variant="secondary" leadingIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditingBeds(true)}>Edit</Button>
            ) : null}
          />

          <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {BED_UNITS.map((unit) => (
              <Field key={unit.key} label={unit.label} hint={unit.hint}>
                {(control) => (
                  <div className="flex items-center gap-2">
                    <Input
                      {...control}
                      type="number"
                      inputMode="numeric"
                      min={0}
                      disabled={!editingBeds}
                      value={bedCapacity[unit.key] || 0}
                      onChange={(e) => setBedCapacity({ ...bedCapacity, [unit.key]: parseInt(e.target.value, 10) || 0 })}
                      className="w-28 text-center text-lg font-semibold tabular-nums"
                    />
                    <span className="text-sm text-ink-muted">beds</span>
                  </div>
                )}
              </Field>
            ))}
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-ink-muted">
              Total: <span className="font-semibold tabular-nums text-ink">{totalBeds}</span> beds
            </p>
            {editingBeds && (
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button variant="secondary" onClick={() => { setEditingBeds(false); loadBedCapacity(); }}>Cancel</Button>
                <Button onClick={handleUpdateBedCapacity}>Save capacity</Button>
              </div>
            )}
          </div>
        </Card>
      )}

      {activeTab === 'staff' && (
        <div className="space-y-6">
          <LoginAccountsManager
            mode={{ kind: 'institution', institutionId, institutionName }}
            onCountChange={setLoginAccountCount}
          />

          <Card padding="lg">
            <CardHeader
              title="Names on clinical forms"
              description="Shown in the doctor-in-charge and discharge lists. These names do not give anyone access."
            />

            <form
              className="mt-5 flex flex-col gap-2 sm:flex-row"
              onSubmit={(e) => { e.preventDefault(); handleAddDoctor(); }}
            >
              <label htmlFor="new-form-name" className="sr-only">New name</label>
              <Input
                id="new-form-name"
                value={newDoctorName}
                onChange={(e) => setNewDoctorName(e.target.value)}
                placeholder="e.g. Dr. Ananya Sharma"
                className="sm:flex-1"
              />
              <Button type="submit" disabled={!newDoctorName.trim()} leadingIcon={<Plus className="h-4 w-4" />}>Add name</Button>
            </form>

            {doctors.length === 0 ? (
              <EmptyState
                className="mt-4 rounded-xl border border-dashed border-line-strong"
                icon={<Users className="h-5 w-5" />}
                title="No names yet"
                description="Add the doctors who sign admission and discharge forms."
              />
            ) : (
              <ul className="mt-4 divide-y divide-line overflow-hidden rounded-xl border border-line">
                {doctors.map((doctor, index) => (
                  <li key={`${doctor}-${index}`} className="flex min-h-[3.5rem] items-center justify-between gap-3 px-4 py-2">
                    {editingDoctorIndex === index ? (
                      <form
                        className="flex flex-1 flex-col gap-2 py-1 sm:flex-row sm:items-center"
                        onSubmit={(e) => { e.preventDefault(); handleUpdateDoctor(index); }}
                      >
                        <label htmlFor={`edit-name-${index}`} className="sr-only">Name</label>
                        <Input id={`edit-name-${index}`} value={editDoctorName} onChange={(e) => setEditDoctorName(e.target.value)} autoFocus className="sm:flex-1" />
                        <div className="flex gap-2">
                          <Button type="submit" size="sm">Save</Button>
                          <Button size="sm" variant="secondary" onClick={() => { setEditingDoctorIndex(null); setEditDoctorName(''); }}>Cancel</Button>
                        </div>
                      </form>
                    ) : (
                      <>
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-50 text-xs font-semibold text-primary-700">
                            {doctor.replace(/^dr\.?\s*/i, '').split(' ').map((n) => n[0]).join('').slice(0, 2).toUpperCase()}
                          </span>
                          <p className="truncate text-sm font-medium text-ink">{doctor}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          <Button size="sm" variant="ghost" aria-label={`Edit ${doctor}`} onClick={() => { setEditingDoctorIndex(index); setEditDoctorName(doctor); }}>
                            <Pencil className="h-4 w-4" /><span className="hidden sm:inline">Edit</span>
                          </Button>
                          <Button size="sm" variant="ghost" aria-label={`Remove ${doctor}`} className="text-critical-700 hover:bg-critical-50 hover:text-critical-700" onClick={() => handleDeleteDoctor(index)}>
                            <Trash2 className="h-4 w-4" /><span className="hidden sm:inline">Remove</span>
                          </Button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <p className="mt-4 text-sm text-ink-muted">
              These names appear on the admission form, discharge summary, progress notes and death certificate.
            </p>
          </Card>

          <Card>
            <h2 className="text-base font-semibold text-ink">Who can do what</h2>
            <ul className="mt-3 grid gap-3 md:grid-cols-3">
              {ROLE_INFO.map((r) => (
                <li key={r.role} className="rounded-lg border border-line p-3">
                  <Badge tone={r.tone}>{r.role}</Badge>
                  <p className="mt-2 text-sm text-ink-muted">{r.text}</p>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}

      {activeTab === 'settings' && (
        <div className="space-y-6">
          <Card padding="lg">
            <CardHeader
              icon={<Languages className="h-5 w-5" />}
              title="Discharge advice language"
              description="Discharge advice is written in English and in the language you pick here. Saved as soon as you tap one."
            />
            <div role="radiogroup" aria-label="Discharge advice language" className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {SCHEDULED_LANGUAGES.map((lang) => {
                const selected = dischargeLanguage === lang.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => saveDischargeLanguage(lang.code)}
                    className={cn(
                      'min-h-[3.25rem] rounded-lg border px-3 py-2 text-left transition-colors',
                      selected ? 'border-primary-500 bg-primary-50 ring-1 ring-primary-500' : 'border-line bg-white hover:border-line-strong hover:bg-surface-muted',
                    )}
                  >
                    <span className="block truncate text-sm font-semibold text-ink">{lang.nativeName}</span>
                    <span className="block truncate text-xs text-ink-muted">{lang.name}</span>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card padding="lg">
            <CardHeader
              icon={<Clock className="h-5 w-5" />}
              title="Shift start time"
              description="Where one reporting day ends and the next begins, for today / yesterday admission and discharge counts."
            />
            <form
              className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(e) => { e.preventDefault(); saveShiftStartTime(shiftStartTime); }}
            >
              <Field label="Shift starts at" className="sm:w-48">
                {(control) => (
                  <Input {...control} type="time" value={shiftStartTime} onChange={(e) => setShiftStartTime(e.target.value)} className="font-mono tabular-nums" />
                )}
              </Field>
              <Button type="submit">Save shift time</Button>
            </form>
          </Card>
        </div>
      )}

      {activeTab === 'requests' && (
        <Card padding="none">
          {!selectedReportRequest && (
            <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-ink">Report requests</h2>
                <p className="mt-0.5 text-sm text-ink-muted">Requests from government officials for reports on your units.</p>
              </div>
              <Button variant="secondary" size="sm" leadingIcon={<RefreshCw className="h-4 w-4" />} onClick={loadReportRequests} className="shrink-0">
                Refresh
              </Button>
            </div>
          )}

          {loadingReportRequests ? (
            <PageLoader label="Loading requests…" className="py-16" />
          ) : reportRequests.length === 0 ? (
            <EmptyState icon={<FileText className="h-5 w-5" />} title="No report requests" description="When an official asks for a report, it shows up here." className="py-14" />
          ) : !selectedReportRequest ? (
            <ul className="divide-y divide-line">
              {reportRequests.map((request) => (
                <li key={request.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedReportRequest(request)}
                    className="flex w-full items-center gap-3 px-5 py-4 text-left transition-colors hover:bg-surface-muted"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2">
                        <Badge tone={statusTone(request.status)} dot>{request.status}</Badge>
                        <span className="text-xs text-ink-subtle">{new Date(request.createdAt).toLocaleDateString()}</span>
                      </span>
                      <span className="mt-1.5 block truncate text-sm font-semibold text-ink">{request.reportType}</span>
                      <span className="block truncate text-sm text-ink-muted">{request.requesterName} · {request.requesterDesignation}</span>
                    </span>
                    <ChevronRight className="h-5 w-5 shrink-0 text-ink-subtle" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="space-y-5 p-5 sm:p-6">
              <PageHeader
                title={selectedReportRequest.reportType}
                subtitle={`From ${selectedReportRequest.requesterName}`}
                backLabel="Back to all requests"
                onBack={() => {
                  setSelectedReportRequest(null);
                  setResponseNote('');
                  setResponsePdfFile(null);
                }}
                actions={<Badge tone={statusTone(selectedReportRequest.status)} size="md" dot>{selectedReportRequest.status}</Badge>}
              />

              <dl className="grid grid-cols-1 gap-4 rounded-xl bg-surface-muted p-4 text-sm sm:grid-cols-3">
                <div>
                  <dt className="text-ink-subtle">Requested by</dt>
                  <dd className="mt-0.5 font-medium text-ink">{selectedReportRequest.requesterName}</dd>
                  <dd className="text-ink-muted">{selectedReportRequest.requesterDesignation}</dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Unit</dt>
                  <dd className="mt-0.5 font-medium text-ink">{selectedReportRequest.unit || 'All units'}</dd>
                </div>
                <div>
                  <dt className="text-ink-subtle">Period</dt>
                  <dd className="mt-0.5 font-medium text-ink">
                    {selectedReportRequest.dateRangeStart && selectedReportRequest.dateRangeEnd
                      ? `${new Date(selectedReportRequest.dateRangeStart).toLocaleDateString()} – ${new Date(selectedReportRequest.dateRangeEnd).toLocaleDateString()}`
                      : 'Not given'}
                  </dd>
                </div>
                {selectedReportRequest.additionalNotes && (
                  <div className="sm:col-span-3">
                    <dt className="text-ink-subtle">Notes</dt>
                    <dd className="mt-0.5 whitespace-pre-line text-ink">{selectedReportRequest.additionalNotes}</dd>
                  </div>
                )}
              </dl>

              {selectedReportRequest.status !== ReportRequestStatus.Completed &&
                selectedReportRequest.status !== ReportRequestStatus.Rejected && (
                  <form
                    className="space-y-4"
                    onSubmit={(e) => { e.preventDefault(); submitReportResponse(); }}
                  >
                    <h3 className="text-base font-semibold text-ink">Reply</h3>
                    <Field label="Note" hint="Add a note, attach a PDF, or both.">
                      {(control) => (
                        <Textarea {...control} value={responseNote} onChange={(e) => setResponseNote(e.target.value)} placeholder="Message for the official" />
                      )}
                    </Field>
                    <div className="flex flex-wrap items-center gap-3">
                      <input id="pdf-upload" type="file" accept=".pdf" className="sr-only" onChange={(e) => setResponsePdfFile(e.target.files?.[0] || null)} />
                      <label
                        htmlFor="pdf-upload"
                        className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-line-strong bg-white px-4 text-sm font-semibold text-ink shadow-xs hover:bg-surface-muted focus-within:ring-2"
                      >
                        <Upload className="h-4 w-4" /> {responsePdfFile ? 'Change PDF' : 'Attach PDF'}
                      </label>
                      {responsePdfFile && (
                        <span className="flex min-w-0 items-center gap-2 text-sm text-ink-muted">
                          <span className="truncate">{responsePdfFile.name}</span>
                          <Button size="sm" variant="ghost" onClick={() => setResponsePdfFile(null)} className="text-critical-700">Remove</Button>
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col-reverse gap-2 border-t border-line pt-4 sm:flex-row sm:justify-between">
                      <div className="flex flex-col-reverse gap-2 sm:flex-row">
                        <Button variant="danger-outline" onClick={() => updateReportRequestStatus(selectedReportRequest.id, ReportRequestStatus.Rejected)}>
                          Decline request
                        </Button>
                        {selectedReportRequest.status === ReportRequestStatus.Pending && (
                          <Button variant="secondary" onClick={() => updateReportRequestStatus(selectedReportRequest.id, ReportRequestStatus.InProgress)}>
                            Mark in progress
                          </Button>
                        )}
                      </div>
                      <Button type="submit" loading={submittingResponse} disabled={submittingResponse || (!responseNote.trim() && !responsePdfFile)}>
                        {submittingResponse ? 'Sending…' : 'Send reply'}
                      </Button>
                    </div>
                  </form>
                )}
            </div>
          )}
        </Card>
      )}
    </PageContainer>
  );
};

export default AdminDashboard;
