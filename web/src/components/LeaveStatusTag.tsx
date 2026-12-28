import { Tag } from 'antd';
import { LEAVE_STATUSES, type LeaveStatus } from '../api/leaves.api';

const statusColors: Record<LeaveStatus, string> = {
  PENDING: 'gold', APPROVED: 'green', REJECTED: 'red', CANCELLED: 'default', EXPIRED: 'default',
};

export default function LeaveStatusTag({ status }: { status: LeaveStatus }) {
  return <Tag color={statusColors[status]}>{LEAVE_STATUSES[status]}</Tag>;
}
