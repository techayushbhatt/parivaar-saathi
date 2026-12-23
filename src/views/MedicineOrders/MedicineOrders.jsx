import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import { ShoppingBag, Plus, ExternalLink, PackageCheck, AlertTriangle } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Badge from '../../components/ui/Badge.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Modal from '../../components/ui/Modal.jsx';
import LoadingSpinner from '../../components/common/LoadingSpinner.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { formatCareDateTime } from '../../utils/dates.js';

export const MedicineOrders = () => {
  const { addToast, syncVersion, careTimezone } = useApp();
  const [items, setItems] = useState([]);
  const [patients, setPatients] = useState([]);
  const [medications, setMedications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [stockFilter, setStockFilter] = useState('ALL');

  const [showAddModal, setShowAddModal] = useState(false);
  const [form, setForm] = useState({
    patientId: '',
    medicationId: '',
    medicineName: '',
    dosage: '',
    currentStock: '',
    unit: '',
    lowStockThreshold: '',
    expiryDate: '',
    pharmacyName: '',
    externalPharmacyUrl: '',
    notes: '',
  });

  const [restockItem, setRestockItem] = useState(null);
  const [newStockValue, setNewStockValue] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [invRes, patRes, medRes] = await Promise.all([
        api.get('/inventory'),
        api.get('/patients'),
        api.get('/medications'),
      ]);
      setItems(invRes.data?.items || []);
      const pats = patRes.data?.patients || [];
      setPatients(pats);
      setMedications(medRes.data?.medications || []);
      if (pats[0]) {
        setForm((prev) => (prev.patientId ? prev : { ...prev, patientId: pats[0].id }));
      }
    } catch (err) {
      addToast(err.message || 'Failed to load medicine inventory', 'error');
    } finally {
      setLoading(false);
    }
  }, [addToast]);

  useEffect(() => {
    loadData();
  }, [loadData, syncVersion]);

  const filtered = useMemo(() => {
    if (stockFilter === 'ALL') return items;
    return items.filter((i) => i.stockStatus === stockFilter);
  }, [items, stockFilter]);

  const handleAddItem = async (e) => {
    e.preventDefault();
    try {
      await api.post('/inventory', {
        ...form,
        patientId: form.patientId || null,
        medicationId: form.medicationId || null,
        currentStock: Number(form.currentStock),
        lowStockThreshold: Number(form.lowStockThreshold),
      });
      addToast('Medicine added to inventory.', 'success');
      setShowAddModal(false);
      setForm((prev) => ({ ...prev, medicationId: '', medicineName: '', dosage: '', notes: '' }));
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not add inventory item', 'error');
    }
  };

  const handleSaveRestock = async (e) => {
    e.preventDefault();
    if (!restockItem) return;
    try {
      await api.patch(`/inventory/${restockItem.id}`, {
        currentStock: Number(newStockValue),
      });
      addToast(`Updated stock for ${restockItem.medicineName}.`, 'success');
      setRestockItem(null);
      await loadData();
    } catch (err) {
      addToast(err.message || 'Could not update stock', 'error');
    }
  };

  if (loading) return <LoadingSpinner label="Loading medicine inventory..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
            Medicine Orders & Inventory
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Track manual medicine stock levels, identify low/out-of-stock alerts, and open external pharmacy links.
          </p>
        </div>
        <Button icon={Plus} onClick={() => setShowAddModal(true)}>
          Add Inventory Item
        </Button>
      </div>

      <div className="p-3 rounded-md bg-sky-50 border border-sky-200 text-xs text-sky-900 flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-sky-700 flex-shrink-0" />
        <span>
          Manual Inventory Prototype: Stock quantities are maintained manually. External pharmacy
          links open third-party pharmacy sites; in-app payments and live delivery tracking are not enabled.
        </span>
      </div>

      {/* Filter buttons */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: 'ALL', label: `All (${items.length})` },
          { key: 'OUT_OF_STOCK', label: `Out of Stock (${items.filter((i) => i.stockStatus === 'OUT_OF_STOCK').length})` },
          { key: 'LOW_STOCK', label: `Low Stock (${items.filter((i) => i.stockStatus === 'LOW_STOCK').length})` },
          { key: 'IN_STOCK', label: `In Stock (${items.filter((i) => i.stockStatus === 'IN_STOCK').length})` },
        ].map((btn) => (
          <Button
            key={btn.key}
            size="sm"
            variant={stockFilter === btn.key ? 'primary' : 'secondary'}
            onClick={() => setStockFilter(btn.key)}
          >
            {btn.label}
          </Button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState icon={ShoppingBag} title="No inventory items match" description="Add medicines to monitor stock thresholds." />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((item) => (
            <Card key={item.id}>
              <CardHeader>
                <div>
                  <CardTitle>
                    {item.medicineName} {item.dosage ? `(${item.dosage})` : ''}
                  </CardTitle>
                  <CardDescription>
                    {item.patient ? `For ${item.patient.fullName}` : 'Shared Family Medicine Box'}
                  </CardDescription>
                </div>
                <Badge
                  variant={
                    item.stockStatus === 'OUT_OF_STOCK'
                      ? 'danger'
                      : item.stockStatus === 'LOW_STOCK'
                      ? 'warning'
                      : 'success'
                  }
                >
                  {item.stockStatus.replace(/_/g, ' ')}
                </Badge>
              </CardHeader>
              <CardContent className="space-y-2 text-xs">
                <div>
                  <strong>Current Stock:</strong> {item.currentStock} {item.unit} (Alert below{' '}
                  {item.lowStockThreshold})
                </div>
                {item.expiryDate && <div><strong>Expiry:</strong> {item.expiryDate}</div>}
                {item.pharmacyName && <div><strong>Pharmacy Option:</strong> {item.pharmacyName}</div>}
                {item.notes && <div className="text-slate-600">{item.notes}</div>}

                {item.transactions?.length > 0 && (
                  <div className="pt-2 border-t border-slate-100 space-y-1">
                    <div className="font-semibold text-slate-700">Recent Stock Movements</div>
                    {item.transactions.slice(0, 3).map((tx) => (
                      <div key={tx.id} className="flex items-center justify-between text-[11px] text-slate-600">
                        <span className="truncate pr-2">
                          [{tx.type}] {tx.reason || 'Stock change'}
                        </span>
                        <span className="font-semibold whitespace-nowrap">
                          {tx.quantityDelta > 0 ? `+${tx.quantityDelta}` : tx.quantityDelta} ({tx.newStock}) ·{' '}
                          {formatCareDateTime(tx.createdAt, careTimezone)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-100 flex flex-wrap justify-between items-center gap-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={PackageCheck}
                    onClick={() => {
                      setRestockItem(item);
                      setNewStockValue(String(item.currentStock));
                    }}
                  >
                    Update Stock
                  </Button>
                  {item.externalPharmacyUrl && (
                    <a
                      href={item.externalPharmacyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline"
                    >
                      <span>Open External Pharmacy</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add Inventory Modal */}
      <Modal isOpen={showAddModal} onClose={() => setShowAddModal(false)} title="Add Medicine Inventory">
        <form onSubmit={handleAddItem} className="space-y-4">
          <Select
            label="Patient (Optional)"
            value={form.patientId}
            onChange={(e) => setForm({ ...form, patientId: e.target.value })}
            options={[
              { value: '', label: 'Shared Family Stock' },
              ...patients.map((p) => ({ value: p.id, label: p.fullName })),
            ]}
          />
          <Select
            label="Link to Prescribed Medicine (Optional — Auto-Deducts on Given)"
            value={form.medicationId}
            onChange={(e) => {
              const medId = e.target.value;
              const found = medications.find((m) => m.id === medId);
              setForm((prev) => ({
                ...prev,
                medicationId: medId,
                medicineName: found ? found.name : prev.medicineName,
                dosage: found ? found.dosage : prev.dosage,
                patientId: found ? found.patientId : prev.patientId,
              }));
            }}
            options={[
              { value: '', label: 'Not linked / Manual entry' },
              ...medications
                .filter((m) => m.isActive)
                .map((m) => ({
                  value: m.id,
                  label: `${m.name} (${m.dosage}) — ${m.patient?.fullName}`,
                })),
            ]}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Medicine Name"
              required
              value={form.medicineName}
              onChange={(e) => setForm({ ...form, medicineName: e.target.value })}
              placeholder="Enter medicine name"
            />
            <Input
              label="Dosage"
              value={form.dosage}
              onChange={(e) => setForm({ ...form, dosage: e.target.value })}
              placeholder="Enter dosage"
            />
            <Input
              label="Current Quantity"
              type="number"
              min="0"
              required
              value={form.currentStock}
              onChange={(e) => setForm({ ...form, currentStock: e.target.value })}
              placeholder="Enter available quantity"
            />
            <Input
              label="Unit"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value })}
              placeholder="Enter unit (tablets, ml, bottles)"
            />
            <Input
              label="Low Stock Alert Threshold"
              type="number"
              min="1"
              required
              value={form.lowStockThreshold}
              onChange={(e) => setForm({ ...form, lowStockThreshold: e.target.value })}
              placeholder="Enter minimum stock alert level"
            />
            <Input
              label="Expiry Date"
              type="date"
              value={form.expiryDate}
              onChange={(e) => setForm({ ...form, expiryDate: e.target.value })}
            />
          </div>
          <Input
            label="Pharmacy Name"
            value={form.pharmacyName}
            onChange={(e) => setForm({ ...form, pharmacyName: e.target.value })}
            placeholder="Enter preferred pharmacy name"
          />
          <Input
            label="External Pharmacy Reference URL"
            value={form.externalPharmacyUrl}
            onChange={(e) => setForm({ ...form, externalPharmacyUrl: e.target.value })}
            placeholder="Enter external pharmacy website URL"
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setShowAddModal(false)}>Cancel</Button>
            <Button type="submit">Add to Inventory</Button>
          </div>
        </form>
      </Modal>

      {/* Update Stock Modal */}
      <Modal
        isOpen={Boolean(restockItem)}
        onClose={() => setRestockItem(null)}
        title={`Update Stock — ${restockItem?.medicineName || ''}`}
      >
        <form onSubmit={handleSaveRestock} className="space-y-4">
          <Input
            label={`New Quantity (${restockItem?.unit || 'units'})`}
            type="number"
            min="0"
            required
            value={newStockValue}
            onChange={(e) => setNewStockValue(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setRestockItem(null)}>Cancel</Button>
            <Button type="submit">Save Stock Count</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default MedicineOrders;
