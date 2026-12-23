# API Anything Authentication Report

Date: 2026-12-21.

## Observed authentication model

- API Anything stores website sessions locally.
- It imports browser cookies or signs in through a window.
- Credentials stay on the local machine.
- Shared catalog operations do not include private session data.

## Alpha OS rule

Authenticated operations must remain local. They must not be shared without owner approval.
