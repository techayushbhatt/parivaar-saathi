import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Search, Users, CheckCircle2, ArrowRight, MapPin, Phone } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

export const MyFamilies = () => {
  const { activeFamilyId, setActiveFamilyId, addToast } = useApp();
  const [assignments, setAssignments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ACTIVE');

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await api.get('/nurse/assignments');
        if (active) {
          const list = res.data?.assignments || [];
          setAssignments(list);
          if (!activeFamilyId && list.some((a) => a.status === 'ACTIVE')) {
            const firstActive = list.find((a) => a.status === 'ACTIVE');
            setActiveFamilyId(firstActive.family.id);
          }
        }
      } catch (err) {
        if (active) addToast(err.message || 'Failed to load assigned families', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    load();
    return () => {
      active = false;
    };
  }, [activeFamilyId, setActiveFamilyId, addToast]);

  const filtered = useMemo(() => {
    return assignments.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      const famName = a.family?.familyName?.toLowerCase() || '';
      const city = a.family?.city?.toLowerCase() || '';
      const patientMatch = (a.family?.patients || []).some((p) =>
        p.fullName.toLowerCase().includes(q)
      );
      return famName.includes(q) || city.includes(q) || patientMatch;
    });
  }, [assignments, search, statusFilter]);

  const handleSwitchFamily = (family) => {
    setActiveFamilyId(family.id);
    addToast(`Switched active family context to ${family.familyName}`, 'success');
  };

  if (loading) return <LoadingSpinner label="Loading assigned families..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">My Assigned Families</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Switch between assigned families without logging out and inspect patient profiles.
          </p>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4 flex flex-col sm:flex-row gap-3">
          <div className="flex-1">
            <Input
              placeholder="Search by family name, city, or patient name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              icon={Search}
            />
          </div>
          <div className="flex items-center gap-2">
            {['ACTIVE', 'INACTIVE', 'ALL'].map((st) => (
              <Button
                key={st}
                size="sm"
                variant={statusFilter === st ? 'primary' : 'secondary'}
                onClick={() => setStatusFilter(st)}
              >
                {st === 'ALL' ? 'All History' : st === 'ACTIVE' ? 'Active' : 'Past Assignments'}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          icon={Users}
          title="No matching family assignments"
          description="Only families actively assigned to you appear here."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((assignment) => {
            const fam = assignment.family;
            const isSelected = activeFamilyId === fam.id;
            return (
              <Card
                key={assignment.id}
                className={isSelected ? 'border-blue-500 ring-1 ring-blue-500' : ''}
              >
                <CardHeader className="flex-wrap gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <CardTitle>{fam.familyName}</CardTitle>
                      <Badge variant={assignment.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {assignment.status}
                      </Badge>
                      {isSelected && <Badge variant="info">Active Context</Badge>}
                    </div>
                    <CardDescription className="flex flex-wrap items-center gap-3 mt-1">
                      <span>Code: {fam.familyCode}</span>
                      {fam.city && (
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5" /> {fam.city}
                        </span>
                      )}
                      {fam.primaryContact?.phone && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="w-3.5 h-3.5" /> {fam.primaryContact.name} ({fam.primaryContact.phone})
                        </span>
                      )}
                    </CardDescription>
                  </div>

                  {assignment.status === 'ACTIVE' && (
                    <Button
                      size="sm"
                      variant={isSelected ? 'success' : 'primary'}
                      icon={CheckCircle2}
                      onClick={() => handleSwitchFamily(fam)}
                    >
                      {isSelected ? 'Active Family' : 'Switch to Family'}
                    </Button>
                  )}
                </CardHeader>

                <CardContent className="space-y-4">
                  <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded border border-slate-200">
                    <strong>Shift:</strong> {assignment.shiftLabel || 'Standard Rounds'} ·{' '}
                    <strong>Assigned:</strong> {new Date(assignment.assignedAt).toLocaleDateString()}
                    {assignment.notes && <span className="block mt-1">{assignment.notes}</span>}
                  </div>

                  <div>
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2">
                      Patients ({fam.patients?.length || 0})
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {(fam.patients || []).map((patient) => (
                        <div
                          key={patient.id}
                          className="p-3.5 rounded-md border border-slate-200 bg-white flex items-center justify-between gap-3"
                        >
                          <div>
                            <div className="font-semibold text-sm text-slate-900">
                              {patient.fullName}
                            </div>
                            <div className="text-xs text-slate-500">
                              {patient.relationship} · {patient.gender} · Blood: {patient.bloodGroup}
                            </div>
                            {patient.medicalConditions?.length > 0 && (
                              <div className="text-[11px] text-slate-600 mt-1">
                                Conditions: {patient.medicalConditions.join(', ')}
                              </div>
                            )}
                          </div>
                          {assignment.status === 'ACTIVE' && (
                            <Link to={`/patients/${patient.id}`}>
                              <Button size="sm" variant="outline" icon={ArrowRight}>
                                Profile
                              </Button>
                            </Link>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default MyFamilies;
