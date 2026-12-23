import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Heart, LogOut, Bell, Menu } from 'lucide-react';
import Badge from '../ui/Badge.jsx';

const ROLE_DISPLAY = {
  NURSE: { label: 'NURSE', variant: 'success' },
  FAMILY_MEMBER: { label: 'FAMILY MEMBER', variant: 'purple' },
  PATIENT: { label: 'PATIENT', variant: 'info' },
};

export const Header = ({ onToggleSidebar }) => {
  const { currentUser, logout, unreadCount, activeFamilyId, setActiveFamilyId } = useApp();
  const navigate = useNavigate();
  const [nurseFamilies, setNurseFamilies] = useState([]);

  useEffect(() => {
    let active = true;
    if (currentUser?.role !== 'NURSE') {
      setNurseFamilies([]);
      return undefined;
    }
    api
      .get('/nurse/assignments', { skipAuthRedirect: true })
      .then((res) => {
        if (!active) return;
        const activeAssignments = (res.data?.assignments || []).filter(
          (a) => a.status === 'ACTIVE'
        );
        setNurseFamilies(activeAssignments.map((a) => a.family));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser?.role]);

  const roleMeta = ROLE_DISPLAY[currentUser?.role] || {
    label: currentUser?.role || 'USER',
    variant: 'neutral',
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <header className="bg-white border-b border-slate-200 fixed top-0 inset-x-0 z-30 h-16">
      <div className="h-full px-4 sm:px-6 flex items-center justify-between">
        {/* Left: Mobile Toggle & Brand */}
        <div className="flex items-center gap-3 sm:gap-4">
          <button
            type="button"
            onClick={onToggleSidebar}
            className="md:hidden p-1.5 text-slate-600 hover:bg-slate-100 rounded-md"
            aria-label="Toggle Navigation"
          >
            <Menu className="w-5 h-5" />
          </button>

          <Link to="/" className="flex items-center gap-2.5">
            <div className="bg-blue-700 text-white p-2 rounded-lg flex items-center justify-center shadow-xs">
              <Heart className="w-5 h-5 fill-white" />
            </div>
            <div>
              <span className="font-bold text-slate-900 text-base tracking-tight block leading-tight">
                Parivaar Saathi
              </span>
              <span className="text-[11px] text-slate-500 hidden sm:block">
                Family Healthcare & Caregiving Management
              </span>
            </div>
          </Link>
        </div>

        {/* Right: Nurse Context Switcher, Role Badge, Notifications, User & Logout */}
        <div className="flex items-center gap-2 sm:gap-3">
          {currentUser?.role === 'NURSE' && nurseFamilies.length > 0 && (
            <select
              aria-label="Active family context"
              value={activeFamilyId}
              onChange={(e) => setActiveFamilyId(e.target.value)}
              className="hidden md:block text-xs rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="">All Assigned Families</option>
              {nurseFamilies.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.familyName}
                </option>
              ))}
            </select>
          )}

          <Badge variant={roleMeta.variant} size="sm">
            {roleMeta.label}
          </Badge>

          <Link
            to="/notifications"
            className="relative p-2 text-slate-600 hover:text-blue-700 hover:bg-slate-100 rounded-md transition-colors"
            title="Notifications"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 bg-rose-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
                {unreadCount}
              </span>
            )}
          </Link>

          <div className="hidden sm:flex items-center gap-2 pl-2 border-l border-slate-200 text-xs">
            <span className="font-semibold text-slate-800">{currentUser?.name}</span>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-md transition-colors"
            title="Sign Out"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </div>
    </header>
  );
};

export default Header;
