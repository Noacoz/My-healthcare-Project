export type IntelligenceChartCell = { label: string; value: number; color?: string };
export type AppointmentIntelligenceResult = {
  statusDataByRange: Record<number, IntelligenceChartCell[]>;
  trendDataByRange: Record<number, IntelligenceChartCell[]>;
};
export type PatientIntelligenceResult = { trendDataByRange: Record<number, IntelligenceChartCell[]> };
export function suppressSmallCells(rows: IntelligenceChartCell[], minimum?: number, otherLabel?: string): IntelligenceChartCell[];
export function createAppointmentIntelligenceAccumulator(referenceDate?: Date): {
  add(row: Record<string, unknown>): void;
  finish(): AppointmentIntelligenceResult;
};
export function createPatientRegistrationIntelligenceAccumulator(referenceDate?: Date): {
  add(row: Record<string, unknown>): void;
  finish(): PatientIntelligenceResult;
};
