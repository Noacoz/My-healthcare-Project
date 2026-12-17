export type VitalMeasurements = {
  systolicMmHg?: number;
  diastolicMmHg?: number;
  heartRateBpm?: number;
  respiratoryRatePerMinute?: number;
  oxygenSaturationPercent?: number;
  temperatureTenthsC?: number;
  weightGrams?: number;
  heightMillimetres?: number;
};

export function validateVitalMeasurementCombination(
  values: VitalMeasurements,
): { valid: true } | { valid: false; reason: string } {
  const hasSystolic = values.systolicMmHg !== undefined;
  const hasDiastolic = values.diastolicMmHg !== undefined;

  if (hasSystolic !== hasDiastolic) {
    return {
      valid: false,
      reason: "Enter both systolic and diastolic blood pressure values.",
    };
  }

  if (
    hasSystolic &&
    hasDiastolic &&
    Number(values.diastolicMmHg) >= Number(values.systolicMmHg)
  ) {
    return {
      valid: false,
      reason: "Diastolic blood pressure must be lower than systolic blood pressure.",
    };
  }

  const hasMeasurement = [
    values.systolicMmHg,
    values.diastolicMmHg,
    values.heartRateBpm,
    values.respiratoryRatePerMinute,
    values.oxygenSaturationPercent,
    values.temperatureTenthsC,
    values.weightGrams,
    values.heightMillimetres,
  ].some((value) => value !== undefined);

  if (!hasMeasurement) {
    return {
      valid: false,
      reason: "Enter at least one vital sign or body measurement.",
    };
  }

  return { valid: true };
}
