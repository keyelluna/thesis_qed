# Database Design

[Back to README](../README.md) · [Local setup](SETUP.md)

The backend uses MySQL through a shared `mysql2` pool and handwritten SQL. The relationships below are supported by source queries and checked-in DDL. They describe application relationships. Production foreign-key definitions still need confirmation. `SUBJECT_SECTION` represents the table named `subject-section`. [Pool](../config/db.js) · [Test schema](../scripts/testing/mysql/schema.sql)

```mermaid
erDiagram
    QED_AUTHENTICATION ||..o| PARENT_TABLE : has_profile
    PARENT_TABLE ||--o{ PARENT_STUDENT : links_through
    ELEM_STUDENTS ||--o{ PARENT_STUDENT : is_linked_through
    SCHOOL_YEAR ||..o{ GRADING_PERIODS : contains
    SCHOOL_YEAR ||..o{ SUBJECT_SECTION : offers
    SUBJECT_SECTION ||--o{ SUBJECT_GRADE_TEMPLATE_PERIODS : uses
    GRADING_PERIODS ||--o{ SUBJECT_GRADE_TEMPLATE_PERIODS : scopes
    SUBJECT_GRADE_TEMPLATES ||..o{ SUBJECT_GRADE_TEMPLATE_PERIODS : supplies_version
    ELEM_STUDENTS ||--o{ PRINCIPAL_GRADE_APPROVALS : receives
    GRADING_PERIODS ||--o{ PRINCIPAL_GRADE_APPROVALS : scopes
```

| Area | Data model |
| --- | --- |
| Identity and relationships | `qed_authentication` stores account identity. Role profiles use `user_id`, and `parent_student` links parent profile IDs to student IDs. |
| Academic organization | `school_year`, `grading_periods`, `classes`, `grade_level_sections`, and `subject-section` connect students and teachers to academic records. |
| Grade records | `grade_items` and `grade_scores` hold assessment data. Computed grade tables support reporting. Submission history, visibility, and approvals record the steps toward formal release. |
| Attendance and development | `advisory_attendance_records`, `student_transfer_ins`, `student_dropout_events`, and `holistic_ratings` track participation and development over time. |

The checked-in DDL includes composite keys for parent–student links, grade approvals per student and period, template versions pinned per subject section and period, and transfer-ins per student and school year. [Test keys](../scripts/testing/mysql/schema.sql) · [Approvals SQL](../scripts/2026-11-11-principal-grade-approvals.sql) · [Template versions SQL](../scripts/2026-10-05-grade-template-versions.sql) · [Transfer-ins SQL](../scripts/2026-10-27-student-transfer-ins.sql)

## Connections and integrity

- The pool bounds connection acquisition, sets session time to UTC+08:00, and retries qualifying disconnected reads once. Transaction-owning code handles writes and releases its connections. [Pool](../config/db.js) · [Reliability helpers](../src/operations/databaseReliability.js)
- Placement uses row locks and checks that all selected records are eligible. Grade submission uses a transaction and version checks. Principal approval verifies the current snapshot before writing. [Placement](../src/services/studentPlacement.service.js) · [Submission](../src/modules/shared/grades/gradeSubmissionTransaction.service.js) · [Approvals](../src/modules/principal/Gradesheets/gradeApproval.controller.js)
- The dated SQL files are incremental changes. The guarded test schema covers selected tables and workflows. A clean application install still requires an approved full baseline, migration order, and synthetic seed data. [SQL scripts](../scripts) · [Fixture guide](LOCAL-MYSQL-RELEASE-TESTS.md)
