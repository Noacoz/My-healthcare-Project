import assert from "node:assert/strict";

import { getTenantDatePickerFormat, getTenantIntlLocale } from "../lib/tenant-locale.mjs";

assert.equal(getTenantIntlLocale("en", false), undefined);
assert.equal(getTenantIntlLocale("en", true), "en-KE");
assert.equal(getTenantIntlLocale("sw", true), "sw-KE");
assert.equal(getTenantDatePickerFormat("en", false), "MM/dd/yyyy");
assert.equal(getTenantDatePickerFormat("sw", false), "MM/dd/yyyy");
assert.equal(getTenantDatePickerFormat("en", true), "dd/MM/yyyy");
assert.equal(getTenantDatePickerFormat("sw", true), "dd/MM/yyyy");

console.log("Tenant locale defaults and date formatting passed.");
