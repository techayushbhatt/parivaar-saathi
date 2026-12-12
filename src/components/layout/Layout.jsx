import React, { useState } from 'react';
import { Outlet } from 'react-router-dom';
import Header from './Header.jsx';
import Sidebar from './Sidebar.jsx';
import ToastContainer from '../common/Toast.jsx';

export const Layout = () => {
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        {/* Top Header (fixed) */}
        <Header onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)} />

        {/* Responsive Sidebar (fixed, sits below the header) */}
        <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

        {/* Dynamic Page Content — offset for the fixed header (h-16) and, on desktop, the fixed sidebar (w-64) */}
        <main className="flex-1 pt-16 md:pl-64">
          <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
            <Outlet />
          </div>
        </main>

      {/* Project Footer */}
      <footer className="md:pl-64 border-t border-slate-200 bg-white px-6 py-5 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400">
  <span className="font-medium text-slate-700 dark:text-slate-300">
    Parivaar Saathi
  </span>
  <span className="mx-2">•</span>
  <span>© 2026 All rights reserved.</span>
</footer>

      {/* Toast Alert Portal */}
      <ToastContainer />
    </div>
  );
};

export default Layout;
