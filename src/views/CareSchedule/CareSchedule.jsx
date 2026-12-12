import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { CalendarDays, List, Plus, CheckCircle2, PlayCircle, Eye } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

export const CareSchedule = () => {
  const { currentUser, addToast } = useApp();
  const isNurse = currentUser?.role === 'NURSE';
  const canEdit = isNurse || currentUser?.role === 'FAMILY_MEMBER';

  const [tasks, setTasks] = useState([]);
  const [patients, setPatients] = useState([]);
  const [families, setFamilies] = useState([]);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState('list'); // 'list' | 'calendar'
  const [familyFilter, setFamilyFilter] = useState('');
  const [patientFilter, setPatientFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');

  const [detailTask, setDetailTask] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [form, setForm] = useState({
    patientId: '',
    title: '',
    category: 'Vital Check',
    description: '',
    scheduledDate: new Date().toISOString().split('T')[0],
    scheduledTime: '09:00',
    priority: 'MEDIUM',
  });

  const loadData = useCallback(async () => {
    try {
      const [taskRes, patRes, famRes] = await Promise.all([
        api.get('/care-tasks'),
        api.get('/patients'),
        api.get('/families'),
      ]);
      setTasks(taskRes.data?.tasks || []);
      const pats = patRes.data?.patients || [];
      setPatients(pats);
      setFamilies(famRes.data?.families || []);
      if (pats[0] && !form.patientId) {
        setForm((prev) => ({ ...prev, patientId: pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load care schedule', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, form.patientId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const filteredTasks = useMemo(() => {
    return tasks.filter((t) => {
      if (familyFilter && t.familyId !== familyFilter) return false;
      if (patientFilter && t.patientId !== patientFilter) return false;
      if (statusFilter && t.status !== statusFilter) return false;
      if (dateFilter && t.scheduledDate !== dateFilter) return false;
      return true;
    });
  }, [tasks, familyFilter, patientFilter, statusFilter, dateFilter]);

  // Group by date for calendar view
  const groupedByDate = useMemo(() => {
    const map = {};
    for (const t of filteredTasks) {
      if (!map[t.scheduledDate]) map[t.scheduledDate] = [];
      map[t.scheduledDate].push(t);
    }
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredTasks]);

  const handleCreateTask = async (e) => {
    e.preventDefault();
    try {
      await api.post('/care-tasks', form);
      addToast('Care task scheduled.', 'success');
      setShowCreateModal(false);
      setForm((prev) => ({ ...prev, title: '', description: '' }));
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to schedule care task', 'error');
    }
  };

  const handleUpdateStatus = async (taskId, status) => {
    try {
      await api.patch(`/care-tasks/${taskId}`, { status });
      addToast(`Care task marked ${status}.`, 'success');
      await loadData();
      if (detailTask?.id === taskId) {
        setDetailTask((prev) => (prev ? { ...prev, status } : null));
      }
    } catch (err) {
      addToast(err.message || 'Could not update care task', 'error');
    }
  };

  if (loading) return <LoadingSpinner label="Loading care schedule..." />;

  const statusBadge = (st) => {
    if (st === 'COMPLETED') return 'success';
    if (st === 'IN_PROGRESS') return 'info';
    if (st === 'SKIPPED') return 'neutral';
    return 'warning';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Care Schedule</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {canEdit
              ? 'View scheduled care tasks in list or calendar format and update progress.'
              : 'Your personal daily care activities and scheduled support.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={viewMode === 'list' ? 'primary' : 'secondary'}
            icon={List}
            onClick={() => setViewMode('list')}
          >
            List View
          </Button>
          <Button
            size="sm"
            variant={viewMode === 'calendar' ? 'primary' : 'secondary'}
            icon={CalendarDays}
            onClick={() => setViewMode('calendar')}
          >
            Calendar View
          </Button>
          {canEdit && (
            <Button icon={Plus} onClick={() => setShowCreateModal(true)}>
              Add Care Task
            </Button>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {isNurse && (
            <Select
              label="Family"
              value={familyFilter}
              onChange={(e) => setFamilyFilter(e.target.value)}
              options={[
                { value: '', label: 'All Families' },
                ...families.map((f) => ({ value: f.id, label: f.familyName })),
              ]}
            />
          )}
          {canEdit && (
            <Select
              label="Patient"
              value={patientFilter}
              onChange={(e) => setPatientFilter(e.target.value)}
              options={[
                { value: '', label: 'All Patients' },
                ...patients.map((p) => ({ value: p.id, label: p.fullName })),
              ]}
            />
          )}
          <Input
            label="Date"
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
          />
          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'PENDING', label: 'Pending' },
              { value: 'IN_PROGRESS', label: 'In Progress' },
              { value: 'COMPLETED', label: 'Completed' },
              { value: 'SKIPPED', label: 'Skipped' },
            ]}
          />
        </CardContent>
      </Card>

      {filteredTasks.length === 0 ? (
        <EmptyState title="No care tasks match filters" description="Adjust filters or create a new care task." />
      ) : viewMode === 'list' ? (
        <div className="space-y-3">
          {filteredTasks.map((task) => (
            <Card key={task.id}>
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">{task.title}</span>
                    <Badge variant={statusBadge(task.status)}>{task.status}</Badge>
                    <Badge variant="neutral">{task.category}</Badge>
                  </div>
                  <div className="text-xs text-slate-600">
                    Patient: <strong>{task.patient?.fullName}</strong> · Date:{' '}
                    <strong>{task.scheduledDate}</strong> {task.scheduledTime || ''} · Priority:{' '}
                    {task.priority}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Eye}
                    onClick={() => setDetailTask(task)}
                  >
                    Details
                  </Button>
                  {canEdit && task.status === 'PENDING' && (
                    <Button
                      size="sm"
                      variant="outline"
                      icon={PlayCircle}
                      onClick={() => handleUpdateStatus(task.id, 'IN_PROGRESS')}
                    >
                      Start
                    </Button>
                  )}
                  {canEdit && task.status !== 'COMPLETED' && (
                    <Button
                      size="sm"
                      variant="success"
                      icon={CheckCircle2}
                      onClick={() => handleUpdateStatus(task.id, 'COMPLETED')}
                    >
                      Complete
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {groupedByDate.map(([dateStr, items]) => (
            <Card key={dateStr}>
              <CardHeader>
                <CardTitle className="text-sm">{dateStr}</CardTitle>
                <CardDescription>{items.length} task(s)</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2.5">
                {items.map((task) => (
                  <div
                    key={task.id}
                    className="p-2.5 rounded border border-slate-200 bg-slate-50 text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{task.title}</span>
                      <Badge size="sm" variant={statusBadge(task.status)}>{task.status}</Badge>
                    </div>
                    <div className="text-slate-600">
                      {task.scheduledTime || ''} · {task.patient?.fullName}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Details Modal */}
      <Modal
        isOpen={Boolean(detailTask)}
        onClose={() => setDetailTask(null)}
        title={detailTask?.title || 'Task Details'}
      >
        {detailTask && (
          <div className="space-y-3 text-xs">
            <div><strong>Patient:</strong> {detailTask.patient?.fullName}</div>
            <div><strong>Family:</strong> {detailTask.family?.familyName}</div>
            <div><strong>Category:</strong> {detailTask.category}</div>
            <div><strong>Scheduled:</strong> {detailTask.scheduledDate} {detailTask.scheduledTime}</div>
            <div><strong>Status:</strong> <Badge variant={statusBadge(detailTask.status)}>{detailTask.status}</Badge></div>
            <div><strong>Description:</strong> {detailTask.description || 'No description'}</div>
            {canEdit && detailTask.status !== 'COMPLETED' && (
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <Button size="sm" variant="secondary" onClick={() => handleUpdateStatus(detailTask.id, 'SKIPPED')}>
                  Mark Skipped
                </Button>
                <Button size="sm" variant="success" onClick={() => handleUpdateStatus(detailTask.id, 'COMPLETED')}>
                  Mark Completed
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Create Care Task Modal */}
      {canEdit && (
        <Modal
          isOpen={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          title="Schedule Care Task"
        >
          <form onSubmit={handleCreateTask} className="space-y-4">
            <Select
              label="Patient"
              required
              value={form.patientId}
              onChange={(e) => setForm({ ...form, patientId: e.target.value })}
              options={patients.map((p) => ({ value: p.id, label: p.fullName }))}
            />
            <Input
              label="Task Title"
              name="title"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder="Enter care task title"
            />
            <div className="grid grid-cols-2 gap-3">
              <Select
                label="Category"
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                options={['Vital Check', 'Hygiene', 'Mobility', 'Meal/Nutrition', 'Therapy', 'General Care'].map(
                  (c) => ({ value: c, label: c })
                )}
              />
              <Select
                label="Priority"
                value={form.priority}
                onChange={(e) => setForm({ ...form, priority: e.target.value })}
                options={['LOW', 'MEDIUM', 'HIGH'].map((p) => ({ value: p, label: p }))}
              />
              <Input
                label="Date"
                type="date"
                required
                value={form.scheduledDate}
                onChange={(e) => setForm({ ...form, scheduledDate: e.target.value })}
              />
              <Input
                label="Time"
                type="time"
                value={form.scheduledTime}
                onChange={(e) => setForm({ ...form, scheduledTime: e.target.value })}
              />
            </div>
            <Input
              label="Description / Instructions"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              placeholder="Enter instructions for caregiver"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowCreateModal(false)}>Cancel</Button>
              <Button type="submit">Schedule Task</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default CareSchedule;
