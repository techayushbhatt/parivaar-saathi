import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import {
  Pill,
  Plus,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  ClipboardCheck,
  Edit3,
  Clock,
  BellOff,
} from 'lucide-react';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import CameraCapture from '../../components/common/CameraCapture.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import {
  formatCareDateTime,
  formatDurationShort,
  getTodayCareDateString,
} from '../../utils/dates.js';

function createClientRequestId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const Medications = () => {
  const { currentUser, activeFamilyId, addToast, syncVersion, careTimezone } = useApp();
  const role = currentUser?.role;
  const isNurse = role === 'NURSE';
  const isFamily = role === 'FAMILY_MEMBER';
  const isPatient = role === 'PATIENT';

  const [families, setFamilies] = useState([]);
  const [patients, setPatients] = useState([]);
  const [medications, setMedications] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [inventoryItems, setInventoryItems] = useState([]);
  const [earlyWindowMin, setEarlyWindowMin] = useState(10);
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [selectedFamilyFilter, setSelectedFamilyFilter] = useState(activeFamilyId || '');
  const [selectedPatientFilter, setSelectedPatientFilter] = useState('');
  const [showCancelledSchedules, setShowCancelledSchedules] = useState(false);

  // Family Add/Edit Medication Modal
  const [showAddMedModal, setShowAddMedModal] = useState(false);
  const [editingMed, setEditingMed] = useState(null);
  const [medForm, setMedForm] = useState({
    patientId: '',
    name: '',
    dosage: '',
    form: 'Tablet',
    frequency: '',
    scheduledTimesText: '',
    timingInstruction: '',
    prescribedBy: '',
    startDate: getTodayCareDateString(careTimezone),
    endDate: '',
    scheduleHorizonDays: '14',
    inventoryItemId: '',
    inventoryQuantityPerDose: '1',
    notes: '',
    auditReason: '',
  });
  const [savingMed, setSavingMed] = useState(false);

  // Discontinue / Reactivate Confirmation Dialog
  const [confirmToggleMed, setConfirmToggleMed] = useState(null);
  const [togglingMed, setTogglingMed] = useState(false);

  // Nurse Medication Recording Modal
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [recFamilyId, setRecFamilyId] = useState('');
  const [recPatientId, setRecPatientId] = useState('');
  const [recScheduleId, setRecScheduleId] = useState('');
  const [recMedicationId, setRecMedicationId] = useState('');
  const [recStatus, setRecStatus] = useState(''); // Must be explicitly chosen ('GIVEN' or 'NOT_GIVEN')
  const [recReason, setRecReason] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recPhoto, setRecPhoto] = useState(null);
  const [cameraException, setCameraException] = useState(false);
  const [cameraExceptionReason, setCameraExceptionReason] = useState('');
  const [submittingRecord, setSubmittingRecord] = useState(false);
  const [showFinalConfirm, setShowFinalConfirm] = useState(false);

  const clientRequestIdRef = useRef(createClientRequestId());
  const defaultPatientSetRef = useRef(false);

  // Periodic live clock ticker so UPCOMING schedules unlock cleanly at early window boundary
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 10000);
    return () => clearInterval(timer);
  }, []);

  const loadData = useCallback(async () => {
    try {
      const requests = [
        api.get('/families'),
        api.get('/patients'),
        api.get(`/medications${showCancelledSchedules ? '?includeCancelled=true' : ''}`),
      ];
      if (!isPatient) {
        requests.push(api.get('/inventory'));
      }
      const [famRes, patRes, medRes, invRes] = await Promise.all(requests);
      const fams = famRes.data?.families || [];
      const pats = patRes.data?.patients || [];
      setFamilies(fams);
      setPatients(pats);
      setMedications(medRes.data?.medications || []);
      setSchedules(medRes.data?.schedules || []);
      setEarlyWindowMin(medRes.data?.earlyRecordingWindowMinutes || 10);
      if (invRes) {
        setInventoryItems(invRes.data?.items || []);
      }
      if (pats[0] && !defaultPatientSetRef.current) {
        defaultPatientSetRef.current = true;
        setMedForm((prev) => ({ ...prev, patientId: prev.patientId || pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load medications', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, isPatient, showCancelledSchedules]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  useEffect(() => {
    if (isNurse) {
      setSelectedFamilyFilter(activeFamilyId || '');
    }
  }, [activeFamilyId, isNurse]);

  // Compute live schedule eligibility from server scheduledAtUtc + clock tick
  const liveSchedules = useMemo(() => {
    return schedules.map((s) => {
      if (!s.isActive || s.status === 'CANCELLED') {
        return { ...s, liveStatus: 'CANCELLED', canRecordNow: false, msUntilOpen: 0 };
      }
      if (s.status === 'GIVEN' || s.status === 'NOT_GIVEN') {
        return {
          ...s,
          liveStatus: s.latestRecord?.effectiveStatus || s.status,
          canRecordNow: false,
          msUntilOpen: 0,
        };
      }
      if (s.medication?.isActive === false) {
        return { ...s, liveStatus: 'CANCELLED', canRecordNow: false, msUntilOpen: 0 };
      }

      const schedMs = s.scheduledAtUtc ? new Date(s.scheduledAtUtc).getTime() : nowMs;
      const availableMs = s.availableFrom
        ? new Date(s.availableFrom).getTime()
        : schedMs - earlyWindowMin * 60 * 1000;
      const overdueMs = schedMs + 5 * 60 * 1000;

      if (nowMs < availableMs) {
        return {
          ...s,
          liveStatus: 'UPCOMING',
          canRecordNow: false,
          msUntilOpen: availableMs - nowMs,
        };
      }
      if (nowMs < schedMs) {
        return { ...s, liveStatus: 'AVAILABLE', canRecordNow: true, msUntilOpen: 0 };
      }
      if (nowMs < overdueMs) {
        return { ...s, liveStatus: 'DUE', canRecordNow: true, msUntilOpen: 0 };
      }
      return { ...s, liveStatus: 'OVERDUE', canRecordNow: true, msUntilOpen: 0 };
    });
  }, [schedules, nowMs, earlyWindowMin]);

  const filteredMedications = useMemo(() => {
    return medications.filter((m) => {
      if (selectedFamilyFilter && m.familyId !== selectedFamilyFilter) return false;
      if (selectedPatientFilter && m.patientId !== selectedPatientFilter) return false;
      return true;
    });
  }, [medications, selectedFamilyFilter, selectedPatientFilter]);

  const filteredSchedules = useMemo(() => {
    return liveSchedules.filter((s) => {
      if (selectedFamilyFilter && s.familyId !== selectedFamilyFilter) return false;
      if (selectedPatientFilter && s.patientId !== selectedPatientFilter) return false;
      return true;
    });
  }, [liveSchedules, selectedFamilyFilter, selectedPatientFilter]);

  const recordPatients = useMemo(() => {
    if (!recFamilyId) return patients;
    return patients.filter((p) => p.families?.some((f) => f.familyId === recFamilyId));
  }, [patients, recFamilyId]);

  const recordSchedulesForPatient = useMemo(() => {
    return liveSchedules.filter(
      (s) =>
        s.patientId === recPatientId &&
        s.isActive &&
        (s.status === 'PENDING' || s.status === 'MISSED')
    );
  }, [liveSchedules, recPatientId]);

  const selectedScheduleObj = liveSchedules.find((s) => s.id === recScheduleId);
  const selectedMedObj =
    selectedScheduleObj?.medication || medications.find((m) => m.id === recMedicationId);

  // Clear stale captured photo whenever patient, medication, schedule, or outcome changes
  const resetCapturedMedia = () => {
    setRecPhoto(null);
    setCameraException(false);
    setCameraExceptionReason('');
  };

  const openRecordModalForSchedule = (sched = null) => {
    clientRequestIdRef.current = createClientRequestId();
    resetCapturedMedia();
    setRecStatus(''); // Always require explicit selection (never default to GIVEN!)
    setRecReason('');
    setRecNotes('');
    setShowFinalConfirm(false);

    if (sched) {
      setRecFamilyId(sched.familyId);
      setRecPatientId(sched.patientId);
      setRecScheduleId(sched.id);
      setRecMedicationId(sched.medicationId);
    } else {
      const defaultFam = selectedFamilyFilter || families[0]?.id || '';
      const defaultPat =
        selectedPatientFilter ||
        patients.find((p) => !defaultFam || p.families?.some((f) => f.familyId === defaultFam))
          ?.id ||
        '';
      setRecFamilyId(defaultFam);
      setRecPatientId(defaultPat);
      const firstEligible = liveSchedules.find(
        (s) => s.patientId === defaultPat && s.canRecordNow
      );
      setRecScheduleId(firstEligible?.id || '');
      setRecMedicationId(firstEligible?.medicationId || '');
    }
    setShowRecordModal(true);
  };

  const handleSaveMedication = async (e) => {
    e.preventDefault();
    const times = medForm.scheduledTimesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (times.length === 0) {
      addToast('Enter at least one scheduled time in 24-hour HH:mm format.', 'error');
      return;
    }
    if (times.some((t) => !/^\d{2}:\d{2}$/.test(t))) {
      addToast('Scheduled times must use valid 24-hour HH:mm format (e.g. 08:00, 20:00).', 'error');
      return;
    }

    setSavingMed(true);
    try {
      const payload = {
        name: medForm.name.trim(),
        dosage: medForm.dosage.trim(),
        form: medForm.form,
        frequency: medForm.frequency.trim(),
        scheduledTimes: times,
        timingInstruction: medForm.timingInstruction.trim(),
        prescribedBy: medForm.prescribedBy.trim(),
        startDate: medForm.startDate || undefined,
        endDate: medForm.endDate || null,
        scheduleHorizonDays: Number(medForm.scheduleHorizonDays || 14),
        inventoryItemId: medForm.inventoryItemId || null,
        inventoryQuantityPerDose: Number(medForm.inventoryQuantityPerDose || 1),
        notes: medForm.notes.trim(),
        ...(editingMed && medForm.auditReason.trim()
          ? { auditReason: medForm.auditReason.trim() }
          : {}),
      };

      if (editingMed) {
        const res = await api.patch(`/medications/${editingMed.id}`, payload);
        const rec = res.data?.reconciliation;
        addToast(
          `Medication updated. ${
            rec
              ? `Schedules reconciled (${rec.cancelledCount} cancelled, ${rec.createdCount + rec.reactivatedCount} scheduled).`
              : ''
          }`,
          'success'
        );
      } else {
        await api.post(`/patients/${medForm.patientId}/medications`, payload);
        addToast('Prescribed medication & rolling schedule created.', 'success');
      }
      setShowAddMedModal(false);
      setEditingMed(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to save medication', 'error');
    } finally {
      setSavingMed(false);
    }
  };

  const handleConfirmToggleDiscontinue = async () => {
    if (!confirmToggleMed) return;
    setTogglingMed(true);
    try {
      const nextActive = !confirmToggleMed.isActive;
      await api.patch(`/medications/${confirmToggleMed.id}`, {
        isActive: nextActive,
        auditReason: nextActive
          ? 'Medication reactivated by family caregiver.'
          : 'Medication discontinued by family caregiver.',
      });
      addToast(
        nextActive
          ? `${confirmToggleMed.name} reactivated and future doses generated.`
          : `${confirmToggleMed.name} discontinued and pending future doses cancelled.`,
        'info'
      );
      setConfirmToggleMed(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not update medication status', 'error');
    } finally {
      setTogglingMed(false);
    }
  };

  const handleAcknowledgeOverdue = async (schedId) => {
    try {
      await api.post(`/reminders/${schedId}/acknowledge`, {});
      addToast('Overdue reminder acknowledged. Pending alerts paused.', 'info');
    } catch (err) {
      addToast(err.message || 'Could not acknowledge reminder', 'error');
    }
  };

  const validateBeforeRecordConfirm = (e) => {
    e.preventDefault();
    if (!recPatientId || !recScheduleId || !recMedicationId) {
      addToast('Please select an eligible scheduled dose to record.', 'error');
      return;
    }
    if (!selectedScheduleObj?.canRecordNow) {
      addToast(
        selectedScheduleObj?.reasonUnavailable ||
          `Recording is not yet open for this scheduled dose (opens ${earlyWindowMin} min prior).`,
        'error'
      );
      return;
    }
    if (!recStatus) {
      addToast('Please explicitly select Given or Not Given.', 'error');
      return;
    }
    if (recStatus === 'NOT_GIVEN' && recReason.trim().length < 3) {
      addToast('Please enter a meaningful reason (at least 3 characters) for Not Given.', 'error');
      return;
    }
    if (cameraException && !recPhoto && cameraExceptionReason.trim().length < 3) {
      addToast('Please enter the reason why a supporting camera photograph could not be captured.', 'error');
      return;
    }
    setShowFinalConfirm(true);
  };

  const handleConfirmedSubmitRecord = async () => {
    setShowFinalConfirm(false);
    setSubmittingRecord(true);
    try {
      const formData = new FormData();
      formData.append('scheduleId', recScheduleId);
      formData.append('clientRequestId', clientRequestIdRef.current);
      formData.append('medicationId', recMedicationId);
      formData.append('patientId', recPatientId);
      if (recFamilyId) formData.append('familyId', recFamilyId);
      formData.append('administrationStatus', recStatus);
      if (recStatus === 'NOT_GIVEN') {
        formData.append('reasonIfNotGiven', recReason.trim());
      }
      if (recNotes.trim()) {
        formData.append('notes', recNotes.trim());
      }
      if (!recPhoto && cameraException && cameraExceptionReason.trim()) {
        formData.append('cameraExceptionReason', cameraExceptionReason.trim());
      }
      if (recPhoto) {
        formData.append('photo', recPhoto);
      }

      const res = await api.post('/medication-records', formData);
      addToast(
        res.idempotentReplay
          ? 'Already saved previously (duplicate submission safely avoided).'
          : 'Medication administration record saved to Proof History.',
        'success'
      );
      setShowRecordModal(false);
      resetCapturedMedia();
      clientRequestIdRef.current = createClientRequestId();
      await loadData();
    } catch (err) {
      // Preserve all unsaved inputs so nurse can recover and retry safely with the same idempotency key
      addToast(err.message || 'Failed to submit medication record. Your inputs were kept.', 'error');
    } finally {
      setSubmittingRecord(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading medications and schedules..." />;

  const statusBadgeMeta = (sched) => {
    switch (sched.liveStatus) {
      case 'GIVEN':
        return { variant: 'success', label: 'Given' };
      case 'NOT_GIVEN':
        return { variant: 'danger', label: 'Not Given' };
      case 'CANCELLED':
        return { variant: 'neutral', label: 'Cancelled' };
      case 'OVERDUE':
        return { variant: 'danger', label: 'Overdue' };
      case 'DUE':
        return { variant: 'warning', label: 'Due Now' };
      case 'AVAILABLE':
        return { variant: 'info', label: 'Available to Record' };
      case 'UPCOMING':
      default:
        return { variant: 'neutral', label: 'Upcoming (Locked)' };
    }
  };

  const emptyMedDescription = isFamily
    ? 'Add prescribed medicines for your family patients to generate rolling schedules.'
    : isNurse
    ? 'No prescribed medicines are active for the currently filtered family or patient.'
    : 'No prescribed medications are currently listed on your profile.';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Medications & Schedules</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isNurse
              ? `View assigned patient medicines, monitor due/overdue doses, and record administration (unlocks ${earlyWindowMin} min before scheduled time).`
              : isFamily
              ? 'Manage prescribed medicines, rolling schedules, and inventory links based on doctor prescriptions.'
              : 'Read-only view of your prescribed medicines and daily schedule.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {isNurse && (
            <Button icon={ClipboardCheck} onClick={() => openRecordModalForSchedule(null)}>
              Record Medication Outcome
            </Button>
          )}
          {isFamily && (
            <Button
              icon={Plus}
              onClick={() => {
                setEditingMed(null);
                setMedForm({
                  patientId: patients[0]?.id || '',
                  name: '',
                  dosage: '',
                  form: 'Tablet',
                  frequency: '',
                  scheduledTimesText: '',
                  timingInstruction: '',
                  prescribedBy: '',
                  startDate: getTodayCareDateString(careTimezone),
                  endDate: '',
                  scheduleHorizonDays: '14',
                  inventoryItemId: '',
                  inventoryQuantityPerDose: '1',
                  notes: '',
                  auditReason: '',
                });
                setShowAddMedModal(true);
              }}
            >
              Add Prescribed Medication
            </Button>
          )}
        </div>
      </div>

      {isPatient && (
        <div className="p-3.5 rounded-md bg-sky-50 border border-sky-200 text-xs text-sky-900">
          Prescribed medication details are read-only for safety. Contact your family caregiver or
          doctor if a prescription needs updating.
        </div>
      )}

      {!isPatient && (
        <Card>
          <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            {isNurse && (
              <Select
                label="Filter by Assigned Family"
                value={selectedFamilyFilter}
                onChange={(e) => setSelectedFamilyFilter(e.target.value)}
                options={[
                  { value: '', label: 'All Assigned Families' },
                  ...families.map((f) => ({ value: f.id, label: f.familyName })),
                ]}
              />
            )}
            <Select
              label="Filter by Patient"
              value={selectedPatientFilter}
              onChange={(e) => setSelectedPatientFilter(e.target.value)}
              options={[
                { value: '', label: 'All Patients' },
                ...patients.map((p) => ({ value: p.id, label: p.fullName })),
              ]}
            />
            <label className="flex items-center gap-2 text-xs text-slate-700 pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showCancelledSchedules}
                onChange={(e) => setShowCancelledSchedules(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span>Show cancelled / superseded schedules</span>
            </label>
          </CardContent>
        </Card>
      )}

      {/* Scheduled Doses Queue */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Scheduled Doses ({careTimezone})</CardTitle>
            <CardDescription>
              Future doses remain locked until {earlyWindowMin} minutes before scheduled time.
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {filteredSchedules.length === 0 ? (
            <EmptyState
              title="No scheduled doses"
              description="Scheduled medication slots within your rolling horizon will appear here."
            />
          ) : (
            filteredSchedules.map((sched) => {
              const meta = statusBadgeMeta(sched);
              const isLockedUpcoming = sched.liveStatus === 'UPCOMING';
              const isCancelled = sched.liveStatus === 'CANCELLED';

              return (
                <div
                  key={sched.id}
                  className={`p-3.5 rounded-md border flex flex-wrap items-center justify-between gap-3 ${
                    isLockedUpcoming || isCancelled
                      ? 'bg-slate-50/70 border-slate-200 opacity-75'
                      : 'bg-white border-slate-200'
                  }`}
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-sm text-slate-900">
                        {sched.medication?.name} ({sched.medication?.dosage})
                      </span>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                      {isLockedUpcoming && sched.msUntilOpen > 0 && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                          <Clock className="w-3 h-3" />
                          {formatDurationShort(sched.msUntilOpen)}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 mt-1">
                      Patient: <strong>{sched.patient?.fullName}</strong> · Date:{' '}
                      <strong>{sched.scheduledDate}</strong> at <strong>{sched.scheduledTime}</strong> (
                      {sched.careTimezone || careTimezone}) · {sched.label} (
                      {sched.medication?.timingInstruction})
                    </div>
                    {sched.cancelReason && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Cancelled: {sched.cancelReason}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {sched.liveStatus === 'OVERDUE' && !isPatient && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={BellOff}
                        onClick={() => handleAcknowledgeOverdue(sched.id)}
                      >
                        Acknowledge
                      </Button>
                    )}
                    {isNurse &&
                      sched.isActive &&
                      (sched.status === 'PENDING' || sched.status === 'MISSED') && (
                        <Button
                          size="sm"
                          icon={ClipboardCheck}
                          disabled={!sched.canRecordNow}
                          title={
                            sched.canRecordNow
                              ? 'Record Dose'
                              : `Recording opens ${earlyWindowMin} min prior (${formatDurationShort(
                                  sched.msUntilOpen
                                )})`
                          }
                          onClick={() => openRecordModalForSchedule(sched)}
                        >
                          {sched.canRecordNow ? 'Record Dose' : 'Locked Until Window'}
                        </Button>
                      )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      {/* Prescribed Medications List */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2">
              <Pill className="w-4 h-4 text-blue-700" />
              Prescribed Medicines ({filteredMedications.length})
            </CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {filteredMedications.length === 0 ? (
            <EmptyState title="No medications listed" description={emptyMedDescription} />
          ) : (
            filteredMedications.map((med) => (
              <div
                key={med.id}
                className="p-4 rounded-md border border-slate-200 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {med.name} — {med.dosage}
                    </span>
                    <Badge variant={med.isActive ? 'success' : 'neutral'}>
                      {med.isActive ? 'Active' : 'Discontinued'}
                    </Badge>
                    <Badge variant="info">v{med.version || 1}</Badge>
                  </div>
                  <div className="text-slate-600">
                    Patient: <strong>{med.patient?.fullName}</strong> · Form: {med.form} ·{' '}
                    {med.frequency} ({(med.scheduledTimes || []).join(', ')}) ·{' '}
                    {med.timingInstruction}
                  </div>
                  <div className="text-slate-500">
                    Start: {med.startDate || 'Today'} · End: {med.endDate || 'Ongoing'} · Horizon:{' '}
                    {med.scheduleHorizonDays || 14} days
                    {med.linkedInventory
                      ? ` · Linked Stock: ${med.linkedInventory.medicineName} (${med.linkedInventory.currentStock} ${med.linkedInventory.unit})`
                      : ''}
                  </div>
                  {med.prescribedBy && (
                    <div className="text-slate-500">Prescribed by: {med.prescribedBy}</div>
                  )}
                  {med.notes && <div className="text-slate-500">Note: {med.notes}</div>}
                </div>

                {isFamily && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Edit3}
                      onClick={() => {
                        setEditingMed(med);
                        setMedForm({
                          patientId: med.patientId,
                          name: med.name,
                          dosage: med.dosage,
                          form: med.form,
                          frequency: med.frequency,
                          scheduledTimesText: (med.scheduledTimes || []).join(', '),
                          timingInstruction: med.timingInstruction || '',
                          prescribedBy: med.prescribedBy || '',
                          startDate: med.startDate || getTodayCareDateString(careTimezone),
                          endDate: med.endDate || '',
                          scheduleHorizonDays: String(med.scheduleHorizonDays || 14),
                          inventoryItemId: med.inventoryItemId || '',
                          inventoryQuantityPerDose: String(med.inventoryQuantityPerDose || 1),
                          notes: med.notes || '',
                          auditReason: '',
                        });
                        setShowAddMedModal(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant={med.isActive ? 'danger' : 'outline'}
                      disabled={togglingMed}
                      onClick={() => setConfirmToggleMed(med)}
                    >
                      {med.isActive ? 'Discontinue' : 'Reactivate'}
                    </Button>
                  </div>
                )}
              </div>
            ))
          )}
        </CardContent>
      </Card>

      {/* Discontinue / Reactivate Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(confirmToggleMed)}
        onClose={() => !togglingMed && setConfirmToggleMed(null)}
        onConfirm={handleConfirmToggleDiscontinue}
        confirmVariant={confirmToggleMed?.isActive ? 'danger' : 'primary'}
        confirmLabel={
          togglingMed
            ? 'Processing...'
            : confirmToggleMed?.isActive
            ? 'Yes, Discontinue Medication'
            : 'Yes, Reactivate Medication'
        }
        title={
          confirmToggleMed?.isActive
            ? `Discontinue ${confirmToggleMed?.name}?`
            : `Reactivate ${confirmToggleMed?.name}?`
        }
        message={
          confirmToggleMed?.isActive
            ? 'Future pending scheduled doses and pending reminders will be cancelled immediately, while all completed administration records remain preserved.'
            : 'Valid upcoming scheduled doses within the rolling horizon will be regenerated and assigned caregivers will be notified.'
        }
      />

      {/* Family Add/Edit Medication Modal */}
      {isFamily && (
        <Modal
          isOpen={showAddMedModal}
          onClose={() => !savingMed && setShowAddMedModal(false)}
          title={editingMed ? 'Update Prescribed Medication' : 'Add Prescribed Medication'}
          subtitle="Enter medicine details based on an existing doctor prescription"
          maxWidth="max-w-2xl"
        >
          <form onSubmit={handleSaveMedication} className="space-y-4">
            {!editingMed && (
              <Select
                label="Select Patient"
                required
                value={medForm.patientId}
                onChange={(e) => setMedForm({ ...medForm, patientId: e.target.value })}
                options={patients.map((p) => ({ value: p.id, label: p.fullName }))}
              />
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Medicine Name"
                name="name"
                required
                value={medForm.name}
                onChange={(e) => setMedForm({ ...medForm, name: e.target.value })}
                placeholder="Enter medicine name"
              />
              <Input
                label="Dosage"
                name="dosage"
                required
                value={medForm.dosage}
                onChange={(e) => setMedForm({ ...medForm, dosage: e.target.value })}
                placeholder="Enter dosage amount and unit"
              />
              <Select
                label="Form"
                name="form"
                value={medForm.form}
                onChange={(e) => setMedForm({ ...medForm, form: e.target.value })}
                options={['Tablet', 'Capsule', 'Syrup', 'Injection', 'Drops', 'Inhaler'].map(
                  (f) => ({ value: f, label: f })
                )}
              />
              <Input
                label="Frequency"
                name="frequency"
                required
                value={medForm.frequency}
                onChange={(e) => setMedForm({ ...medForm, frequency: e.target.value })}
                placeholder="Enter how often taken daily"
              />
            </div>
            <Input
              label="Scheduled Times (24h HH:mm, comma-separated)"
              name="scheduledTimesText"
              required
              value={medForm.scheduledTimesText}
              onChange={(e) => setMedForm({ ...medForm, scheduledTimesText: e.target.value })}
              placeholder="Enter times in HH:mm format, comma-separated"
            />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <Input
                label="Start Date"
                name="startDate"
                type="date"
                required
                value={medForm.startDate}
                onChange={(e) => setMedForm({ ...medForm, startDate: e.target.value })}
              />
              <Input
                label="End Date (Blank = Ongoing)"
                name="endDate"
                type="date"
                value={medForm.endDate}
                onChange={(e) => setMedForm({ ...medForm, endDate: e.target.value })}
              />
              <Input
                label="Schedule Horizon (Days)"
                name="scheduleHorizonDays"
                type="number"
                min={1}
                max={90}
                value={medForm.scheduleHorizonDays}
                onChange={(e) => setMedForm({ ...medForm, scheduleHorizonDays: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Timing Instruction"
                name="timingInstruction"
                value={medForm.timingInstruction}
                onChange={(e) => setMedForm({ ...medForm, timingInstruction: e.target.value })}
                placeholder="Enter meal or timing instruction"
              />
              <Input
                label="Prescribed By"
                name="prescribedBy"
                value={medForm.prescribedBy}
                onChange={(e) => setMedForm({ ...medForm, prescribedBy: e.target.value })}
                placeholder="Enter prescribing doctor's name"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="Link Inventory Item (Optional)"
                value={medForm.inventoryItemId}
                onChange={(e) => setMedForm({ ...medForm, inventoryItemId: e.target.value })}
                options={[
                  { value: '', label: 'No linked inventory item' },
                  ...inventoryItems.map((i) => ({
                    value: i.id,
                    label: `${i.medicineName} (${i.currentStock} ${i.unit})`,
                  })),
                ]}
              />
              <Input
                label="Units Deducted per Given Dose"
                type="number"
                min={1}
                max={20}
                value={medForm.inventoryQuantityPerDose}
                onChange={(e) =>
                  setMedForm({ ...medForm, inventoryQuantityPerDose: e.target.value })
                }
              />
            </div>
            {editingMed && (
              <Input
                label="Prescription Revision Reason (Audit)"
                name="auditReason"
                value={medForm.auditReason}
                onChange={(e) => setMedForm({ ...medForm, auditReason: e.target.value })}
                placeholder="Explain why timings or prescription details are changing"
              />
            )}
            <Input
              label="Clinical Notes"
              name="notes"
              value={medForm.notes}
              onChange={(e) => setMedForm({ ...medForm, notes: e.target.value })}
              placeholder="Enter optional clinical notes"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={savingMed} onClick={() => setShowAddMedModal(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingMed}>
                {savingMed ? 'Saving & Reconciling...' : editingMed ? 'Save Changes' : 'Create Medication'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Nurse Medication Recording Modal */}
      {isNurse && (
        <Modal
          isOpen={showRecordModal}
          onClose={() => !submittingRecord && setShowRecordModal(false)}
          title="Record Medication Administration"
          subtitle={`Only active doses within the ${earlyWindowMin}-minute recording window can be recorded`}
          maxWidth="max-w-2xl"
        >
          <form onSubmit={validateBeforeRecordConfirm} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="1. Assigned Family"
                value={recFamilyId}
                onChange={(e) => {
                  const famId = e.target.value;
                  setRecFamilyId(famId);
                  const nextPat = patients.find(
                    (p) => !famId || p.families?.some((f) => f.familyId === famId)
                  );
                  setRecPatientId(nextPat?.id || '');
                  setRecScheduleId('');
                  setRecMedicationId('');
                  resetCapturedMedia();
                }}
                options={[
                  { value: '', label: 'Select Family...' },
                  ...families.map((f) => ({ value: f.id, label: f.familyName })),
                ]}
              />
              <Select
                label="2. Patient"
                required
                value={recPatientId}
                onChange={(e) => {
                  const patId = e.target.value;
                  setRecPatientId(patId);
                  const firstEligible = liveSchedules.find(
                    (s) => s.patientId === patId && s.canRecordNow
                  );
                  setRecScheduleId(firstEligible?.id || '');
                  setRecMedicationId(firstEligible?.medicationId || '');
                  resetCapturedMedia();
                }}
                options={[
                  { value: '', label: 'Select Patient...' },
                  ...recordPatients.map((p) => ({ value: p.id, label: p.fullName })),
                ]}
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
                3. Scheduled Dose Slot <span className="text-rose-500">*</span>
              </label>
              <select
                required
                value={recScheduleId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setRecScheduleId(sid);
                  const found = liveSchedules.find((s) => s.id === sid);
                  setRecMedicationId(found?.medicationId || '');
                  resetCapturedMedia();
                }}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
              >
                <option value="">Select eligible scheduled dose...</option>
                {recordSchedulesForPatient.map((s) => (
                  <option key={s.id} value={s.id} disabled={!s.canRecordNow}>
                    {s.scheduledDate} {s.scheduledTime} — {s.medication?.name} ({s.medication?.dosage}) [
                    {s.canRecordNow
                      ? s.liveStatus
                      : `${s.liveStatus} · ${formatDurationShort(s.msUntilOpen)}`}
                    ]
                  </option>
                ))}
              </select>
            </div>

            {selectedMedObj && (
              <div className="p-3 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-900">
                <strong>4. Dose Review:</strong> {selectedMedObj.name} ·{' '}
                <strong>{selectedMedObj.dosage}</strong> ·{' '}
                {selectedMedObj.timingInstruction || 'As directed'}
                {selectedScheduleObj && (
                  <span>
                    {' '}
                    · Scheduled: {formatCareDateTime(selectedScheduleObj.scheduledAtUtc, careTimezone)}
                  </span>
                )}
              </div>
            )}

            {/* 5. Explicit Given vs Not Given (No default pre-selected!) */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                5. Administration Outcome (Explicit Selection Required){' '}
                <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setRecStatus('GIVEN');
                    resetCapturedMedia();
                  }}
                  className={`p-3 rounded-md border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    recStatus === 'GIVEN'
                      ? 'bg-emerald-50 border-emerald-600 text-emerald-800 ring-1 ring-emerald-600'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  Given
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRecStatus('NOT_GIVEN');
                    resetCapturedMedia();
                  }}
                  className={`p-3 rounded-md border text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    recStatus === 'NOT_GIVEN'
                      ? 'bg-rose-50 border-rose-600 text-rose-800 ring-1 ring-rose-600'
                      : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <XCircle className="w-4 h-4" />
                  Not Given
                </button>
              </div>
            </div>

            {recStatus === 'NOT_GIVEN' && (
              <Input
                label="6. Reason Dose Was Not Given (Required)"
                name="reasonIfNotGiven"
                required
                value={recReason}
                onChange={(e) => setRecReason(e.target.value)}
                placeholder="Enter reason why dose was not given"
              />
            )}

            <Input
              label="7. Optional Nurse Note"
              name="notes"
              value={recNotes}
              onChange={(e) => setRecNotes(e.target.value)}
              placeholder="Enter optional observations or caregiver notes"
            />

            {/* 8. Camera-only Supporting Documentation (clears stale media when selection changes) */}
            <CameraCapture
              file={recPhoto}
              onFileChange={setRecPhoto}
              cameraException={cameraException}
              cameraExceptionReason={cameraExceptionReason}
              onCameraExceptionChange={(checked, reason) => {
                setCameraException(checked);
                setCameraExceptionReason(reason);
              }}
              resetKey={`${recFamilyId}|${recPatientId}|${recScheduleId}|${recMedicationId}|${recStatus}|${showRecordModal}`}
              disabled={submittingRecord}
            />

            <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>
                Submitted records preserve the nurse actor and server timestamp permanently. Supporting
                photographs document preparation only and never verify ingestion.
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button
                variant="secondary"
                disabled={submittingRecord}
                onClick={() => setShowRecordModal(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={submittingRecord || !recScheduleId || !recStatus}>
                {submittingRecord ? 'Submitting Record...' : 'Review & Submit Record'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Final Confirmation Dialog Before Consequential Medication Submission */}
      <ConfirmDialog
        isOpen={showFinalConfirm}
        onClose={() => setShowFinalConfirm(false)}
        onConfirm={handleConfirmedSubmitRecord}
        confirmVariant={recStatus === 'NOT_GIVEN' ? 'danger' : 'primary'}
        confirmLabel={`Confirm & Save as ${recStatus === 'GIVEN' ? 'Given' : 'Not Given'}`}
        title="Confirm Medication Record Submission"
        message={`Save permanent record for ${selectedMedObj?.name || 'medication'} (${
          selectedScheduleObj?.scheduledDate || ''
        } ${selectedScheduleObj?.scheduledTime || ''}) as "${
          recStatus === 'GIVEN' ? 'Given' : 'Not Given'
        }"? This action cannot be overwritten silently.`}
      />
    </div>
  );
};

export default Medications;
