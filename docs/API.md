# API Reference

[Back to README](../README.md) · [Local setup](SETUP.md)

Application routes are mounted under `/api`. The two health routes live at the server root. This reference covers representative operations by domain. [Full router index](../src/routes/index.js)

## Endpoints

| Method and path | Purpose | Access |
| --- | --- | --- |
| `GET /health` | Application health | Public |
| `GET /health/database` | MySQL connectivity | Public |
| `POST /api/auth/login`, `GET /api/auth/me` | Sign in or read the current session | Public login, session for `/me` |
| `POST /api/user/addUser` | Provision an account | Administrator |
| `GET /api/student/section-assignments`, `POST /api/student/bulk-section-assignment` | Review placement or place a batch | Administrator |
| `POST /api/subject/uploadGradeTemplate/:subjectId` | Upload a workbook as multipart field `template` | Administrator |
| `GET /api/subject/exportGradeTemplateBySection/:subjectSectionId` | Export the populated official workbook for `gradingPeriodId` | Assigned teacher |
| `PUT /api/teacherGrading/:subjectSectionId/scores/batch` | Save a batch of scores | Assigned teacher |
| `POST /api/teacherGrading/:subjectSectionId/submission` | Submit subject grades | Assigned teacher |
| `GET /api/teacherAttendance/:classId/monthly-report` | Retrieve report data for `schoolYearId` and `month` (`YYYY-MM`) | Adviser of the active class |
| `GET /api/teacherHolistic/profile/:studentId` | Read a student's holistic profile | Teacher with student access |
| `GET /api/reports/examination-performance` | Read examination summaries and coverage | Principal or administrator |
| `GET /api/gradesheets/approvals`, `POST /api/gradesheets/approvals` | Read approval candidates or approve current snapshots | Active principal |
| `GET /api/termPerformanceProgress/:studentId/term-performance` | Read scoped term results | Authorized account |
| `GET /api/notification/:userId` | Read notifications | Notification owner |

## Request conventions

Protected routes use the session cookie set by login. API mutations and cookie-bearing reads also pass the [origin policy](../src/security/originPolicy.js). Controllers validate IDs, dates, enum values, and operation-specific fields. Responses may use a `success` or `status` envelope, a direct JSON object, or a file. Validation failures typically return `400`, missing sessions `401`, denied access `403`, and conflicting updates `409`. [Global error handling](../src/operations/requestDiagnostics.js)

## Examples

### Application health

```bash
curl http://localhost:7400/health
```

```json
{
  "status": "healthy",
  "service": "QED Backend"
}
```

Use `GET /health/database` to check database connectivity separately. It returns `503` if the check fails.

### Bulk section assignment

Use an administrator session and eligible synthetic student IDs in a local database. The request takes positive integer `schoolYearId`, `gradeLevelId`, and `sectionId` values, plus 1–200 distinct positive integer `studentIds`. A stale assignment can return `409`. [Placement controller](../src/modules/admin/student-record/sectionAssignment.controller.js) · [Batch validation](../src/services/studentPlacement.service.js)

```http
POST /api/student/bulk-section-assignment HTTP/1.1
Host: localhost:7400
Origin: http://localhost:5173
Cookie: token=REPLACE_WITH_LOCAL_ADMIN_SESSION
Content-Type: application/json

{"schoolYearId":1,"gradeLevelId":5,"sectionId":12,"studentIds":[101,102]}
```

Example `200 OK` response.

```json
{
  "success": true,
  "message": "2 students assigned successfully.",
  "data": {
    "assignedCount": 2,
    "schoolYear": { "id": 1, "label": "2026–2027" },
    "gradeLevel": { "id": 5, "label": "Grade 5" },
    "section": { "id": 12, "label": "Sample Section" }
  }
}
```

### Grade approvals

The approval read accepts `gradingPeriodId`, `gradeLevelId`, and optional `sectionId` as query parameters. The write accepts those fields in JSON plus a `students` array of `studentId` and `fingerprint` pairs from the read response. The write returns `approvedCount` on success or `409` when a selected snapshot changed or is ineligible. [Approval controller](../src/modules/principal/Gradesheets/gradeApproval.controller.js)
