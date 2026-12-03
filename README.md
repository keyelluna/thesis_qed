# QED System — Backend

![Node.js 24](https://img.shields.io/badge/Node.js-24-339933)
![Express 5](https://img.shields.io/badge/Express-5-000000)
![MySQL](https://img.shields.io/badge/MySQL-database-4479A1)

## Project Overview

QED is a school records and student progress system designed for the MSEUF-Candelaria Elementary Department. Teachers record grades, attendance, and holistic evaluations. Administrators organize enrollment and academic records, principals review school-wide performance, and parents see progress for their linked children.

This repository contains the Express API, MySQL access, and business rules. A separate React frontend provides the four user portals. [Architecture and project structure](docs/ARCHITECTURE.md)

## Key Features

- **Grades and formal reports.** Teachers record and submit grades from workbook-defined rules. The backend tracks submission history, supports principal approval of specific grade snapshots, and releases formal grades when the term has ended, visibility is enabled, and approval is current. [Grading services](src/modules/shared/grades)
- **Enrollment and attendance.** Administrators can assign multiple students in one transaction. Advisers can record attendance, track enrollment changes, and request monthly summaries. [Placement](src/services/studentPlacement.service.js) · [Attendance](src/modules/teacher/attendance)
- **Holistic progress and learning support.** The API tracks cognitive, emotional, social, and behavioral development. Linked families can access evaluations, topic reviewers, and practice activities. [Holistic monitoring](src/modules/teacher/holistic) · [Learning support](src/modules/parents/Student-Record/Academic)
- **School oversight and notifications.** Principals can review academic, examination, attendance, and holistic trends. Notifications are stored for retrieval, with Socket.IO delivery available on the long-running server. [Principal reports](src/modules/principal/Reports) · [Notifications](src/modules/notification)

## Technology Stack

| Area | Technologies |
| --- | --- |
| API and data | Node.js 24.x deployment target, Express 5, MySQL, `mysql2` |
| Authentication and messaging | bcrypt, JSON Web Tokens, Socket.IO, EmailJS |
| Workbooks and storage | Multer, SheetJS, JSZip, S3-compatible object storage |
| Learning integrations | Groq and YouTube |
| Quality assurance | `node:test`, loopback HTTP contract tests, disposable MySQL fixture |
| Companion frontend | React, TypeScript, Vite, TanStack Query |

## System Architecture

One Express application organizes endpoints into domain routers. Middleware handles request policy and session verification. Controllers coordinate SQL and reusable services for grading, enrollment, and reporting.

```mermaid
flowchart LR
    Client["React frontend"]
    API["Express API"]
    DB[(MySQL)]
    Integrations["Email, workbook storage, learning providers"]
    Client -->|HTTP and session cookie| API
    API --> DB
    API --> Integrations
    API -->|Socket.IO on long-running server| Client
```

## Database Design

School years connect grading periods, classes, and subject assignments. A parent–student join controls access to a child’s records. Grade submissions, report visibility, and principal approvals store different steps in the reporting workflow. [Schema and relationships](docs/DATABASE.md)

Related writes such as bulk placement and grade submission use transactions. Grade approvals carry a fingerprint of the reviewed snapshot, so a later change to the grades requires a new review. [Placement transaction](src/modules/admin/student-record/sectionAssignment.controller.js) · [Approval snapshots](src/modules/shared/grades/principalGradeApproval.service.js)

## API Overview

| Method and path | Purpose |
| --- | --- |
| `POST /api/auth/login` | Start a session |
| `POST /api/student/bulk-section-assignment` | Assign students to a section |
| `PUT /api/teacherGrading/:subjectSectionId/scores/batch` | Save several score edits |
| `GET /api/teacherAttendance/:classId/monthly-report` | Retrieve a monthly attendance summary |
| `GET /api/termPerformanceProgress/:studentId/term-performance` | Read scoped term results |

See [API routes and examples](docs/API.md) for access requirements, request payloads, and responses.

## Security and Authentication

Passwords are hashed with bcrypt and authenticated requests use a signed session cookie. Authorization combines role checks with record scope, including teacher assignments and linked children. The API uses an explicit browser-origin allowlist and verified TLS for hosted MySQL connections. [Session middleware](src/modules/authentication/authentication.middleware.js) · [Student access policy](src/modules/admin/student-record/studentRecord.authorization.js) · [Database TLS](src/operations/databaseTls.js)

## Testing and Quality Assurance

`npm test` runs the backend’s `node:test` suite. Tests cover authorization, grade and attendance workflows, transaction handling, workbook exports, and operational failures. A separate Docker-based MySQL fixture supports selected integration checks with synthetic data. [Test strategy and commands](docs/TESTING.md)

## Getting Started

Use Node.js 24.x and a local MySQL database initialized with the application schema. From the backend repository root, install dependencies, configure a private `.env`, and start the API.

```bash
npm ci
# Configure the local database and .env before starting.
npm start
curl http://localhost:7400/health
```

See the [local setup guide](docs/SETUP.md) for environment placeholders, database prerequisites, and frontend connection settings.

## Deployment

The project supports a long-running Node.js server and includes a separate Vercel Express configuration. The long-running server can start Socket.IO. The Vercel configuration uses HTTP reads for persisted notifications. The frontend checkout currently points its production API rewrite at Render. [Deployment configuration and verification](docs/vercel-deployment.md)

## Technical Documentation

| Guide | What it covers |
| --- | --- |
| [Architecture](docs/ARCHITECTURE.md) | Request lifecycle, modules, and design decisions |
| [API](docs/API.md) | Endpoint families, roles, and synthetic examples |
| [Database](docs/DATABASE.md) | Logical relationships, constraints, and transactions |
| [Testing](docs/TESTING.md) | Automated tests, fixture scope, and verification gaps |
| [Local setup](docs/SETUP.md) | Prerequisites, environment configuration, and health checks |
| [Deployment](docs/vercel-deployment.md) | Runtime modes, frontend routing, and release checks |

## Known Limitations and Future Improvements

- Publish the baseline schema, ordered migrations, and synthetic seed data for a reproducible local setup.
- Verify principal approval in the companion frontend and exercise the full submission-to-release workflow.
- Standardize API response shapes and maintain an OpenAPI reference.

## Contributors and Related Repositories

- **Keyel Luna** — backend contributor.
- **Ivy** — companion frontend and backend contributor, credited as recorded in the repository history.

The companion frontend is maintained in a separate repository. Its public link is pending confirmation.
