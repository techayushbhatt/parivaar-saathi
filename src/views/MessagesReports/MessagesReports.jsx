import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { MessagesSquare, FileBarChart2, Plus, Send, Printer } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

export const MessagesReports = () => {
  const { currentUser, addToast } = useApp();
  const [tab, setTab] = useState('messages');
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
        api.get('/reports'),
        api.get('/patients'),
        api.get('/families'),
      ]);
      const convos = convRes.data?.conversations || [];
      setConversations(convos);
      setReports(repRes.data?.reports || []);
      setPatients(patRes.data?.patients || []);
      const fams = famRes.data?.families || [];
      setFamilies(fams);
      if (fams[0] && !newForm.familyId) {
        setNewForm((p) => ({ ...p, familyId: fams[0].id }));
      }
      if (convos[0] && !selectedConvo) {
        setSelectedConvo(convos[0]);
        await loadMessages(convos[0].id);
      }
    } catch (err) {
      addToast(err.message || 'Failed to load messages & reports', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, loadMessages, newForm.familyId, selectedConvo]);

  useEffect(() => {
    loadData();
  }, [loadData]);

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
                            {new Date(m.createdAt).toLocaleString()}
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
          {reports.length === 0 ? (
            <EmptyState title="No patient reports available" />
          ) : (
            reports.map((rep) => (
              <Card key={rep.patientId}>
                <CardHeader>
                  <div>
                    <CardTitle>{rep.patientName} — Healthcare Summary Report</CardTitle>
                    <CardDescription>
                      Blood Group: {rep.bloodGroup || 'N/A'} · Generated{' '}
                      {new Date(rep.generatedAt).toLocaleString()}
                    </CardDescription>
                  </div>
                  <Button size="sm" variant="secondary" icon={Printer} onClick={() => window.print()}>
                    Print Report
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <div className="p-3 rounded bg-slate-50 border border-slate-200">
                      <div className="text-slate-500">Adherence Rate</div>
                      <div className="text-lg font-bold text-slate-900">{rep.adherenceRate}%</div>
                    </div>
                    <div className="p-3 rounded bg-slate-50 border border-slate-200">
                      <div className="text-slate-500">Doses Given / Total</div>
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
