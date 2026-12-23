import React, { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useApp } from '../../hooks/useApp.js';
import api from '../../services/apiClient.js';
import {
  Heart,
  Lock,
  Mail,
  User,
  Phone,
  Home,
  KeyRound,
  Pill,
  CalendarClock,
  FileCheck2,
  Users,
  BellRing,
  ShieldCheck,
  CheckCircle2,
  ArrowLeft,
} from 'lucide-react';
import Button from '../../components/ui/Button.jsx';
import Input from '../../components/ui/Input.jsx';
import { Card, CardContent } from '../../components/ui/Card.jsx';

const FEATURES = [
  {
    icon: Pill,
    title: 'Medication Management',
    description: 'Manage medication schedules and record medication administration.',
  },
  {
    icon: CalendarClock,
    title: 'Care Coordination',
    description: 'Organize daily care tasks, appointments, and schedules.',
  },
  {
    icon: FileCheck2,
    title: 'Care History & Documentation',
    description: 'Maintain medication records and supporting documentation.',
  },
  {
    icon: Users,
    title: 'Family & Nurse Collaboration',
    description: 'Keep families and nurses connected and informed.',
  },
  {
    icon: BellRing,
    title: 'Notifications & Reminders',
    description: 'Stay updated about important care activities.',
  },
];

