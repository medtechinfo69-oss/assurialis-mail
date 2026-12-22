export type ContactStatusValue = 'ACTIVE' | 'UNSUBSCRIBED' | 'BOUNCED' | 'COMPLAINED';
export type ContactView = {
  id: string;
  email: string;
  nom: string;
  prenom: string;
  status: ContactStatusValue;
  consentSource: string | null;
  consentAt: string | null;
  engagementScore: number;
  isRoleAddress: boolean;
  mxStatus: 'VALID' | 'INVALID' | 'UNKNOWN' | 'NOT_CHECKED';
  createdAt: string;
  updatedAt: string;
  tags: Array<{ id: string; name: string; color: string }>;
  lists?: Array<{ id: string; name: string }>;
};
export type ContactListView = { id: string; name: string; description?: string | null; contactCount?: number };
export type ContactTagView = { id: string; name: string; color: string; contactCount?: number };
