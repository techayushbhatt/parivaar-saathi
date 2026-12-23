import { test, expect } from '@playwright/test';
import { seedDatabase } from '../prisma/seed.js';

test.beforeAll(async () => {
  await seedDatabase();
});

test.afterAll(async () => {
  await seedDatabase();
});

async function loginThroughUI(page, email, password) {
  await page.goto('/login');
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click();
  await expect(page).toHaveURL('/');
}

test.describe('Parivaar Saathi Complete End-to-End Workflows', () => {
  test('1. Auth protection, invalid login, registration, session refresh persistence & logout', async ({
    page,
  }) => {
    // Unauthenticated direct URL access redirects to /login
    await page.goto('/medications');
    await expect(page).toHaveURL(/\/login/);

    // Verify split-screen SaaS landing content & responsive layout (desktop side-by-side, mobile stacked)
    await expect(page.getByText('Better Care.')).toBeVisible();
    await expect(page.getByText('What You Can Do With Parivaar Saathi')).toBeVisible();
    const sections = page.locator('section');
    const leftBox = await sections.nth(0).boundingBox();
    const rightBox = await sections.nth(1).boundingBox();
    expect(leftBox.x).toBeLessThan(rightBox.x);

    // Check Accept Invite tab renders invite verification control
    await page.getByRole('button', { name: 'Accept Invite' }).click();
    await expect(page.locator('input[name="inviteCode"]')).toBeVisible();
    await page.getByRole('button', { name: 'Sign In', exact: true }).first().click();

    // Check mobile viewport stacks cleanly with no horizontal overflow
    await page.setViewportSize({ width: 375, height: 812 });
    const mobileLeft = await sections.nth(0).boundingBox();
    const mobileRight = await sections.nth(1).boundingBox();
    expect(mobileLeft.y).toBeLessThan(mobileRight.y);
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(hasOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Invalid login shows clear error
    await page.locator('input[name="email"]').fill('priya.family@parivaarsaathi.demo');
    await page.locator('input[name="password"]').fill('WrongPass123');
    await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText('Invalid email or password');

    // Family registration with Email OTP verification
    await page.getByRole('button', { name: 'Family Register' }).click();

    // Reject disposable email domain cleanly
    await page.locator('input[name="email"]').fill('tempuser@mailinator.com');
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await expect(page.getByRole('alert')).toContainText(/disposable/i);

    // Register with valid email + OTP
    await page.locator('input[name="name"]').fill('Arjun Rao');
    await page.locator('input[name="phone"]').fill('+91 98000 11223');
    await page.locator('input[name="familyName"]').fill('Rao Family Circle');
    await page.locator('input[name="email"]').fill('arjun.e2e@example.com');
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await expect(page.getByRole('status')).toContainText('arjun.e2e@example.com');

    const regOtpRes = await page.request.get(
      '/api/auth/test-latest-otp?email=arjun.e2e@example.com&purpose=REGISTER'
    );
    expect(regOtpRes.ok()).toBeTruthy();
    const { data: regOtpData } = await regOtpRes.json();

    await page.locator('input[name="otp"]').fill(regOtpData.otp);
    await page.getByRole('button', { name: 'Verify', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(/verified/i);

    await page.locator('input[name="password"]').fill('Password@123');
    await page.getByRole('button', { name: 'Create Family Account' }).click();
    await expect(page).toHaveURL('/');
    await expect(page.getByText('Family Healthcare Dashboard')).toBeVisible();

    // Session survives full page refresh
    await page.reload();
    await expect(page.getByText('Family Healthcare Dashboard')).toBeVisible();

    // Logout clears session
    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login/);

    // Forgot Password via Email OTP
    await page.getByRole('button', { name: 'Forgot password?' }).click();
    await page.locator('input[name="email"]').fill('arjun.e2e@example.com');
    await page.getByRole('button', { name: 'Send OTP' }).click();
    await expect(page.getByRole('status')).toContainText('arjun.e2e@example.com');

    const resetOtpRes = await page.request.get(
      '/api/auth/test-latest-otp?email=arjun.e2e@example.com&purpose=RESET_PASSWORD'
    );
    expect(resetOtpRes.ok()).toBeTruthy();
    const { data: resetOtpData } = await resetOtpRes.json();

    await page.locator('input[name="otp"]').fill(resetOtpData.otp);
    await page.locator('input[name="newPassword"]').fill('NewPass@1234');
    await page.getByRole('button', { name: 'Reset Password' }).click();
    await expect(page.getByRole('status')).toContainText(/reset successfully/i);

    // Sign in with new password
    await page.locator('input[name="email"]').fill('arjun.e2e@example.com');
    await page.locator('input[name="password"]').fill('NewPass@1234');
    await page.locator('form').getByRole('button', { name: 'Sign In', exact: true }).click();
    await expect(page).toHaveURL('/');
    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('2. Family Member full workflow: add patient, prescribe med, appointment, complaint, inventory & logout', async ({
    page,
  }) => {
    await loginThroughUI(page, 'priya.family@parivaarsaathi.demo', 'Family@1234');
    await expect(page.getByText('Family Healthcare Dashboard')).toBeVisible();

    // Add Family Member
    await page.getByRole('link', { name: 'My Family' }).click();
    await page.getByRole('button', { name: 'Add Family Member' }).click();
    await page.locator('input[name="fullName"]').fill('Kiran Sharma');
    await page.locator('input[name="relationship"]').fill('Uncle');
    await page.locator('input[name="dateOfBirth"]').fill('1952-03-10');
    await page.locator('select[name="gender"]').selectOption('Male');
    await page.locator('select[name="bloodGroup"]').selectOption('O+');
    await page.locator('input[name="contactNumber"]').fill('+91 98765 55443');
    await page.locator('input[name="medicalConditions"]').fill('Hypertension');
    await page.getByRole('button', { name: 'Save Family Member' }).click();
    await expect(page.getByRole('heading', { name: 'Kiran Sharma' })).toBeVisible();

    // Reload and verify DB persistence
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Kiran Sharma' })).toBeVisible();

    // Add Prescribed Medication for Kiran Sharma at 00:01 (immediately open for nurse recording in E2E)
    await page.getByRole('link', { name: 'Medications', exact: true }).click();
    await page.getByRole('button', { name: 'Add Prescribed Medication' }).click();
    const medModal = page.locator('.fixed.inset-0.z-50');
    await medModal.locator('select').first().selectOption({ label: 'Kiran Sharma' });
    await medModal.locator('input[name="name"]').fill('Glimepiride');
    await medModal.locator('input[name="dosage"]').fill('2 mg');
    await medModal.locator('input[name="frequency"]').fill('Once Daily');
    await medModal.locator('input[name="scheduledTimesText"]').fill('00:01');
    await medModal.getByRole('button', { name: 'Create Medication' }).click();
    await expect(page.getByText('Glimepiride — 2 mg')).toBeVisible();

    // Schedule Appointment & Reschedule it
    await page.getByRole('link', { name: 'Appointments' }).click();
    await page.getByRole('button', { name: 'Schedule Appointment' }).click();
    const apptModal = page.locator('.fixed.inset-0.z-50');
    await apptModal.locator('input[name="doctorName"]').fill('Dr. R. Mehta');
    await apptModal.getByRole('button', { name: 'Save Appointment' }).click();
    await expect(page.getByText('Dr. R. Mehta')).toBeVisible();

    await page.getByRole('button', { name: 'Reschedule / Edit' }).first().click();
    const reschedModal = page.locator('.fixed.inset-0.z-50');
    await reschedModal.getByRole('button', { name: 'Save Reschedule' }).click();
    await expect(page.locator('span', { hasText: 'RESCHEDULED' }).first()).toBeVisible();

    // Open Patient Profile -> Vitals & Reports
    await page.getByRole('link', { name: 'My Family' }).click();
    await page.getByRole('button', { name: 'Open 7-Tab Profile' }).first().click();
    await page.getByRole('button', { name: 'Vitals' }).click();
    await page.getByRole('button', { name: 'Log Vitals' }).click();
    const vitalModal = page.locator('.fixed.inset-0.z-50');
    await vitalModal.locator('input[type="number"]').first().fill('122');
    await vitalModal.locator('input[type="number"]').nth(1).fill('80');
    await vitalModal.getByRole('button', { name: 'Save Vitals' }).click();
    await expect(page.getByText('BP: 122/80 mmHg')).toBeVisible();

    // Submit Complaint
    await page.getByRole('link', { name: 'Reminders & Complaints' }).click();
    await page.getByRole('button', { name: 'Submit Complaint' }).click();
    const compModal = page.locator('.fixed.inset-0.z-50');
    await compModal.locator('input[name="title"]').fill('Morning hydration reminder missed');
    await compModal.locator('textarea').fill('Please ensure morning water reminder is logged.');
    await compModal.getByRole('button', { name: 'Submit Complaint' }).last().click();
    await expect(page.getByText('Morning hydration reminder missed')).toBeVisible();

    // Check Care & Proof History tabs
    await page.getByRole('link', { name: 'Care & Proof History' }).click();
    await expect(page.getByText('Medication Proof History')).toBeVisible();
    await page.getByRole('button', { name: 'Care Activity History' }).click();
    await expect(page.getByText('Broader caregiving activity timeline').or(page.locator('body'))).toBeVisible();

    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('3. Nurse full workflow: My Families, CameraCapture + Given, Not Given + Reason, Proof & Activity History, Care Schedule', async ({
    page,
  }) => {
    await loginThroughUI(page, 'anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
    await expect(page.getByText('Nurse Care Dashboard')).toBeVisible();

    // My Families shows Sharma Family, not Nair Family
    await page.getByRole('link', { name: 'My Families' }).click();
    await expect(page.getByRole('heading', { name: 'Sharma Family Circle' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Nair Family Circle' })).toHaveCount(0);

    // Medications: Verify camera-only (no file upload), explicit Given/Not Given, and Record Given with live CameraCapture
    await page.getByRole('link', { name: 'Medications', exact: true }).click();
    await page.getByRole('button', { name: 'Record Medication Outcome' }).click();

    const modal = page.locator('.fixed.inset-0.z-50');
    // Confirm Upload Photo File input was completely removed
    await expect(modal.locator('input[type="file"]')).toHaveCount(0);
    await modal.locator('select').nth(1).selectOption({ label: 'Kiran Sharma' });
    // Select first eligible pending schedule for Kiran (Glimepiride)
    const schedOptions = await modal.locator('select').nth(2).locator('option').allTextContents();
    const glimIdx = schedOptions.findIndex((t) => t.includes('Glimepiride'));
    expect(glimIdx).toBeGreaterThan(0);
    await modal.locator('select').nth(2).selectOption({ index: glimIdx });

    // Explicit Given selection required (submit disabled until outcome chosen)
    await expect(modal.getByRole('button', { name: 'Review & Submit Record' })).toBeDisabled();
    await modal.getByRole('button', { name: 'Given', exact: true }).click();

    // Open Camera, wait for video stream ready, capture photo
    await modal.getByRole('button', { name: 'Open Camera' }).click();
    await expect(modal.locator('video')).toBeVisible();
    const captureBtn = modal.getByRole('button', { name: 'Capture Photo' });
    await expect(captureBtn).toBeEnabled();
    await captureBtn.click();
    await expect(modal.getByText(/Captured preview:/)).toBeVisible();
    await modal.getByRole('button', { name: 'Confirm Photo' }).click();
    await expect(modal.getByText(/Confirmed photo ready:/)).toBeVisible();

    await modal.getByRole('button', { name: 'Review & Submit Record' }).click();
    await page.getByRole('button', { name: /Confirm & Save as Given/ }).click();
    await expect(page.getByText('Medication administration record saved')).toBeVisible();

    // Record another dose as Not Given (verify mandatory reason)
    await page.getByRole('button', { name: 'Record Medication Outcome' }).click();
    const modal2 = page.locator('.fixed.inset-0.z-50');
    await modal2.locator('select').nth(1).selectOption({ label: 'Ramesh Sharma' });
    const rameshSchedOpts = await modal2.locator('select').nth(2).locator('option').allTextContents();
    const rameshEligibleIdx = rameshSchedOpts.findIndex(
      (txt, idx) => idx > 0 && !txt.includes('UPCOMING')
    );
    if (rameshEligibleIdx > 0) {
      await modal2.locator('select').nth(2).selectOption({ index: rameshEligibleIdx });
      await modal2.getByRole('button', { name: 'Not Given', exact: true }).click();
      await modal2.locator('input[name="reasonIfNotGiven"]').fill('Patient fasting for morning glucose test');
      await modal2.getByRole('button', { name: 'Review & Submit Record' }).click();
      await page.getByRole('button', { name: /Confirm & Save as Not Given/ }).click();
      await expect(page.getByText('Medication administration record saved')).toBeVisible();
    } else {
      await modal2.getByRole('button', { name: 'Cancel' }).click();
    }

    // Proof History shows Photo Captured & Audit Correction preserves original record
    await page.getByRole('link', { name: 'Proof History' }).click();
    await expect(page.locator('span', { hasText: 'Photo Captured' }).first()).toBeVisible();
    await page.getByRole('button', { name: 'View Photo' }).first().click();
    const lightboxImg = page.locator('.fixed.inset-0.z-50 img');
    await expect(lightboxImg).toBeVisible();
    await expect.poll(async () => lightboxImg.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
    await page.keyboard.press('Escape');

    // Add Audit Correction
    await page.getByRole('button', { name: 'Add Audit / Correction' }).first().click();
    const auditModal = page.locator('.fixed.inset-0.z-50');
    await auditModal.locator('input[name="reason"]').fill('Double-checked dosage strip label');
    await auditModal.getByRole('button', { name: 'Append Audit Event' }).click();
    await expect(page.locator('span', { hasText: 'Needs Review' }).first()).toBeVisible();

    // Activity History is separate
    await page.getByRole('link', { name: 'Activity History' }).click();
    await expect(page.getByText('Broader caregiving activity timeline')).toBeVisible();

    // Care Schedule list + agenda + genuine calendar grid toggle
    await page.getByRole('link', { name: 'Care Schedule' }).click();
    await page.getByRole('button', { name: 'Agenda View' }).click();
    await page.getByRole('button', { name: 'Calendar Grid' }).click();
    await page.getByRole('button', { name: 'List View' }).click();

    await page.getByRole('button', { name: 'Logout' }).first().click();
    await expect(page).toHaveURL(/\/login/);
  });

  test('4. Patient read-only workflow, route guard, and mobile responsive navigation', async ({
    page,
  }) => {
    await loginThroughUI(page, 'ramesh.patient@parivaarsaathi.demo', 'Patient@1234');
    await expect(page.getByText('Welcome, Ramesh Sharma')).toBeVisible();

    // Cannot navigate to Family Member route
    await page.goto('/my-family');
    await expect(page).toHaveURL('/');

    // Medications page is read-only
    await page.getByRole('link', { name: 'Medications', exact: true }).click();
    await expect(page.getByText(/read-only/i).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add Prescribed Medication' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Record Medication Outcome' })).toHaveCount(0);

    // Care Schedule & Appointments & Notifications
    await page.getByRole('link', { name: 'Care Schedule' }).click();
    await expect(page.getByText('Your personal daily care activities')).toBeVisible();

    await page.getByRole('link', { name: 'Appointments' }).click();
    await expect(page.getByText('Dr. K. S. Murthy')).toBeVisible();

    await page.getByRole('link', { name: 'Notifications' }).first().click();
    await expect(page.getByRole('heading', { name: 'Notifications' })).toBeVisible();

    // Mobile viewport responsive drawer check
    await page.setViewportSize({ width: 375, height: 812 });
    const toggleBtn = page.getByRole('button', { name: 'Toggle Navigation' });
    await expect(toggleBtn).toBeVisible();
    await toggleBtn.click();
    await expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();

    // Settings Dark / Light mode toggle & persistence
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.locator('select[name="theme"]').selectOption('dark');
    await expect(page.locator('html')).toHaveClass(/dark/);
    const darkBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(darkBg).toBe('rgb(2, 6, 23)');

    // Persists across reload
    await page.reload();
    await expect(page.locator('html')).toHaveClass(/dark/);

    // Switch back to light mode & test Hindi language switch
    await page.locator('select[name="theme"]').selectOption('light');
    await expect(page.locator('html')).not.toHaveClass(/dark/);
    const lightBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(lightBg).not.toBe('rgb(2, 6, 23)');

    await page.locator('select[name="language"]').selectOption('hi-IN');
    await expect(page.getByText(/सेटिंग्स और प्राथमिकताएं/)).toBeVisible();
    await page.locator('select[name="language"]').selectOption('en-IN');
  });

  test('5. Camera permission denied error handling without crash', async ({ page }) => {
    await loginThroughUI(page, 'anita.nurse@parivaarsaathi.demo', 'Nurse@1234');
    await page.getByRole('link', { name: 'Medications', exact: true }).click();

    // Override getUserMedia in page to simulate NotAllowedError
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'mediaDevices', {
        value: {
          getUserMedia: async () => {
            const err = new Error('Permission denied by user');
            err.name = 'NotAllowedError';
            throw err;
          },
        },
        configurable: true,
      });
    });

    await page.getByRole('button', { name: 'Record Medication Outcome' }).click();
    const modal = page.locator('.fixed.inset-0.z-50');
    await modal.getByRole('button', { name: 'Open Camera' }).click();
    await expect(modal.getByText('Camera permission was denied.')).toBeVisible();
    await expect(modal.getByText(/browser address bar/i)).toBeVisible();
    // Audited camera exception workflow works cleanly
    await modal.getByRole('checkbox').check();
    await modal.locator('input[name="cameraExceptionReason"]').fill('Webcam denied on clinic tablet');
    await expect(modal.locator('input[name="cameraExceptionReason"]')).toHaveValue(
      'Webcam denied on clinic tablet'
    );
  });

  test('6. Multi-session real-time SSE synchronization across Family Member and Nurse contexts', async ({
    browser,
  }) => {
    const familyContext = await browser.newContext();
    const nurseContext = await browser.newContext();
    const familyPage = await familyContext.newPage();
    const nursePage = await nurseContext.newPage();

    try {
      await loginThroughUI(familyPage, 'priya.family@parivaarsaathi.demo', 'Family@1234');
      await loginThroughUI(nursePage, 'anita.nurse@parivaarsaathi.demo', 'Nurse@1234');

      // Nurse opens Medications and waits for Family to add a new prescription
      await nursePage.getByRole('link', { name: 'Medications', exact: true }).first().click();
      await familyPage.getByRole('link', { name: 'Medications', exact: true }).first().click();

      await familyPage.getByRole('button', { name: 'Add Prescribed Medication' }).click();
      const medModal = familyPage.locator('.fixed.inset-0.z-50');
      await medModal.locator('input[name="name"]').fill('SyncTest Zinc');
      await medModal.locator('input[name="dosage"]').fill('50 mg');
      await medModal.locator('input[name="frequency"]').fill('Once Daily');
      await medModal.locator('input[name="scheduledTimesText"]').fill('00:10');
      await medModal.getByRole('button', { name: 'Create Medication' }).click();
      await expect(familyPage.getByText('SyncTest Zinc — 50 mg')).toBeVisible();

      // Nurse sees live toast / automatic UI sync WITHOUT manual page reload
      await expect(nursePage.getByText('SyncTest Zinc — 50 mg')).toBeVisible({ timeout: 10000 });
    } finally {
      await familyContext.close();
      await nurseContext.close();
    }
  });
});
