type MutableRecord = Record<string, unknown>;

function asRecord(value: unknown): MutableRecord | null {
  return value !== null && typeof value === "object"
    ? value as MutableRecord
    : null;
}

/**
 * Scrubs all request/user/custom-context material before an error event leaves
 * the app. Retain only structural exception data needed for debugging.
 */
export function scrubSentryEvent<T extends object>(event: T): T {
  const safe = event as unknown as MutableRecord;

  delete safe.user;
  delete safe.request;
  delete safe.contexts;
  delete safe.extra;
  delete safe.tags;
  delete safe.fingerprint;
  delete safe.transaction;
  delete safe.culprit;
  delete safe.sdkProcessingMetadata;
  safe.breadcrumbs = [];

  if (typeof safe.message === "string") {
    safe.message = "Redacted application error";
  }

  const logentry = asRecord(safe.logentry);
  if (logentry) {
    logentry.message = "Redacted application error";
    delete logentry.params;
  }

  const exception = asRecord(safe.exception);
  if (exception && Array.isArray(exception.values)) {
    exception.values = exception.values.map((value) => {
      const item = asRecord(value);
      if (!item) return { value: "[redacted]" };
      const result: MutableRecord = {
        type: typeof item.type === "string" ? item.type : "Error",
        value: "[redacted]",
      };
      const mechanism = asRecord(item.mechanism);
      if (mechanism && typeof mechanism.type === "string") {
        result.mechanism = { type: mechanism.type };
      }
      const stacktrace = asRecord(item.stacktrace);
      const frames = stacktrace && Array.isArray(stacktrace.frames)
        ? stacktrace.frames
        : [];
      if (frames.length > 0) {
        result.stacktrace = {
          frames: frames.map((frame) => {
            const original = asRecord(frame);
            if (!original) return {};
            return {
              ...(typeof original.filename === "string" ? { filename: original.filename } : {}),
              ...(typeof original.function === "string" ? { function: original.function } : {}),
              ...(typeof original.lineno === "number" ? { lineno: original.lineno } : {}),
              ...(typeof original.colno === "number" ? { colno: original.colno } : {}),
              ...(typeof original.in_app === "boolean" ? { in_app: original.in_app } : {}),
            };
          }),
        };
      }
      return result;
    });
  }

  return event;
}

/**
 * Sentry 11 streams spans independently. Strip all free-form descriptions and
 * attributes so URL paths, query data and custom clinical attributes never
 * leave the application in span payloads.
 */
export function scrubSentrySpan<T extends object>(span: T): T {
  const safe = span as unknown as MutableRecord;
  safe.name = typeof safe.op === "string" ? safe.op : "span";
  delete safe.description;
  delete safe.data;
  delete safe.attributes;
  delete safe.tags;
  delete safe.origin;
  return span;
}
