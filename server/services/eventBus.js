import crypto from 'crypto';

const MAX_BUFFER_SIZE = 250;

class CareEventBus {
  constructor() {
    this.clientsByUser = new Map(); // userId -> Set<{ id, res }>
    this.recentEvents = []; // Ring buffer for missed-event recovery via Last-Event-ID
    this.sequence = 0;
  }

  addClient(userId, res) {
    if (!this.clientsByUser.has(userId)) {
      this.clientsByUser.set(userId, new Set());
    }
    const client = { id: crypto.randomUUID(), res };
    this.clientsByUser.get(userId).add(client);
    return client;
  }

  removeClient(userId, client) {
    const set = this.clientsByUser.get(userId);
    if (!set) return;
    set.delete(client);
    if (set.size === 0) {
      this.clientsByUser.delete(userId);
    }
  }

  emitToUsers(userIds, event) {
    const uniqueRecipients = [...new Set((userIds || []).filter(Boolean))];
    if (uniqueRecipients.length === 0) return null;

    this.sequence += 1;
    const envelope = {
      id: `${Date.now()}-${this.sequence}`,
      type: event.type || 'SYNC',
      domain: event.domain || 'general',
      action: event.action || 'updated',
      entityId: event.entityId || null,
      familyId: event.familyId || null,
      patientId: event.patientId || null,
      actorUserId: event.actorUserId || null,
      title: event.title || null,
      message: event.message || null,
      toastType: event.toastType || 'info',
      notifyActor: Boolean(event.notifyActor),
      recipients: uniqueRecipients,
      createdAt: new Date().toISOString(),
    };

    this.recentEvents.push(envelope);
    if (this.recentEvents.length > MAX_BUFFER_SIZE) {
      this.recentEvents.shift();
    }

    const payload = `id: ${envelope.id}\nevent: care-sync\ndata: ${JSON.stringify(envelope)}\n\n`;

    for (const uid of uniqueRecipients) {
      const clients = this.clientsByUser.get(uid);
      if (!clients) continue;
      for (const client of clients) {
        try {
          client.res.write(payload);
        } catch {
          this.removeClient(uid, client);
        }
      }
    }

    return envelope;
  }

  getMissedEvents(userId, lastEventId) {
    if (!lastEventId) return [];
    const idx = this.recentEvents.findIndex((e) => e.id === lastEventId);
    const slice = idx >= 0 ? this.recentEvents.slice(idx + 1) : this.recentEvents.slice(-25);
    return slice.filter((e) => e.recipients.includes(userId));
  }

  getConnectedUserCount() {
    return this.clientsByUser.size;
  }

  clearForTests() {
    this.clientsByUser.clear();
    this.recentEvents.length = 0;
    this.sequence = 0;
  }
}

export const careEventBus = new CareEventBus();
export default careEventBus;
