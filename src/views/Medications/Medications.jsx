import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Pill, Plus, CheckCircle2, XCircle, AlertTriangle, ClipboardCheck, Edit3 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import CameraCapture from '../../components/common/CameraCapture.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

export const Medications = () => {
  const { currentUser, activeFamilyId, addToast } = useApp();
  const role = currentUser?.role;
  const isNurse = role === 'NURSE';
  const isFamily = role === 'FAMILY_MEMBER';
  const isPatient = role === 'PATIENT';

  const [families, setFamilies] = useState([]);
  const [patients, setPatients] = useState([]);
  const [medications, setMedications] = useState([]);
  const [schedules, setSchedules] = useState([]);
  const [loading, setLoading] = useState(true);

  const [selectedFamilyFilter, setSelectedFamilyFilter] = useState(activeFamilyId || '');
  const [selectedPatientFilter, setSelectedPatientFilter] = useState('');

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
    notes: '',
  });
  const [savingMed, setSavingMed] = useState(false);

  // Nurse Medication Recording Modal
  const [showRecordModal, setShowRecordModal] = useState(false);
  const [recFamilyId, setRecFamilyId] = useState('');
  const [recPatientId, setRecPatientId] = useState('');
  const [recScheduleId, setRecScheduleId] = useState('');
  const [recMedicationId, setRecMedicationId] = useState('');
  const [recStatus, setRecStatus] = useState('GIVEN');
  const [recReason, setRecReason] = useState('');
  const [recNotes, setRecNotes] = useState('');
  const [recPhoto, setRecPhoto] = useState(null);
  const [submittingRecord, setSubmittingRecord] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [famRes, patRes, medRes] = await Promise.all([
        api.get('/families'),
        api.get('/patients'),
        api.get('/medications'),
      ]);
      const fams = famRes.data?.families || [];
      const pats = patRes.data?.patients || [];
      setFamilies(fams);
      setPatients(pats);
      setMedications(medRes.data?.medications || []);
      setSchedules(medRes.data?.schedules || []);
      if (pats[0] && !medForm.patientId) {
        setMedForm((prev) => ({ ...prev, patientId: pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load medications', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, medForm.patientId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredMedications = useMemo(() => {
    return medications.filter((m) => {
      if (selectedFamilyFilter && m.familyId !== selectedFamilyFilter) return false;
      if (selectedPatientFilter && m.patientId !== selectedPatientFilter) return false;
      return true;
    });
  }, [medications, selectedFamilyFilter, selectedPatientFilter]);

  const filteredSchedules = useMemo(() => {
    return schedules.filter((s) => {
      if (selectedFamilyFilter && s.familyId !== selectedFamilyFilter) return false;
      if (selectedPatientFilter && s.patientId !== selectedPatientFilter) return false;
      return true;
    });
  }, [schedules, selectedFamilyFilter, selectedPatientFilter]);

  // Recording modal filtered selections
  const recordPatients = useMemo(() => {
    if (!recFamilyId) return patients;
    return patients.filter((p) => p.families?.some((f) => f.familyId === recFamilyId));
  }, [patients, recFamilyId]);

  const recordSchedulesForPatient = useMemo(() => {
    return schedules.filter(
      (s) => s.patientId === recPatientId && s.status === 'PENDING'
    );
  }, [schedules, recPatientId]);

  const recordMedicationsForPatient = useMemo(() => {
    return medications.filter((m) => m.patientId === recPatientId && m.isActive);
  }, [medications, recPatientId]);

  const selectedScheduleObj = schedules.find((s) => s.id === recScheduleId);
  const selectedMedObj =
    selectedScheduleObj?.medication || medications.find((m) => m.id === recMedicationId);

  const openRecordModalForSchedule = (sched = null) => {
    if (sched) {
      setRecFamilyId(sched.familyId);
      setRecPatientId(sched.patientId);
      setRecScheduleId(sched.id);
      setRecMedicationId(sched.medicationId);
    } else {
      const defaultFam = selectedFamilyFilter || families[0]?.id || '';
      const defaultPat =
        selectedPatientFilter ||
        patients.find((p) => !defaultFam || p.families?.some((f) => f.familyId === defaultFam))?.id ||
        '';
      setRecFamilyId(defaultFam);
      setRecPatientId(defaultPat);
      setRecScheduleId('');
      const firstMed = medications.find((m) => m.patientId === defaultPat && m.isActive);
      setRecMedicationId(firstMed?.id || '');
    }
    setRecStatus('GIVEN');
    setRecReason('');
    setRecNotes('');
    setRecPhoto(null);
    setShowRecordModal(true);
  };

  const handleSaveMedication = async (e) => {
    e.preventDefault();
    const times = medForm.scheduledTimesText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (times.some((t) => !/^\d{2}:\d{2}$/.test(t))) {
      addToast('Scheduled times must use 24-hour HH:mm format (e.g. 08:00, 20:00).', 'error');
      return;
    }

    setSavingMed(true);
    try {
      if (editingMed) {
        await api.patch(`/medications/${editingMed.id}`, {
          name: medForm.name,
          dosage: medForm.dosage,
          form: medForm.form,
          frequency: medForm.frequency,
          scheduledTimes: times,
          timingInstruction: medForm.timingInstruction,
          prescribedBy: medForm.prescribedBy,
          notes: medForm.notes,
        });
        addToast('Medication prescription updated.', 'success');
      } else {
        await api.post(`/patients/${medForm.patientId}/medications`, {
          name: medForm.name,
          dosage: medForm.dosage,
          form: medForm.form,
          frequency: medForm.frequency,
          scheduledTimes: times,
          timingInstruction: medForm.timingInstruction,
          prescribedBy: medForm.prescribedBy,
          notes: medForm.notes,
        });
        addToast('Prescribed medication & schedule created.', 'success');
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

  const handleToggleDiscontinue = async (med) => {
    try {
      await api.patch(`/medications/${med.id}`, { isActive: !med.isActive });
      addToast(med.isActive ? `${med.name} discontinued.` : `${med.name} reactivated.`, 'info');
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not update medication status', 'error');
    }
  };

  const handleSubmitMedicationRecord = async (e) => {
    e.preventDefault();
    if (!recPatientId || !recMedicationId) {
      addToast('Please select a patient and medication.', 'error');
      return;
    }
    if (recStatus === 'NOT_GIVEN' && recReason.trim().length < 2) {
      addToast('A reason is required when marking a dose as Not Given.', 'error');
      return;
    }

    setSubmittingRecord(true);
    try {
      const formData = new FormData();
      if (recScheduleId) formData.append('scheduleId', recScheduleId);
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
      if (recPhoto) {
        formData.append('photo', recPhoto);
      }

      await api.post('/medication-records', formData);
      addToast('Medication administration record saved to Proof History.', 'success');
      setShowRecordModal(false);
      setRecPhoto(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to submit medication record', 'error');
    } finally {
      setSubmittingRecord(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading medications and schedules..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Medications & Schedules</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isNurse
              ? 'View assigned patient medicines, monitor due/overdue doses, and record administration.'
              : isFamily
              ? 'Manage prescribed medicines and schedules based on doctor prescriptions.'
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
                  notes: '',
                });
                setShowAddMedModal(true);
              }}
            >
              Add Prescribed Medication
            </Button>
          )}
        </div>
      </div>

      {/* Role notice for Patient */}
      {isPatient && (
        <div className="p-3.5 rounded-md bg-sky-50 border border-sky-200 text-xs text-sky-900">
          Prescribed medication details are read-only for safety. Contact your family caregiver or
          doctor if a prescription needs updating.
        </div>
      )}

      {/* Filters */}
      {!isPatient && (
        <Card>
          <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          </CardContent>
        </Card>
      )}

      {/* Scheduled Doses Queue */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>Scheduled Doses (Due, Overdue & Upcoming)</CardTitle>
            <CardDescription>
              Daily scheduled doses generated from active prescriptions
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {filteredSchedules.length === 0 ? (
            <EmptyState title="No scheduled doses" description="Scheduled medication slots will appear here." />
          ) : (
            filteredSchedules.map((sched) => (
              <div
                key={sched.id}
                className="p-3.5 rounded-md border border-slate-200 flex flex-wrap items-center justify-between gap-3"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">
                      {sched.medication?.name} ({sched.medication?.dosage})
                    </span>
                    <Badge
                      variant={
                        sched.status === 'GIVEN'
                          ? 'success'
                          : sched.status === 'NOT_GIVEN'
                          ? 'danger'
                          : sched.isOverdue
                          ? 'danger'
                          : 'warning'
                      }
                    >
                      {sched.status === 'PENDING' && sched.isOverdue ? 'OVERDUE' : sched.status}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    Patient: <strong>{sched.patient?.fullName}</strong> · Date:{' '}
                    <strong>{sched.scheduledDate}</strong> at <strong>{sched.scheduledTime}</strong> ·{' '}
                    {sched.label} ({sched.medication?.timingInstruction})
                  </div>
                </div>

                {isNurse && sched.status === 'PENDING' && (
                  <Button
                    size="sm"
                    icon={ClipboardCheck}
                    onClick={() => openRecordModalForSchedule(sched)}
                  >
                    Record Dose
                  </Button>
                )}
              </div>
            ))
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
            <EmptyState title="No medications listed" description="Add prescribed medicines to generate schedules." />
          ) : (
            filteredMedications.map((med) => (
              <div
                key={med.id}
                className="p-4 rounded-md border border-slate-200 flex flex-wrap items-start justify-between gap-3"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-bold text-slate-900">
                      {med.name} — {med.dosage}
                    </span>
                    <Badge variant={med.isActive ? 'success' : 'neutral'}>
                      {med.isActive ? 'Active' : 'Discontinued'}
                    </Badge>
                  </div>
                  <div className="text-slate-600">
                    Patient: <strong>{med.patient?.fullName}</strong> · Form: {med.form} ·{' '}
                    {med.frequency} ({(med.scheduledTimes || []).join(', ')}) · {med.timingInstruction}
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
                          notes: med.notes || '',
                        });
                        setShowAddMedModal(true);
                      }}
                    >
                      Edit
                    </Button>
                    <Button
                      size="sm"
                      variant={med.isActive ? 'danger' : 'outline'}
                      onClick={() => handleToggleDiscontinue(med)}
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

      {/* Family Add/Edit Medication Modal */}
      {isFamily && (
        <Modal
          isOpen={showAddMedModal}
          onClose={() => setShowAddMedModal(false)}
          title={editingMed ? 'Update Prescribed Medication' : 'Add Prescribed Medication'}
          subtitle="Enter medicine details based on an existing doctor prescription"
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
            <Input
              label="Clinical Notes"
              name="notes"
              value={medForm.notes}
              onChange={(e) => setMedForm({ ...medForm, notes: e.target.value })}
              placeholder="Enter optional clinical notes"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowAddMedModal(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={savingMed}>
                {savingMed ? 'Saving...' : editingMed ? 'Save Changes' : 'Create Medication'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Nurse Medication Recording Modal */}
      {isNurse && (
        <Modal
          isOpen={showRecordModal}
          onClose={() => setShowRecordModal(false)}
          title="Record Medication Administration"
          subtitle="Select family, patient, and scheduled medication, then document Given or Not Given"
          maxWidth="max-w-2xl"
        >
          <form onSubmit={handleSubmitMedicationRecord} className="space-y-4">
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
                  setRecPatientId(e.target.value);
                  setRecScheduleId('');
                  const firstMed = medications.find(
                    (m) => m.patientId === e.target.value && m.isActive
                  );
                  setRecMedicationId(firstMed?.id || '');
                }}
                options={[
                  { value: '', label: 'Select Patient...' },
                  ...recordPatients.map((p) => ({ value: p.id, label: p.fullName })),
                ]}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Select
                label="3. Scheduled Dose Slot"
                value={recScheduleId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setRecScheduleId(sid);
                  const found = schedules.find((s) => s.id === sid);
                  if (found) setRecMedicationId(found.medicationId);
                }}
                options={[
                  { value: '', label: 'Unscheduled / Manual Dose' },
                  ...recordSchedulesForPatient.map((s) => ({
                    value: s.id,
                    label: `${s.scheduledDate} ${s.scheduledTime} — ${s.medication?.name}`,
                  })),
                ]}
              />
              <Select
                label="Medication"
                required
                value={recMedicationId}
                onChange={(e) => setRecMedicationId(e.target.value)}
                disabled={Boolean(recScheduleId)}
                options={[
                  { value: '', label: 'Select Medication...' },
                  ...recordMedicationsForPatient.map((m) => ({
                    value: m.id,
                    label: `${m.name} (${m.dosage})`,
                  })),
                ]}
              />
            </div>

            {selectedMedObj && (
              <div className="p-3 rounded-md bg-blue-50 border border-blue-200 text-xs text-blue-900">
                <strong>4. Dose Review:</strong> {selectedMedObj.name} ·{' '}
                <strong>{selectedMedObj.dosage}</strong> · {selectedMedObj.timingInstruction || 'As directed'}
                {selectedScheduleObj && (
                  <span>
                    {' '}
                    · Scheduled: {selectedScheduleObj.scheduledDate} at {selectedScheduleObj.scheduledTime}
                  </span>
                )}
              </div>
            )}

            {/* 5. Given vs Not Given */}
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
                5. Administration Outcome <span className="text-rose-500">*</span>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setRecStatus('GIVEN')}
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
                  onClick={() => setRecStatus('NOT_GIVEN')}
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

            {/* 8. Live Browser Camera / File Upload */}
            <CameraCapture
              file={recPhoto}
              onFileChange={setRecPhoto}
              disabled={submittingRecord}
            />

            <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 flex-shrink-0" />
              <span>
                Submitted records preserve the nurse actor and timestamps permanently. Any later
                corrections are logged as separate audit events.
              </span>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <Button variant="secondary" onClick={() => setShowRecordModal(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submittingRecord}>
                {submittingRecord ? 'Submitting Record...' : '9. Submit Medication Record'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default Medications;
