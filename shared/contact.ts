export const CONTACT_DESTINATION_EMAIL = 'ayushraj20062007@gmail.com';

export const CONTACT_CATEGORIES = [
  'General Inquiry',
  'Bug Report',
  'Feature Request',
  'Feedback',
  'Data Accuracy Issue',
  'Partnership',
  'Other',
] as const;

export type ContactCategory = (typeof CONTACT_CATEGORIES)[number];

export const CONTACT_LIMITS = {
  nameMin: 2,
  nameMax: 80,
  emailMax: 254,
  subjectMin: 3,
  subjectMax: 140,
  messageMin: 15,
  messageMax: 3000,
} as const;
