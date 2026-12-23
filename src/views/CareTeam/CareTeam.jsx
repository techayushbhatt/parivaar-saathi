import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Stethoscope, UserPlus, KeyRound, UserX, Copy, Phone, Mail } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

export const CareTeam = () => {
  const { addToast, syncVersion } = useApp();
  const [family, setFamily] = useState(null);
  const [nurses, setNurses] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showAssignModal, setShowAssignModal] = useState(false);
  const [selectedNurseId, setSelectedNurseId] = useState('');
  const [shiftLabel, setShiftLabel] = useState('');
  const [notes, setNotes] = useState('');

  const [showInviteModal, setShowInviteModal] = useState(false);
  const [inviteRole, setInviteRole] = useState('NURSE');
  const [inviteEmail, setInviteEmail] = useState('');
  const [generatedInvite, setGeneratedInvite] = useState(null);

  const [confirmDeactivate, setConfirmDeactivate] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [famRes, nurseRes] = await Promise.all([api.get('/families'), api.get('/nurses')]);
      setFamily(famRes.data?.families?.[0] || null);
      const list = nurseRes.data?.nurses || [];
      setNurses(list);
      if (list[0]) {
        setSelectedNurseId((prev) => prev || list[0].id);
      }
    } catch (err) {
      addToast(err.message || 'Failed to load care team', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  const handleAssignNurse = async (e) => {
    e.preventDefault();
    if (!family || !selectedNurseId) return;
    try {
      await api.post(`/families/${family.id}/nurse-assignments`, {
        nurseId: selectedNurseId,
        shiftLabel,
        notes,
      });
      addToast('Nurse assigned to your family circle.', 'success');
      setShowAssignModal(false);
      setNotes('');
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not assign nurse', 'error');
    }
  };

  const handleDeactivateAssignment = async () => {
    if (!family || !confirmDeactivate) return;
    try {
      await api.patch(`/families/${family.id}/nurse-assignments/${confirmDeactivate.id}`, {
        status: 'INACTIVE',
      });
      addToast('Assignment ended. Historical assignment record preserved.', 'info');
      setConfirmDeactivate(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Failed to update assignment', 'error');
    }
  };

  const handleInviteNurse = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/auth/invitations', {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setGeneratedInvite(res.data.invitation);
      addToast(
        `${inviteRole === 'FAMILY_MEMBER' ? 'Co-caregiver' : 'Nurse'} invitation generated.`,
        'success'
      );
    } catch (err) {
      addToast(err.message || 'Failed to create invitation', 'error');
    }
  };

  if (loading) return <LoadingSpinner label="Loading care team..." />;

  const assignments = family?.nurseAssignments || [];
  const activeAssignments = assignments.filter((a) => a.status === 'ACTIVE');
  const pastAssignments = assignments.filter((a) => a.status === 'INACTIVE');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Care Team / Nurse</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            View assigned nurses, manage shift assignments, or invite a new nurse via authorized code.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            icon={KeyRound}
            onClick={() => {
              setInviteRole('FAMILY_MEMBER');
              setShowInviteModal(true);
              setGeneratedInvite(null);
              setInviteEmail('');
            }}
          >
            Invite Co-Caregiver
          </Button>
          <Button
            variant="secondary"
            icon={KeyRound}
            onClick={() => {
              setInviteRole('NURSE');
              setShowInviteModal(true);
              setGeneratedInvite(null);
              setInviteEmail('');
            }}
          >
            Invite Nurse
          </Button>
          <Button icon={UserPlus} onClick={() => setShowAssignModal(true)}>
            Assign Registered Nurse
          </Button>
        </div>
      </div>

      {/* Active Care Team */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-slate-600">
          Active Assigned Nurses ({activeAssignments.length})
        </h2>
        {activeAssignments.length === 0 ? (
          <EmptyState
            icon={Stethoscope}
            title="No nurses currently assigned"
            description="Assign a registered nurse or invite one to coordinate medication records."
            actionLabel="Assign Registered Nurse"
            onAction={() => setShowAssignModal(true)}
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {activeAssignments.map((a) => (
              <Card key={a.id}>
                <CardHeader>
                  <div>
                    <CardTitle>{a.nurse.name}</CardTitle>
                    <CardDescription>
                      {a.nurse.qualification || 'Qualification not specified'} ·{' '}
                      <span className="font-medium">
                        {a.nurse.qualificationStatus === 'VERIFIED' ? 'Verified' : 'Declared (Unverified)'}
                      </span>
                    </CardDescription>
                  </div>
                  <Badge variant="success">ACTIVE</Badge>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div>
                    <strong>Specialization:</strong> {a.nurse.specialization || 'Not specified'}
                  </div>
                  <div>
                    <strong>License:</strong> {a.nurse.licenseNumber || 'Not provided'}
                  </div>
                  <div>
                    <strong>Assigned Shift:</strong> {a.shiftLabel || 'Standard'}
                  </div>
                  <div className="flex flex-wrap gap-4 pt-1 text-slate-600">
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5" /> {a.nurse.email}
                    </span>
                    {a.nurse.phone && (
                      <span className="inline-flex items-center gap-1">
                        <Phone className="w-3.5 h-3.5" /> {a.nurse.phone}
                      </span>
                    )}
                  </div>
                  <div className="pt-3 border-t border-slate-100 flex justify-between items-center">
                    <span className="text-slate-400">
                      Since {new Date(a.assignedAt).toLocaleDateString()}
                    </span>
                    <Button
                      size="sm"
                      variant="danger"
                      icon={UserX}
                      onClick={() => setConfirmDeactivate(a)}
                    >
                      End Assignment
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Co-Caregivers */}
      {family?.coCaregivers?.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Family Co-Caregivers ({family.coCaregivers.length})</CardTitle>
            <CardDescription>Additional family members authorized to manage care</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {family.coCaregivers.map((cc) => (
              <div
                key={cc.id}
                className="p-3 rounded-md bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-900">{cc.name}</span> — {cc.email}{' '}
                  {cc.phone ? `· ${cc.phone}` : ''}
                </div>
                <Badge variant="purple">{cc.relationLabel || 'Co-Caregiver'}</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Historical Assignments */}
      {pastAssignments.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Assignment History</CardTitle>
            <CardDescription>Preserved historical nurse assignment records</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {pastAssignments.map((a) => (
              <div
                key={a.id}
                className="p-3 rounded-md bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-semibold text-slate-800">{a.nurse.name}</span> —{' '}
                  {a.shiftLabel || 'General'} ({new Date(a.assignedAt).toLocaleDateString()} to{' '}
                  {a.endedAt ? new Date(a.endedAt).toLocaleDateString() : 'Ended'})
                </div>
                <Badge variant="neutral">INACTIVE</Badge>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Assign Nurse Modal */}
      <Modal
        isOpen={showAssignModal}
        onClose={() => setShowAssignModal(false)}
        title="Assign Nurse to Family"
      >
        <form onSubmit={handleAssignNurse} className="space-y-4">
          <Select
            label="Select Nurse"
            value={selectedNurseId}
            onChange={(e) => setSelectedNurseId(e.target.value)}
            options={nurses.map((n) => ({
              value: n.id,
              label: `${n.name} (${n.specialization || 'General Care'})`,
            }))}
          />
          <Input
            label="Shift Label"
            value={shiftLabel}
            onChange={(e) => setShiftLabel(e.target.value)}
            placeholder="Enter shift timing or schedule"
          />
          <Input
            label="Assignment Notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Enter optional caregiving notes"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAssignModal(false)}>
              Cancel
            </Button>
            <Button type="submit">Confirm Assignment</Button>
          </div>
        </form>
      </Modal>

      {/* Invite Nurse / Co-Caregiver Modal */}
      <Modal
        isOpen={showInviteModal}
        onClose={() => setShowInviteModal(false)}
        title={inviteRole === 'FAMILY_MEMBER' ? 'Invite Family Co-Caregiver' : 'Invite New Nurse'}
        subtitle={
          inviteRole === 'FAMILY_MEMBER'
            ? 'Share an invitation code so another family member can co-manage care'
            : 'Nurses cannot self-register without an authorized invitation code'
        }
      >
        {generatedInvite ? (
          <div className="space-y-4">
            <div className="p-4 rounded bg-emerald-50 border border-emerald-200 text-xs space-y-2">
              <div className="font-semibold text-emerald-900">
                {inviteRole === 'FAMILY_MEMBER'
                  ? 'Co-Caregiver Invitation Code Created'
                  : 'Nurse Invitation Code Created'}
              </div>
              <div className="flex items-center justify-between bg-white px-3 py-2 rounded border border-emerald-300 font-mono text-sm font-bold">
                <span>{generatedInvite.code}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={Copy}
                  onClick={() => {
                    navigator.clipboard?.writeText(generatedInvite.code);
                    addToast('Copied invite code', 'info');
                  }}
                >
                  Copy
                </Button>
              </div>
            </div>
            <div className="flex justify-end">
              <Button onClick={() => setShowInviteModal(false)}>Done</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleInviteNurse} className="space-y-4">
            <Input
              label={inviteRole === 'FAMILY_MEMBER' ? 'Co-Caregiver Email Address' : 'Nurse Email Address'}
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="Enter email address"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowInviteModal(false)}>
                Cancel
              </Button>
              <Button type="submit">Generate Invite</Button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(confirmDeactivate)}
        onClose={() => setConfirmDeactivate(null)}
        onConfirm={handleDeactivateAssignment}
        title="End Nurse Assignment?"
        message={`Ending ${confirmDeactivate?.nurse?.name}'s assignment will revoke their active access to your family while preserving all historical medication and care records.`}
        confirmLabel="End Assignment"
      />
    </div>
  );
};

export default CareTeam;
