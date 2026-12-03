# Testing and Quality Assurance

[Back to README](../README.md) · [Local setup](SETUP.md)

From the backend root after installing dependencies, run the repository's `node:test` suite.

```bash
npm test
```

The command runs the [`test/*.test.js` files](../test) through the [package script](../package.json). The suite includes unit tests, tests with mocked database or provider dependencies, and HTTP contract tests served over loopback.

| Area | Examples |
| --- | --- |
| Sessions and authorization | [Session HTTP contract](../test/sessionHttpContract.test.js), [student record authorization](../test/studentRecordAuthorization.test.js), [notification socket authorization](../test/notificationSocketAuthorization.test.js) |
| Data integrity | [Section assignment](../test/sectionAssignment.test.js), [grade submission transaction](../test/gradeSubmissionTransaction.test.js), [batch score persistence](../test/scorePersistenceTransaction.test.js) |
| Academic outputs | [Formal report release](../test/parentFormalRelease.test.js), [class record export](../test/fullClassRecordExport.test.js), [monthly attendance report](../test/monthlyAttendanceReport.test.js) |
| Operational reliability | [Database read recovery](../test/dbReadRecovery.test.js), [database TLS](../test/databaseTls.test.js), [Vercel entry point](../test/vercelDeployment.test.js) |

## Real MySQL checks

The separate opt-in [local MySQL guide](LOCAL-MYSQL-RELEASE-TESTS.md) describes a guarded MySQL 8.4 container and synthetic fixture. The runner exercises selected provisioning, locking, and formal-report SQL behavior. For examples involving optional providers, use controlled local settings or test doubles.

The current documentation does not establish a fresh suite pass or a deployed acceptance result. Useful next checks include clean database bootstrap, representative writes and rollback against MySQL, and the cross-repository grade submission and approval workflow.
