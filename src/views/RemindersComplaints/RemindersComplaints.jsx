import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { MessageSquareWarning, BellRing, Plus, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

const COMPLAINT_STATUSES = ['SUBMITTED', 'UNDER_REVIEW', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];

export const RemindersComplaints = () => {
  const { addToast } = useApp();
  const [tab, setTab] = useState('complaints');
  const [complaints, setComplaints] = useState([]);
  const [reminders, setReminders] = useState([]);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showComplaintModal, setShowComplaintModal] = useState(false);
  const [compForm, setCompForm] = useState({
    patientId: '',
    title: '',
    category: 'CARE_QUALITY',
    description: '',
    priority: 'MEDIUM',
  });

  const [showReminderModal, setShowReminderModal] = useState(false);
  const [remForm, setRemForm] = useState({
    patientId: '',
    title: '',
    description: '',
    remindDate: new Date().toISOString().split('T')[0],
    remindTime: '09:00',
    category: 'GENERAL',
  });

  const [updateComp, setUpdateComp] = useState(null);
  const [updateStatus, setUpdateStatus] = useState('UNDER_REVIEW');
  const [resolutionNotes, setResolutionNotes] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [compRes, remRes, patRes] = await Promise.all([
        api.get('/complaints'),
        api.get('/reminders'),
        api.get('/patients'),
      ]);
      setComplaints(compRes.data?.complaints || []);
      setReminders(remRes.data?.reminders || []);
      const pats = patRes.data?.patients || [];
      setPatients(pats);
      if (pats[0]) {
        setCompForm((p) => (p.patientId ? p : { ...p, patientId: pats[0].id }));
        setRemForm((p) => (p.patientId ? p : { ...p, patientId: pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load reminders & complaints', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSubmitComplaint = async (e) => {
    e.preventDefault();
    try {
      await api.post('/complaints', {
        ...compForm,
        patientId: compForm.patientId || null,
      });
      addToast('Complaint submitted and care team notified.', 'success');
      setShowComplaintModal(false);
      setCompForm((p) => ({ ...p, title: '', description: '' }));
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to submit complaint', 'error');
    }
  };

  const handleUpdateComplaint = async (e) => {
    e.preventDefault();
    if (!updateComp) return;
    try {
      await api.patch(`/complaints/${updateComp.id}`, {
        status: updateStatus,
        resolutionNotes,
      });
      addToast('Complaint status updated.', 'success');
      setUpdateComp(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not update complaint', 'error');
    }
  };

  const handleCreateReminder = async (e) => {
    e.preventDefault();
    try {
      await api.post('/reminders', {
        ...remForm,
        patientId: remForm.patientId || null,
      });
      addToast('Care reminder created.', 'success');
      setShowReminderModal(false);
      setRemForm((p) => ({ ...p, title: '', description: '' }));
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to create reminder', 'error');
    }
  };

  const handleToggleReminder = async (rem) => {
    try {
      await api.patch(`/reminders/${rem.id}`, { isCompleted: !rem.isCompleted });
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to update reminder', 'error');
    }
  };

  if (loading) return <LoadingSpinner label="Loading reminders & complaints..." />;

  const complaintBadge = (st) => {
    if (st === 'RESOLVED' || st === 'CLOSED') return 'success';
    if (st === 'IN_PROGRESS') return 'info';
    if (st === 'UNDER_REVIEW') return 'warning';
    return 'danger';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Reminders & Complaints</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Submit and track care complaints, and manage family caregiving reminders.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" icon={Plus} onClick={() => setShowReminderModal(true)}>
            New Reminder
          </Button>
          <Button icon={MessageSquareWarning} onClick={() => setShowComplaintModal(true)}>
            Submit Complaint
          </Button>
        </div>
      </div>

      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('complaints')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold ${
            tab === 'complaints'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <MessageSquareWarning className="w-4 h-4" />
          Complaints ({complaints.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('reminders')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold ${
            tab === 'reminders'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <BellRing className="w-4 h-4" />
          Care Reminders ({reminders.length})
        </button>
      </div>

      {tab === 'complaints' ? (
        complaints.length === 0 ? (
          <EmptyState title="No complaints submitted" description="Submitted care complaints and progress appear here." />
        ) : (
          <div className="space-y-3">
            {complaints.map((c) => (
              <Card key={c.id}>
                <CardHeader className="flex-wrap gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>{c.title}</CardTitle>
                      <Badge variant={complaintBadge(c.status)}>{c.status.replace(/_/g, ' ')}</Badge>
                      <Badge variant="neutral">{c.category}</Badge>
                    </div>
                    <CardDescription>
                      {c.patient ? `Patient: ${c.patient.fullName} · ` : ''}Priority: {c.priority} ·
                      Submitted {new Date(c.createdAt).toLocaleString()}
                    </CardDescription>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setUpdateComp(c);
                      setUpdateStatus(c.status);
                      setResolutionNotes(c.resolutionNotes || '');
                    }}
                  >
                    Update Progress
                  </Button>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <p className="text-slate-700">{c.description}</p>
                  {c.resolutionNotes && (
                    <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-900">
                      <strong>Resolution / Progress Notes:</strong> {c.resolutionNotes}
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        )
      ) : reminders.length === 0 ? (
        <EmptyState title="No care reminders" description="Add reminders for refills, lab prints, or doctor calls." />
      ) : (
        <div className="space-y-3">
          {reminders.map((r) => (
            <Card key={r.id}>
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className={r.isCompleted ? 'opacity-60 line-through' : ''}>
                  <div className="font-semibold text-sm text-slate-900">{r.title}</div>
                  <div className="text-slate-600">
                    {r.remindDate} {r.remindTime || ''} · {r.patient?.fullName || 'General Family'} · {r.category}
                  </div>
                  {r.description && <div className="text-slate-500 mt-0.5">{r.description}</div>}
                </div>
                <Button
                  size="sm"
                  variant={r.isCompleted ? 'secondary' : 'success'}
                  icon={CheckCircle2}
                  onClick={() => handleToggleReminder(r)}
                >
                  {r.isCompleted ? 'Completed' : 'Mark Done'}
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Submit Complaint Modal */}
      <Modal isOpen={showComplaintModal} onClose={() => setShowComplaintModal(false)} title="Submit Care Complaint">
        <form onSubmit={handleSubmitComplaint} className="space-y-4">
          <Select
            label="Related Patient (Optional)"
            value={compForm.patientId}
            onChange={(e) => setCompForm({ ...compForm, patientId: e.target.value })}
            options={[
              { value: '', label: 'General Family Care' },
              ...patients.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
          />
          <Input
            label="Complaint Title"
            name="title"
            required
            value={compForm.title}
            onChange={(e) => setCompForm({ ...compForm, title: e.target.value })}
            placeholder="Enter brief summary of your concern"
          />
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Category"
              value={compForm.category}
              onChange={(e) => setCompForm({ ...compForm, category: e.target.value })}
              options={[
                { value: 'MEDICATION', label: 'Medication' },
                { value: 'CARE_QUALITY', label: 'Care Quality' },
                { value: 'SCHEDULING', label: 'Scheduling' },
                { value: 'COMMUNICATION', label: 'Communication' },
                { value: 'OTHER', label: 'Other' },
              ]}
            />
            <Select
              label="Priority"
              value={compForm.priority}
              onChange={(e) => setCompForm({ ...compForm, priority: e.target.value })}
              options={['LOW', 'MEDIUM', 'HIGH'].map((p) => ({ value: p, label: p }))}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Description *
            </label>
            <textarea
              required
              rows={3}
              value={compForm.description}
              onChange={(e) => setCompForm({ ...compForm, description: e.target.value })}
              placeholder="Describe the issue for your care team..."
              className="w-full rounded-md border border-slate-300 p-2.5 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowComplaintModal(false)}>Cancel</Button>
            <Button type="submit">Submit Complaint</Button>
          </div>
        </form>
      </Modal>

      {/* Update Complaint Progress Modal */}
      <Modal
        isOpen={Boolean(updateComp)}
        onClose={() => setUpdateComp(null)}
        title="Update Complaint Status"
      >
        <form onSubmit={handleUpdateComplaint} className="space-y-4">
          <Select
            label="Complaint Status"
            value={updateStatus}
            onChange={(e) => setUpdateStatus(e.target.value)}
            options={COMPLAINT_STATUSES.map((s) => ({
              value: s,
              label: s.replace(/_/g, ' '),
            }))}
          />
          <Input
            label="Resolution / Review Notes"
            value={resolutionNotes}
            onChange={(e) => setResolutionNotes(e.target.value)}
            placeholder="Enter action taken or next steps"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setUpdateComp(null)}>Cancel</Button>
            <Button type="submit">Save Status</Button>
          </div>
        </form>
      </Modal>

      {/* Create Reminder Modal */}
      <Modal isOpen={showReminderModal} onClose={() => setShowReminderModal(false)} title="Create Care Reminder">
        <form onSubmit={handleCreateReminder} className="space-y-4">
          <Select
            label="Patient (Optional)"
            value={remForm.patientId}
            onChange={(e) => setRemForm({ ...remForm, patientId: e.target.value })}
            options={[
              { value: '', label: 'General Family' },
              ...patients.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
          />
          <Input
            label="Reminder Title"
            required
            value={remForm.title}
            onChange={(e) => setRemForm({ ...remForm, title: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Date"
              type="date"
              required
              value={remForm.remindDate}
              onChange={(e) => setRemForm({ ...remForm, remindDate: e.target.value })}
            />
            <Input
              label="Time"
              type="time"
              value={remForm.remindTime}
              onChange={(e) => setRemForm({ ...remForm, remindTime: e.target.value })}
            />
          </div>
          <Input
            label="Notes"
            value={remForm.description}
            onChange={(e) => setRemForm({ ...remForm, description: e.target.value })}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowReminderModal(false)}>Cancel</Button>
            <Button type="submit">Create Reminder</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default RemindersComplaints;
