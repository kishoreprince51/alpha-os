/**
 * Structured logging with correlation IDs for request tracing.
 *
 * Generates a unique correlation ID per request and provides structured
 * JSON log output with consistent fields for observability.
 */
import crypto from "node:crypto";

export interface LogContext {
  correlationId: string;
  component?: string;
  action?: string;
  userId?: string;
  [key: string]: unknown;
}

export function generateCorrelationId(): string {
  return crypto.randomUUID();
}

export function createLogger(component: string) {
  return {
    info(message: string, context?: Partial<LogContext>) {
      const entry = {
        level: "info",
        timestamp: new Date().toISOString(),
        component,
        correlationId: context?.correlationId ?? generateCorrelationId(),
        message,
        ...context,
      };
      console.log(JSON.stringify(entry));
    },
    warn(message: string, context?: Partial<LogContext>) {
      const entry = {
        level: "warn",
        timestamp: new Date().toISOString(),
        component,
        correlationId: context?.correlationId ?? generateCorrelationId(),
        message,
        ...context,
      };
      console.warn(JSON.stringify(entry));
    },
    error(message: string, context?: Partial<LogContext> & { error?: unknown }) {
      const entry = {
        level: "error",
        timestamp: new Date().toISOString(),
        component,
        correlationId: context?.correlationId ?? generateCorrelationId(),
        message,
        error: context?.error instanceof Error ? { message: context.error.message, stack: context.error.stack } : context?.error,
        ...context,
      };
      console.error(JSON.stringify(entry));
    },
    debug(message: string, context?: Partial<LogContext>) {
      if (process.env.LOG_LEVEL === "debug") {
        const entry = {
          level: "debug",
          timestamp: new Date().toISOString(),
          component,
          correlationId: context?.correlationId ?? generateCorrelationId(),
          message,
          ...context,
        };
        console.log(JSON.stringify(entry));
      }
    },
  };
}

export const logger = createLogger("alpha-os");