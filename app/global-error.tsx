"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string };
}) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#131619",
          color: "#e8e9e9",
          fontFamily: "Arial, sans-serif",
        }}
      >
        <main
          role="alert"
          style={{
            width: "min(92vw, 32rem)",
            padding: "2rem",
            border: "1px solid #363a3d",
            borderRadius: "1rem",
            background: "#1a1d21",
            textAlign: "center",
          }}
        >
          <p style={{ color: "#24ae7c", fontWeight: 700 }}>CarePulse</p>
          <h1 style={{ marginBottom: "0.75rem", fontSize: "1.5rem" }}>
            Something went wrong
          </h1>
          <p style={{ marginBottom: "1.5rem", color: "#abb8c4", lineHeight: 1.6 }}>
            CarePulse could not load this page. Your information has not been
            included in this error message.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              border: 0,
              borderRadius: "0.65rem",
              padding: "0.75rem 1.1rem",
              background: "#24ae7c",
              color: "#07130f",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Reload CarePulse
          </button>
        </main>
      </body>
    </html>
  );
}
