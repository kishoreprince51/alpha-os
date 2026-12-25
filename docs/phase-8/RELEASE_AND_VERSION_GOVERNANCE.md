# Release and Version Governance — Alpha OS

**Date:** December 25, 2026

## Overview

Release and version tracking for Alpha OS application, schema, API, agent config, evaluation datasets, and model configurations.

## API

- `GET /api/ops/release` — Returns version info, release history, system info, known issues
- `POST /api/ops/release` — Record a release (action=record_release)

## Version Tracking

- Application version (from package.json)
- Schema version (migration count)
- API version (v1)
- Agent config version
- Evaluation dataset version (v1)
- Model config version

## Release History

Stored in AuditLog with action prefix "RELEASE:". Includes version, notes, timestamp, actor.

## System Info

- Node version
- Platform
- Architecture
- Process uptime

## Known Issues

Tracked in the release API response. Currently:
- LLM provider not configured
- Log rotation not implemented
- Cost/resource monitoring partially implemented
- Backup scheduling not integrated

## Remaining Work

- Database migration upgrade/rollback testing not implemented
- API versioning and deprecation policy not documented
- Release notes generation not automated
- Rollback compatibility testing not implemented