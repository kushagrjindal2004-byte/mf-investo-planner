import { useEffect, useMemo, useRef, useState } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell, BarChart, Bar,
} from "recharts";
import { Plus, Trash2, AlertTriangle, Sparkles } from "lucide-react";

// ─── Presets & Palette ────────────────────────────────────────────────────────

const RISK_PRESETS = {
  low:        { label: "Low · Debt/Liquid",         ret: 7,  color: "#2563EB" },
  moderate:   { label: "Moderate · Hybrid",          ret: 10, color: "#16A34A" },
  high:       { label: "High · Equity",              ret: 13, color: "#D97706" },
  aggressive: { label: "Aggressive · Small/Midcap",  ret: 16, color: "#DC2626" },
};

const PALETTE = ["#16A34A", "#D97706", "#2563EB", "#DC2626", "#7C3AED", "#0891B2"];

// ─── Helpers ──────────────────────────────────────────────────────────────────

let uid = 100;
const newAsset = () => ({
  id: uid++,
  name: "New Investment",
  risk: "moderate",
  ret: 0,
  lumpsum: 0,
  monthly: 0,
  startDelay: 0,
  tenure: 0,
  stepUpEnabled: false,
  stepUpPct: 10,
  stepUpDelay: 0,
  swpEnabled: false,
  swpTriggerType: "time" as "time" | "corpus",
  swpTriggerCorpus: 0,
  swpMonthly: 0,
  swpUntilDepleted: true,
  swpYears: 0,
});

function formatIndian(n: number): string {
  if (!Number.isFinite(n)) return "";
  if (n === 0) return "0";
  const sign = n < 0 ? "-" : "";
  const [intStr, decStr] = Math.abs(n).toString().split(".");
  let formattedInt = intStr;
  if (intStr.length > 3) {
    const lastThree = intStr.slice(-3);
    const other = intStr.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
    formattedInt = `${other},${lastThree}`;
  }
  return sign + formattedInt + (decStr !== undefined ? `.${decStr}` : "");
}

function parseIndian(s: string): number {
  const n = parseFloat(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : 0;
}

function inr(n: number) {
  return "₹" + Math.round(n || 0).toLocaleString("en-IN");
}
function inrShort(n: number) {
  const v = n || 0;
  if (Math.abs(v) >= 1e7) return "₹" + (v / 1e7).toFixed(2) + " Cr";
  if (Math.abs(v) >= 1e5) return "₹" + (v / 1e5).toFixed(2) + " L";
  return inr(v);
}

// ─── Simulation ───────────────────────────────────────────────────────────────

type AssetConfig = ReturnType<typeof newAsset>;

function stepUpMonthly(a: AssetConfig, monthsSinceStart: number) {
  if (!a.stepUpEnabled || a.stepUpPct <= 0) return a.monthly;
  const yearsElapsed = Math.floor((monthsSinceStart - 1) / 12);
  const stepsApplied = Math.max(0, yearsElapsed - a.stepUpDelay);
  return a.monthly * Math.pow(1 + a.stepUpPct / 100, stepsApplied);
}

function simulateAsset(a: AssetConfig, horizonMonths: number) {
  const r = Math.pow(1 + a.ret / 100, 1 / 12) - 1;
  const start = a.startDelay * 12;
  const accEnd = start + a.tenure * 12;

  let corpus = 0, invested = 0, withdrawn = 0;
  let triggered = false, triggerMonth: number | null = null, depleted = false, depletionMonth: number | null = null;
  const series = [0], investedCum = [0], withdrawnCum = [0];

  for (let m = 1; m <= horizonMonths; m++) {
    if (!triggered) {
      const c = (m === start + 1 ? a.lumpsum : 0) + (a.monthly > 0 && m > start && m <= accEnd ? stepUpMonthly(a, m - start) : 0);
      corpus = (corpus + c) * (1 + r);
      invested += c;
    } else if (!depleted && (a.swpUntilDepleted || m <= (triggerMonth ?? 0) + a.swpYears * 12)) {
      const grown = corpus * (1 + r);
      const actualWithdrawal = Math.min(grown, a.swpMonthly);
      corpus = grown - actualWithdrawal;
      withdrawn += actualWithdrawal;
      if (corpus <= 0) { depleted = true; depletionMonth = m; corpus = 0; }
    } else if (!depleted) {
      corpus = corpus * (1 + r);
    }

    if (a.swpEnabled && !triggered) {
      if (a.swpTriggerType === "time" && m >= accEnd) { triggered = true; triggerMonth = m; }
      else if (a.swpTriggerType === "corpus" && corpus >= a.swpTriggerCorpus) { triggered = true; triggerMonth = m; }
    }
    series.push(corpus);
    investedCum.push(invested);
    withdrawnCum.push(withdrawn);
  }

  return {
    series, investedCum, withdrawnCum,
    invested, withdrawn, depletionMonth,
    maturityValue: series[Math.min(accEnd, horizonMonths)] ?? 0,
    finalValue: series[horizonMonths],
    triggerMonth,
  };
}

// ─── Styles ───────────────────────────────────────────────────────────────────

const inputStyle: React.CSSProperties = {
  width: "100%",
  background: "#FFFFFF",
  border: "1px solid #BBF7D0",
  borderRadius: 6,
  color: "#1C2A1E",
  fontSize: 13,
  padding: "6px 8px",
  fontFamily: "'IBM Plex Mono', monospace",
  outline: "none",
};

const selStyle: React.CSSProperties = {
  ...inputStyle,
  fontFamily: "system-ui",
  cursor: "pointer",
};

// ─── Sub-components ───────────────────────────────────────────────────────────

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: "block" }}>
      <span style={{ fontSize: 10.5, color: "#52645A", marginBottom: 3, display: "block" }}>
        {label}
      </span>
      {children}
    </label>
  );
}

