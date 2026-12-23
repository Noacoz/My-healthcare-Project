import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { canReleaseClinicalRead } from "../lib/clinical-audit-gate.mjs";

assert.equal(canReleaseClinicalRead(true), true);
assert.equal(canReleaseClinicalRead(false), false);
assert.equal(canReleaseClinicalRead(undefined), false);
assert.equal(canReleaseClinicalRead(null), false);
assert.equal(canReleaseClinicalRead(1), false);
assert.equal(canReleaseClinicalRead("true"), false);

const source = await readFile(new URL("../lib/actions/clinical.actions.ts", import.meta.url), "utf8");

function functionSource(name) {
  const start = source.indexOf("export async function " + name + "(");
  assert.notEqual(start, -1, "Expected server action " + name);
  const next = source.indexOf("\nexport async function ", start + 1);
  return source.slice(start, next === -1 ? source.length : next);
}

function assertAuditBeforeRead(name, readMarker) {
  const body = functionSource(name);
  const auditIndex = body.indexOf("const auditRecorded = await createCarePulseAuditEvent");
  const gateIndex = body.indexOf("if (!canReleaseClinicalRead(auditRecorded))");
  const readIndex = body.indexOf(readMarker);
  assert.ok(auditIndex >= 0, name + " must write an audit event");
  assert.ok(gateIndex > auditIndex, name + " must check the audit result");
  assert.ok(readIndex > gateIndex, name + " must not read clinical records before audit success");
  assert.ok(body.includes("return {"), name + " must fail closed with an empty result");
}

assertAuditBeforeRead("getAssignedPatientClinicalContext", "const patient = await getPatientProfile");
assertAuditBeforeRead("getPatientClinicalData", "const patient = await getPatientProfile");
assertAuditBeforeRead("getDoctorSharedMedicalRecords", "const result = await tablesDB.listRows");
assertAuditBeforeRead("getDoctorClinicalData", "const [notes, prescriptions] = await Promise.all");

const sharedInbox = functionSource("getDoctorSharedMedicalRecords");
assert.doesNotMatch(sharedInbox, /if\s*\(\s*documents\.length\s*>\s*0\s*\)/);
assert.match(sharedInbox, /action:\s*"medical_record\.shared_inbox_viewed"/);

console.log("Clinical read audit gate passed; every protected read is blocked unless the audit write returns literal true.");
