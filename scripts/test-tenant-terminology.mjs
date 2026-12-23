import assert from "node:assert/strict";

import { DEFAULT_TENANT_CONFIG } from "../lib/tenant-config-schema.mjs";
import { getTenantNavigationTerms, pluralizeTenantTerm } from "../lib/tenant-terminology.mjs";

assert.equal(pluralizeTenantTerm("Patient"), "Patients");
assert.equal(pluralizeTenantTerm("Visits"), "Visits");
assert.equal(pluralizeTenantTerm(""), "");

assert.deepEqual(getTenantNavigationTerms(DEFAULT_TENANT_CONFIG.locale.terminology), {
  patient: "Patient", patients: "Patients",
  doctor: "Doctor", doctors: "Doctors",
  department: "Department", departments: "Departments",
  appointment: "Appointment", appointments: "Appointments",
});
assert.deepEqual(getTenantNavigationTerms({
  patient: "Client", doctor: "Clinician", department: "Unit", appointment: "Visit",
}), {
  patient: "Client", patients: "Clients",
  doctor: "Clinician", doctors: "Clinicians",
  department: "Unit", departments: "Units",
  appointment: "Visit", appointments: "Visits",
});

console.log("Tenant terminology defaults and navigation labels passed.");