function NumberInput({ value, onChange }: { value: number; onChange: (v: number) => void; step?: number }) {
  const [text, setText] = useState(() => formatIndian(value));
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setText(formatIndian(value));
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    let cleaned = e.target.value.replace(/[^0-9.]/g, "");
    const dot = cleaned.indexOf(".");
    if (dot !== -1) cleaned = cleaned.slice(0, dot + 1) + cleaned.slice(dot + 1).replace(/\./g, "");

    const [intPart, decPart] = cleaned.split(".");
    const formattedInt = intPart ? formatIndian(parseFloat(intPart)) : (cleaned.startsWith(".") ? "0" : "");
    setText(decPart !== undefined ? `${formattedInt}.${decPart}` : formattedInt);
    onChange(parseIndian(cleaned));
  };

  return (
    <input
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={(e) => {
        focusedRef.current = true;
        e.target.select();
      }}
      onBlur={() => {
        focusedRef.current = false;
        setText(formatIndian(value));
      }}
      onChange={handleChange}
      style={inputStyle}
    />
  );
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function SipSwpCalculator() {
  const [assets, setAssets] = useState<AssetConfig[]>([
    { ...newAsset(), id: 1, name: "Equity Growth SIP",             risk: "high" },
    { ...newAsset(), id: 2, name: "Retirement Corpus",             risk: "moderate" },
    { ...newAsset(), id: 3, name: "Debt Fund (target-based SWP)",  risk: "low" },
  ]);

  const update = (id: number, patch: Partial<AssetConfig>) =>
    setAssets((s) => s.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const remove = (id: number) => setAssets((s) => s.filter((x) => x.id !== id));
  const add = () => setAssets((s) => [...s, newAsset()]);

  const horizonYears = useMemo(
    () => Math.max(1, ...assets.map((a) => a.startDelay + a.tenure + (a.swpEnabled ? (a.swpUntilDepleted ? 25 : a.swpYears) : 0))),
    [assets]
  );
  const horizonMonths = horizonYears * 12;
  const results = useMemo(() => assets.map((a) => ({ a, r: simulateAsset(a, horizonMonths) })), [assets, horizonMonths]);

  const growthData = useMemo(() => {
    const rows: Record<string, number | string>[] = [];
    for (let y = 0; y <= horizonYears; y++) {
      const row: Record<string, number | string> = { year: y };
      results.forEach(({ a, r }) => { row[a.name || String(a.id)] = Math.round(r.series[y * 12] || 0); });
      rows.push(row);
    }
    return rows;
  }, [results, horizonYears]);

  const cashFlowData = useMemo(() => {
    const rows: { year: number; Invested: number; Withdrawn: number; Net: number }[] = [];
    for (let y = 1; y <= horizonYears; y++) {
      let invIn = 0, wOut = 0;
      results.forEach(({ r }) => {
        invIn += (r.investedCum[y * 12] ?? r.investedCum[r.investedCum.length - 1]) - (r.investedCum[(y - 1) * 12] ?? 0);
        wOut  += (r.withdrawnCum[y * 12] ?? r.withdrawnCum[r.withdrawnCum.length - 1]) - (r.withdrawnCum[(y - 1) * 12] ?? 0);
      });
      rows.push({ year: y, Invested: Math.round(invIn), Withdrawn: Math.round(wOut), Net: Math.round(invIn - wOut) });
    }
    return rows;
  }, [results, horizonYears]);

  const allocationData = useMemo(() => {
    const byRisk: Record<string, number> = {};
    results.forEach(({ a, r }) => {
      byRisk[a.risk] = (byRisk[a.risk] || 0) + (r.invested || 0.0001);
    });
    return Object.entries(byRisk).map(([k, v]) => ({
      name: RISK_PRESETS[k as keyof typeof RISK_PRESETS].label,
      value: v,
      color: RISK_PRESETS[k as keyof typeof RISK_PRESETS].color,
    }));
  }, [results]);

  const totals = useMemo(() => {
    let invested = 0, value = 0, withdrawn = 0;
    results.forEach(({ r }) => { invested += r.invested; withdrawn += r.withdrawn; value += r.finalValue; });
    const netValue = value + withdrawn;
    const gain = netValue - invested;
    const investedPct = netValue > 0 ? (invested / netValue) * 100 : 0;
    const gainPct = netValue > 0 ? (gain / netValue) * 100 : 0;
    return { invested, value: netValue, gain, withdrawn, investedPct, gainPct };
  }, [results]);

  const tooltipStyle: React.CSSProperties = {
    background: "#FFFFFF",
    border: "1px solid #BBF7D0",
    borderRadius: 8,
    fontSize: 12,
    color: "#1C2A1E",
    boxShadow: "0 4px 12px rgba(0,0,0,0.08)",
  };

  return (
    <div
      style={{
        background: "#F0FDF4",
        minHeight: "100%",
        fontFamily: "system-ui, -apple-system, sans-serif",
        color: "#1C2A1E",
      }}
      className="p-5 md:p-8"
    >
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        .mono { font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; }
        .serif { font-family: 'Fraunces', serif; }
        input[type=number]::-webkit-inner-spin-button,
        input[type=number]::-webkit-outer-spin-button { opacity: 0.4; }
        input:focus, select:focus { outline: none; border-color: #65A30D !important; box-shadow: 0 0 0 2px #DCFCE7; }
      `}</style>

      {/* Header */}
      <div className="mb-6" style={{ textAlign: "center" }}>
        <h1 className="serif" style={{ fontSize: 42, fontWeight: 600, color: "#1C2A1E" }}>
          SIP, Lumpsum &amp; SWP Planner
        </h1>
        <div
          className="mono"
          style={{ fontSize: 11, letterSpacing: "0.18em", color: "#65A30D", marginTop: 6 }}
        >
          PORTFOLIO LEDGER · {horizonYears}-YEAR HORIZON
        </div>
      </div>

      {/* Hero card */}
      <div
        style={{
          background: "linear-gradient(135deg, #ECFDF5, #F0FDF4)",
          border: "1px solid #6EE7B7",
          borderRadius: 12,
        }}
        className="p-6 mb-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-6">
          <div>
            <div style={{ fontSize: 11, color: "#65A30D", letterSpacing: "0.1em", marginBottom: 6 }}>
              NET INVESTMENT VALUE · AT YEAR {horizonYears}
            </div>
            <div className="mono" style={{ fontSize: 40, fontWeight: 600, color: "#1C2A1E" }}>
              {inrShort(totals.value)}
            </div>
          </div>

          {/* Invested vs. gain stacked bar */}
          <div style={{ minWidth: 300, flex: "0 1 340px" }}>
            <div
              style={{
                display: "flex",
                height: 14,
                borderRadius: 8,
                overflow: "hidden",
                background: "#DCFCE7",
              }}
            >
              <div style={{ width: `${totals.investedPct}%`, background: "#65A30D" }} />
              <div style={{ width: `${totals.gainPct}%`, background: "#16A34A" }} />
            </div>
            <div className="flex justify-between mt-2" style={{ fontSize: 11.5 }}>
              <span style={{ color: "#52645A", whiteSpace: "nowrap" }}>
                <span
                  style={{
                    display: "inline-block",
                    width: 8,
                    height: 8,
                    borderRadius: 2,
                    background: "#65A30D",
                    marginRight: 5,
                  }}
                />
                Invested {totals.investedPct.toFixed(0)}% ·{" "}
                <span className="mono" style={{ color: "#1C2A1E" }}>{inrShort(totals.invested)}</span>
              </span>
              <span style={{ color: "#52645A", whiteSpace: "nowrap" }}>
                <span
                  style={{
                    display: "inline-block",
                    width: 8,
                    height: 8,
                    borderRadius: 2,
                    background: "#16A34A",
                    marginRight: 5,
                  }}
                />
                Gain {totals.gainPct.toFixed(0)}% ·{" "}
                <span className="mono" style={{ color: "#1C2A1E" }}>{inrShort(totals.gain)}</span>
              </span>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 mt-3" style={{ fontSize: 13 }}>
          <span style={{ color: "#52645A" }}>
            Invested{" "}
            <span className="mono" style={{ color: "#1C2A1E" }}>
              {inrShort(totals.invested)}
            </span>
          </span>
          <span style={{ color: "#52645A" }}>
            Withdrawn via SWP{" "}
            <span className="mono" style={{ color: "#1C2A1E" }}>
              {inrShort(totals.withdrawn)}
            </span>
          </span>
          <span style={{ color: "#52645A" }}>
            Net gain{" "}
            <span className="mono" style={{ color: totals.gain >= 0 ? "#16A34A" : "#DC2626" }}>
              {inrShort(totals.gain)}
            </span>
          </span>
        </div>
      </div>

      {/* Add investment */}
      <div className="flex items-center justify-between mb-4">
        <div className="serif" style={{ fontSize: 22, color: "#1C2A1E" }}>
          Investments
        </div>
        <button
          onClick={add}
          className="flex items-center gap-1.5"
          style={{
            background: "#65A30D",
            color: "#FFFFFF",
            border: "none",
            borderRadius: 8,
            padding: "10px 16px",
            fontSize: 15,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Plus size={14} /> Add investment
        </button>
      </div>

      {/* Asset cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {results.map(({ a, r }, i) => {
          const preset = RISK_PRESETS[a.risk as keyof typeof RISK_PRESETS];
          return (
            <div
              key={a.id}
              style={{
                background: "#FFFFFF",
                border: "1px solid #D1FAE5",
                borderRadius: 10,
                borderLeft: `3px solid ${PALETTE[i % PALETTE.length]}`,
              }}
              className="p-4"
            >
              {/* Card header */}
              <div className="flex items-start justify-between mb-3">
                <input
                  value={a.name}
                  onChange={(e) => update(a.id, { name: e.target.value })}
                  className="serif"
                  style={{
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    color: "#1C2A1E",
                    fontSize: 16,
                    fontWeight: 600,
                    width: "70%",
                  }}
                />
                <button
                  onClick={() => remove(a.id)}
                  style={{ background: "transparent", border: "none", color: "#9CA3AF", cursor: "pointer" }}
                >
                  <Trash2 size={15} />
                </button>
              </div>

              {/* Fields grid */}
              <div className="grid grid-cols-2 gap-3 mb-3">
                <Field label="Lumpsum, one-time (₹)">
                  <NumberInput value={a.lumpsum} onChange={(v) => update(a.id, { lumpsum: v })} />
                </Field>
                <Field label="Monthly SIP (₹)">
                  <NumberInput value={a.monthly} onChange={(v) => update(a.id, { monthly: v })} />
                </Field>
                <Field label="Investment duration (years)">
                  <NumberInput value={a.tenure} onChange={(v) => update(a.id, { tenure: v })} />
                </Field>
                <Field label="Start delay (years)">
                  <NumberInput value={a.startDelay} onChange={(v) => update(a.id, { startDelay: v })} />
                </Field>
                <Field label="Risk tier">
                  <select
                    value={a.risk}
                    onChange={(e) =>
                      update(a.id, { risk: e.target.value, ret: RISK_PRESETS[e.target.value as keyof typeof RISK_PRESETS].ret })
                    }
                    style={selStyle}
                  >
                    {Object.entries(RISK_PRESETS).map(([k, v]) => (
                      <option key={k} value={k}>{v.label}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Expected return (% p.a.)">
                  <NumberInput value={a.ret} onChange={(v) => update(a.id, { ret: v })} step={0.5} />
                </Field>
              </div>

              {/* Step-up SIP toggle */}
              <label
                className="flex items-center gap-2 mb-2"
                style={{ fontSize: 12, color: "#52645A", cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  checked={a.stepUpEnabled}
                  onChange={(e) => update(a.id, { stepUpEnabled: e.target.checked })}
                  style={{ accentColor: "#65A30D" }}
                />
                Add Step-up
              </label>

              {/* Step-up settings */}
              {a.stepUpEnabled && (
                <div
                  className="grid grid-cols-2 gap-3 p-3 mb-3"
                  style={{ background: "#F0FDF4", borderRadius: 8, border: "1px solid #BBF7D0" }}
                >
                  <Field label="Step-up (% per year)">
                    <NumberInput value={a.stepUpPct} onChange={(v) => update(a.id, { stepUpPct: v })} step={1} />
                  </Field>
                  <Field label="Delay before step-up (years)">
                    <NumberInput value={a.stepUpDelay} onChange={(v) => update(a.id, { stepUpDelay: v })} />
                  </Field>
                </div>
              )}

              {/* SWP toggle */}
              <label
                className="flex items-center gap-2 mb-2"
                style={{ fontSize: 12, color: "#52645A", cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  checked={a.swpEnabled}
                  onChange={(e) => update(a.id, { swpEnabled: e.target.checked })}
                  style={{ accentColor: "#65A30D" }}
                />
                SWP (conditional)
              </label>

              {/* SWP settings */}
              {a.swpEnabled && (
                <div
                  className="p-3 mb-3"
                  style={{ background: "#F0FDF4", borderRadius: 8, border: "1px solid #BBF7D0" }}
                >
                  <Field label="Start withdrawing...">
                    <select
                      value={a.swpTriggerType}
                      onChange={(e) => update(a.id, { swpTriggerType: e.target.value as "time" | "corpus" })}
                      style={selStyle}
                    >
                      <option value="time">After the investment duration ends</option>
                      <option value="corpus">Once corpus reaches a target amount</option>
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    {a.swpTriggerType === "corpus" && (
                      <Field label="Target corpus (₹)">
                        <NumberInput value={a.swpTriggerCorpus} onChange={(v) => update(a.id, { swpTriggerCorpus: v })} />
                      </Field>
                    )}
                    <Field label="Withdrawal / mo (₹)">
                      <NumberInput value={a.swpMonthly} onChange={(v) => update(a.id, { swpMonthly: v })} />
                    </Field>
                    <div className="flex items-end pb-1 col-span-2">
                      <label
                        className="flex items-center gap-2"
                        style={{ fontSize: 12, color: "#52645A", cursor: "pointer" }}
                      >
                        <input
                          type="checkbox"
                          checked={a.swpUntilDepleted}
                          onChange={(e) => update(a.id, { swpUntilDepleted: e.target.checked })}
                          style={{ accentColor: "#65A30D" }}
                        />
                        Withdraw until corpus is fully depleted
                      </label>
                    </div>
                    {!a.swpUntilDepleted && (
                      <Field label="Withdraw for (years)">
                        <NumberInput value={a.swpYears} onChange={(v) => update(a.id, { swpYears: v })} />
                      </Field>
                    )}
                  </div>
                </div>
              )}

              {/* Badges */}
              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span
                  style={{
                    fontSize: 11,
                    padding: "3px 8px",
                    borderRadius: 20,
                    background: preset.color + "18",
                    color: preset.color,
                    border: `1px solid ${preset.color}44`,
                  }}
                >
                  {preset.label}
                </span>
                {a.swpEnabled && r.depletionMonth !== null && (
                  <span
                    className="flex items-center gap-1"
                    style={{
                      fontSize: 11,
                      padding: "3px 8px",
                      borderRadius: 20,
                      background: "#FEE2E2",
                      color: "#DC2626",
                      border: "1px solid #FECACA",
                    }}
                  >
                    <AlertTriangle size={11} /> Depletes in year{" "}
                    {(r.depletionMonth / 12).toFixed(1)}
                  </span>
                )}
                {a.swpEnabled && r.triggerMonth !== null && (
                  <span
                    style={{
                      fontSize: 11,
                      padding: "3px 8px",
                      borderRadius: 20,
                      background: "#DBEAFE",
                      color: "#2563EB",
                      border: "1px solid #BFDBFE",
                    }}
                  >
                    SWP starts year {(r.triggerMonth / 12).toFixed(1)}
                  </span>
                )}
              </div>

              {/* Summary row */}
              <div
                className="mono grid grid-cols-2 gap-x-4 gap-y-1"
                style={{
                  fontSize: 13,
                  color: "#374151",
                  borderTop: "1px solid #D1FAE5",
                  paddingTop: 8,
                }}
              >
                <div className="flex justify-between">
                  <span style={{ color: "#52645A" }}>Invested</span>
                  <span>{inrShort(r.invested)}</span>
                </div>
                <div className="flex justify-between">
                  <span style={{ color: "#52645A" }}>Withdrawn (SWP)</span>
                  <span>{inrShort(r.withdrawn)}</span>
                </div>
                <div className="flex justify-between col-span-2">
                  <span style={{ color: "#52645A" }}>Value at horizon</span>
                  <span style={{ color: "#16A34A" }}>{inrShort(r.finalValue)}</span>
                </div>
              </div>

              {/* Suggest a fund (prototype only) */}
              <button
                onClick={() => {}}
                title="Prototype only — not yet functional"
                className="w-full flex items-center justify-center gap-1.5 mt-3"
                style={{
                  background: "#F0FDF4",
                  color: "#65A30D",
                  border: "1px dashed #86EFAC",
                  borderRadius: 8,
                  padding: "8px 12px",
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                <Sparkles size={13} /> Suggest a fund
              </button>
            </div>
          );
        })}
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8 mt-8">
        {/* Area chart */}
        <div
          style={{ background: "#FFFFFF", border: "1px solid #D1FAE5", borderRadius: 10 }}
          className="p-4 lg:col-span-2"
        >
          <div className="serif" style={{ fontSize: 15, color: "#1C2A1E", marginBottom: 12 }}>
            Combined corpus over time
          </div>
          <div style={{ width: "100%", height: 260 }}>
            <ResponsiveContainer>
              <AreaChart data={growthData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#DCFCE7" />
                <XAxis dataKey="year" tick={{ fill: "#52645A", fontSize: 12 }} />
                <YAxis tick={{ fill: "#52645A", fontSize: 11 }} tickFormatter={inrShort} width={65} />
                <Tooltip
                  formatter={(v) => inr(v as number)}
                  contentStyle={tooltipStyle}
                  labelFormatter={(y) => `Year ${y}`}
                />
                <Legend wrapperStyle={{ fontSize: 11, color: "#52645A" }} />
                {results.map(({ a }, i) => (
                  <Area
                    key={a.id}
                    type="monotone"
                    dataKey={a.name || String(a.id)}
                    stackId="1"
                    stroke={PALETTE[i % PALETTE.length]}
                    fill={PALETTE[i % PALETTE.length]}
                    fillOpacity={0.18}
                  />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Pie chart */}
        <div
          style={{ background: "#FFFFFF", border: "1px solid #D1FAE5", borderRadius: 10 }}
          className="p-4"
        >
          <div className="serif" style={{ fontSize: 15, color: "#1C2A1E", marginBottom: 12 }}>
            Capital by risk tier
          </div>
          <div style={{ width: "100%", height: 260 }}>
            <ResponsiveContainer>
              <PieChart>
                <Pie
                  data={allocationData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={85}
                  paddingAngle={2}
                >
                  {allocationData.map((d, i) => (
                    <Cell key={i} fill={d.color} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(v) => inr(v as number)}
                  contentStyle={tooltipStyle}
                />
                <Legend wrapperStyle={{ fontSize: 10.5, color: "#52645A" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bar chart */}
      <div
        style={{ background: "#FFFFFF", border: "1px solid #D1FAE5", borderRadius: 10 }}
        className="p-4 mb-8"
      >
        <div className="serif" style={{ fontSize: 15, color: "#1C2A1E", marginBottom: 12 }}>
          Net savings — yearly inflow vs. SWP outflow
        </div>
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={cashFlowData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#DCFCE7" />
              <XAxis dataKey="year" tick={{ fill: "#52645A", fontSize: 12 }} />
              <YAxis tick={{ fill: "#52645A", fontSize: 11 }} tickFormatter={inrShort} width={65} />
              <Tooltip
                formatter={(v) => inr(v as number)}
                contentStyle={tooltipStyle}
                labelFormatter={(y) => `Year ${y}`}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: "#52645A" }} />
              <Bar dataKey="Invested"  fill="#16A34A" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Withdrawn" fill="#DC2626" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <p style={{ fontSize: 11, color: "#9CA3AF", marginTop: 20 }}>
        Assumes constant CAGR per tier (illustrative, not guaranteed), monthly compounding, lumpsum invested at the start of the period, SIP invested at the start of each month, and withdrawals checked/applied monthly. Corpus-triggered SWP starts the first month the balance meets or exceeds the target.
      </p>
    </div>
  );
}
