const DICTIONARY = {
  'en-IN': {
    nav_dashboard: 'Dashboard',
    nav_my_families: 'My Families',
    nav_my_family: 'My Family',
    nav_care_team: 'Care Team / Nurse',
    nav_care_schedule: 'Care Schedule',
    nav_medications: 'Medications',
    nav_appointments: 'Appointments',
    nav_medicine_orders: 'Medicine Orders',
    nav_proof_history: 'Proof History',
    nav_activity_history: 'Activity History',
    nav_care_proof_history: 'Care & Proof History',
    nav_reminders_complaints: 'Reminders & Complaints',
    nav_messages: 'Messages',
    nav_messages_reports: 'Messages & Reports',
    nav_notifications: 'Notifications',
    nav_settings: 'Settings',
    nav_logout: 'Logout',
    settings_title: 'Settings & Preferences',
    settings_subtitle:
      'Manage your profile, accessibility options, notification settings, and account security.',
  },
  'hi-IN': {
    nav_dashboard: 'डैशबोर्ड (Dashboard)',
    nav_my_families: 'मेरे परिवार (My Families)',
    nav_my_family: 'मेरा परिवार (My Family)',
    nav_care_team: 'केयर टीम / नर्स',
    nav_care_schedule: 'देखभाल समय-सारणी',
    nav_medications: 'दवाइयाँ (Medications)',
    nav_appointments: 'डॉक्टर अपॉइंटमेंट',
    nav_medicine_orders: 'दवा स्टॉक (Inventory)',
    nav_proof_history: 'प्रूफ हिस्ट्री',
    nav_activity_history: 'गतिविधि इतिहास',
    nav_care_proof_history: 'देखभाल व प्रूफ हिस्ट्री',
    nav_reminders_complaints: 'रिमाइंडर व शिकायतें',
    nav_messages: 'संदेश (Messages)',
    nav_messages_reports: 'संदेश व रिपोर्ट्स',
    nav_notifications: 'सूचनाएं (Notifications)',
    nav_settings: 'सेटिंग्स (Settings)',
    nav_logout: 'लॉग आउट (Logout)',
    settings_title: 'सेटिंग्स और प्राथमिकताएं (Settings)',
    settings_subtitle:
      'अपनी प्रोफ़ाइल, थीम/फ़ॉन्ट, सूचना प्राथमिकताएं, और खाता सुरक्षा प्रबंधित करें।',
  },
};

export function translate(language, key, fallback = '') {
  const lang = DICTIONARY[language] ? language : 'en-IN';
  return DICTIONARY[lang]?.[key] || DICTIONARY['en-IN']?.[key] || fallback || key;
}

export default translate;

