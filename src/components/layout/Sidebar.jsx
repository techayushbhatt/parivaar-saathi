import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import {
  LayoutDashboard,
  Users,
  CalendarClock,
  Pill,
  Calendar,
  FileCheck2,
  History,
  Bell,
  Settings,
  LogOut,
  Stethoscope,
  ShoppingBag,
  MessageSquareWarning,
  MessagesSquare,
  ShieldCheck,
  X,
} from 'lucide-react';

const ROLE_LABELS = {
  NURSE: 'Nurse',
  FAMILY_MEMBER: 'Family Member',
  PATIENT: 'Patient',
};

export const Sidebar = ({ isOpen, onClose }) => {
  const { currentUser, logout, unreadCount } = useApp();
  const navigate = useNavigate();
  const role = currentUser?.role;

  const menusByRole = {
    NURSE: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/my-families', label: 'My Families', icon: Users },
      { to: '/care-schedule', label: 'Care Schedule', icon: CalendarClock },
      { to: '/medications', label: 'Medications', icon: Pill },
      { to: '/appointments', label: 'Appointments', icon: Calendar },
      { to: '/proof-history', label: 'Proof History', icon: FileCheck2 },
      { to: '/activity-history', label: 'Activity History', icon: History },
      { to: '/messages-reports', label: 'Messages', icon: MessagesSquare },
      { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount > 0 ? String(unreadCount) : null },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
    FAMILY_MEMBER: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/my-family', label: 'My Family', icon: Users },
      { to: '/care-team', label: 'Care Team / Nurse', icon: Stethoscope },
      { to: '/medications', label: 'Medications', icon: Pill },
      { to: '/appointments', label: 'Appointments', icon: Calendar },
      { to: '/medicine-orders', label: 'Medicine Orders', icon: ShoppingBag },
      { to: '/history', label: 'Care & Proof History', icon: ShieldCheck },
      { to: '/reminders-complaints', label: 'Reminders & Complaints', icon: MessageSquareWarning },
      { to: '/messages-reports', label: 'Messages & Reports', icon: MessagesSquare },
      { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount > 0 ? String(unreadCount) : null },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
    PATIENT: [
      { to: '/', label: 'Dashboard', icon: LayoutDashboard },
      { to: '/medications', label: 'Medications', icon: Pill },
      { to: '/care-schedule', label: 'Care Schedule', icon: CalendarClock },
      { to: '/appointments', label: 'Appointments', icon: Calendar },
      { to: '/notifications', label: 'Notifications', icon: Bell, badge: unreadCount > 0 ? String(unreadCount) : null },
      { to: '/settings', label: 'Settings', icon: Settings },
    ],
  };

  const navItems = menusByRole[role] || [];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <>
      {isOpen && (
        <div
          className="fixed top-16 inset-x-0 bottom-0 z-40 bg-slate-900/50 md:hidden"
          onClick={onClose}
        />
      )}
      <aside
        className={`fixed top-16 bottom-0 left-0 z-40 w-64 bg-slate-900 text-slate-300 flex flex-col transition-transform duration-200 ease-in-out md:translate-x-0 ${
          isOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between p-4 border-b border-slate-800 md:hidden">
          <span className="font-bold text-white text-base">Parivaar Saathi</span>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded"
            aria-label="Close sidebar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-800/80 bg-slate-950/40">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            {ROLE_LABELS[role] || 'User'} Portal
          </div>
          <div className="mt-1 font-semibold text-white text-sm truncate">
            {currentUser?.familyProfile?.familyName ||
              (role === 'NURSE' ? 'Assigned Care Circle' : 'Personal Health Portal')}
          </div>
          <div className="mt-2 flex items-center gap-2 text-xs text-slate-400">
            <span className="inline-block w-2 h-2 rounded-full bg-emerald-500" />
            <span>Authenticated Session</span>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1" aria-label="Sidebar Navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/'}
                onClick={() => {
                  if (window.innerWidth < 768) onClose();
                }}
                className={({ isActive }) =>
                  `flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-700 text-white font-semibold'
                      : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
                  }`
                }
              >
                <div className="flex items-center gap-3">
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <span>{item.label}</span>
                </div>
                {item.badge && (
                  <span className="text-[10px] px-1.5 py-0.5 bg-rose-500 text-white font-bold rounded-full">
                    {item.badge}
                  </span>
                )}
              </NavLink>
            );
          })}

          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3 py-2.5 rounded-md text-xs font-medium text-rose-300 hover:bg-rose-950/50 hover:text-rose-200 transition-colors mt-2"
          >
            <LogOut className="w-4 h-4 flex-shrink-0" />
            <span>Logout</span>
          </button>
        </nav>

        <div className="p-3.5 border-t border-slate-800 bg-slate-950/60">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-800 border border-blue-600 flex items-center justify-center font-bold text-white text-xs">
              {currentUser?.name?.charAt(0)?.toUpperCase() || 'U'}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-white truncate">
                {currentUser?.name || 'User'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {ROLE_LABELS[role] || role}
              </div>
            </div>
          </div>
        </div>
      </aside>
    </>
  );
};

export default Sidebar;
