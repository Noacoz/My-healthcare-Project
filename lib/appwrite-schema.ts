export type AppwriteColumnMetadata = {
  type?: string;
  format?: string;
};

/**
 * Appwrite TablesDB enum columns are returned as type="string", format="enum".
 * Keep the enum format check explicit so schema guards accept the SDK's real
 * metadata shape instead of rejecting a valid provisioned enum column.
 */
export function matchesAppwriteColumnType(
  column: AppwriteColumnMetadata,
  expectedType: string,
): boolean {
  if (expectedType === "enum") {
    return column.type === "enum" || column.format === "enum";
  }

  return column.type === expectedType;
}
