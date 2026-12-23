import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { MessagesSquare, FileBarChart2, Plus, Send, Printer, Download } from 'lucide-react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { formatCareDateTime } from '../../utils/dates.js';

export const MessagesReports = () => {
  const { currentUser, addToast, syncVersion, careTimezone } = useApp();
  const [tab, setTab] = useState('messages');
  const [reportPeriod, setReportPeriod] = useState('30d');
  const [conversations, setConversations] = useState([]);
  const [selectedConvo, setSelectedConvo] = useState(null);
  const [messages, setMessages] = useState([]);
  const [reports, setReports] = useState([]);
  const [patients, setPatients] = useState([]);
  const [families, setFamilies] = useState([]);
  const [loading, setLoading] = useState(true);

  const [replyBody, setReplyBody] = useState('');
  const [sending, setSending] = useState(false);

  const [showNewModal, setShowNewModal] = useState(false);
  const [newForm, setNewForm] = useState({
    familyId: '',
    patientId: '',
    subject: '',
    initialMessage: '',
  });

  const loadMessages = useCallback(
    async (convoId) => {
      if (!convoId) {
        setMessages([]);
        return;
      }
      try {
        const res = await api.get(`/messages?conversationId=${convoId}`);
        setMessages(res.data?.messages || []);
      } catch (err) {
        addToast(err.message || 'Could not load messages', 'error');
      }
    },
    [addToast]
  );

  const loadData = useCallback(async () => {
    try {
      const [convRes, repRes, patRes, famRes] = await Promise.all([
        api.get('/conversations'),
        api.get(`/reports?period=${reportPeriod}`),
        api.get('/patients'),
        api.get('/families'),
      ]);
      const convos = convRes.data?.conversations || [];
      setConversations(convos);
      setReports(repRes.data?.reports || []);
      setPatients(patRes.data?.patients || []);
      const fams = famRes.data?.families || [];
      setFamilies(fams);
      if (fams[0]) {
        setNewForm((p) => (p.familyId ? p : { ...p, familyId: fams[0].id }));
      }
      if (convos[0] && !selectedConvo) {
        setSelectedConvo(convos[0]);
        await loadMessages(convos[0].id);
      } else if (selectedConvo) {
        await loadMessages(selectedConvo.id);
      }
    } catch (err) {
      addToast(err.message || 'Failed to load messages & reports', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, loadMessages, reportPeriod, selectedConvo]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  const handleSelectConvo = async (c) => {
    setSelectedConvo(c);
    await loadMessages(c.id);
  };

  const handleSendReply = async (e) => {
    e.preventDefault();
    if (!selectedConvo || !replyBody.trim()) return;
    setSending(true);
    try {
      await api.post('/messages', {
        conversationId: selectedConvo.id,
        body: replyBody.trim(),
      });
      setReplyBody('');
      await loadMessages(selectedConvo.id);
    } catch (err) {
      addToast(err.message || 'Failed to send reply', 'error');
    } finally {
      setSending(false);
    }
  };

  const handleCreateConversation = async (e) => {
    e.preventDefault();
    try {
      const res = await api.post('/conversations', {
        familyId: newForm.familyId || undefined,
        patientId: newForm.patientId || null,
        subject: newForm.subject,
        initialMessage: newForm.initialMessage,
      });
      addToast('Conversation started.', 'success');
      setShowNewModal(false);
      setNewForm((p) => ({ ...p, subject: '', initialMessage: '' }));
      const created = res.data.conversation;
      setConversations((prev) => [created, ...prev]);
      setSelectedConvo(created);
      setMessages(created.messages || []);
    } catch (err) {
      addToast(err.message || 'Could not start conversation', 'error');
    }
  };

  const handleExportCsv = (rep) => {
    const rows = [
      ['Metric', 'Value'],
      ['Patient Name', rep.patientName],
      ['Blood Group', rep.bloodGroup || 'N/A'],
      ['Adherence Rate (%)', rep.adherenceDisplay || 'N/A'],
      ['Adherence Numerator / Denominator', `${rep.adherenceNumerator ?? 0}/${rep.adherenceDenominator ?? 0}`],
      ['Reporting Period', rep.reportingPeriod || 'Last 30 days'],
      ['Given Doses', String(rep.givenDosesCount)],
      ['Not Given Doses', String(rep.notGivenDosesCount)],
      ['Overdue / Missed Doses', String(rep.missedDosesCount || 0)],
      ['Active Medications', String(rep.activeMedicationsCount)],
      ['Care Tasks Completed', `${rep.completedCareTasksCount}/${rep.totalCareTasksCount}`],
      ['Upcoming Appointments', String(rep.upcomingAppointmentsCount)],
      ['Generated At', rep.generatedAt],
    ];
    const csv = rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${rep.patientName.toLowerCase().replace(/\s+/g, '-')}-care-report.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading) return <LoadingSpinner label="Loading messages & reports..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Messages & Reports</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Coordinate with your authorized care team via message threads and review patient care reports.
          </p>
        </div>
        <Button icon={Plus} onClick={() => setShowNewModal(true)}>
          New Conversation
        </Button>
      </div>

      <div className="flex gap-2 border-b border-slate-200 pb-2">
        <button
          type="button"
          onClick={() => setTab('messages')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold ${
            tab === 'messages'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <MessagesSquare className="w-4 h-4" />
          Messages ({conversations.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('reports')}
          className={`inline-flex items-center gap-2 px-4 py-2 rounded-md text-xs font-semibold ${
            tab === 'reports'
              ? 'bg-blue-700 text-white'
              : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
          }`}
        >
          <FileBarChart2 className="w-4 h-4" />
          Healthcare Reports ({reports.length})
        </button>
      </div>

      {tab === 'messages' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* Conversation list */}
          <Card className="lg:col-span-1">
            <CardHeader>
              <CardTitle className="text-sm">Threads</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {conversations.length === 0 ? (
                <EmptyState title="No conversations" description="Start a message thread with your nurse or family." />
              ) : (
                conversations.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => handleSelectConvo(c)}
                    className={`w-full text-left p-3 rounded-md border text-xs transition-colors ${
                      selectedConvo?.id === c.id
                        ? 'bg-blue-50 border-blue-500 text-blue-950'
                        : 'bg-white border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="font-semibold truncate">{c.subject}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {c.family?.familyName} {c.patient ? `· ${c.patient.fullName}` : ''}
                    </div>
                  </button>
                ))
              )}
            </CardContent>
          </Card>

          {/* Thread messages */}
          <Card className="lg:col-span-2 flex flex-col min-h-[380px]">
            <CardHeader>
              <div>
                <CardTitle className="text-sm">
                  {selectedConvo ? selectedConvo.subject : 'Select a conversation'}
                </CardTitle>
                {selectedConvo && (
                  <CardDescription>
                    Participants:{' '}
                    {selectedConvo.participants?.map((p) => p.user.name).join(', ')}
                  </CardDescription>
                )}
              </div>
            </CardHeader>
            <CardContent className="flex-1 flex flex-col justify-between gap-4">
              {selectedConvo ? (
                <>
                  <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                    {messages.map((m) => {
                      const isMine = m.senderUserId === currentUser?.id;
                      return (
                        <div
                          key={m.id}
                          className={`p-3 rounded-lg text-xs max-w-[85%] ${
                            isMine
                              ? 'ml-auto bg-blue-700 text-white'
                              : 'bg-slate-100 text-slate-800 border border-slate-200'
                          }`}
                        >
                          <div className="font-semibold opacity-90 mb-1">
                            {m.sender?.name} ({m.sender?.role})
                          </div>
                          <div>{m.body}</div>
                          <div className="text-[10px] opacity-75 mt-1">
                            {formatCareDateTime(m.createdAt, careTimezone)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <form onSubmit={handleSendReply} className="flex gap-2 pt-3 border-t border-slate-100">
                    <Input
                      placeholder="Write a reply..."
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                    />
                    <Button type="submit" icon={Send} disabled={sending || !replyBody.trim()}>
                      Send
                    </Button>
                  </form>
                </>
              ) : (
                <EmptyState title="No conversation selected" description="Pick a thread on the left or start a new one." />
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Reporting Period
            </span>
            <div className="flex flex-wrap gap-1.5">
              {[
                { key: '7d', label: 'Last 7 Days' },
                { key: '30d', label: 'Last 30 Days' },
                { key: '90d', label: 'Last 90 Days' },
                { key: 'all', label: 'All Time' },
              ].map((p) => (
                <Button
                  key={p.key}
                  size="sm"
                  variant={reportPeriod === p.key ? 'primary' : 'secondary'}
                  onClick={() => setReportPeriod(p.key)}
                >
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
          {reports.length === 0 ? (
            <EmptyState title="No patient reports available" />
          ) : (
            reports.map((rep) => (
              <Card key={rep.patientId}>
                <CardHeader>
                  <div>
                    <CardTitle>{rep.patientName} — Healthcare Summary Report</CardTitle>
                    <CardDescription>
                      Period: {rep.reportingPeriod || 'Last 30 days'} · Blood Group: {rep.bloodGroup || 'N/A'} · Generated{' '}
                      {formatCareDateTime(rep.generatedAt, rep.careTimezone || careTimezone)}
                    </CardDescription>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" icon={Download} onClick={() => handleExportCsv(rep)}>
                      Export CSV
                    </Button>
                    <Button size="sm" variant="secondary" icon={Printer} onClick={() => window.print()}>
                      Print Report
                    </Button>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded bg-slate-50 border border-slate-200">
                      <div className="text-slate-500">Adherence Rate</div>
                      <div className="text-lg font-bold text-slate-900">
                        {rep.adherenceDisplay || 'N/A'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {rep.adherenceDenominator > 0
                          ? `${rep.adherenceNumerator}/${rep.adherenceDenominator} applicable`
                          : 'No applicable doses'}
                      </div>
                    </div>
                    <div className="p-3 rounded bg-slate-50 border border-slate-200">
                      <div className="text-slate-500">Given / Applicable</div>
                      <div className="text-lg font-bold text-slate-900">
                        {rep.givenDosesCount} / {rep.totalDoseRecords}
                      </div>
                    </div>
                    <div className="p-3 rounded bg-slate-50 border border-slate-200">
                      <div className="text-slate-500">Active Medications</div>
                      <div className="text-lg font-bold text-slate-900">{rep.activeMedicationsCount}</div>
                    </div>
                    <div className="p-3 rounded bg-slate-50 border border-slate-200">
                      <div className="text-slate-500">Care Tasks Done</div>
                      <div className="text-lg font-bold text-slate-900">
                        {rep.completedCareTasksCount} / {rep.totalCareTasksCount}
                      </div>
                    </div>
                  </div>

                  <div className="h-52 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={[
                          { label: 'Given', value: rep.givenDosesCount },
                          { label: 'Not Given', value: rep.notGivenDosesCount },
                          { label: 'Missed', value: rep.missedDosesCount || 0 },
                          { label: 'Tasks Done', value: rep.completedCareTasksCount },
                        ]}
                      >
                        <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="value" fill="#1d4ed8" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <span className="font-semibold text-slate-700">Conditions:</span>
                    {rep.conditions.map((c) => (
                      <Badge key={c} variant="info">{c}</Badge>
                    ))}
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </div>
      )}

      {/* New Conversation Modal */}
      <Modal isOpen={showNewModal} onClose={() => setShowNewModal(false)} title="Start Care Conversation">
        <form onSubmit={handleCreateConversation} className="space-y-4">
          {families.length > 1 && (
            <Select
              label="Family"
              value={newForm.familyId}
              onChange={(e) => setNewForm({ ...newForm, familyId: e.target.value })}
              options={families.map((f) => ({ value: f.id, label: f.familyName }))}
            />
          )}
          <Select
            label="Related Patient (Optional)"
            value={newForm.patientId}
            onChange={(e) => setNewForm({ ...newForm, patientId: e.target.value })}
            options={[
              { value: '', label: 'General Care Discussion' },
              ...patients.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
          />
          <Input
            label="Subject"
            name="subject"
            required
            value={newForm.subject}
            onChange={(e) => setNewForm({ ...newForm, subject: e.target.value })}
            placeholder="Enter conversation subject"
          />
          {(() => {
            const targetFam = families.find((f) => f.id === newForm.familyId) || families[0];
            if (!targetFam) return null;
            const recipients = [
              targetFam.primaryContact?.name ? `${targetFam.primaryContact.name} (Primary Family)` : null,
              ...(targetFam.coCaregivers || []).map((c) => `${c.name} (Co-Caregiver)`),
              ...(targetFam.nurseAssignments || [])
                .filter((na) => na.status === 'ACTIVE')
                .map((na) => `${na.nurse.name} (Assigned Nurse)`),
            ].filter(Boolean);
            return (
              <div className="p-2.5 rounded bg-blue-50 border border-blue-200 text-xs text-blue-900">
                <strong>Authorized Recipients ({recipients.length}):</strong>{' '}
                {recipients.join(', ')}
              </div>
            );
          })()}
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1.5">
              Message *
            </label>
            <textarea
              required
              rows={3}
              value={newForm.initialMessage}
              onChange={(e) => setNewForm({ ...newForm, initialMessage: e.target.value })}
              placeholder="Write your message..."
              className="w-full rounded-md border border-slate-300 p-2.5 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowNewModal(false)}>Cancel</Button>
            <Button type="submit">Send Message</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default MessagesReports;
