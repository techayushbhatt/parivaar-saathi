import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { History } from 'lucide-react';
import { Card, CardContent } from '../../components/ui/Card.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Select from '../../components/ui/Select.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { formatCareDateTime } from '../../utils/dates.js';

export const ActivityHistory = ({ embedded = false }) => {
  const { currentUser, activeFamilyId, addToast, syncVersion, careTimezone } = useApp();
  const [logs, setLogs] = useState([]);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [entityFilter, setEntityFilter] = useState('');
  const [patientFilter, setPatientFilter] = useState('');

  const load = useCallback(async () => {
    try {
      const [logRes, patRes] = await Promise.all([
        api.get('/activity-logs'),
        api.get('/patients'),
      ]);
      setLogs(logRes.data?.logs || []);
      setPatients(patRes.data?.patients || []);
    } catch (err) {
      addToast(err.message || 'Failed to load Activity History', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    load();
  }, [load, syncVersion]);

  const filtered = useMemo(() => {
    return logs.filter((l) => {
      if (currentUser?.role === 'NURSE' && activeFamilyId && l.familyId !== activeFamilyId) {
        return false;
      }
      if (entityFilter && l.entityType !== entityFilter) return false;
      if (patientFilter && l.patientId !== patientFilter) return false;
      return true;
    });
  }, [logs, entityFilter, patientFilter, currentUser?.role, activeFamilyId]);

  if (loading) return <LoadingSpinner label="Loading Activity History..." />;

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Activity History</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Broader caregiving activity timeline including care tasks, appointments, assignments, and medication events ({careTimezone}).
          </p>
        </div>
      )}

      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Select
            label="Filter by Patient"
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            options={[
              { value: '', label: 'All Patients' },
              ...patients.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
          />
          <Select
            label="Filter by Activity Category"
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
            options={[
              { value: '', label: 'All Categories' },
              { value: 'MedicationRecord', label: 'Medication Records' },
              { value: 'Medication', label: 'Prescriptions' },
              { value: 'CareTask', label: 'Care Tasks' },
              { value: 'Appointment', label: 'Appointments' },
              { value: 'NurseAssignment', label: 'Nurse Assignments' },
              { value: 'Complaint', label: 'Complaints' },
            ]}
          />
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={History} title="No activity logs found" description="Caregiving events will appear chronologically here." />
      ) : (
        <div className="space-y-3">
          {filtered.map((log) => (
            <Card key={log.id}>
              <CardContent className="p-4 flex flex-wrap items-start justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-sm text-slate-900">{log.summary}</div>
                  <div className="text-slate-500">
                    Actor: <strong>{log.user?.name}</strong> ({log.user?.role})
                    {log.patient && ` · Patient: ${log.patient.fullName}`}
                    {log.family && ` · Family: ${log.family.familyName}`}
                  </div>
                </div>
                <div className="text-right space-y-1">
                  <Badge variant="neutral">{log.entityType}</Badge>
                  <div className="text-[11px] text-slate-400">
                    {formatCareDateTime(log.createdAt, careTimezone)}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default ActivityHistory;
