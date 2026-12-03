# Backend Architecture

[Back to README](../README.md)

QED runs as one Express application. A separately maintained React frontend serves the admin, teacher, principal, and parent portals. In development it addresses the backend through a configured base URL. In production it calls the frontend's relative `/api` paths, which the hosting rewrite forwards to the backend. [Application bootstrap](../server.js) · [Deployment guide](vercel-deployment.md)

## Request lifecycle

```mermaid
sequenceDiagram
    participant Browser
    participant Middleware as Express middleware
    participant Route as Domain router
    participant Handler as Controller or service
    participant DB as MySQL pool
    Browser->>Middleware: Request with session cookie when required
    Middleware->>Route: Apply request policy and dispatch
    Route->>Handler: Verify session and required access
    Handler->>DB: Run a scoped query or transaction
    DB-->>Handler: Return data or error
    Handler-->>Browser: Return status and JSON or a workbook
```

The application records request diagnostics, parses cookies and bodies, enforces browser-origin policy, and attaches mutation auditing. Routers add endpoint-specific authentication and authorization. Controllers work against a shared pool and use transactions where multiple writes must succeed together. Shared services factor out rules used across workflows. [Router index](../src/routes/index.js) · [Request diagnostics](../src/operations/requestDiagnostics.js) · [Database pool](../config/db.js)

## Module map

| Layer | Paths and responsibilities |
| --- | --- |
| Bootstrap and routing | [server.js](../server.js), [socket.js](../socket.js), [src/routes](../src/routes) |
| Identity and administration | [Authentication](../src/modules/authentication), [admin](../src/modules/admin), [settings](../src/modules/settings) |
| School and family workflows | [Teacher](../src/modules/teacher), [principal](../src/modules/principal), [parents](../src/modules/parents) |
| Shared domain rules | [Grades, profiles, calendar, and audit](../src/modules/shared), [notifications](../src/modules/notification) |
| Infrastructure and services | [config](../config), [src/models](../src/models), [src/services](../src/services), [src/operations](../src/operations) |
| Verification and dependencies | [test](../test), [scripts](../scripts), [vendor](../vendor) |

## Design decisions

- **Version workbook rules by term.** Template resolution can pin a version to a subject section and term. Grading and official workbook export can then use the rules assigned to that period. [Template resolution](../src/modules/shared/grades/gradeTemplateResolution.service.js)
- **Track submission, approval, and release separately.** Submission records and history capture teacher actions. A fingerprint ties principal approval to the reviewed grade snapshot. Parent release also requires an ended term and enabled visibility. [Submission transaction](../src/modules/shared/grades/gradeSubmissionTransaction.service.js) · [Approval snapshot](../src/modules/shared/grades/principalGradeApproval.service.js) · [Release rule](../src/modules/parents/Student-Record/ProgressReport/parentReportRelease.js)
- **Protect multi-record writes.** Batch placement validates and locks the active year, target, and selected students before updating them. Provisioning commits the account before attempting email and reports delivery separately. [Student placement](../src/services/studentPlacement.service.js) · [Account provisioning](../src/modules/admin/user-record/provisionAccount.controller.js)
- **Persist notifications before delivery.** The long-running server can deliver live events through Socket.IO. The frontend can fetch stored notifications over HTTP, including when the backend runs in Vercel function mode. [Notification service](../src/modules/notification/notification.service.js)
- **Send report data in the format each client needs.** Monthly attendance returns structured results for frontend PDF generation. Official grade-workbook export returns the populated `.xlsx` from the API. [Attendance report](../src/modules/teacher/attendance/monthlyAttendanceReport.controller.js) · [Workbook controller](../src/modules/admin/subject-management/subjectGradeTemplate.controller.js)
