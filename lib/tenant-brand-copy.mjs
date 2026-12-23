export function replaceTenantBrand(value, brand) {
  if (typeof value === "string") return value.replaceAll("CarePulse", brand);
  if (Array.isArray(value)) return value.map((item) => replaceTenantBrand(item, brand));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaceTenantBrand(item, brand)]));
  }
  return value;
}
