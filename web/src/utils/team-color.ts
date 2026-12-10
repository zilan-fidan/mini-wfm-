export function teamColor(teamId: number) {
  return `hsl(${(teamId * 137.508) % 360} 70% 40%)`;
}
