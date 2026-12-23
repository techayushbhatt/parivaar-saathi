import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { FileCheck2, Camera, AlertTriangle, ClipboardEdit, Eye } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { formatCareDateTime } from '../../utils/dates.js';

const PROOF_LABELS = {
  PHOTO_CAPTURED: { label: 'Photo Captured', variant: 'success' },
  REPORTED_NO_PHOTO: { label: 'Reported — No Photo', variant: 'info' },
  NEEDS_REVIEW: { label: 'Needs Review', variant: 'warning' },
};

export const ProofHistory = ({ embedded = false }) => {
  const { currentUser, activeFamilyId, addToast, syncVersion, careTimezone } = useApp();
  const [records, setRecords] = useState([]);
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);

  const [patientFilter, setPatientFilter] = useState('');
  const [proofFilter, setProofFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [photoPreviewRecord, setPhotoPreviewRecord] = useState(null);
  const [auditModalRecord, setAuditModalRecord] = useState(null);
  const [auditForm, setAuditForm] = useState({
    actionType: 'CORRECTION',
    correctedStatus: '',
    correctedReason: '',
    correctedNotes: '',
    reason: '',
  });
  const [savingAudit, setSavingAudit] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const [recRes, patRes] = await Promise.all([
        api.get('/medication-records'),
        api.get('/patients'),
      ]);
      setRecords(recRes.data?.records || []);
      setPatients(patRes.data?.patients || []);
    } catch (err) {
      addToast(err.message || 'Failed to load Proof History', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (currentUser?.role === 'NURSE' && activeFamilyId && r.familyId !== activeFamilyId) {
        return false;
      }
      if (patientFilter && r.patientId !== patientFilter) return false;
      if (proofFilter && r.proofStatus !== proofFilter) return false;
      if (statusFilter) {
        const eff = r.effectiveStatus || r.administrationStatus;
        if (r.administrationStatus !== statusFilter && eff !== statusFilter) return false;
      }
      return true;
    });
  }, [records, patientFilter, proofFilter, statusFilter, currentUser?.role, activeFamilyId]);

  const handleOpenAudit = (rec) => {
    setAuditModalRecord(rec);
    setAuditForm({
      actionType: 'CORRECTION',
      correctedStatus: rec.effectiveStatus || rec.administrationStatus,
      correctedReason: '',
      correctedNotes: '',
      reason: '',
    });
  };

  const handleSubmitAudit = async (e) => {
    e.preventDefault();
    if (!auditModalRecord) return;
    if (auditForm.reason.trim().length < 3) {
      addToast('Please provide a clear audit reason.', 'error');
      return;
    }
    setSavingAudit(true);
    try {
      await api.post(`/medication-records/${auditModalRecord.id}/corrections`, {
        actionType: auditForm.actionType,
        correctedStatus: auditForm.correctedStatus || undefined,
        correctedReason: auditForm.correctedReason.trim() || undefined,
        correctedNotes: auditForm.correctedNotes.trim() || undefined,
        reason: auditForm.reason.trim(),
      });
      addToast('Audit event recorded. Original record preserved and statistics reconciled.', 'success');
      setAuditModalRecord(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to add audit event', 'error');
    } finally {
      setSavingAudit(false);
    }
  };

  if (loading) return <LoadingSpinner label="Loading Proof History..." />;

  return (
    <div className="space-y-6">
      {!embedded && (
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Proof History</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Immutable medication administration records, supporting documentation photos, and audit events ({careTimezone}).
          </p>
        </div>
      )}

      <div className="p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-amber-700 flex-shrink-0" />
        <span>
          Supporting photographs provide visual documentation only and never verify ingestion. Original
          records and timestamps are preserved permanently; corrections update effective status as separate audit entries.
        </span>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Select
            label="Patient"
            value={patientFilter}
            onChange={(e) => setPatientFilter(e.target.value)}
            options={[
              { value: '', label: 'All Patients' },
              ...patients.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
          />
          <Select
            label="Proof Status"
            value={proofFilter}
            onChange={(e) => setProofFilter(e.target.value)}
            options={[
              { value: '', label: 'All Proof Statuses' },
              { value: 'PHOTO_CAPTURED', label: 'Photo Captured' },
              { value: 'REPORTED_NO_PHOTO', label: 'Reported — No Photo' },
              { value: 'NEEDS_REVIEW', label: 'Needs Review' },
            ]}
          />
          <Select
            label="Administration Outcome"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: 'All Outcomes' },
              { value: 'GIVEN', label: 'Given' },
              { value: 'NOT_GIVEN', label: 'Not Given' },
            ]}
          />
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={FileCheck2}
          title="No medication records found"
          description="Recorded doses and supporting documentation will appear here."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((rec) => {
            const proofMeta = PROOF_LABELS[rec.proofStatus] || {
              label: rec.proofStatus,
              variant: 'neutral',
            };
            const attachment = rec.attachments?.[0];
            const effectiveStatus = rec.effectiveStatus || rec.administrationStatus;
            const hasCorrectionStatus = effectiveStatus !== rec.administrationStatus;
            const recordTz = rec.careTimezone || rec.family?.careTimezone || careTimezone;

            return (
              <Card key={rec.id}>
                <CardHeader className="flex-wrap gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CardTitle>
                        {rec.medication?.name} ({rec.medication?.dosage})
                      </CardTitle>
                      <Badge variant={rec.administrationStatus === 'GIVEN' ? 'success' : 'danger'}>
                        Original: {rec.administrationStatus === 'GIVEN' ? 'Given' : 'Not Given'}
                      </Badge>
                      {hasCorrectionStatus && (
                        <Badge variant={effectiveStatus === 'GIVEN' ? 'success' : 'danger'}>
                          Effective (Corrected): {effectiveStatus === 'GIVEN' ? 'Given' : 'Not Given'}
                        </Badge>
                      )}
                      <Badge variant={proofMeta.variant}>{proofMeta.label}</Badge>
                    </div>
                    <CardDescription className="mt-1">
                      Family: <strong>{rec.family?.familyName}</strong> · Patient:{' '}
                      <strong>{rec.patient?.fullName}</strong> · Responsible Nurse:{' '}
                      <strong>{rec.nurse?.name}</strong>
                    </CardDescription>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {attachment && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={Eye}
                        onClick={() => setPhotoPreviewRecord(rec)}
                      >
                        View Photo
                      </Button>
                    )}
                    {currentUser?.role !== 'PATIENT' && (
                      <Button
                        size="sm"
                        variant="outline"
                        icon={ClipboardEdit}
                        onClick={() => handleOpenAudit(rec)}
                      >
                        Add Audit / Correction
                      </Button>
                    )}
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 text-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-600">
                    <div>
                      <strong>Scheduled Time:</strong> {formatCareDateTime(rec.scheduledAt, recordTz)}
                    </div>
                    <div>
                      <strong>Recorded Time:</strong> {formatCareDateTime(rec.recordedAt, recordTz)}
                    </div>
                  </div>

                  {rec.reasonIfNotGiven && (
                    <div className="p-2.5 rounded bg-rose-50 border border-rose-200 text-rose-900">
                      <strong>Reason Not Given (Original):</strong> {rec.reasonIfNotGiven}
                    </div>
                  )}

                  {rec.notes && (
                    <div className="p-2.5 rounded bg-slate-50 border border-slate-200 text-slate-700">
                      <strong>Original Nurse Notes:</strong> {rec.notes}
                    </div>
                  )}

                  {rec.cameraExceptionReason && (
                    <div className="p-2.5 rounded bg-amber-50 border border-amber-200 text-amber-900">
                      <strong>Camera Exception Logged:</strong> {rec.cameraExceptionReason}
                    </div>
                  )}

                  {attachment && (
                    <div className="flex items-center gap-2 text-emerald-700">
                      <Camera className="w-4 h-4" />
                      <span>
                        Supporting photo captured ({attachment.originalName},{' '}
                        {Math.max(1, Math.round(attachment.fileSize / 1024))} KB) — documentation only.
                      </span>
                    </div>
                  )}

                  {/* Audit Trail */}
                  {rec.audits?.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 space-y-1.5">
                      <div className="font-semibold text-slate-700">
                        Immutable Audit Trail ({rec.audits.length})
                      </div>
                      {rec.audits.map((a) => (
                        <div
                          key={a.id}
                          className="p-2 rounded bg-slate-50 border border-slate-200 text-[11px] text-slate-700"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold">
                              [{a.actionType}] {a.actor?.name} ({a.actor?.role})
                              {a.correctedStatus ? ` · Corrected Outcome: ${a.correctedStatus}` : ''}
                            </span>
                            <span className="text-slate-500">
                              {formatCareDateTime(a.createdAt, recordTz)}
                            </span>
                          </div>
                          <div className="mt-0.5">{a.reason}</div>
                          {a.correctedNotes && (
                            <div className="text-blue-800 mt-0.5">Note: {a.correctedNotes}</div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Photo Lightbox Modal */}
      <Modal
        isOpen={Boolean(photoPreviewRecord)}
        onClose={() => setPhotoPreviewRecord(null)}
        title={`Supporting Photo — ${photoPreviewRecord?.medication?.name || ''}`}
        subtitle="Supporting documentation only — does not verify ingestion or swallowing"
      >
        {photoPreviewRecord?.attachments?.[0] && (
          <div className="space-y-3">
            <img
              src={`/api/attachments/${photoPreviewRecord.attachments[0].id}`}
              alt="Medication administration supporting documentation"
              className="w-full max-h-96 object-contain rounded border border-slate-200 bg-slate-50"
            />
            <div className="text-xs text-slate-600">
              Recorded by {photoPreviewRecord.nurse?.name} on{' '}
              {formatCareDateTime(
                photoPreviewRecord.recordedAt,
                photoPreviewRecord.careTimezone || careTimezone
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Audit Correction Modal */}
      <Modal
        isOpen={Boolean(auditModalRecord)}
        onClose={() => !savingAudit && setAuditModalRecord(null)}
        title="Add Audit Correction / Review Event"
        subtitle="Original record values remain preserved; corrections update effective status and reconcile dashboards"
      >
        <form onSubmit={handleSubmitAudit} className="space-y-4">
          <Select
            label="Audit Event Type"
            value={auditForm.actionType}
            onChange={(e) => setAuditForm({ ...auditForm, actionType: e.target.value })}
            options={[
              { value: 'CORRECTION', label: 'Correction Amendment (Flags Needs Review)' },
              { value: 'STATUS_REVIEW', label: 'Caregiver / Nurse Review Note' },
            ]}
          />
          <Select
            label="Authoritative Effective Outcome"
            value={auditForm.correctedStatus}
            onChange={(e) => setAuditForm({ ...auditForm, correctedStatus: e.target.value })}
            options={[
              { value: 'GIVEN', label: 'Given' },
              { value: 'NOT_GIVEN', label: 'Not Given' },
            ]}
          />
          <Input
            label="Reason for Audit / Correction (Required)"
            name="reason"
            required
            value={auditForm.reason}
            onChange={(e) => setAuditForm({ ...auditForm, reason: e.target.value })}
            placeholder="Explain why this audit event is being added"
          />
          <Input
            label="Additional Amendment Notes"
            name="correctedNotes"
            value={auditForm.correctedNotes}
            onChange={(e) => setAuditForm({ ...auditForm, correctedNotes: e.target.value })}
            placeholder="Enter clarifying details"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" disabled={savingAudit} onClick={() => setAuditModalRecord(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={savingAudit}>
              {savingAudit ? 'Saving Audit...' : 'Append Audit Event'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default ProofHistory;
