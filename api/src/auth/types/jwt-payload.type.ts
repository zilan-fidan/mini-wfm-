export type JwtPayload = {
  id: number;
  username: string;
  sessionVersion?: number;
  role: 'ADMIN' | 'PLANNER' | 'VIEWER';
};