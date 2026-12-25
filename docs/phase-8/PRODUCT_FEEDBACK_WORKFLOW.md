# Product Feedback Workflow — Alpha OS

**Date:** December 25, 2026

## Overview

Product feedback and issue management system with statuses, categories, priority, and audit trail.

## API

- `GET /api/ops/feedback` — List feedback items (filterable by status, category)
- `POST /api/ops/feedback` — Submit feedback or update status

## Feedback Statuses

- NEW — Just submitted
- TRIAGED — Reviewed and categorized
- ACCEPTED — Approved for work
- IN_PROGRESS — Being addressed
- BLOCKED — Cannot proceed
- RESOLVED — Fixed
- REJECTED — Not accepted
- VERIFIED — Fix verified

## Feedback Categories

- BUG — Software defect
- FEATURE — Feature request
- AI_OUTPUT — Incorrect AI output
- FINANCIAL — Financial discrepancy
- WORKFLOW — Broken workflow
- PERFORMANCE — Performance issue
- OTHER — Other

## Priority Levels

- CRITICAL — Immediate attention
- HIGH — Important
- MEDIUM — Normal
- LOW — Nice to have

## Workflow

1. User submits feedback (POST action=submit)
2. Owner reviews and triages (POST action=update_status)
3. Owner assigns priority and category
4. Work is tracked through statuses
5. Resolution recorded with evidence
6. Issue closed as VERIFIED

## Audit Trail

All feedback actions are logged to AuditLog with:
- Action (FEEDBACK:category:priority)
- Entity (feedback)
- Summary
- Details (JSON with title, description, category, priority, status)
- Actor
- Timestamp

## Remaining Work

- File attachment support not implemented
- Email notification on status change not implemented
- Integration with GitHub issues not implemented