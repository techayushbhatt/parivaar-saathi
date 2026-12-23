import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { CalendarDays, CalendarRange, List, Plus, CheckCircle2, PlayCircle, Eye, Edit3, ChevronLeft, ChevronRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { getTodayCareDateString } from '../../utils/dates.js';

export const CareSchedule = () => {
  const { currentUser, activeFamilyId, addToast, syncVersion, careTimezone } = useApp();
  const isNurse = currentUser?.role === 'NURSE';
  const canEdit = isNurse || currentUser?.role === 'FAMILY_MEMBER';

  const [tasks, setTasks] = useState([]);
  const [patients, setPatients] = useState([]);
  const [families, setFamilies] = useState([]);
  const [loading, setLoading] = useState(true);

  const [viewMode, setViewMode] = useState('list'); // 'list' | 'agenda' | 'calendar'
  const [calendarMonth, setCalendarMonth] = useState(() => getTodayCareDateString().slice(0, 7));
  const [familyFilter, setFamilyFilter] = useState(activeFamilyId || '');
  const [editingTask, setEditingTask] = useState(null);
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
    scheduledDate: getTodayCareDateString(),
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
      if (pats[0]) {
        setForm((prev) => (prev.patientId ? prev : { ...prev, patientId: pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load care schedule', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  useEffect(() => {
    if (isNurse) setFamilyFilter(activeFamilyId || '');
  }, [activeFamilyId, isNurse]);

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
      if (editingTask) {
        await api.patch(`/care-tasks/${editingTask.id}`, {
          title: form.title,
          category: form.category,
          priority: form.priority,
          scheduledDate: form.scheduledDate,
          scheduledTime: form.scheduledTime,
          description: form.description,
        });
        addToast('Care task updated.', 'success');
      } else {
        await api.post('/care-tasks', form);
        addToast('Care task scheduled.', 'success');
      }
      setShowCreateModal(false);
      setEditingTask(null);
      setForm((prev) => ({ ...prev, title: '', description: '' }));
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to save care task', 'error');
    }
  };

  const openEditTask = (task) => {
    setEditingTask(task);
    setForm({
      patientId: task.patientId,
      title: task.title,
      category: task.category || 'General Care',
      description: task.description || '',
      scheduledDate: task.scheduledDate,
      scheduledTime: task.scheduledTime || '09:00',
      priority: task.priority || 'MEDIUM',
    });
    setShowCreateModal(true);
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
            variant={viewMode === 'agenda' ? 'primary' : 'secondary'}
            icon={CalendarRange}
            onClick={() => setViewMode('agenda')}
          >
            Agenda View
          </Button>
          <Button
            size="sm"
            variant={viewMode === 'calendar' ? 'primary' : 'secondary'}
            icon={CalendarDays}
            onClick={() => setViewMode('calendar')}
          >
            Calendar Grid
          </Button>
          {canEdit && (
            <Button
              icon={Plus}
              onClick={() => {
                setEditingTask(null);
                setForm((prev) => ({ ...prev, title: '', description: '' }));
                setShowCreateModal(true);
              }}
            >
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
                  {canEdit && task.status !== 'COMPLETED' && (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={Edit3}
                      onClick={() => openEditTask(task)}
                    >
                      Edit
                    </Button>
                  )}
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
      ) : viewMode === 'calendar' ? (
        (() => {
          const [cy, cm] = calendarMonth.split('-').map(Number);
          const firstDayIdx = new Date(Date.UTC(cy, cm - 1, 1)).getUTCDay();
          const daysInMonth = new Date(Date.UTC(cy, cm, 0)).getUTCDate();
          const monthLabel = new Intl.DateTimeFormat('en-IN', {
            month: 'long',
            year: 'numeric',
            timeZone: 'UTC',
          }).format(new Date(Date.UTC(cy, cm - 1, 1)));
          const shiftMonth = (delta) => {
            const dt = new Date(Date.UTC(cy, cm - 1 + delta, 1));
            setCalendarMonth(
              `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
            );
          };
          const cells = [];
          for (let i = 0; i < firstDayIdx; i += 1) cells.push(null);
          for (let d = 1; d <= daysInMonth; d += 1) {
            const dateKey = `${calendarMonth}-${String(d).padStart(2, '0')}`;
            cells.push({
              day: d,
              dateKey,
              tasks: filteredTasks.filter((t) => t.scheduledDate === dateKey),
            });
          }
          const todayKey = getTodayCareDateString(careTimezone);

          return (
            <Card>
              <CardHeader className="flex-wrap gap-2">
                <CardTitle className="text-base">{monthLabel}</CardTitle>
                <div className="flex items-center gap-2">
                  <Button size="sm" variant="secondary" icon={ChevronLeft} onClick={() => shiftMonth(-1)}>
                    Prev
                  </Button>
                  <Button size="sm" variant="secondary" icon={ChevronRight} onClick={() => shiftMonth(1)}>
                    Next
                  </Button>
                </div>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-slate-500 pb-2">
                  {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => (
                    <div key={d}>{d}</div>
                  ))}
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {cells.map((cell, idx) =>
                    cell ? (
                      <div
                        key={cell.dateKey}
                        className={`min-h-[82px] p-1.5 rounded border text-xs ${
                          cell.dateKey === todayKey
                            ? 'border-blue-500 bg-blue-50/40'
                            : 'border-slate-200 bg-white'
                        }`}
                      >
                        <div className="font-semibold text-[11px] text-slate-700 mb-1">
                          {cell.day}
                        </div>
                        <div className="space-y-1">
                          {cell.tasks.slice(0, 3).map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setDetailTask(t)}
                              className="w-full text-left truncate px-1.5 py-0.5 rounded bg-blue-100 text-blue-900 text-[10px] font-medium hover:bg-blue-200"
                            >
                              {t.scheduledTime || ''} {t.title}
                            </button>
                          ))}
                          {cell.tasks.length > 3 && (
                            <div className="text-[10px] text-slate-500">
                              +{cell.tasks.length - 3} more
                            </div>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div key={`empty-${idx}`} className="min-h-[82px] rounded bg-slate-50/50" />
                    )
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })()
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

      {/* Create / Edit Care Task Modal */}
      {canEdit && (
        <Modal
          isOpen={showCreateModal}
          onClose={() => {
            setShowCreateModal(false);
            setEditingTask(null);
          }}
          title={editingTask ? 'Edit Care Task' : 'Schedule Care Task'}
        >
          <form onSubmit={handleCreateTask} className="space-y-4">
            {!editingTask && (
              <Select
                label="Patient"
                required
                value={form.patientId}
                onChange={(e) => setForm({ ...form, patientId: e.target.value })}
                options={patients.map((p) => ({ value: p.id, label: p.fullName }))}
              />
            )}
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
              <Button
                variant="secondary"
                onClick={() => {
                  setShowCreateModal(false);
                  setEditingTask(null);
                }}
              >
                Cancel
              </Button>
              <Button type="submit">{editingTask ? 'Save Changes' : 'Schedule Task'}</Button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
};

export default CareSchedule;
