export const MINIMUM_CELL_SIZE: 5;
export const ADMIN_INTELLIGENCE_RANGE_MONTHS: 12;
export type IntelligenceCell = {
  key?: string;
  label: string;
  value: number | null;
  suppressed: boolean;
};
export function suppressSmallCells(
  cells: Array<{ key?: string; label: string; value: number }>,
  minimumCellSize?: number,
): IntelligenceCell[];
export function aggregateAppointmentStatus(
  rows: Array<{ status?: string }>,
  minimumCellSize?: number,
): IntelligenceCell[];
export function aggregateMonthlyCounts(
  rows: Array<Record<string, string | Date | undefined>>,
  field: string,
  months?: number,
  referenceDate?: Date,
  minimumCellSize?: number,
): IntelligenceCell[];
