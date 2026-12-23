import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { Card, CardContent } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { formatCareDateTime } from '../../utils/dates.js';

export const Notifications = () => {
  const { addToast, refreshUnreadCount, syncVersion, careTimezone } = useApp();
  const [notifications, setNotifications] = useState([]);
  const [filterUnread, setFilterUnread] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadNotifications = useCallback(async () => {
    try {
      const res = await api.get(`/notifications${filterUnread ? '?unreadOnly=true' : ''}`);
      setNotifications(res.data?.notifications || []);
      await refreshUnreadCount();
    } catch (err) {
      addToast(err.message || 'Failed to load notifications', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast, filterUnread, refreshUnreadCount]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, syncVersion]);

  const handleMarkRead = async (id) => {
    try {
      await api.patch(`/notifications/${id}/read`, {});
      await loadNotifications();
    } catch (err) {
      addToast(err.message || 'Failed to mark notification as read', 'error');
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/notifications/read-all', {});
      addToast('All notifications marked as read.', 'success');
      await loadNotifications();
    } catch (err) {
      addToast(err.message || 'Could not mark notifications read', 'error');
    }
  };

  if (loading) return <LoadingSpinner label="Loading notifications..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Notifications</h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Medication alerts, appointment reminders, inventory warnings, and care updates.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={filterUnread ? 'primary' : 'secondary'}
            onClick={() => setFilterUnread((p) => !p)}
          >
            {filterUnread ? 'Showing Unread' : 'Filter Unread'}
          </Button>
          <Button size="sm" variant="outline" icon={CheckCheck} onClick={handleMarkAllRead}>
            Mark All Read
          </Button>
        </div>
      </div>

      {notifications.length === 0 ? (
        <EmptyState icon={Bell} title="No notifications" description="You are all caught up." />
      ) : (
        <div className="space-y-3">
          {notifications.map((n) => (
            <Card key={n.id} className={n.isRead ? '' : 'border-blue-300 bg-blue-50/30'}>
              <CardContent className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-slate-900">{n.title}</span>
                    <Badge variant={n.isRead ? 'neutral' : 'info'}>{n.type}</Badge>
                    {!n.isRead && <Badge variant="danger">Unread</Badge>}
                  </div>
                  <p className="text-slate-700">{n.message}</p>
                  <div className="text-[11px] text-slate-400">
                    {formatCareDateTime(n.createdAt, careTimezone)}
                  </div>
                </div>
                {!n.isRead && (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={Check}
                    onClick={() => handleMarkRead(n.id)}
                  >
                    Mark Read
                  </Button>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};

export default Notifications;
