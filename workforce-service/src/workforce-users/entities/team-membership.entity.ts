import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity({ schema: 'workforce', name: 'team_membership' })
export class TeamMembership {
  @PrimaryGeneratedColumn({ type: 'bigint' })
  id: string;

  @Column({ type: 'int' })
  workforceUserId: number;

  @Column({ type: 'int' })
  teamId: number;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;
}
