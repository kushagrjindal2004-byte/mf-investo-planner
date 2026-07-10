import { useMemo, useState } from "react";
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
  PieChart, Pie, Cell, BarChart, Bar,
} from "recharts";
import { Plus, Trash2, TrendingUp, TrendingDown, AlertTriangle } from "lucide-react";

const RISK_PRESETS = {
  low: { label: "Low · Debt/Liquid", ret: 7, color: "#5B8AA6" },
  moderate: { label: "Moderate · Hybrid", ret: 10, color: "#2FA88A" },
  high: { label: "High · Equity", ret: 13, color: "#D9A441" },
  aggressive: { label: "Aggressive · Small/Midcap", ret: 16, color: "#C85C5C" },
};
const PALETTE = ["#2FA88A", "#D9A441", "#5B8AA6", "#C85C5C", "#9B7FD4", "#6FB8B0"];

let uid = 100;
const newAsset = () => ({
  id: uid++,
  name: "New Investment",
  risk: "moderate",
  ret: RISK_PRESETS.moderate.ret,
  lumpsum: 0,
  monthly: 10000,
  startDelay: 0,
  tenure: 10,
  swpEnabled: false,
  swpTriggerType: "time", // 'time' | 'corpus'
  swpTriggerCorpus: 2000000,
  swpMonthly: 15000,
  swpUntilDepleted: true,
  swpYears: 10,
});

function inr(n) { return "₹" + Math.round(n || 0).toLocaleString("en-IN"); }
function inrShort(n) {
  const v = n || 0;
  if (Math.abs(v) >= 1e7) return "₹" + (v / 1e7).toFixed(2) + " Cr";
  if (Math.abs(v) >= 1e5) return "₹" + (v / 1e5).toFixed(2) + " L";
  return inr(v);
}

