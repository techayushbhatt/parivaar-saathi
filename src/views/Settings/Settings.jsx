import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import { applyAppearancePreferences } from '../../context/AppContext.jsx';
import api from '../../services/apiClient.js';
import { User, Palette, Globe, Shield, HelpCircle, UserX } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../../components/ui/Card.jsx';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import Select from '../../components/ui/Select.jsx';
import Toggle from '../../components/ui/Toggle.jsx';
import ConfirmDialog from '../../components/common/ConfirmDialog.jsx';

export const Settings = () => {
  const { currentUser, setCurrentUser, refreshUser, addToast, t } = useApp();
  const navigate = useNavigate();
  const prefs = currentUser?.preferences || {};
  const role = currentUser?.role;

  const [name, setName] = useState(currentUser?.name || '');
  const [phone, setPhone] = useState(currentUser?.phone || '');
  const [qualification, setQualification] = useState(
    currentUser?.nurseProfile?.qualification || ''
  );
  const [shiftPreference, setShiftPreference] = useState(
    currentUser?.nurseProfile?.shiftPreference || ''
  );
  const [familyName, setFamilyName] = useState(currentUser?.familyProfile?.familyName || '');
  const [city, setCity] = useState(currentUser?.familyProfile?.city || '');
  const [emergencyContactName, setEmergencyContactName] = useState(
    currentUser?.patientProfile?.emergencyContactName || ''
  );
  const [emergencyContactPhone, setEmergencyContactPhone] = useState(
    currentUser?.patientProfile?.emergencyContactPhone || ''
  );

  const [theme, setTheme] = useState(prefs.theme || 'light');
  const [fontSize, setFontSize] = useState(prefs.fontSize || 'medium');
  const [highContrast, setHighContrast] = useState(Boolean(prefs.highContrast));
  const [inAppAlerts, setInAppAlerts] = useState(prefs.inAppAlerts !== false);
  const [language, setLanguage] = useState(prefs.language || 'en-IN');
  const [timezone, setTimezone] = useState(prefs.timezone || 'Asia/Kolkata');

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [deactivatePassword, setDeactivatePassword] = useState('');
  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    applyAppearancePreferences({ theme, fontSize, highContrast });
  }, [theme, fontSize, highContrast]);

  const handleAppearanceChange = async (nextPartial) => {
    const updatedPrefs = {
      ...(currentUser?.preferences || {}),
      theme,
      fontSize,
      highContrast,
      inAppAlerts,
      language,
      timezone,
      ...nextPartial,
    };
    applyAppearancePreferences(updatedPrefs);
    setCurrentUser((prev) => (prev ? { ...prev, preferences: updatedPrefs } : prev));
    try {
      await api.patch('/users/me', { preferences: updatedPrefs });
    } catch {
      // User can still retry via Save button if offline
    }
  };

  const handleSaveProfileAndPrefs = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: name.trim(),
        phone: phone.trim(),
        preferences: {
          theme,
          fontSize,
          highContrast,
          inAppAlerts,
          language,
          timezone,
        },
      };

      if (role === 'NURSE') {
        payload.nurseProfile = { qualification, shiftPreference };
      } else if (role === 'FAMILY_MEMBER') {
        payload.familyProfile = { familyName, city };
      } else if (role === 'PATIENT') {
        payload.patientEmergencyContact = {
          emergencyContactName,
          emergencyContactPhone,
        };
      }

      await api.patch('/users/me', payload);
      await refreshUser();
      addToast('Settings and preferences saved.', 'success');
    } catch (err) {
      addToast(err.message || 'Failed to save settings', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      addToast('New password must be at least 8 characters.', 'error');
      return;
    }
    try {
      await api.post('/users/me/password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      addToast('Password changed successfully.', 'success');
    } catch (err) {
      addToast(err.message || 'Password update failed', 'error');
    }
  };

  const handleDeactivateAccount = async () => {
    if (!deactivatePassword) {
      addToast('Enter your current password to deactivate your account.', 'error');
      return;
    }
    try {
      await api.post('/users/me/deactivate', { currentPassword: deactivatePassword });
      setCurrentUser(null);
      addToast('Account deactivated. Historical records preserved.', 'info');
      navigate('/login');
    } catch (err) {
      addToast(err.message || 'Account deactivation failed', 'error');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
          {t('settings_title', 'Settings & Preferences')}
        </h1>
        <p className="text-sm text-slate-600 mt-0.5">
          {t(
            'settings_subtitle',
            'Manage your profile, accessibility options, notification settings, and account security.'
          )}
        </p>
      </div>

      <form onSubmit={handleSaveProfileAndPrefs} className="space-y-6">
        <Card>
          <CardHeader>
            <div>
              <CardTitle className="flex items-center gap-2">
                <User className="w-4 h-4 text-blue-700" />
                Profile Management
              </CardTitle>
              <CardDescription>Personal and role-specific details</CardDescription>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input label="Full Name" required value={name} onChange={(e) => setName(e.target.value)} />
            <Input label="Phone Number" value={phone} onChange={(e) => setPhone(e.target.value)} />
            <Input label="Email Address" value={currentUser?.email || ''} disabled />
            <Input label="Role" value={role || ''} disabled />

            {role === 'NURSE' && (
              <>
                <Input
                  label="Qualification"
                  value={qualification}
                  onChange={(e) => setQualification(e.target.value)}
                />
                <Input
                  label="Work Shift Preference"
                  value={shiftPreference}
                  onChange={(e) => setShiftPreference(e.target.value)}
                />
              </>
            )}

            {role === 'FAMILY_MEMBER' && (
              <>
                <Input
                  label="Family Circle Name"
                  value={familyName}
                  onChange={(e) => setFamilyName(e.target.value)}
                />
                <Input label="City" value={city} onChange={(e) => setCity(e.target.value)} />
              </>
            )}

            {role === 'PATIENT' && (
              <>
                <Input
                  label="Emergency Contact Name"
                  value={emergencyContactName}
                  onChange={(e) => setEmergencyContactName(e.target.value)}
                />
                <Input
                  label="Emergency Contact Phone"
                  value={emergencyContactPhone}
                  onChange={(e) => setEmergencyContactPhone(e.target.value)}
                />
              </>
            )}
          </CardContent>
        </Card>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette className="w-4 h-4 text-blue-700" />
                Appearance & Accessibility
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Select
                label="Theme"
                name="theme"
                value={theme}
                onChange={(e) => {
                  const val = e.target.value;
                  setTheme(val);
                  handleAppearanceChange({ theme: val });
                }}
                options={[
                  { value: 'light', label: 'Light (Clinical Default)' },
                  { value: 'dark', label: 'Dark Mode' },
                ]}
              />
              <Select
                label="Text Size"
                name="fontSize"
                value={fontSize}
                onChange={(e) => {
                  const val = e.target.value;
                  setFontSize(val);
                  handleAppearanceChange({ fontSize: val });
                }}
                options={[
                  { value: 'medium', label: 'Standard (16px)' },
                  { value: 'large', label: 'Large (17px — Recommended for Seniors)' },
                  { value: 'xl', label: 'Extra Large (19px)' },
                ]}
              />
              <Toggle
                label="High Contrast Borders"
                description="Enhances border visibility for readability"
                checked={highContrast}
                onChange={(val) => {
                  setHighContrast(val);
                  handleAppearanceChange({ highContrast: val });
                }}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Globe className="w-4 h-4 text-blue-700" />
                Notifications & Regional
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <Toggle
                label="In-App Care Alerts"
                description="Show medication, appointment, and inventory notifications"
                checked={inAppAlerts}
                onChange={setInAppAlerts}
              />
              <Select
                label="Language"
                name="language"
                value={language}
                onChange={(e) => {
                  const val = e.target.value;
                  setLanguage(val);
                  handleAppearanceChange({ language: val });
                }}
                options={[
                  { value: 'en-IN', label: 'English (India)' },
                  { value: 'hi-IN', label: 'हिन्दी (Hindi)' },
                ]}
              />
              <Select
                label="Time Zone"
                value={timezone}
                onChange={(e) => setTimezone(e.target.value)}
                options={[
                  { value: 'Asia/Kolkata', label: 'IST (Asia/Kolkata)' },
                  { value: 'UTC', label: 'UTC' },
                ]}
              />
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving Preferences...' : 'Save Settings & Preferences'}
          </Button>
        </div>
      </form>

      {/* Security / Password */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-blue-700" />
            Security & Privacy — Change Password
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
            <Input
              label="Current Password"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
            />
            <Input
              label="New Password (min 8 chars)"
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Enter new password (min. 8 characters)"
            />
            <Button type="submit" variant="secondary">
              Update Password
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Account Management */}
      <Card className="border-rose-200">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-rose-800">
            <UserX className="w-4 h-4 text-rose-700" />
            Account Management — Deactivate Account
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-slate-600">
            Deactivating your account signs you out and revokes login access while preserving all
            historical medication, care task, and audit records safely.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <Input
              label="Confirm Current Password"
              type="password"
              value={deactivatePassword}
              onChange={(e) => setDeactivatePassword(e.target.value)}
              placeholder="Enter current password"
            />
            <Button
              type="button"
              variant="danger"
              onClick={() => {
                if (!deactivatePassword) {
                  addToast('Please enter your current password first.', 'error');
                  return;
                }
                setShowDeactivateConfirm(true);
              }}
            >
              Deactivate Account
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Support & Academic Disclaimer */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-blue-700" />
            Support & Academic Prototype Information
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs text-slate-600 space-y-1.5">
          <p>
            <strong>Parivaar Saathi</strong> is an MCA academic prototype demonstrating role-based
            family caregiving coordination using synthetic data only.
          </p>
          <p>
            It is not a certified medical device or HIPAA/DISHA-audited clinical platform. Real
            patient deployment would require clinical safety review, encrypted cloud storage,
            multi-factor authentication, and regulatory compliance verification.
          </p>
        </CardContent>
      </Card>

      <ConfirmDialog
        isOpen={showDeactivateConfirm}
        onClose={() => setShowDeactivateConfirm(false)}
        onConfirm={handleDeactivateAccount}
        title="Deactivate Your Account?"
        message="You will be signed out immediately and will not be able to log back in with this account. All care history and audit logs will be preserved."
        confirmLabel="Yes, Deactivate"
      />
    </div>
  );
};

export default Settings;
