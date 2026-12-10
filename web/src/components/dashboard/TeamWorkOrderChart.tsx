import { Flex, Progress } from 'antd';
import { Link } from 'react-router';
import { palette } from '../../theme/theme';
import type { DashboardSummary } from '../../types/dashboard-summary';

export default function TeamWorkOrderChart({ teams }: { teams: DashboardSummary['byTeam'] }) {
  const max = Math.max(1, ...teams.map((team) => Math.max(team.openWorkOrders, team.overdueWorkOrders)));

  return (
    <Flex vertical gap={16}>
      <div className="wchart__legend">
        <span><i style={{ background: palette.chartB }} /> Açık</span>
        <span><i className="dashboard-overdue-swatch" /> Geciken</span>
      </div>
      <Flex vertical gap={16} className="team-order-chart">
        {teams.map(({ teamId, teamName, openWorkOrders, overdueWorkOrders }) => (
          <div key={teamId}>
            <Link to={`/teams/${teamId}`} className="team-status__name">{teamName}</Link>
            <div role="img" aria-label={`${teamName}: ${openWorkOrders} açık, ${overdueWorkOrders} geciken iş emri`}>
              <div className="team-order-chart__bar" aria-hidden="true">
                <Progress percent={openWorkOrders / max * 100} showInfo={false} strokeColor={palette.chartB} size="small" />
                <span>{openWorkOrders}</span>
              </div>
              <div className="team-order-chart__bar" aria-hidden="true">
                <Progress percent={overdueWorkOrders / max * 100} showInfo={false} strokeColor="var(--dashboard-overdue-color)" size="small" />
                <span>{overdueWorkOrders}</span>
              </div>
            </div>
          </div>
        ))}
      </Flex>
    </Flex>
  );
}
