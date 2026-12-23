import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useApp } from '../hooks/useApp.js';

import Layout from '../components/layout/Layout.jsx';
import LoadingSpinner from '../components/common/LoadingSpinner.jsx';

const Login = lazy(() => import('../views/Login/Login.jsx'));
const Dashboard = lazy(() => import('../views/Dashboard/Dashboard.jsx'));
const MyFamilies = lazy(() => import('../views/Families/MyFamilies.jsx'));
const MyFamily = lazy(() => import('../views/Families/MyFamily.jsx'));
const CareTeam = lazy(() => import('../views/CareTeam/CareTeam.jsx'));
const PatientProfile = lazy(() => import('../views/Patient/PatientProfile.jsx'));
const Medications = lazy(() => import('../views/Medications/Medications.jsx'));
const CareSchedule = lazy(() => import('../views/CareSchedule/CareSchedule.jsx'));
const Appointments = lazy(() => import('../views/Appointments/Appointments.jsx'));
const ProofHistory = lazy(() => import('../views/History/ProofHistory.jsx'));
const ActivityHistory = lazy(() => import('../views/History/ActivityHistory.jsx'));
const CareProofHistory = lazy(() => import('../views/History/CareProofHistory.jsx'));
const MedicineOrders = lazy(() => import('../views/MedicineOrders/MedicineOrders.jsx'));
const RemindersComplaints = lazy(() => import('../views/RemindersComplaints/RemindersComplaints.jsx'));
const MessagesReports = lazy(() => import('../views/MessagesReports/MessagesReports.jsx'));
const Notifications = lazy(() => import('../views/Notifications/Notifications.jsx'));
const Settings = lazy(() => import('../views/Settings/Settings.jsx'));

const ProtectedRoute = ({ children }) => {
  const { currentUser, authLoading } = useApp();
  const location = useLocation();

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <LoadingSpinner label="Verifying authenticated session..." />
      </div>
    );
  }

  if (!currentUser) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  return children;
};

const RoleRoute = ({ allowedRoles, children }) => {
  const { currentUser, authLoading } = useApp();
  if (authLoading) {
    return <LoadingSpinner label="Checking permissions..." />;
  }
  if (!currentUser) return <Navigate to="/login" replace />;
  if (!allowedRoles.includes(currentUser.role)) {
    return <Navigate to="/" replace />;
  }
  return children;
};

export const AppRoutes = () => {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <LoadingSpinner label="Loading module..." />
        </div>
      }
    >
      <Routes>
        <Route path="/login" element={<Login />} />

        <Route
          path="/"
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Dashboard />} />

          {/* Nurse Routes */}
          <Route
            path="my-families"
            element={
              <RoleRoute allowedRoles={['NURSE']}>
                <MyFamilies />
              </RoleRoute>
            }
          />
          <Route
            path="proof-history"
            element={
              <RoleRoute allowedRoles={['NURSE']}>
                <ProofHistory />
              </RoleRoute>
            }
          />
          <Route
            path="activity-history"
            element={
              <RoleRoute allowedRoles={['NURSE']}>
                <ActivityHistory />
              </RoleRoute>
            }
          />

          {/* Family Member Routes */}
          <Route
            path="my-family"
            element={
              <RoleRoute allowedRoles={['FAMILY_MEMBER']}>
                <MyFamily />
              </RoleRoute>
            }
          />
          <Route
            path="care-team"
            element={
              <RoleRoute allowedRoles={['FAMILY_MEMBER']}>
                <CareTeam />
              </RoleRoute>
            }
          />
          <Route
            path="medicine-orders"
            element={
              <RoleRoute allowedRoles={['FAMILY_MEMBER']}>
                <MedicineOrders />
              </RoleRoute>
            }
          />
          <Route
            path="history"
            element={
              <RoleRoute allowedRoles={['FAMILY_MEMBER']}>
                <CareProofHistory />
              </RoleRoute>
            }
          />
          <Route
            path="reminders-complaints"
            element={
              <RoleRoute allowedRoles={['FAMILY_MEMBER']}>
                <RemindersComplaints />
              </RoleRoute>
            }
          />

          {/* Shared Role-Aware Routes */}
          <Route
            path="patients/:id"
            element={
              <RoleRoute allowedRoles={['NURSE', 'FAMILY_MEMBER', 'PATIENT']}>
                <PatientProfile />
              </RoleRoute>
            }
          />
          <Route
            path="care-schedule"
            element={
              <RoleRoute allowedRoles={['NURSE', 'PATIENT']}>
                <CareSchedule />
              </RoleRoute>
            }
          />
          <Route
            path="messages-reports"
            element={
              <RoleRoute allowedRoles={['FAMILY_MEMBER', 'NURSE']}>
                <MessagesReports />
              </RoleRoute>
            }
          />
          <Route path="medications" element={<Medications />} />
          <Route path="appointments" element={<Appointments />} />
          <Route path="notifications" element={<Notifications />} />
          <Route path="settings" element={<Settings />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
};

export default AppRoutes;
