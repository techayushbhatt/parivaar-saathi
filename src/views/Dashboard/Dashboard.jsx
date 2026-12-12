import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import {
  Users,
  UserCheck,
  CalendarClock,
  AlertTriangle,
  Calendar,
  Pill,
  Bell,
  FileCheck2,
  ArrowRight,
  ShoppingBag,
} from 'lucide-react';
import StatCard from '../../components/ui/StatCard.jsx';
import Badge from '../../components/ui/Badge.jsx';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

export const Dashboard = () => {
  const { currentUser, addToast } = useApp();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const loadDashboard = async () => {
      try {
        const res = await api.get('/dashboard');
        if (active) setData(res.data);
      } catch (err) {
        if (active) addToast(err.message || 'Failed to load dashboard summary', 'error');
      } finally {
        if (active) setLoading(false);
      }
    };
    loadDashboard();
    return () => {
      active = false;
    };
  }, [addToast]);

  if (loading) {
    return <LoadingSpinner label="Loading care dashboard..." />;
  }

  const stats = data?.stats || {};
  const role = currentUser?.role;

  // ==================== PATIENT SIMPLIFIED DASHBOARD ====================
  if (role === 'PATIENT') {
    const nextMed = data?.nextMedication;
    return (
      <div className="space-y-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Welcome, {currentUser?.name}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Your daily medicines, care schedule, and upcoming doctor visits at a glance.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="border-blue-200 bg-blue-50/40">
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2 text-blue-900">
                  <Pill className="w-5 h-5 text-blue-700" />
                  Next Medication
                </CardTitle>
                <CardDescription>Prescribed schedule (read-only)</CardDescription>
              </div>
              <Link to="/medications">
                <Button size="sm" variant="outline">View All</Button>
              </Link>
            </CardHeader>
            <CardContent>
              {nextMed ? (
                <div className="space-y-2">
                  <div className="text-lg font-bold text-slate-900">
                    {nextMed.medication?.name} ({nextMed.medication?.dosage})
                  </div>
                  <div className="text-sm text-slate-700">
                    Scheduled: <strong>{nextMed.scheduledDate}</strong> at{' '}
                    <strong>{nextMed.scheduledTime}</strong> · {nextMed.medication?.timingInstruction}
                  </div>
                  <Badge variant="info">{nextMed.label || nextMed.status}</Badge>
                </div>
              ) : (
                <p className="text-sm text-slate-600">No pending medications scheduled today.</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div>
                <CardTitle className="flex items-center gap-2">
                  <Calendar className="w-5 h-5 text-emerald-700" />
                  Upcoming Appointment
                </CardTitle>
              </div>
              <Link to="/appointments">
                <Button size="sm" variant="outline">View All</Button>
              </Link>
            </CardHeader>
            <CardContent>
              {data?.upcomingAppointments?.[0] ? (
                <div className="space-y-1.5">
                  <div className="text-base font-bold text-slate-900">
                    {data.upcomingAppointments[0].doctorName}
                  </div>
                  <div className="text-sm text-slate-700">
                    {data.upcomingAppointments[0].appointmentDate} at{' '}
                    {data.upcomingAppointments[0].appointmentTime}
                  </div>
                  <div className="text-xs text-slate-500">
                    {data.upcomingAppointments[0].clinicOrLocation}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-600">No upcoming appointments.</p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Today&apos;s Care Activities</CardTitle>
              <Link to="/care-schedule" className="text-xs font-semibold text-blue-700 hover:underline">
                Full Schedule
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {data?.upcomingCareTasks?.length ? (
                data.upcomingCareTasks.map((task) => (
                  <div
                    key={task.id}
                    className="p-3 rounded-md border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-800">{task.title}</div>
                      <div className="text-xs text-slate-500">
                        {task.scheduledDate} {task.scheduledTime ? `· ${task.scheduledTime}` : ''} · {task.category}
                      </div>
                    </div>
                    <Badge variant={task.status === 'COMPLETED' ? 'success' : 'warning'}>
                      {task.status}
                    </Badge>
                  </div>
                ))
              ) : (
                <EmptyState title="No pending care activities" description="Your care schedule is clear." />
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Healthcare Updates</CardTitle>
              <Link to="/notifications" className="text-xs font-semibold text-blue-700 hover:underline">
                Notifications
              </Link>
            </CardHeader>
            <CardContent className="space-y-3">
              {data?.recentActivity?.length ? (
                data.recentActivity.map((log) => (
                  <div key={log.id} className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs">
                    <div className="font-medium text-slate-800">{log.summary}</div>
                    <div className="text-slate-500 mt-1">
                      {new Date(log.createdAt).toLocaleString()}
                    </div>
                  </div>
                ))
              ) : (
                <EmptyState title="No recent updates" description="Updates from your care team will appear here." />
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // ==================== NURSE & FAMILY MEMBER DASHBOARD ====================
  const isNurse = role === 'NURSE';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            {isNurse ? 'Nurse Care Dashboard' : 'Family Healthcare Dashboard'}
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            {isNurse
              ? 'Overview of assigned families, pending doses, care tasks, and appointments.'
              : 'Monitor family members, medication alerts, stock levels, and caregiving updates.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isNurse ? (
            <Link to="/medications">
              <Button icon={Pill}>Record Medication</Button>
            </Link>
          ) : (
            <>
              <Link to="/my-family">
                <Button variant="secondary" icon={Users}>Manage Family</Button>
              </Link>
              <Link to="/medications">
                <Button icon={Pill}>Medications</Button>
              </Link>
            </>
          )}
        </div>
      </div>

      {/* Stat Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title={isNurse ? 'Assigned Families' : 'Total Family Members'}
          value={isNurse ? stats.assignedFamiliesCount ?? 0 : stats.patientsCount ?? 0}
          subtitle={
            isNurse
              ? `${stats.patientsCount ?? 0} patients under care`
              : `${stats.openComplaintsCount ?? 0} active complaints`
          }
          icon={Users}
          iconBg="bg-blue-50 text-blue-700"
        />
        <StatCard
          title={isNurse ? 'Patients Under Care' : 'Medication Alerts'}
          value={isNurse ? stats.patientsCount ?? 0 : (stats.dueDosesCount ?? 0) + (stats.missedOrOverdueCount ?? 0)}
          subtitle={
            isNurse
              ? `${stats.upcomingCareTasksCount ?? 0} upcoming care tasks`
              : `${stats.missedOrOverdueCount ?? 0} overdue doses today`
          }
          icon={isNurse ? UserCheck : AlertTriangle}
          iconBg={isNurse ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'}
        />
        <StatCard
          title="Doses Due Today"
          value={stats.dueDosesCount ?? 0}
          badgeText={stats.missedOrOverdueCount > 0 ? `${stats.missedOrOverdueCount} overdue` : 'On track'}
          badgeVariant={stats.missedOrOverdueCount > 0 ? 'danger' : 'success'}
          icon={CalendarClock}
          iconBg="bg-indigo-50 text-indigo-700"
        />
        <StatCard
          title={isNurse ? 'Upcoming Appointments' : 'Low Stock Medicines'}
          value={isNurse ? stats.upcomingAppointmentsCount ?? 0 : stats.lowStockCount ?? 0}
          subtitle={
            isNurse
              ? `${stats.unreadNotificationsCount ?? 0} unread alerts`
              : `${stats.upcomingAppointmentsCount ?? 0} upcoming appointments`
          }
          icon={isNurse ? Calendar : ShoppingBag}
          iconBg={!isNurse && stats.lowStockCount > 0 ? 'bg-rose-50 text-rose-700' : 'bg-sky-50 text-sky-700'}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Medication Due & Alerts */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Medication Due & Overdue Alerts</CardTitle>
              <CardDescription>Today&apos;s scheduled doses requiring attention</CardDescription>
            </div>
            <Link to="/medications" className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1">
              Open Medications <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {data?.dueSchedules?.length ? (
              data.dueSchedules.slice(0, 5).map((sched) => {
                const isOverdue = data.overdueSchedules?.some((o) => o.id === sched.id);
                return (
                  <div
                    key={sched.id}
                    className="p-3 rounded-md border border-slate-200 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-sm font-semibold text-slate-900">
                        {sched.patient?.fullName} — {sched.medication?.name} ({sched.medication?.dosage})
                      </div>
                      <div className="text-xs text-slate-500">
                        {sched.scheduledTime} · {sched.medication?.timingInstruction} · {sched.family?.familyName}
                      </div>
                    </div>
                    <Badge variant={isOverdue ? 'danger' : 'warning'}>
                      {isOverdue ? 'Overdue' : 'Due Today'}
                    </Badge>
                  </div>
                );
              })
            ) : (
              <EmptyState title="All scheduled doses handled" description="No pending doses left for today." />
            )}
          </CardContent>
        </Card>

        {/* Recent Medication Records */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <FileCheck2 className="w-4 h-4 text-blue-700" />
                Recent Medication Records
              </CardTitle>
              <CardDescription>Latest Proof History submissions</CardDescription>
            </div>
            <Link
              to={isNurse ? '/proof-history' : '/history'}
              className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1"
            >
              Proof History <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {data?.recentMedicationRecords?.length ? (
              data.recentMedicationRecords.slice(0, 5).map((rec) => (
                <div
                  key={rec.id}
                  className="p-3 rounded-md border border-slate-200 flex items-center justify-between gap-3"
                >
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {rec.patient?.fullName} — {rec.medication?.name}
                    </div>
                    <div className="text-xs text-slate-500">
                      By {rec.nurse?.name} · {new Date(rec.recordedAt).toLocaleString()}
                    </div>
                  </div>
                  <Badge variant={rec.administrationStatus === 'GIVEN' ? 'success' : 'danger'}>
                    {rec.administrationStatus === 'GIVEN' ? 'Given' : 'Not Given'}
                  </Badge>
                </div>
              ))
            ) : (
              <EmptyState title="No medication records yet" description="Recorded administrations will appear here." />
            )}
          </CardContent>
        </Card>

        {/* Upcoming Care Tasks / Appointments */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle>Upcoming Care Tasks & Appointments</CardTitle>
              <CardDescription>Scheduled visits and daily caregiving routines</CardDescription>
            </div>
            <Link to="/appointments" className="text-xs font-semibold text-blue-700 hover:underline">
              Appointments
            </Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {data?.upcomingAppointments?.map((appt) => (
              <div
                key={appt.id}
                className="p-3 rounded-md bg-sky-50/50 border border-sky-200 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {appt.patient?.fullName} — {appt.doctorName}
                  </div>
                  <div className="text-xs text-slate-600">
                    {appt.appointmentDate} at {appt.appointmentTime} · {appt.clinicOrLocation || appt.appointmentType}
                  </div>
                </div>
                <Badge variant="info">Appointment</Badge>
              </div>
            ))}
            {data?.upcomingCareTasks?.slice(0, 3).map((task) => (
              <div
                key={task.id}
                className="p-3 rounded-md border border-slate-200 flex items-center justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-800">
                    {task.patient?.fullName} — {task.title}
                  </div>
                  <div className="text-xs text-slate-500">
                    {task.scheduledDate} {task.scheduledTime || ''} · {task.category}
                  </div>
                </div>
                <Badge variant="neutral">{task.status}</Badge>
              </div>
            ))}
            {!data?.upcomingAppointments?.length && !data?.upcomingCareTasks?.length && (
              <EmptyState title="No upcoming visits or tasks" description="Create care tasks or appointments to track them here." />
            )}
          </CardContent>
        </Card>

        {/* Notifications & Recent Caregiving Activity */}
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-700" />
                Notifications & Care Updates
              </CardTitle>
              <CardDescription>Recent alerts across your care circle</CardDescription>
            </div>
            <Link to="/notifications" className="text-xs font-semibold text-blue-700 hover:underline">
              All Alerts
            </Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data?.notifications?.length ? (
              data.notifications.slice(0, 5).map((n) => (
                <div
                  key={n.id}
                  className={`p-3 rounded-md border text-xs ${
                    n.isRead
                      ? 'bg-white border-slate-200 text-slate-600'
                      : 'bg-blue-50/50 border-blue-200 text-slate-800'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{n.title}</span>
                    {!n.isRead && <Badge variant="info" size="sm">Unread</Badge>}
                  </div>
                  <p className="mt-1">{n.message}</p>
                </div>
              ))
            ) : (
              <EmptyState title="No notifications" description="Alerts will appear here as care updates happen." />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default Dashboard;
