/** Request + preset validation for the Strategy Validation Pipeline.
 *  SERVER-SIDE helpers; pure functions only. No live trading fields accepted. */

export const VALIDATION_CONFIG_FLOORS: Record<string, number> = {
  min_trades: 10,
  min_profit_factor: 1.0,
  max_drawdown_pct: 5.0,
  min_regime_samples: 5,
  paper_min_observation_days: 30,
  paper_min_trades: 10,
};

const ALLOWED_STRATEGY_ENGINES = ["SMA_CROSS", "RSI_REVERSION", "BREAKOUT_20", "SUPERTREND"];
const ALLOWED_CLASSIFICATIONS = ["VERIFIED_EOD", "VERIFIED_EXCHANGE", "TEST_ONLY", "MOCK", "UNVERIFIED"];
const FORBIDDEN_KEYS = ["live", "live_trading", "broker", "broker_credentials", "api_key", "api_secret", "access_token", "auth_token", "auto_promote", "autoPromote", "place_order", "deploy_live", "enable_live"];

export type ValidationRequest = Record<string, any>;
export type RequestValidation = { ok: boolean; errors: string[] };

function isNumeric(v: unknown): boolean {
  return typeof v === "number" && Number.isFinite(v);
}

/** Reject live-trading / credential fields anywhere in the payload (fail closed). */
function scanForbidden(obj: unknown, path = "payload", out: string[] = []): string[] {
  if (obj === null || typeof obj !== "object") return out;
  if (Array.isArray(obj)) {
    obj.forEach((v, i) => scanForbidden(v, `${path}[${i}]`, out));
    return out;
  }
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (FORBIDDEN_KEYS.some((f) => k.toLowerCase() === f.toLowerCase())) {
      out.push(`${path}.${k} is prohibited in validation requests`);
    }
    if (v && typeof v === "object") scanForbidden(v, `${path}.${k}`, out);
  }
  return out;
}

export function validateValidationRequest(body: unknown): RequestValidation {
  const errors: string[] = [];
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, errors: ["request must be a JSON object"] };
  const payload = body as ValidationRequest;
  scanForbidden(payload, "request", errors).slice(0, 5);
  const p = (payload.payload && typeof payload.payload === "object" ? payload.payload : payload) as ValidationRequest;

  const s = p.strategy;
  if (!s || typeof s !== "object") {
    errors.push("strategy object is required");
  } else {
    for (const f of ["strategy_id", "version", "purpose", "market", "instrument", "exchange", "timeframe", "entry_conditions", "exit_conditions", "position_sizing", "stop_loss", "risk_rules", "data_requirements", "engine_strategy", "params"]) {
      const v = s[f];
      if (v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0)) errors.push(`strategy.${f} is required`);
    }
    if (!Array.isArray(s.indicators) || s.indicators.length === 0) errors.push("strategy.indicators must list required indicators");
    if (!ALLOWED_STRATEGY_ENGINES.includes(String(s.engine_strategy))) errors.push(`strategy.engine_strategy must be one of ${ALLOWED_STRATEGY_ENGINES.join(", ")}`);
    if (String(s.timeframe).toUpperCase() !== "1D") errors.push("only 1D strategy timeframe is activated in Phase 3");
    if (String(s.version ?? "").toLowerCase() in { latest: true, tbd: true, na: true } as any) errors.push("strategy.version must be pinned, not 'latest'");
  }

  const ds = p.dataset;
  if (!ds || typeof ds !== "object") {
    errors.push("dataset object is required");
  } else {
    for (const f of ["provider", "exchange", "instrument", "timeframe", "classification", "provenance", "license", "data_start", "data_end"]) {
      if (!ds[f]) errors.push(`dataset.${f} is required`);
    }
    if (!ALLOWED_CLASSIFICATIONS.includes(String(ds.classification).toUpperCase())) errors.push(`dataset.classification must be one of ${ALLOWED_CLASSIFICATIONS.join(", ")}`);
  }

  if (!Array.isArray(p.bars) || p.bars.length === 0) {
    errors.push("bars array is required");
  } else {
    if (p.bars.length > 20000) errors.push("bars exceeds 20000 row limit");
    for (let i = 0; i < Math.min(5, p.bars.length); i++) {
      const b = p.bars[i];
      if (!b || typeof b !== "object" || !("ts" in b) || !("o" in b) || !("h" in b) || !("l" in b) || !("c" in b)) {
        errors.push(`bars[${i}] missing ts/o/h/l/c`);
        break;
      }
    }
  }

  const cfg = p.config;
  if (cfg !== undefined) {
    if (!cfg || typeof cfg !== "object" || Array.isArray(cfg)) {
      errors.push("config must be an object");
    } else {
      for (const [k, floor] of Object.entries(VALIDATION_CONFIG_FLOORS)) {
        if (k in cfg) {
          if (!isNumeric(cfg[k])) errors.push(`config.${k} must be numeric`);
          else if (Number(cfg[k]) < floor) errors.push(`config.${k} below hard floor ${floor}`);
        }
      }
      if ("initial_capital" in cfg && (!isNumeric(cfg.initial_capital) || Number(cfg.initial_capital) <= 0)) errors.push("config.initial_capital must be > 0");
      if ("selected_on_test_period" in cfg && cfg.selected_on_test_period === true) {
        // allowed through to the engine so the stage fails loudly, but flag it early
        errors.push("config.selected_on_test_period=true is prohibited (parameters must not be selected on the test period)");
      }
    }
  }
  return { ok: errors.length === 0, errors };
}