// Simulate one asset (lumpsum + SIP + optional SWP triggered by time or corpus level) out to a shared horizon.
function simulateAsset(a, horizonMonths) {
  const r = Math.pow(1 + a.ret / 100, 1 / 12) - 1;
  const start = a.startDelay * 12;
  const accEnd = start + a.tenure * 12;

  let corpus = 0, invested = 0, withdrawn = 0;
  let triggered = false, triggerMonth = null, depleted = false, depletionMonth = null;
  const series = [0], investedCum = [0], withdrawnCum = [0];

  for (let m = 1; m <= horizonMonths; m++) {
    if (!triggered) {
      const c = (m === start + 1 ? a.lumpsum : 0) + (a.monthly > 0 && m > start && m <= accEnd ? a.monthly : 0);
      corpus = (corpus + c) * (1 + r);
      invested += c;
    } else if (!depleted && (a.swpUntilDepleted || m <= triggerMonth + a.swpYears * 12)) {
      corpus = corpus * (1 + r) - a.swpMonthly;
      if (corpus <= 0) { depleted = true; depletionMonth = m; corpus = 0; }
      else withdrawn += a.swpMonthly;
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

export default function SipSwpCalculator() {
  const [assets, setAssets] = useState([
    { ...newAsset(), id: 1, name: "Equity Growth SIP", risk: "high", ret: 13, lumpsum: 200000, monthly: 15000, tenure: 15, startDelay: 0, swpEnabled: false },
    { ...newAsset(), id: 2, name: "Retirement Corpus", risk: "moderate", ret: 10, lumpsum: 0, monthly: 8000, tenure: 20, startDelay: 0, swpEnabled: true, swpTriggerType: "time", swpMonthly: 25000, swpUntilDepleted: false, swpYears: 10 },
    { ...newAsset(), id: 3, name: "Debt Fund (target-based SWP)", risk: "low", ret: 7, lumpsum: 500000, monthly: 0, tenure: 1, startDelay: 0, swpEnabled: true, swpTriggerType: "corpus", swpTriggerCorpus: 900000, swpMonthly: 8000, swpUntilDepleted: true },
  ]);

  const update = (id, patch) => setAssets((s) => s.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const remove = (id) => setAssets((s) => s.filter((x) => x.id !== id));
  const add = () => setAssets((s) => [...s, newAsset()]);

  const horizonYears = useMemo(
    () => Math.max(1, ...assets.map((a) => a.startDelay + a.tenure + (a.swpEnabled ? (a.swpUntilDepleted ? 25 : a.swpYears) : 0))),
    [assets]
  );
  const horizonMonths = horizonYears * 12;
  const results = useMemo(() => assets.map((a) => ({ a, r: simulateAsset(a, horizonMonths) })), [assets, horizonMonths]);

  const growthData = useMemo(() => {
    const rows = [];
    for (let y = 0; y <= horizonYears; y++) {
      const row = { year: y };
      results.forEach(({ a, r }) => { row[a.name || a.id] = Math.round(r.series[y * 12] || 0); });
      rows.push(row);
    }
    return rows;
  }, [results, horizonYears]);

  const cashFlowData = useMemo(() => {
    const rows = [];
    for (let y = 1; y <= horizonYears; y++) {
      let invIn = 0, wOut = 0;
      results.forEach(({ r }) => {
        invIn += (r.investedCum[y * 12] || r.investedCum.at(-1)) - (r.investedCum[(y - 1) * 12] || 0);
        wOut += (r.withdrawnCum[y * 12] || r.withdrawnCum.at(-1)) - (r.withdrawnCum[(y - 1) * 12] || 0);
      });
      rows.push({ year: y, Invested: Math.round(invIn), Withdrawn: Math.round(wOut), Net: Math.round(invIn - wOut) });
    }
    return rows;
  }, [results, horizonYears]);

  const allocationData = useMemo(() => {
    const byRisk = {};
    results.forEach(({ a, r }) => {
      const principal = a.lumpsum + (r.invested - a.lumpsum > 0 ? r.invested - a.lumpsum : 0);
      byRisk[a.risk] = (byRisk[a.risk] || 0) + (r.invested || 0.0001);
    });
    return Object.entries(byRisk).map(([k, v]) => ({ name: RISK_PRESETS[k].label, value: v, color: RISK_PRESETS[k].color }));
  }, [results]);

  const totals = useMemo(() => {
    let invested = 0, value = 0, withdrawn = 0;
    results.forEach(({ r }) => { invested += r.invested; withdrawn += r.withdrawn; value += r.finalValue; });
    return { invested, value: value + withdrawn, gain: value + withdrawn - invested, withdrawn };
  }, [results]);

  return (
    <div style={{ background: "#0E1620", minHeight: "100%", fontFamily: "system-ui, -apple-system, sans-serif", color: "#EDEFF2" }} className="p-5 md:p-8">
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
        .mono { font-family: 'IBM Plex Mono', monospace; font-variant-numeric: tabular-nums; }
        .serif { font-family: 'Fraunces', serif; }
      `}</style>

      <div className="mb-6">
        <div className="mono" style={{ fontSize: 11, letterSpacing: "0.18em", color: "#6FB8B0", marginBottom: 6 }}>
          PORTFOLIO LEDGER · {horizonYears}-YEAR HORIZON
        </div>
        <h1 className="serif" style={{ fontSize: 32, fontWeight: 600, color: "#F5F2EA" }}>SIP, Lumpsum &amp; SWP Planner</h1>
        <p style={{ color: "#8A97A6", fontSize: 14, marginTop: 4 }}>
          Mix lumpsum and SIP in the same investment, trigger withdrawals by a fixed date or once a corpus target is hit, and see the full portfolio path in one view.
        </p>
      </div>

      {/* Net Retirement Corpus hero */}
      <div style={{ background: "linear-gradient(135deg, #16342C, #172230)", border: "1px solid #2FA88A55", borderRadius: 12 }} className="p-6 mb-6">
        <div style={{ fontSize: 11, color: "#6FB8B0", letterSpacing: "0.1em", marginBottom: 6 }}>NET RETIREMENT CORPUS · AT YEAR {horizonYears}</div>
        <div className="mono" style={{ fontSize: 40, fontWeight: 600, color: "#F5F2EA" }}>{inrShort(totals.value)}</div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 mt-3" style={{ fontSize: 13 }}>
          <span style={{ color: "#8A97A6" }}>Invested <span className="mono" style={{ color: "#EDEFF2" }}>{inrShort(totals.invested)}</span></span>
          <span style={{ color: "#8A97A6" }}>Withdrawn via SWP <span className="mono" style={{ color: "#EDEFF2" }}>{inrShort(totals.withdrawn)}</span></span>
          <span style={{ color: "#8A97A6" }}>Net gain <span className="mono" style={{ color: totals.gain >= 0 ? "#2FA88A" : "#C85C5C" }}>{inrShort(totals.gain)}</span></span>
        </div>
      </div>

      {/* Charts row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8">
        <div style={{ background: "#172230", border: "1px solid #26333F", borderRadius: 10 }} className="p-4 lg:col-span-2">
          <div className="serif" style={{ fontSize: 15, color: "#F5F2EA", marginBottom: 12 }}>Combined corpus over time</div>
          <div style={{ width: "100%", height: 260 }}>
            <ResponsiveContainer>
              <AreaChart data={growthData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#26333F" />
                <XAxis dataKey="year" tick={{ fill: "#8A97A6", fontSize: 12 }} />
                <YAxis tick={{ fill: "#8A97A6", fontSize: 11 }} tickFormatter={inrShort} width={65} />
                <Tooltip formatter={(v) => inr(v)} contentStyle={{ background: "#0E1620", border: "1px solid #26333F", borderRadius: 8, fontSize: 12 }} labelFormatter={(y) => `Year ${y}`} />
                <Legend wrapperStyle={{ fontSize: 11, color: "#8A97A6" }} />
                {results.map(({ a }, i) => (
                  <Area key={a.id} type="monotone" dataKey={a.name || a.id} stackId="1" stroke={PALETTE[i % PALETTE.length]} fill={PALETTE[i % PALETTE.length]} fillOpacity={0.35} />
                ))}
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div style={{ background: "#172230", border: "1px solid #26333F", borderRadius: 10 }} className="p-4">
          <div className="serif" style={{ fontSize: 15, color: "#F5F2EA", marginBottom: 12 }}>Capital by risk tier</div>
          <div style={{ width: "100%", height: 260 }}>
            <ResponsiveContainer>
              <PieChart>
                <Pie data={allocationData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={50} outerRadius={85} paddingAngle={2}>
                  {allocationData.map((d, i) => <Cell key={i} fill={d.color} />)}
                </Pie>
                <Tooltip formatter={(v) => inr(v)} contentStyle={{ background: "#0E1620", border: "1px solid #26333F", borderRadius: 8, fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 10.5, color: "#8A97A6" }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div style={{ background: "#172230", border: "1px solid #26333F", borderRadius: 10 }} className="p-4 mb-8">
        <div className="serif" style={{ fontSize: 15, color: "#F5F2EA", marginBottom: 12 }}>Net savings — yearly inflow vs. SWP outflow</div>
        <div style={{ width: "100%", height: 220 }}>
          <ResponsiveContainer>
            <BarChart data={cashFlowData} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#26333F" />
              <XAxis dataKey="year" tick={{ fill: "#8A97A6", fontSize: 12 }} />
              <YAxis tick={{ fill: "#8A97A6", fontSize: 11 }} tickFormatter={inrShort} width={65} />
              <Tooltip formatter={(v) => inr(v)} contentStyle={{ background: "#0E1620", border: "1px solid #26333F", borderRadius: 8, fontSize: 12 }} labelFormatter={(y) => `Year ${y}`} />
              <Legend wrapperStyle={{ fontSize: 11, color: "#8A97A6" }} />
              <Bar dataKey="Invested" fill="#2FA88A" radius={[3, 3, 0, 0]} />
              <Bar dataKey="Withdrawn" fill="#C85C5C" radius={[3, 3, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Asset cards */}
      <div className="flex items-center justify-between mb-3">
        <div className="serif" style={{ fontSize: 15, color: "#F5F2EA" }}>Investments</div>
        <button onClick={add} className="flex items-center gap-1.5" style={{ background: "#2FA88A", color: "#0E1620", border: "none", borderRadius: 8, padding: "7px 12px", fontSize: 13, fontWeight: 600, cursor: "pointer" }}>
          <Plus size={14} /> Add investment
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {results.map(({ a, r }, i) => {
          const preset = RISK_PRESETS[a.risk];
          return (
            <div key={a.id} style={{ background: "#172230", border: "1px solid #26333F", borderRadius: 10, borderLeft: `3px solid ${PALETTE[i % PALETTE.length]}` }} className="p-4">
              <div className="flex items-start justify-between mb-3">
                <input value={a.name} onChange={(e) => update(a.id, { name: e.target.value })} className="serif"
                  style={{ background: "transparent", border: "none", outline: "none", color: "#F5F2EA", fontSize: 16, fontWeight: 600, width: "70%" }} />
                <button onClick={() => remove(a.id)} style={{ background: "transparent", border: "none", color: "#8A97A6", cursor: "pointer" }}><Trash2 size={15} /></button>
              </div>

              <div className="grid grid-cols-2 gap-3 mb-3">
                <Field label="Lumpsum, one-time (₹)"><NumberInput value={a.lumpsum} onChange={(v) => update(a.id, { lumpsum: v })} /></Field>
                <Field label="Monthly SIP (₹)"><NumberInput value={a.monthly} onChange={(v) => update(a.id, { monthly: v })} /></Field>
                <Field label="Investment duration (years)"><NumberInput value={a.tenure} onChange={(v) => update(a.id, { tenure: v })} /></Field>
                <Field label="Start delay (years)"><NumberInput value={a.startDelay} onChange={(v) => update(a.id, { startDelay: v })} /></Field>
                <Field label="Risk tier">
                  <select value={a.risk} onChange={(e) => update(a.id, { risk: e.target.value, ret: RISK_PRESETS[e.target.value].ret })} style={selStyle}>
                    {Object.entries(RISK_PRESETS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </Field>
                <Field label="Expected return (% p.a.)"><NumberInput value={a.ret} onChange={(v) => update(a.id, { ret: v })} step={0.5} /></Field>
              </div>

              <label className="flex items-center gap-2 mb-2" style={{ fontSize: 12, color: "#8A97A6", cursor: "pointer" }}>
                <input type="checkbox" checked={a.swpEnabled} onChange={(e) => update(a.id, { swpEnabled: e.target.checked })} />
                Withdraw monthly (SWP) once a condition is met
              </label>

              {a.swpEnabled && (
                <div className="p-3 mb-3" style={{ background: "#0E1620", borderRadius: 8 }}>
                  <Field label="Start withdrawing...">
                    <select value={a.swpTriggerType} onChange={(e) => update(a.id, { swpTriggerType: e.target.value })} style={selStyle}>
                      <option value="time">After the investment duration ends</option>
                      <option value="corpus">Once corpus reaches a target amount</option>
                    </select>
                  </Field>
                  <div className="grid grid-cols-2 gap-3 mt-3">
                    {a.swpTriggerType === "corpus" && (
                      <Field label="Target corpus (₹)"><NumberInput value={a.swpTriggerCorpus} onChange={(v) => update(a.id, { swpTriggerCorpus: v })} /></Field>
                    )}
                    <Field label="Withdrawal / mo (₹)"><NumberInput value={a.swpMonthly} onChange={(v) => update(a.id, { swpMonthly: v })} /></Field>
                    <div className="flex items-end pb-1 col-span-2">
                      <label className="flex items-center gap-2" style={{ fontSize: 12, color: "#8A97A6", cursor: "pointer" }}>
                        <input type="checkbox" checked={a.swpUntilDepleted} onChange={(e) => update(a.id, { swpUntilDepleted: e.target.checked })} />
                        Withdraw until corpus is fully depleted
                      </label>
                    </div>
                    {!a.swpUntilDepleted && (
                      <Field label="Withdraw for (years)"><NumberInput value={a.swpYears} onChange={(v) => update(a.id, { swpYears: v })} /></Field>
                    )}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 mb-2">
                <span style={{ fontSize: 11, padding: "3px 8px", borderRadius: 20, background: preset.color + "22", color: preset.color, border: `1px solid ${preset.color}55` }}>{preset.label}</span>
                {a.swpEnabled && r.depletionMonth !== null && (
                  <span className="flex items-center gap-1" style={{ fontSize: 11, padding: "3px 8px", borderRadius: 20, background: "#C85C5C22", color: "#C85C5C", border: "1px solid #C85C5C55" }}>
                    <AlertTriangle size={11} /> Depletes in year {(r.depletionMonth / 12).toFixed(1)}
                  </span>
                )}
                {a.swpEnabled && r.triggerMonth !== null && (
                  <span style={{ fontSize: 11, padding: "3px 8px", borderRadius: 20, background: "#5B8AA622", color: "#5B8AA6", border: "1px solid #5B8AA655" }}>
                    SWP starts year {(r.triggerMonth / 12).toFixed(1)}
                  </span>
                )}
              </div>

              <div className="mono grid grid-cols-2 gap-x-4 gap-y-1" style={{ fontSize: 13, color: "#C8CFD8", borderTop: "1px solid #26333F", paddingTop: 8 }}>
                <div className="flex justify-between"><span style={{ color: "#8A97A6" }}>Invested</span><span>{inrShort(r.invested)}</span></div>
                <div className="flex justify-between"><span style={{ color: "#8A97A6" }}>Withdrawn (SWP)</span><span>{inrShort(r.withdrawn)}</span></div>
                <div className="flex justify-between col-span-2"><span style={{ color: "#8A97A6" }}>Value at horizon</span><span style={{ color: "#2FA88A" }}>{inrShort(r.finalValue)}</span></div>
              </div>
            </div>
          );
        })}
      </div>

      <p style={{ fontSize: 11, color: "#5B6B7A", marginTop: 20 }}>
        Assumes constant CAGR per tier (illustrative, not guaranteed), monthly compounding, lumpsum invested at the start of the period, SIP invested at the start of each month, and withdrawals checked/applied monthly. Corpus-triggered SWP starts the first month the balance meets or exceeds the target.
      </p>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div>
      <div style={{ fontSize: 10.5, color: "#8A97A6", marginBottom: 3 }}>{label}</div>
      {children}
    </div>
  );
}
const inputStyle = { width: "100%", background: "#0E1620", border: "1px solid #26333F", borderRadius: 6, color: "#EDEFF2", fontSize: 13, padding: "6px 8px", fontFamily: "'IBM Plex Mono', monospace" };
const selStyle = { ...inputStyle, fontFamily: "system-ui" };
function NumberInput({ value, onChange, step = 1 }) {
  return <input type="number" value={value} step={step} onChange={(e) => onChange(parseFloat(e.target.value) || 0)} style={inputStyle} />;
}
