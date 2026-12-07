import {Column, Entity, Index, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn,} from 'typeorm';
import { pointTransformer, type Coordinates } from '../../common/geo/point.transformer';
import { WorkforceUser } from './workforce-user.entity';

@Entity({ schema: 'workforce', name: 'workforce_user_location' })
export class WorkforceUserLocation {
  @PrimaryColumn({ type: 'integer' })
  workforceUserId: number;

  @OneToOne(() => WorkforceUser, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workforce_user_id' })
  workforceUser: WorkforceUser;

  @Index('workforce_user_location_gist', { spatial: true })
  @Column({
    type: 'geography', spatialFeatureType: 'Point', srid: 4326, transformer: pointTransformer,
  })
  location: Coordinates;

  @Index('workforce_user_location_recorded_at')
  @Column({ type: 'timestamptz' })
  recordedAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
