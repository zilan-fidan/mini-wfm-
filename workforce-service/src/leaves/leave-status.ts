export type LeaveStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED' | 'EXPIRED';
export type LeaveAction = 'approve' | 'reject' | 'cancel' | 'expire';

export const expireLeaveTransition = { from: 'PENDING', action: 'expire', to: 'EXPIRED', roles: ['SYSTEM'] } as const;

export const leaveTransitions = [
  { from: 'PENDING', action: 'approve', to: 'APPROVED', roles: ['ADMIN'] },
  { from: 'PENDING', action: 'reject', to: 'REJECTED', roles: ['ADMIN'] },
  { from: 'PENDING', action: 'cancel', to: 'CANCELLED', roles: ['ADMIN', 'PLANNER'] },
  { from: 'APPROVED', action: 'cancel', to: 'CANCELLED', roles: ['ADMIN'] },
  expireLeaveTransition,
] satisfies { from: LeaveStatus; action: LeaveAction; to: LeaveStatus; roles: readonly string[] }[];
