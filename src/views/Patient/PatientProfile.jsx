import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Edit3, HeartPulse, Pill, History, Calendar, FileBarChart2, Stethoscope, Activity, Plus } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { formatCareDateTime } from '../../utils/dates.js';

const TABS = [
  { key: 'overview', label: 'Overview', icon: HeartPulse },
  { key: 'medical', label: 'Medical Information', icon: HeartPulse },
  { key: 'medications', label: 'Medications', icon: Pill },
  { key: 'history', label: 'Care History', icon: History },
  { key: 'appointments', label: 'Appointments', icon: Calendar },
  { key: 'reports', label: 'Reports', icon: FileBarChart2 },
  { key: 'vitals', label: 'Vitals', icon: Activity },
  { key: 'careTeam', label: 'Care Team', icon: Stethoscope },
];

export const PatientProfile = () => {
  const { id } = useParams();
  const { currentUser, addToast, syncVersion, careTimezone } = useApp();
  const [patient, setPatient] = useState(null);
  const [reportPeriod, setReportPeriod] = useState('30d');
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState('overview');

  const [showEditModal, setShowEditModal] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [saving, setSaving] = useState(false);

  const [showVitalModal, setShowVitalModal] = useState(false);
  const [vitalForm, setVitalForm] = useState({
    systolicBp: '',
    diastolicBp: '',
    bloodSugar: '',
    pulseRate: '',
    temperatureF: '',
    spo2: '',
    notes: '',
  });
  const [savingVital, setSavingVital] = useState(false);

  const loadPatient = useCallback(async () => {
    try {
      const res = await api.get(`/patients/${id}?period=${reportPeriod}`);
      const p = res.data.patient;
      setPatient(p);
      setEditForm({
        fullName: p.fullName || '',
        contactNumber: p.contactNumber || '',
        bloodGroup: p.bloodGroup || '',
        medicalConditions: (p.medicalConditions || []).join(', '),
        allergies: (p.allergies || []).join(', '),
        primaryDoctorName: p.primaryDoctorName || '',
        primaryDoctorClinic: p.primaryDoctorClinic || '',
        notes: p.notes || '',
      });
    } catch (err) {
      addToast(err.message || 'Unable to load patient profile', 'error');
    } finally {
      setLoading(false);
    }
  }, [id, addToast]);

  useEffect(() => {
    loadPatient();
  }, [loadPatient, syncVersion]);

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.patch(`/patients/${id}`, {
        ...editForm,
        medicalConditions: editForm.medicalConditions
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        allergies: editForm.allergies
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      addToast('Patient profile updated.', 'success');
      setShowEditModal(false);
      await loadPatient();
    } catch (err) {
      addToast(err.message || 'Could not update patient profile', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveVital = async (e) => {
    e.preventDefault();
    setSavingVital(true);
    try {
      await api.post('/vitals', {
        patientId: id,
        systolicBp: vitalForm.systolicBp ? Number(vitalForm.systolicBp) : null,
        diastolicBp: vitalForm.diastolicBp ? Number(vitalForm.diastolicBp) : null,
        bloodSugar: vitalForm.bloodSugar ? Number(vitalForm.bloodSugar) : null,
        pulseRate: vitalForm.pulseRate ? Number(vitalForm.pulseRate) : null,
        temperatureF: vitalForm.temperatureF ? Number(vitalForm.temperatureF) : null,
        spo2: vitalForm.spo2 ? Number(vitalForm.spo2) : null,
        notes: vitalForm.notes,
      });
      addToast('Patient vital readings recorded.', 'success');
      setShowVitalModal(false);
      setVitalForm({
        systolicBp: '',
        diastolicBp: '',
        bloodSugar: '',
        pulseRate: '',
        temperatureF: '',
        spo2: '',
        notes: '',
      });
      await loadPatient();
    } catch (err) {
      addToast(err.message || 'Failed to record vitals', 'error');
    } finally {
      setSavingVital(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading patient profile..." />;
  if (!patient) return <EmptyState title="Patient unavailable" description="You may not have permission to view this patient." />;

  const adherenceSummary = patient.adherenceSummary || {};
  const totalDoses = adherenceSummary.denominator ?? 0;
  const givenDoses = adherenceSummary.numerator ?? 0;
  const adherenceDisplay = adherenceSummary.adherenceDisplay || 'N/A';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{patient.fullName}</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {patient.gender} · DOB: {patient.dateOfBirth || 'N/A'} · Blood Group:{' '}
            <strong>{patient.bloodGroup}</strong>
          </p>
        </div>
        {currentUser?.role === 'FAMILY_MEMBER' && (
          <Button icon={Edit3} variant="secondary" onClick={() => setShowEditModal(true)}>
            Edit Patient Profile
          </Button>
        )}
      </div>

      {/* 7-Section Tabs */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 pb-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-xs font-semibold transition-colors ${
                active
                  ? 'bg-blue-700 text-white'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card>
            <CardHeader><CardTitle>Demographics & Emergency Contact</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div><strong>Contact Number:</strong> {patient.contactNumber || 'Not provided'}</div>
              <div><strong>Emergency Contact:</strong> {patient.emergencyContactName || 'N/A'} ({patient.emergencyContactRelation || '-'})</div>
              <div><strong>Emergency Phone:</strong> {patient.emergencyContactPhone || 'N/A'}</div>
              <div><strong>Care Notes:</strong> {patient.notes || 'None'}</div>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Quick Care Summary</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div><strong>Active Medications:</strong> {patient.medications?.filter((m) => m.isActive).length || 0}</div>
              <div>
                <strong>Adherence ({adherenceSummary.period || 'Last 30 days'}):</strong>{' '}
                {adherenceDisplay} ({givenDoses}/{totalDoses} applicable doses)
              </div>
              <div><strong>Appointments:</strong> {patient.appointments?.length || 0}</div>
              <div><strong>Care Tasks:</strong> {patient.careTasks?.length || 0}</div>
            </CardContent>
          </Card>
        </div>
      )}

      {activeTab === 'medical' && (
        <Card>
          <CardHeader><CardTitle>Medical Conditions, Allergies & Physician</CardTitle></CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div>
              <div className="font-semibold text-slate-700 mb-1.5">Medical Conditions</div>
              <div className="flex flex-wrap gap-2">
                {patient.medicalConditions?.length ? (
                  patient.medicalConditions.map((c) => <Badge key={c} variant="info">{c}</Badge>)
                ) : (
                  <span className="text-slate-500">None recorded</span>
                )}
              </div>
            </div>
            <div>
              <div className="font-semibold text-slate-700 mb-1.5">Known Allergies</div>
              <div className="flex flex-wrap gap-2">
                {patient.allergies?.length ? (
                  patient.allergies.map((a) => <Badge key={a} variant="danger">{a}</Badge>)
                ) : (
                  <span className="text-slate-500">None recorded</span>
                )}
              </div>
            </div>
            <div className="pt-3 border-t border-slate-100 space-y-1">
              <div><strong>Primary Doctor:</strong> {patient.primaryDoctorName || 'Not specified'}</div>
              <div><strong>Clinic / Hospital:</strong> {patient.primaryDoctorClinic || 'Not specified'}</div>
              <div><strong>Doctor Phone:</strong> {patient.primaryDoctorPhone || 'Not specified'}</div>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === 'medications' && (
        <Card>
          <CardHeader><CardTitle>Prescribed Medications ({patient.medications?.length || 0})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {patient.medications?.length ? (
              patient.medications.map((m) => (
                <div key={m.id} className="p-3 rounded border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{m.name} — {m.dosage} ({m.form})</div>
                    <div className="text-slate-500">
                      {m.frequency} · Times: {(m.scheduledTimes || []).join(', ')} · {m.timingInstruction}
                    </div>
                  </div>
                  <Badge variant={m.isActive ? 'success' : 'neutral'}>
                    {m.isActive ? 'Active' : 'Discontinued'}
                  </Badge>
                </div>
              ))
            ) : (
              <EmptyState title="No medications prescribed" description="Prescriptions added by family will appear here." />
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'history' && (
        <Card>
          <CardHeader><CardTitle>Medication & Care History</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {patient.medicationRecords?.length ? (
              patient.medicationRecords.map((rec) => {
                const eff = rec.effectiveStatus || rec.administrationStatus;
                return (
                  <div key={rec.id} className="p-3 rounded border border-slate-200 text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {rec.medication?.name} ({rec.medication?.dosage})
                      </span>
                      <div className="flex items-center gap-1.5">
                        <Badge variant={rec.administrationStatus === 'GIVEN' ? 'success' : 'danger'}>
                          Original: {rec.administrationStatus === 'GIVEN' ? 'Given' : 'Not Given'}
                        </Badge>
                        {eff !== rec.administrationStatus && (
                          <Badge variant={eff === 'GIVEN' ? 'success' : 'danger'}>
                            Effective: {eff === 'GIVEN' ? 'Given' : 'Not Given'}
                          </Badge>
                        )}
                      </div>
                    </div>
                    <div className="text-slate-500">
                      Recorded by {rec.nurse?.name} on{' '}
                      {formatCareDateTime(rec.recordedAt, rec.careTimezone || careTimezone)} · Proof:{' '}
                      {rec.proofStatus}
                    </div>
                    {rec.reasonIfNotGiven && (
                      <div className="text-rose-700">Reason: {rec.reasonIfNotGiven}</div>
                    )}
                  </div>
                );
              })
            ) : (
              <EmptyState title="No care history yet" description="Medication administrations and care updates will appear here." />
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'appointments' && (
        <Card>
          <CardHeader><CardTitle>Appointments ({patient.appointments?.length || 0})</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {patient.appointments?.length ? (
              patient.appointments.map((appt) => (
                <div key={appt.id} className="p-3 rounded border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{appt.doctorName} ({appt.appointmentType})</div>
                    <div className="text-slate-500">
                      {appt.appointmentDate} at {appt.appointmentTime} · {appt.clinicOrLocation}
                    </div>
                  </div>
                  <Badge variant={appt.status === 'COMPLETED' ? 'success' : 'info'}>{appt.status}</Badge>
                </div>
              ))
            ) : (
              <EmptyState title="No appointments scheduled" />
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'reports' && (
        <Card>
          <CardHeader className="flex-wrap gap-2">
            <CardTitle>
              Patient Care & Adherence Report ({adherenceSummary.period || 'Last 30 days'})
            </CardTitle>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: '7d', label: '7 Days' },
                { key: '30d', label: '30 Days' },
                { key: '90d', label: '90 Days' },
                { key: 'all', label: 'All Time' },
              ].map((p) => (
                <Button
                  key={p.key}
                  size="sm"
                  variant={reportPeriod === p.key ? 'primary' : 'secondary'}
                  onClick={() => setReportPeriod(p.key)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </CardHeader>
          <CardContent className="space-y-6 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded bg-slate-50 border border-slate-200">
                <div className="text-slate-500 uppercase font-semibold">Medication Adherence</div>
                <div className="text-2xl font-bold text-slate-900 mt-1">{adherenceDisplay}</div>
                <div className="text-slate-500 mt-1">
                  {totalDoses > 0
                    ? `${givenDoses} of ${totalDoses} applicable doses given (${adherenceSummary.breakdown?.unresolvedOverdueCount || 0} overdue/missed)`
                    : 'No applicable doses recorded in period'}
                </div>
              </div>
              <div className="p-4 rounded bg-slate-50 border border-slate-200">
                <div className="text-slate-500 uppercase font-semibold">Care Tasks Completed</div>
                <div className="text-2xl font-bold text-slate-900 mt-1">
                  {patient.careTasks?.filter((t) => t.status === 'COMPLETED').length || 0}
                </div>
                <div className="text-slate-500 mt-1">Out of {patient.careTasks?.length || 0} total tasks</div>
              </div>
              <div className="p-4 rounded bg-slate-50 border border-slate-200">
                <div className="text-slate-500 uppercase font-semibold">Upcoming Visits</div>
                <div className="text-2xl font-bold text-slate-900 mt-1">
                  {patient.appointments?.filter((a) => a.status === 'SCHEDULED').length || 0}
                </div>
                <div className="text-slate-500 mt-1">Scheduled medical appointments</div>
              </div>
            </div>

            <div className="h-56 w-full pt-2">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={[
                    { name: 'Given', count: givenDoses },
                    { name: 'Not Given', count: adherenceSummary.breakdown?.notGivenCount || 0 },
                    { name: 'Overdue/Missed', count: adherenceSummary.breakdown?.unresolvedOverdueCount || 0 },
                    {
                      name: 'Tasks Done',
                      count: patient.careTasks?.filter((t) => t.status === 'COMPLETED').length || 0,
                    },
                  ]}
                >
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      )}

      {activeTab === 'vitals' && (
        <Card>
          <CardHeader>
            <CardTitle>Vital Signs Log ({patient.vitals?.length || 0})</CardTitle>
            {(currentUser?.role === 'NURSE' || currentUser?.role === 'FAMILY_MEMBER') && (
              <Button size="sm" icon={Plus} onClick={() => setShowVitalModal(true)}>
                Log Vitals
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-3">
            {patient.vitals?.length ? (
              patient.vitals.map((v) => (
                <div
                  key={v.id}
                  className="p-3 rounded border border-slate-200 text-xs flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap gap-2">
                      {v.systolicBp && v.diastolicBp && (
                        <Badge variant="info">BP: {v.systolicBp}/{v.diastolicBp} mmHg</Badge>
                      )}
                      {v.bloodSugar && <Badge variant="warning">Sugar: {v.bloodSugar} mg/dL</Badge>}
                      {v.pulseRate && <Badge variant="neutral">Pulse: {v.pulseRate} bpm</Badge>}
                      {v.spo2 && <Badge variant="success">SpO2: {v.spo2}%</Badge>}
                      {v.temperatureF && <Badge variant="neutral">Temp: {v.temperatureF}°F</Badge>}
                    </div>
                    {v.notes && <div className="text-slate-600">{v.notes}</div>}
                  </div>
                  <div className="text-right text-slate-500">
                    <div>By {v.recordedBy?.name}</div>
                    <div>{formatCareDateTime(v.recordedAt, careTimezone)}</div>
                  </div>
                </div>
              ))
            ) : (
              <EmptyState title="No vitals recorded yet" description="Blood pressure, sugar, pulse, and SpO2 readings will appear here." />
            )}
          </CardContent>
        </Card>
      )}

      {activeTab === 'careTeam' && (
        <Card>
          <CardHeader><CardTitle>Assigned Care Team</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {patient.careTeam?.length ? (
              patient.careTeam.map((member) => (
                <div key={member.assignmentId} className="p-3 rounded border border-slate-200 flex items-center justify-between text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{member.nurse.name}</div>
                    <div className="text-slate-500">
                      {member.nurse.qualification || 'Qualification not specified'} (
                      {member.nurse.qualificationStatus === 'VERIFIED' ? 'Verified' : 'Declared'}) ·{' '}
                      {member.shiftLabel} · {member.nurse.phone}
                    </div>
                  </div>
                  <Badge variant={member.status === 'ACTIVE' ? 'success' : 'neutral'}>{member.status}</Badge>
                </div>
              ))
            ) : (
              <EmptyState title="No nurses assigned yet" />
            )}
          </CardContent>
        </Card>
      )}

      {/* Edit Modal */}
      <Modal isOpen={showEditModal} onClose={() => setShowEditModal(false)} title="Edit Patient Profile">
        <form onSubmit={handleSaveEdit} className="space-y-4">
          <Input
            label="Full Name"
            required
            value={editForm.fullName || ''}
            onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Contact Number"
              value={editForm.contactNumber || ''}
              onChange={(e) => setEditForm({ ...editForm, contactNumber: e.target.value })}
            />
            <Input
              label="Blood Group"
              value={editForm.bloodGroup || ''}
              onChange={(e) => setEditForm({ ...editForm, bloodGroup: e.target.value })}
            />
          </div>
          <Input
            label="Medical Conditions (comma-separated)"
            value={editForm.medicalConditions || ''}
            onChange={(e) => setEditForm({ ...editForm, medicalConditions: e.target.value })}
          />
          <Input
            label="Allergies (comma-separated)"
            value={editForm.allergies || ''}
            onChange={(e) => setEditForm({ ...editForm, allergies: e.target.value })}
          />
          <Input
            label="Care Notes"
            value={editForm.notes || ''}
            onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowEditModal(false)}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        </form>
      </Modal>

      {/* Log Vitals Modal */}
      <Modal
        isOpen={showVitalModal}
        onClose={() => setShowVitalModal(false)}
        title={`Log Vitals — ${patient.fullName}`}
      >
        <form onSubmit={handleSaveVital} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Systolic BP (mmHg)"
              type="number"
              value={vitalForm.systolicBp}
              onChange={(e) => setVitalForm({ ...vitalForm, systolicBp: e.target.value })}
              placeholder="Enter systolic BP"
            />
            <Input
              label="Diastolic BP (mmHg)"
              type="number"
              value={vitalForm.diastolicBp}
              onChange={(e) => setVitalForm({ ...vitalForm, diastolicBp: e.target.value })}
              placeholder="Enter diastolic BP"
            />
            <Input
              label="Blood Sugar (mg/dL)"
              type="number"
              value={vitalForm.bloodSugar}
              onChange={(e) => setVitalForm({ ...vitalForm, bloodSugar: e.target.value })}
              placeholder="Enter blood sugar"
            />
            <Input
              label="Pulse Rate (bpm)"
              type="number"
              value={vitalForm.pulseRate}
              onChange={(e) => setVitalForm({ ...vitalForm, pulseRate: e.target.value })}
              placeholder="Enter pulse rate"
            />
            <Input
              label="SpO2 (%)"
              type="number"
              value={vitalForm.spo2}
              onChange={(e) => setVitalForm({ ...vitalForm, spo2: e.target.value })}
              placeholder="Enter oxygen saturation"
            />
            <Input
              label="Temperature (°F)"
              type="number"
              step="0.1"
              value={vitalForm.temperatureF}
              onChange={(e) => setVitalForm({ ...vitalForm, temperatureF: e.target.value })}
              placeholder="Enter temperature"
            />
          </div>
          <Input
            label="Observation Notes"
            value={vitalForm.notes}
            onChange={(e) => setVitalForm({ ...vitalForm, notes: e.target.value })}
            placeholder="Enter optional clinical notes"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowVitalModal(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingVital}>
              {savingVital ? 'Saving...' : 'Save Vitals'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default PatientProfile;