/** Build the TEST_ONLY preset request from the deterministic synthetic fixture.
 *  The preset can only ever exercise the engine: classification TEST_ONLY blocks
 *  paper qualification by design. */
export function buildTestOnlyPreset(fixture: { rows: { ts: string; o: number; h: number; l: number; c: number; v: number }[]; meta: Record<string, any> }, opts: { strategyKey?: string } = {}): ValidationRequest {
  const strategyKey = opts.strategyKey === "SMA_5_15_LS" ? "SMA_5_15_LS" : "BREAKOUT_10_LS";
  const strategy = strategyKey === "SMA_5_15_LS"
    ? {
        engine_strategy: "SMA_CROSS",
        params: { fast: 5, slow: 15, stop_pct: 4.0, target_pct: 0, allow_short: true },
        indicators: ["SMA_5", "SMA_15"],
        stop_loss: "4% protective stop",
        exit_conditions: "Exit on opposite SMA crossover or 4% stop loss",
      }
    : {
        engine_strategy: "BREAKOUT_20",
        params: { n: 10, stop_pct: 4.0, allow_short: true },
        indicators: ["DONCHIAN_10"],
        stop_loss: "4% protective stop",
        exit_conditions: "Exit when close crosses the opposite 10-day Donchian level or 4% stop loss",
      };
  const rows = fixture.rows;
  return {
    strategy: {
      strategy_id: strategyKey === "SMA_5_15_LS" ? "TEST-VAL-SMA-5-15-LS" : "TEST-VAL-BREAKOUT-10-LS",
      name: strategyKey === "SMA_5_15_LS" ? "Synthetic TEST_ONLY SMA 5/15 long-short fixture" : "Synthetic TEST_ONLY Donchian 10 long-short fixture",
      version: "1.0.0-testonly",
      purpose: "Exercise the 13-stage validation engine on a synthetic TEST_ONLY fixture; never genuine market evidence",
      market: "EQUITY",
      instrument: fixture.meta.instrument,
      exchange: fixture.meta.exchange,
      timeframe: "1D",
      entry_conditions: strategyKey === "SMA_5_15_LS" ? "Enter at next open after a 5/15 SMA crossover in the signal direction" : "Enter at next open when the close breaks the prior 10-day high (long) or low (short)",
      exit_conditions: strategy.exit_conditions,
      position_sizing: "Risk-based sizing at 0.5% capital risk per trade under the central Risk Manager; one position at a time; no leverage above the central limit",
      stop_loss: strategy.stop_loss,
      risk_rules: "Owner-assigned capital is the absolute limit; central Risk Manager approves every order; no agent may increase capital",
      indicators: strategy.indicators,
      data_requirements: "Daily OHLCV bars, strictly increasing timestamps, >= 250 bars",
      engine_strategy: strategy.engine_strategy,
      params: strategy.params,
      uses_ml: false,
    },
    dataset: {
      dataset_id: fixture.meta.dataset_id,
      provider: fixture.meta.provider,
      exchange: fixture.meta.exchange,
      instrument: fixture.meta.instrument,
      timeframe: fixture.meta.timeframe,
      classification: "TEST_ONLY",
      provenance: fixture.meta.provenance,
      license: fixture.meta.license,
      data_start: rows[0]?.ts,
      data_end: rows[rows.length - 1]?.ts,
      instrument_type: "INDEX",
    },
    bars: rows,
    config: {
      min_trades: 10,
      min_regime_samples: 5,
      folds: 3,
      train_split_pct: 70.0,
      seed: 7,
      initial_capital: 100000,
    },
  };
}
