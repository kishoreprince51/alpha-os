# Platform Audit — GoCharting

Date: 2026-12-21.

## Official integration

- Official developer stack includes Lipi scripting, SDK, webhooks and REST/WebSocket APIs, but public endpoint schemas were not verified.
- JavaScript/TypeScript SDK: `@gocharting/chart-sdk`.
- Lipi scripts cannot call external URLs.
- Webhooks are configured through alerts, not through Lipi code.

## Capabilities

- Indicators: VERIFIED.
- Order flow/DOM/options: VERIFIED in-product.
- Chart export: PARTLY VERIFIED.
- Browser automation: RESTRICTED by terms.
- Commercial production use requires a licence.

## Classification

- API: PARTLY VERIFIED.
- SDK: VERIFIED_SDK.
- Webhook: VERIFIED_WEBHOOK.
- Browser automation: RESTRICTED.
