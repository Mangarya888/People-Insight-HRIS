export type QueueDomain = 'engine' | 'leave' | 'overtime' | 'correction' | 'history';

export interface ReviewModalState {
  domain: QueueDomain;
  id: string;
  stepId?: string;
  employeeName: string;
  decision: 'approved' | 'returned' | 'rejected';
}
