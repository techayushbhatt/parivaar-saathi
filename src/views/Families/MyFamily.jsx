import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Plus, Search, UserPlus, ArrowRight, KeyRound, Copy } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

const INITIAL_FORM = {
  fullName: '',
  relationship: '',
  dateOfBirth: '',
  gender: '',
  bloodGroup: '',
  contactNumber: '',
  medicalConditions: '',
  allergies: '',
  primaryDoctorName: '',
  primaryDoctorClinic: '',
  notes: '',
};

export const MyFamily = () => {
  const { addToast, syncVersion } = useApp();
  const [patients, setPatients] = useState([]);
  const [family, setFamily] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);

  const [inviteModalPatient, setInviteModalPatient] = useState(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [createdInvite, setCreatedInvite] = useState(null);
  const [inviting, setInviting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [famRes, patRes] = await Promise.all([api.get('/families'), api.get('/patients')]);
      setFamily(famRes.data?.families?.[0] || null);
      setPatients(patRes.data?.patients || []);
    } catch (err) {
      addToast(err.message || 'Failed to load family members', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  const filtered = useMemo(() => {
    if (!search.trim()) return patients;
    const q = search.toLowerCase();
    return patients.filter(
      (p) =>
        p.fullName.toLowerCase().includes(q) ||
        p.bloodGroup?.toLowerCase().includes(q) ||
        p.medicalConditions?.some((c) => c.toLowerCase().includes(q))
    );
  }, [patients, search]);

  const handleAddPatient = async (e) => {
    e.preventDefault();
    if (!form.gender || !form.bloodGroup) {
      addToast('Please explicitly select patient gender and blood group (or Unknown).', 'error');
      return;
    }
    setSubmitting(true);
    try {
      await api.post('/patients', {
        ...form,
        familyId: family?.id,
        medicalConditions: form.medicalConditions
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        allergies: form.allergies
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
      });
      addToast(`Added ${form.fullName} to your family circle.`, 'success');
      setShowAddModal(false);
      setForm(INITIAL_FORM);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not add family member', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInvitePatient = async (e) => {
    e.preventDefault();
    if (!inviteModalPatient) return;
    setInviting(true);
    try {
      const res = await api.post('/auth/invitations', {
        email: inviteEmail.trim(),
        role: 'PATIENT',
        patientId: inviteModalPatient.id,
      });
      setCreatedInvite(res.data.invitation);
      addToast('Patient invitation code generated.', 'success');
    } catch (err) {
      addToast(err.message || 'Failed to generate patient invitation', 'error');
    } finally {
      setInviting(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading family members..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {family?.familyName || 'My Family'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Add and manage family patients, medical conditions, allergies, and patient portal invitations.
          </p>
        </div>
        <Button icon={UserPlus} onClick={() => setShowAddModal(true)}>
          Add Family Member
        </Button>
      </div>

      {/* Search */}
      <Card>
        <CardContent className="p-4">
          <Input
            placeholder="Search family members by name, blood group, or condition..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            icon={Search}
          />
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          title="No family members found"
          description="Add a loved one to begin tracking medications, appointments, and care schedules."
          actionLabel="Add Family Member"
          actionIcon={Plus}
          onAction={() => setShowAddModal(true)}
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((patient) => {
            const rel = patient.families?.[0]?.relationship || 'Family Member';
            return (
              <Card key={patient.id}>
                <CardHeader>
                  <div>
                    <CardTitle>{patient.fullName}</CardTitle>
                    <CardDescription>
                      {rel} · DOB: {patient.dateOfBirth || 'N/A'} · {patient.gender} · Blood:{' '}
                      <strong>{patient.bloodGroup}</strong>
                    </CardDescription>
                  </div>
                  <Badge variant={patient.userId ? 'success' : 'neutral'}>
                    {patient.userId ? 'Account Active' : 'Managed Profile'}
                  </Badge>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div>
                    <span className="font-semibold text-slate-700">Conditions: </span>
                    <span className="text-slate-600">
                      {patient.medicalConditions?.length
                        ? patient.medicalConditions.join(', ')
                        : 'None recorded'}
                    </span>
                  </div>
                  <div>
                    <span className="font-semibold text-slate-700">Allergies: </span>
                    <span className="text-rose-700">
                      {patient.allergies?.length ? patient.allergies.join(', ') : 'None recorded'}
                    </span>
                  </div>
                  {patient.contactNumber && (
                    <div>
                      <span className="font-semibold text-slate-700">Contact: </span>
                      <span className="text-slate-600">{patient.contactNumber}</span>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    {!patient.userId && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={KeyRound}
                        onClick={() => {
                          setInviteModalPatient(patient);
                          setInviteEmail('');
                          setCreatedInvite(null);
                        }}
                      >
                        Invite Patient Login
                      </Button>
                    )}
                    <Link to={`/patients/${patient.id}`} className="ml-auto">
                      <Button size="sm" icon={ArrowRight}>
                        Open 7-Tab Profile
                      </Button>
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Add Family Member Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Family Member"
        subtitle="Enter patient demographic and clinical background information"
        maxWidth="max-w-2xl"
      >
        <form onSubmit={handleAddPatient} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Full Name"
              name="fullName"
              required
              value={form.fullName}
              onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              placeholder="Enter patient's full name"
            />
            <Input
              label="Relationship"
              name="relationship"
              required
              value={form.relationship}
              onChange={(e) => setForm({ ...form, relationship: e.target.value })}
              placeholder="Enter relationship with patient"
            />
            <Input
              label="Date of Birth"
              name="dateOfBirth"
              type="date"
              required
              value={form.dateOfBirth}
              onChange={(e) => setForm({ ...form, dateOfBirth: e.target.value })}
            />
            <Select
              label="Gender"
              name="gender"
              required
              value={form.gender}
              onChange={(e) => setForm({ ...form, gender: e.target.value })}
              options={[
                { value: '', label: 'Select Gender...' },
                { value: 'Male', label: 'Male' },
                { value: 'Female', label: 'Female' },
                { value: 'Other', label: 'Other' },
                { value: 'Unknown / Prefer not to say', label: 'Unknown / Prefer not to say' },
              ]}
            />
            <Select
              label="Blood Group"
              name="bloodGroup"
              required
              value={form.bloodGroup}
              onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
              options={[
                { value: '', label: 'Select Blood Group...' },
                ...['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => ({
                  value: bg,
                  label: bg,
                })),
                { value: 'Unknown / Not Recorded', label: 'Unknown / Not Recorded' },
              ]}
            />
            <Input
              label="Contact Number"
              name="contactNumber"
              type="tel"
              value={form.contactNumber}
              onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
              placeholder="Enter contact number"
            />
          </div>

          <Input
            label="Medical Conditions (comma-separated)"
            name="medicalConditions"
            value={form.medicalConditions}
            onChange={(e) => setForm({ ...form, medicalConditions: e.target.value })}
            placeholder="Enter medical conditions (comma-separated)"
          />
          <Input
            label="Allergies (comma-separated)"
            name="allergies"
            value={form.allergies}
            onChange={(e) => setForm({ ...form, allergies: e.target.value })}
            placeholder="Enter known allergies (comma-separated)"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              label="Primary Doctor Name"
              name="primaryDoctorName"
              value={form.primaryDoctorName}
              onChange={(e) => setForm({ ...form, primaryDoctorName: e.target.value })}
              placeholder="Enter primary doctor's name"
            />
            <Input
              label="Primary Clinic / Hospital"
              name="primaryDoctorClinic"
              value={form.primaryDoctorClinic}
              onChange={(e) => setForm({ ...form, primaryDoctorClinic: e.target.value })}
              placeholder="Enter clinic or hospital name"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button variant="secondary" onClick={() => setShowAddModal(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Saving...' : 'Save Family Member'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Invite Patient Modal */}
      <Modal
        isOpen={Boolean(inviteModalPatient)}
        onClose={() => setInviteModalPatient(null)}
        title={`Invite ${inviteModalPatient?.fullName || 'Patient'} to Portal`}
        subtitle="Patients receive a secure invitation code to activate their read-only account"
      >
        {createdInvite ? (
          <div className="space-y-4 text-sm">
            <div className="p-4 rounded-md bg-emerald-50 border border-emerald-200 space-y-2">
              <div className="font-semibold text-emerald-900">Invitation Ready!</div>
              <p className="text-xs text-emerald-800">
                Share this invitation code with <strong>{createdInvite.email}</strong> to complete
                setup via the &quot;Accept Invite&quot; tab on the Login page:
              </p>
              <div className="flex items-center justify-between bg-white px-3 py-2 rounded border border-emerald-300 font-mono text-sm font-bold text-slate-900">
                <span>{createdInvite.code}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Copy}
                  onClick={() => {
                    navigator.clipboard?.writeText(createdInvite.code);
                    addToast('Invite code copied!', 'info');
                  }}
                >
                  Copy
                </Button>
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setInviteModalPatient(null)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInvitePatient} className="space-y-4">
            <Input
              label="Patient Email Address"
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="Enter patient's email address"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setInviteModalPatient(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={inviting}>
                {inviting ? 'Generating...' : 'Generate Invite Code'}
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

export default MyFamily;
