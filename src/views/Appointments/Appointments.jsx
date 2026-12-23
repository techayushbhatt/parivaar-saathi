import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Calendar, Plus, CheckCircle2, XCircle, MapPin, CalendarClock } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import { getTodayCareDateString } from '../../utils/dates.js';

export const Appointments = () => {
  const { currentUser, activeFamilyId, addToast, syncVersion, careTimezone } = useApp();
  const canManage = currentUser?.role === 'FAMILY_MEMBER' || currentUser?.role === 'NURSE';

  const [appointments, setAppointments] = useState([]);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('');
  const [patientFilter, setPatientFilter] = useState('');

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingAppt, setEditingAppt] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null); // { appt, nextStatus, isFuture }
  const [rescheduleForm, setRescheduleForm] = useState({
    appointmentDate: '',
    appointmentTime: '',
    clinicOrLocation: '',
    notes: '',
    status: 'RESCHEDULED',
  });
  const [form, setForm] = useState({
    patientId: '',
    doctorName: '',
    specialty: '',
    clinicOrLocation: '',
    appointmentDate: getTodayCareDateString(),
    appointmentTime: '10:30',
    appointmentType: 'IN_PERSON',
    notes: '',
  });
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [apptRes, patRes] = await Promise.all([api.get('/appointments'), api.get('/patients')]);
      setAppointments(apptRes.data?.appointments || []);
      const pats = patRes.data?.patients || [];
      setPatients(pats);
      if (pats[0]) {
        setForm((prev) => (prev.patientId ? prev : { ...prev, patientId: pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load appointments', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  const filtered = useMemo(() => {
    return appointments.filter((a) => {
      if (currentUser?.role === 'NURSE' && activeFamilyId && a.familyId !== activeFamilyId) {
        return false;
      }
      if (statusFilter && a.status !== statusFilter) return false;
      if (patientFilter && a.patientId !== patientFilter) return false;
      return true;
    });
  }, [appointments, statusFilter, patientFilter, currentUser?.role, activeFamilyId]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.post('/appointments', form);
      addToast('Appointment scheduled successfully.', 'success');
      setShowCreateModal(false);
      setForm((prev) => ({ ...prev, doctorName: '', specialty: '', clinicOrLocation: '', notes: '' }));
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to create appointment', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const isFutureAppointment = (appt) => {
    const today = getTodayCareDateString(careTimezone);
    if (appt.appointmentDate > today) return true;
    if (appt.appointmentDate < today) return false;
    const nowTime = new Intl.DateTimeFormat('en-GB', {
      timeZone: careTimezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
    return appt.appointmentTime > nowTime;
  };

  const handleRequestStatusUpdate = (appt, status) => {
    if (status === 'CANCELLED') {
      setConfirmAction({ appt, nextStatus: 'CANCELLED', isFuture: false });
      return;
    }
    if (status === 'COMPLETED' && isFutureAppointment(appt)) {
      setConfirmAction({ appt, nextStatus: 'COMPLETED', isFuture: true });
      return;
    }
    handleUpdateStatus(appt.id, status, false);
  };

  const handleUpdateStatus = async (id, status, confirmFutureCompletion = false) => {
    setSubmitting(true);
    try {
      await api.patch(`/appointments/${id}`, { status, confirmFutureCompletion });
      addToast(`Appointment marked ${status}.`, 'success');
      setConfirmAction(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not update appointment', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const openReschedule = (appt) => {
    setEditingAppt(appt);
    setRescheduleForm({
      appointmentDate: appt.appointmentDate,
      appointmentTime: appt.appointmentTime,
      clinicOrLocation: appt.clinicOrLocation || '',
      notes: appt.notes || '',
      status: 'RESCHEDULED',
    });
  };

  const handleSaveReschedule = async (e) => {
    e.preventDefault();
    if (!editingAppt) return;
    setSubmitting(true);
    try {
      await api.patch(`/appointments/${editingAppt.id}`, rescheduleForm);
      addToast('Appointment rescheduled successfully.', 'success');
      setEditingAppt(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not reschedule appointment', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading appointments..." />;

  const badgeVariant = (st) => {
    if (st === 'COMPLETED') return 'success';
    if (st === 'CANCELLED') return 'danger';
    if (st === 'RESCHEDULED') return 'warning';
    return 'info';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Medical Appointments</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Track upcoming consultations, follow-ups, and completed clinic visits.
          </p>
        </div>
        {canManage && (
          <Button icon={Plus} onClick={() => setShowCreateModal(true)}>
            Schedule Appointment
          </Button>
        )}
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {canManage && (
            <Select
              label="Filter by Patient"
              value={patientFilter}
              onChange={(e) => setPatientFilter(e.target.value)}
              options={[
                { value: '', label: 'All Patients' },
                ...patients.map((p) => ({ value: p.id, label: p.fullName })),
              ]}
            />
          )}
          <Select
            label="Filter by Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'SCHEDULED', label: 'Scheduled' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'RESCHEDULED', label: 'Rescheduled' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ]}
          />
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={Calendar} title="No appointments found" description="Scheduled doctor visits will appear here." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((appt) => (
            <Card key={appt.id}>
              <CardHeader>
                <div>
                  <CardTitle>{appt.doctorName}</CardTitle>
                  <CardDescription>
                    Patient: <strong>{appt.patient?.fullName}</strong> · {appt.specialty || appt.appointmentType}
                  </CardDescription>
                </div>
                <Badge variant={badgeVariant(appt.status)}>{appt.status}</Badge>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div>
                  <strong>Date & Time:</strong> {appt.appointmentDate} at {appt.appointmentTime}
                </div>
                <div>
                  <strong>Type:</strong> {appt.appointmentType.replace('_', ' ')}
                </div>
                {appt.clinicOrLocation && (
                  <div className="inline-flex items-center gap-1 text-slate-600">
                    <MapPin className="w-3.5 h-3.5" /> {appt.clinicOrLocation}
                  </div>
                )}
                {appt.notes && <div className="text-slate-600 bg-slate-50 p-2 rounded border border-slate-100">{appt.notes}</div>}

                {canManage && (appt.status === 'SCHEDULED' || appt.status === 'RESCHEDULED') && (
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap gap-2 justify-end">
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={CalendarClock}
                      onClick={() => openReschedule(appt)}
                    >
                      Reschedule / Edit
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={XCircle}
                      disabled={submitting}
                      onClick={() => handleRequestStatusUpdate(appt, 'CANCELLED')}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      variant="success"
                      icon={CheckCircle2}
                      disabled={submitting}
                      onClick={() => handleRequestStatusUpdate(appt, 'COMPLETED')}
                    >
                      Mark Completed
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {canManage && (
        <Modal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          title="Schedule Medical Appointment"
        >
          <form onSubmit={handleCreate} className="space-y-4">
            <Select
              label="Patient"
              required
              value={form.patientId}
              onChange={(e) => setForm({ ...form, patientId: e.target.value })}
              options={patients.map((p) => ({ value: p.id, label: p.fullName }))}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="Doctor / Provider Name"
                name="doctorName"
                required
                value={form.doctorName}
                onChange={(e) => setForm({ ...form, doctorName: e.target.value })}
                placeholder="Enter doctor or provider name"
              />
              <Input
                label="Specialty"
                name="specialty"
                value={form.specialty}
                onChange={(e) => setForm({ ...form, specialty: e.target.value })}
                placeholder="Enter medical specialty"
              />
              <Input
                label="Appointment Date"
                type="date"
                required
                value={form.appointmentDate}
                onChange={(e) => setForm({ ...form, appointmentDate: e.target.value })}
              />
              <Input
                label="Appointment Time"
                type="time"
                required
                value={form.appointmentTime}
                onChange={(e) => setForm({ ...form, appointmentTime: e.target.value })}
              />
            </div>
            <Select
              label="Appointment Type"
              value={form.appointmentType}
              onChange={(e) => setForm({ ...form, appointmentType: e.target.value })}
              options={[
                { value: 'IN_PERSON', label: 'In-Person Clinic Visit' },
                { value: 'TELECONSULTATION', label: 'Video Teleconsultation' },
                { value: 'FOLLOW_UP', label: 'Follow-up Review' },
                { value: 'DIAGNOSTIC', label: 'Diagnostic / Lab Test' },
              ]}
            />
            <Input
              label="Clinic / Location"
              name="clinicOrLocation"
              value={form.clinicOrLocation}
              onChange={(e) => setForm({ ...form, clinicOrLocation: e.target.value })}
              placeholder="Enter clinic address or video link"
            />
            <Input
              label="Notes"
              name="notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Enter appointment notes or documents to carry"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowCreateModal(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Scheduling...' : 'Save Appointment'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {canManage && (
        <Modal
          isOpen={Boolean(editingAppt)}
          onClose={() => setEditingAppt(null)}
          title={`Reschedule Appointment — ${editingAppt?.doctorName || ''}`}
        >
          <form onSubmit={handleSaveReschedule} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label="New Date"
                type="date"
                required
                value={rescheduleForm.appointmentDate}
                onChange={(e) =>
                  setRescheduleForm({ ...rescheduleForm, appointmentDate: e.target.value })
                }
              />
              <Input
                label="New Time"
                type="time"
                required
                value={rescheduleForm.appointmentTime}
                onChange={(e) =>
                  setRescheduleForm({ ...rescheduleForm, appointmentTime: e.target.value })
                }
              />
            </div>
            <Input
              label="Clinic / Location"
              value={rescheduleForm.clinicOrLocation}
              onChange={(e) =>
                setRescheduleForm({ ...rescheduleForm, clinicOrLocation: e.target.value })
              }
              placeholder="Enter clinic address or video link"
            />
            <Input
              label="Notes"
              value={rescheduleForm.notes}
              onChange={(e) => setRescheduleForm({ ...rescheduleForm, notes: e.target.value })}
              placeholder="Enter updated appointment notes"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setEditingAppt(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={submitting}>
                {submitting ? 'Updating...' : 'Save Reschedule'}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirmAction)}
        onClose={() => !submitting && setConfirmAction(null)}
        onConfirm={() =>
          handleUpdateStatus(
            confirmAction.appt.id,
            confirmAction.nextStatus,
            confirmAction.isFuture
          )
        }
        confirmVariant={confirmAction?.nextStatus === 'CANCELLED' ? 'danger' : 'primary'}
        confirmLabel={
          submitting
            ? 'Updating...'
            : confirmAction?.nextStatus === 'CANCELLED'
            ? 'Yes, Cancel Appointment'
            : 'Yes, Complete Early'
        }
        title={
          confirmAction?.nextStatus === 'CANCELLED'
            ? `Cancel Appointment with ${confirmAction?.appt?.doctorName}?`
            : `Complete Future Appointment Early?`
        }
        message={
          confirmAction?.nextStatus === 'CANCELLED'
            ? `Cancelling the appointment for ${confirmAction?.appt?.patient?.fullName} on ${confirmAction?.appt?.appointmentDate} cannot be undone cleanly and will notify the care team.`
            : `This appointment is scheduled in the future (${confirmAction?.appt?.appointmentDate} at ${confirmAction?.appt?.appointmentTime}). Are you sure you want to mark it Completed now?`
        }
      />
    </div>
  );
};

export default Appointments;
