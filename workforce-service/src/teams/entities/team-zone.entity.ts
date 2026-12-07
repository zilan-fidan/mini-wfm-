import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne,PrimaryGeneratedColumn, UpdateDateColumn,} from 'typeorm';
import type { Polygon } from 'typeorm';
import { Team } from './team.entity';

@Entity({ schema: 'workforce', name: 'team_zone' })
@Index('team_zone_area_geometry_gist', { synchronize: false })
export class TeamZone {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'integer', unique: true })
  teamId: number;

  @ManyToOne(() => Team, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'team_id' })
  team: Team;

  @Index('team_zone_area_gist', { spatial: true })
  @Column({ type: 'geography', spatialFeatureType: 'Polygon', srid: 4326 })
  area: Polygon;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
