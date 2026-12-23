import assert from "node:assert/strict";

import { replaceTenantBrand } from "../lib/tenant-brand-copy.mjs";

const copy = {
  footer: "CarePulse · Secure access",
  nested: { note: "CarePulse will not ask for codes." },
  options: ["CarePulse portal", "Another option"],
};
assert.deepEqual(replaceTenantBrand(copy, "CarePulse"), copy);
const replaced = replaceTenantBrand(copy, "Example Clinic");
assert.equal(replaced.footer, "Example Clinic · Secure access");
assert.equal(replaced.nested.note, "Example Clinic will not ask for codes.");
assert.equal(replaced.options[0], "Example Clinic portal");
assert.equal(replaced.options[1], "Another option");

console.log("Auth copy tenant brand replacement passed.");
