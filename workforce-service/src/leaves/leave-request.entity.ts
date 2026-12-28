import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { LeaveStatus } from './leave-status';

export const leaveTypes = ['ANNUAL', 'SICK', 'UNPAID', 'OTHER'] as const;
export type LeaveType = typeof leaveTypes[number];

@Entity({ schema: 'workforce', name: 'leave_request' })
export class LeaveRequest {
  @PrimaryGeneratedColumn()
  id: number;

  @Column('int')
  workforceUserId: number;

  @Column({ type: 'enum', enumName: 'leave_type', enum: [...leaveTypes] })
  type: LeaveType;

  @Column('date')
  startDate: string;

  @Column('date')
  endDate: string;

  @Column('numeric', {
    precision: 4, scale: 1,
    transformer: { to: (value: number) => value, from: (value: string) => Number(value) },
  })
  workdays: number;

  @Column('varchar', { length: 500, nullable: true })
  reason: string | null;

  @Column({ type: 'enum', enumName: 'leave_status', enum: ['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED', 'EXPIRED'], default: 'PENDING' })
  status: LeaveStatus;

  @Column('int')
  createdById: number;

  @Column('int', { nullable: true })
  decidedById: number | null;

  @Column('timestamptz', { nullable: true })
  decidedAt: Date | null;

  @Column('varchar', { length: 500, nullable: true })
  decisionNote: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
