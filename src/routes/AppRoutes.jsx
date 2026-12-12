import React from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useApp } from '../hooks/useApp.js';

import Layout from '../components/layout/Layout.jsx';
import LoadingSpinner from '../components/common/LoadingSpinner.jsx';

import Login from '../views/Login/Login.jsx';
import Dashboard from '../views/Dashboard/Dashboard.jsx';
import MyFamilies from '../views/Families/MyFamilies.jsx';
import MyFamily from '../views/Families/MyFamily.jsx';
import CareTeam from '../views/CareTeam/CareTeam.jsx';
import PatientProfile from '../views/Patient/PatientProfile.jsx';
import Medications from '../views/Medications/Medications.jsx';
import CareSchedule from '../views/CareSchedule/CareSchedule.jsx';
import Appointments from '../views/Appointments/Appointments.jsx';
import ProofHistory from '../views/History/ProofHistory.jsx';
import ActivityHistory from '../views/History/ActivityHistory.jsx';
import CareProofHistory from '../views/History/CareProofHistory.jsx';
import MedicineOrders from '../views/MedicineOrders/MedicineOrders.jsx';
import RemindersComplaints from '../views/RemindersComplaints/RemindersComplaints.jsx';
import MessagesReports from '../views/MessagesReports/MessagesReports.jsx';
import Notifications from '../views/Notifications/Notifications.jsx';
import Settings from '../views/Settings/Settings.jsx';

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
  );
};

export default AppRoutes;