export const Login = () => {
  const { currentUser, login, register, acceptInvite } = useApp();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('login'); // 'login' | 'register' | 'invite'
  const [forgotMode, setForgotMode] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [familyName, setFamilyName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteInfo, setInviteInfo] = useState(null);
  const [qualification, setQualification] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (otpCooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (currentUser) {
      const target = location.state?.from?.pathname || '/';
      navigate(target, { replace: true });
    }
  }, [currentUser, navigate, location]);

  const resetOtpState = () => {
    setOtp('');
    setOtpSent(false);
    setOtpVerified(false);
    setOtpCooldown(0);
  };

  const handleSendOtp = async (purpose) => {
    setErrorMessage('');
    setStatusMessage('');
    const targetEmail = email.trim();
    if (!targetEmail) {
      setErrorMessage('Please enter your email address first.');
      return;
    }
    setOtpSending(true);
    try {
      const res = await api.post(
        '/auth/send-otp',
        {
          email: targetEmail,
          purpose,
          name: name.trim() || undefined,
        },
        { skipAuthRedirect: true }
      );
      setOtpSent(true);
      setOtpVerified(false);
      setOtpCooldown(res.data?.cooldownSeconds ?? 60);
      setStatusMessage(
        res.message ||
          `A 6-digit verification OTP has been sent to ${targetEmail}. Please check your inbox.`
      );
    } catch (err) {
      setErrorMessage(err.message || 'Unable to send OTP to this email address.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyOtpClick = async (purpose) => {
    setErrorMessage('');
    setStatusMessage('');
    if (!email.trim() || otp.trim().length !== 6) {
      setErrorMessage('Enter your email address and the 6-digit OTP.');
      return;
    }
    setOtpSending(true);
    try {
      const res = await api.post(
        '/auth/verify-otp',
        {
          email: email.trim(),
          otp: otp.trim(),
          purpose,
        },
        { skipAuthRedirect: true }
      );
      setOtpVerified(true);
      setStatusMessage(res.message || 'Email verified successfully.');
    } catch (err) {
      setOtpVerified(false);
      setErrorMessage(err.message || 'Invalid or expired OTP.');
    } finally {
      setOtpSending(false);
    }
  };

  const handleVerifyInvite = async () => {
    setErrorMessage('');
    if (!inviteCode.trim()) {
      setErrorMessage('Please enter an invitation code.');
      return;
    }
    try {
      const res = await api.get(`/auth/invitations/${encodeURIComponent(inviteCode.trim())}`, {
        skipAuthRedirect: true,
      });
      setInviteInfo(res.data);
    } catch (err) {
      setInviteInfo(null);
      setErrorMessage(err.message || 'Invalid or expired invitation code.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');
    setStatusMessage('');

    if (mode === 'login' && forgotMode) {
      if (!email.trim() || otp.trim().length !== 6 || newPassword.length < 8) {
        setErrorMessage(
          'Enter your email, 6-digit reset OTP, and a new password (min. 8 characters).'
        );
        return;
      }
      setLoading(true);
      try {
        const res = await api.post(
          '/auth/forgot-password/reset',
          {
            email: email.trim(),
            otp: otp.trim(),
            newPassword,
          },
          { skipAuthRedirect: true }
        );
        setForgotMode(false);
        setNewPassword('');
        setPassword('');
        resetOtpState();
        setStatusMessage(
          res.message || 'Password reset successfully. Sign in with your new password.'
        );
      } catch (err) {
        setErrorMessage(err.message || 'Could not reset password.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'login') {
      if (!email.trim() || !password) {
        setErrorMessage('Please enter both email address and password.');
        return;
      }
      setLoading(true);
      try {
        await login(email.trim(), password);
        navigate('/', { replace: true });
      } catch (err) {
        setErrorMessage(err.message || 'Sign in failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'register') {
      if (password.length < 8) {
        setErrorMessage('Password must be at least 8 characters long.');
        return;
      }
      if (!/^\d{6}$/.test(otp.trim())) {
        setErrorMessage(
          'Please click "Send OTP" and enter the 6-digit verification code sent to your email.'
        );
        return;
      }
      setLoading(true);
      try {
        await register({
          name: name.trim(),
          email: email.trim(),
          otp: otp.trim(),
          password,
          phone: phone.trim(),
          familyName: familyName.trim() || undefined,
        });
        navigate('/', { replace: true });
      } catch (err) {
        setErrorMessage(err.message || 'Registration failed.');
      } finally {
        setLoading(false);
      }
      return;
    }

    if (mode === 'invite') {
      if (password.length < 8) {
        setErrorMessage('Password must be at least 8 characters long.');
        return;
      }
      setLoading(true);
      try {
        await acceptInvite({
          code: inviteCode.trim(),
          name: name.trim(),
          password,
          phone: phone.trim(),
          qualification: qualification.trim() || undefined,
        });
        navigate('/', { replace: true });
      } catch (err) {
        setErrorMessage(err.message || 'Could not accept invitation.');
      } finally {
        setLoading(false);
      }
    }
  };

  const authHeading =
    mode === 'login' && forgotMode
      ? {
          title: 'Reset your password',
          subtitle: 'Verify your registered email address with a 6-digit OTP.',
        }
      : mode === 'login'
      ? {
          title: 'Sign in to your workspace',
          subtitle: 'Access your role-based care portal securely.',
        }
      : mode === 'register'
      ? {
          title: 'Create your family account',
          subtitle: 'Set up a family care circle to coordinate patient care.',
        }
      : {
          title: 'Accept care invitation',
          subtitle: 'Activate your Patient or Nurse account with your invite code.',
        };

  return (
    <div className="min-h-screen bg-gradient-to-br from-hospital-50 via-white to-slate-50 flex flex-col justify-between">
      <div className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-12 flex-1 flex items-center">
        <div className="w-full flex flex-col lg:flex-row lg:items-center gap-8 lg:gap-12">
          {/* Left Section (55-60% width on desktop) — Branding & Introduction */}
          <section className="w-full lg:w-[58%] space-y-6">
            {/* Brand Lockup */}
            <div className="flex items-center gap-3">
              <div className="inline-flex items-center justify-center p-2.5 bg-blue-700 rounded-xl text-white shadow-sm">
                <Heart className="w-6 h-6 fill-white" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xl font-bold text-slate-900 tracking-tight">
                    Parivaar Saathi
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                    <ShieldCheck className="w-3 h-3" />
                    Role-Based Care Portal
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Family Healthcare & Caregiving Management System
                </p>
              </div>
            </div>

            {/* Hero Headline & Intro */}
            <div className="space-y-3 max-w-2xl">
              <h1 className="text-3xl sm:text-4xl lg:text-[2.65rem] font-bold text-slate-900 tracking-tight leading-tight">
                Better Care.{' '}
                <span className="text-blue-700">Stronger Families.</span>
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                Parivaar Saathi is a family healthcare and caregiving management platform that
                connects patients, family members, and nurses to simplify healthcare coordination
                and everyday care management.
              </p>
            </div>

            {/* Subtle Healthcare-Themed Visual Element */}
            <div className="rounded-2xl border border-blue-100 bg-white/85 backdrop-blur-sm p-4 sm:p-5 shadow-sm">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-blue-600 to-blue-800 flex items-center justify-center text-white flex-shrink-0 shadow-sm">
                    <svg
                      viewBox="0 0 32 32"
                      fill="none"
                      className="w-7 h-7"
                      aria-hidden="true"
                    >
                      <path
                        d="M5 17h5l2.5-6 4 11 3-7 2 2H27"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </div>
                  <div>
                    <div className="text-xs font-semibold uppercase tracking-wider text-blue-700">
                      Connected Care Ecosystem
                    </div>
                    <div className="text-sm font-medium text-slate-800 mt-0.5">
                      Unified coordination across Patients, Family Members, and Nurses
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 text-[11px] font-medium text-slate-600">
                  <span className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200">
                    Family
                  </span>
                  <span className="text-slate-400">↔</span>
                  <span className="px-2.5 py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-800">
                    Nurse
                  </span>
                  <span className="text-slate-400">↔</span>
                  <span className="px-2.5 py-1 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800">
                    Patient
                  </span>
                </div>
              </div>
            </div>

            {/* Feature Highlights */}
            <div className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                What You Can Do With Parivaar Saathi
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {FEATURES.map((feature) => {
                  const Icon = feature.icon;
                  return (
                    <div
                      key={feature.title}
                      className="flex items-start gap-3 p-3.5 rounded-xl bg-white/90 border border-slate-200/80 shadow-xs"
                    >
                      <div className="p-2 rounded-lg bg-blue-50 text-blue-700 flex-shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-xs sm:text-sm font-semibold text-slate-900">
                          {feature.title}
                        </h3>
                        <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                          {feature.description}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Right Section (40-45% width on desktop) — Authentication Card */}
          <section className="w-full lg:w-[42%] lg:max-w-md lg:ml-auto">
            <Card className="rounded-2xl border-slate-200/90 shadow-xl shadow-slate-200/70">
              <CardContent className="p-6 sm:p-7">
                <div className="mb-5">
                  <h2 className="text-lg font-bold text-slate-900">{authHeading.title}</h2>
                  <p className="text-xs text-slate-500 mt-0.5">{authHeading.subtitle}</p>
                </div>

                {/* Tabs */}
                <div className="flex border-b border-slate-200 mb-5">
                  {[
                    { key: 'login', label: 'Sign In' },
                    { key: 'register', label: 'Family Register' },
                    { key: 'invite', label: 'Accept Invite' },
                  ].map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => {
                        setMode(tab.key);
                        setForgotMode(false);
                        setErrorMessage('');
                        setStatusMessage('');
                        resetOtpState();
                      }}
                      className={`flex-1 pb-3 text-xs sm:text-sm font-semibold border-b-2 text-center transition-colors ${
                        mode === tab.key
                          ? 'border-blue-700 text-blue-700'
                          : 'border-transparent text-slate-500 hover:text-slate-700'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="mb-4 p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-md"
                  >
                    {errorMessage}
                  </div>
                )}

                {statusMessage && (
                  <div
                    role="status"
                    className="mb-4 p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-md flex items-start gap-2"
                  >
                    <CheckCircle2 className="w-4 h-4 flex-shrink-0 mt-0.5 text-emerald-600" />
                    <span>{statusMessage}</span>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  {mode === 'invite' && (
                    <div className="space-y-3">
                      <div className="flex items-end gap-2">
                        <Input
                          label="Invitation Code"
                          name="inviteCode"
                          autoComplete="one-time-code"
                          required
                          value={inviteCode}
                          onChange={(e) => setInviteCode(e.target.value)}
                          placeholder="Enter invitation code"
                          icon={KeyRound}
                        />
                        <Button type="button" variant="secondary" onClick={handleVerifyInvite}>
                          Verify
                        </Button>
                      </div>
                      {inviteInfo && (
                        <div className="p-2.5 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
                          Valid {inviteInfo.role.toLowerCase()} invite for{' '}
                          <strong>{inviteInfo.email}</strong>
                          {inviteInfo.familyName ? ` (${inviteInfo.familyName})` : ''}.
                        </div>
                      )}
                    </div>
                  )}

                  {(mode === 'register' || mode === 'invite') && (
                    <>
                      <Input
                        label="Full Name"
                        name="name"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Enter your full name"
                      />
                      <Input
                        label="Phone Number"
                        name="phone"
                        type="tel"
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="Enter phone number"
                        icon={Phone}
                      />
                    </>
                  )}

                  {mode === 'register' && (
                    <Input
                      label="Family Circle Name"
                      name="familyName"
                      value={familyName}
                      onChange={(e) => setFamilyName(e.target.value)}
                      placeholder="Enter family circle name"
                      icon={Home}
                      helperText="Public registration creates a Family Member account. Nurses and Patients join via invitation."
                    />
                  )}

                  {mode === 'invite' && inviteInfo?.role === 'NURSE' && (
                    <Input
                      label="Nursing Qualification"
                      name="qualification"
                      value={qualification}
                      onChange={(e) => setQualification(e.target.value)}
                      placeholder="Enter your nursing qualification"
                    />
                  )}

                  {mode !== 'invite' && (
                    <div className="space-y-3">
                      <div className={mode === 'register' || forgotMode ? 'flex items-end gap-2' : ''}>
                        <Input
                          label="Email Address"
                          name="email"
                          type="email"
                          required
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            if (otpSent || otpVerified) {
                              resetOtpState();
                            }
                          }}
                          placeholder="Enter your email address"
                          icon={Mail}
                        />
                        {(mode === 'register' || forgotMode) && (
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={otpSending || otpCooldown > 0 || !email.trim()}
                            onClick={() =>
                              handleSendOtp(forgotMode ? 'RESET_PASSWORD' : 'REGISTER')
                            }
                            className="whitespace-nowrap"
                          >
                            {otpSending
                              ? 'Sending...'
                              : otpCooldown > 0
                              ? `Resend (${otpCooldown}s)`
                              : otpSent
                              ? 'Resend OTP'
                              : 'Send OTP'}
                          </Button>
                        )}
                      </div>

                      {(mode === 'register' || forgotMode) && (
                        <div className="flex items-end gap-2">
                          <Input
                            label="Email Verification OTP"
                            name="otp"
                            autoComplete="one-time-code"
                            inputMode="numeric"
                            maxLength={6}
                            required
                            value={otp}
                            onChange={(e) => {
                              setOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                              setOtpVerified(false);
                            }}
                            placeholder="Enter 6-digit OTP from email"
                            icon={KeyRound}
                            helperText={
                              otpVerified
                                ? 'Email OTP verified.'
                                : 'We send a 6-digit code only to real, deliverable email addresses.'
                            }
                          />
                          {mode === 'register' && (
                            <Button
                              type="button"
                              variant={otpVerified ? 'primary' : 'secondary'}
                              disabled={otpSending || otp.trim().length !== 6}
                              onClick={() => handleVerifyOtpClick('REGISTER')}
                              className="whitespace-nowrap mb-[18px]"
                            >
                              {otpVerified ? 'Verified' : 'Verify'}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {mode === 'login' && forgotMode ? (
                    <>
                      <Input
                        label="New Password"
                        name="newPassword"
                        type="password"
                        required
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Create a new password (min. 8 characters)"
                        icon={Lock}
                      />
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setForgotMode(false);
                            setErrorMessage('');
                            setStatusMessage('');
                            resetOtpState();
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          Back to Sign In
                        </button>
                      </div>
                      <Button type="submit" className="w-full" disabled={loading}>
                        {loading ? 'Resetting password...' : 'Reset Password'}
                      </Button>
                    </>
                  ) : (
                    <>
                      <div>
                        <Input
                          label="Password"
                          name="password"
                          type="password"
                          required
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder={
                            mode === 'login'
                              ? 'Enter your password'
                              : 'Create a password (min. 8 characters)'
                          }
                          icon={Lock}
                        />
                        {mode === 'login' && (
                          <div className="mt-1.5 flex justify-end">
                            <button
                              type="button"
                              onClick={() => {
                                setForgotMode(true);
                                setErrorMessage('');
                                setStatusMessage('');
                                resetOtpState();
                              }}
                              className="text-xs font-medium text-blue-700 hover:underline"
                            >
                              Forgot password?
                            </button>
                          </div>
                        )}
                      </div>

                      <Button type="submit" className="w-full" disabled={loading}>
                        {loading
                          ? 'Please wait...'
                          : mode === 'login'
                          ? 'Sign In'
                          : mode === 'register'
                          ? 'Create Family Account'
                          : 'Complete Invited Setup'}
                      </Button>
                    </>
                  )}
                </form>
              </CardContent>
            </Card>
          </section>
        </div>
      </div>

      {/* Subtle Footer */}
      <footer className="w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-10 py-4 text-center lg:text-left text-xs text-slate-500">
        Parivaar Saathi · Family Healthcare &amp; Caregiving Management System
      </footer>
    </div>
  );
};

export default Login;
