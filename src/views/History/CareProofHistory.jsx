import React, { useState } from 'react';
import { FileCheck2, History } from 'lucide-react';
import ProofHistory from './ProofHistory.jsx';
import ActivityHistory from './ActivityHistory.jsx';

export const CareProofHistory = () => {
  const [tab, setTab] = useState('proof');

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Care & Proof History</h1>
        <p className="text-sm text-slate-600 mt-0.5">
          Review medication administration proof records separately from broader family caregiving activity.
        </p>
      </div>

      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('proof')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold ${
            tab === 'proof'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileCheck2 className="w-4 h-4" />
          Medication Proof History
        </button>
        <button
          type="button"
          onClick={() => setTab('activity')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold ${
            tab === 'activity'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <History className="w-4 h-4" />
          Care Activity History
        </button>
      </div>

      {tab === 'proof' ? <ProofHistory embedded /> : <ActivityHistory embedded />}
    </div>
  );
};

export default CareProofHistory;
