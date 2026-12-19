# Patient identification-document access

Patient identity documents are stored in the private `patient-documents` Appwrite bucket and referenced by `patients.identificationDocumentId`. The legacy `identificationDocumentUrl` field is not used.

The admin viewer endpoint is:
`GET /api/admin/patients/[patientId]/identification-document`

Controls:
- Calls `requireAdmin()` inside the route before reading patient metadata or accessing Storage. The broader patient-directory permission is not sufficient.
- Resolves the Appwrite file ID from the patient row; it does not accept a file ID from the browser.
- Allows only PDF, JPEG and PNG with a 10 MB maximum.
- Uses a static, non-identifying download filename.
- Streams with inline Content-Disposition, the verified Content-Type, nosniff, CSP sandbox, same-origin resource policy and private no-store/no-cache headers.
- Writes an audit event containing actor ID, patient row ID and action only. If the audit write fails, the file is not returned.
- Never logs the patient name, email, phone, identification number, original filename or file contents.

The route does not create public Appwrite file permissions or file tokens. No production records, files, bucket settings or table schema were changed by this implementation.
