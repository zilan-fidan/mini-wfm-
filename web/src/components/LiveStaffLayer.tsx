import { useMemo } from 'react';
import { divIcon } from 'leaflet';
import { Marker, Tooltip } from 'react-leaflet';
import type { StaffLocation } from '../api/staff-locations.api';
import { teamColor } from '../utils/team-color';

function StaffMarker({ staff, now }: { staff: StaffLocation; now: number }) {
  const { firstname, lastname, location, recordedAt, team } = staff;
  const ageMs = Math.max(0, now - Date.parse(recordedAt));
  const minutes = Math.floor(ageMs / 60_000);
  const ageLabel = minutes === 0 ? 'Az önce' : `${minutes} dk önce`;
  const fullName = `${firstname} ${lastname}`;
  const initials = [firstname, lastname]
    .map((name) => (Array.from(name.trim())[0] ?? '').toLocaleUpperCase('tr-TR'))
    .join('');
  const stale = ageMs > 3 * 60_000;
  const color = stale ? '#64748b' : team ? teamColor(team.id) : '#4338ca';
  const icon = useMemo(() => {
    const label = document.createElement('span');
    label.textContent = initials;
    label.style.backgroundColor = color;
    return divIcon({ className: 'staff-map-pin', html: label, iconSize: [32, 32], iconAnchor: [16, 16] });
  }, [color, initials]);

  return (
    <Marker position={[location.lat, location.lng]} icon={icon} title={fullName} zIndexOffset={300}>
      <Tooltip direction="top" offset={[0, -16]}>
        <div className="staff-map-tooltip">
          <strong>{fullName}</strong>
          <span>{team?.name ?? 'Ekipsiz'}</span>
          <span>{ageLabel}</span>
        </div>
      </Tooltip>
    </Marker>
  );
}

export default function LiveStaffLayer({ staff, now }: { staff: StaffLocation[]; now: number }) {
  return staff.map((person) => <StaffMarker key={person.id} staff={person} now={now} />);
}
