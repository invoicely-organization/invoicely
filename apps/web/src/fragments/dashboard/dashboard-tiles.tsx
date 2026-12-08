import { GetDashboard200CompaniesItemsItemState } from '../../services/generated/model';
import type { Dashboard, DashboardFilter, DashboardState } from '../../services/companies';
import { KpiTile, KpiTiles } from '../../components/kpi-tile';
import { t } from '../../i18n/t';

// The three states in the order of the contract (red, yellow, green). From the generated client, not from
// @invoicely/shared: its schemas would bring zod into the file of the dashboard (ADR-001 §15).
const DASHBOARD_STATES = Object.values(GetDashboard200CompaniesItemsItemState);

// The tile of the filter is pressed; after "Виж всички (N)" (the red and the yellow ones) both of their tiles are.
export function isPressed(filter: DashboardFilter | undefined, state: DashboardState): boolean {
  return filter === state || (filter === 'red_yellow' && state !== 'green');
}

interface DashboardTilesProps {
  readonly counts: Dashboard['counts'];
  readonly filter: DashboardFilter | undefined;
  readonly onFilter: (state: DashboardState) => void;
}

// К1, К21, К24: three tiles of one size in one row, „Спешно“, „Има работа“, „Наред“ (A1-tablo.png, the three tiles; the
// words of the task, not „Уредени“, „Чакат мен“, „С проблем“): the label, the number and the line under it. „Спешно“
// over 0 is the hot (orange) tile; at 0 it is white as the others. A click filters the list; the tile of the filter is
// pressed and a second click on it removes the filter (the screen decides, onFilter); the filter of "Виж всички (N)"
// presses „Спешно“ and „Има работа“, so the list is never filtered without a pressed tile.
export function DashboardTiles({ counts, filter, onFilter }: DashboardTilesProps) {
  return (
    <KpiTiles aria-label={t('dashboard.tilesLabel')}>
      {DASHBOARD_STATES.map((state) => (
        <KpiTile
          key={state}
          label={t(`dashboard.tiles.${state}.label`)}
          value={counts[state]}
          description={t(`dashboard.tiles.${state}.line`, { total: counts.total })}
          variant={state === 'red' && counts.red > 0 ? 'hot' : 'default'}
          pressed={isPressed(filter, state)}
          onClick={() => onFilter(state)}
        />
      ))}
    </KpiTiles>
  );
}
