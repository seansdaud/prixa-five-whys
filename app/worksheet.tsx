"use client";

import {
  ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

const STORAGE_KEY = "prixa-five-whys-v1";
const DEFAULT_PROBLEM = "Build a performance marketing product for Prixa.";

type WhySeed = {
  title: string;
  hint: string;
  tag: string;
  placeholder: string;
  evidence: string;
};

const WHY_SEEDS: WhySeed[] = [
  {
    title: "Why do we want to",
    hint: "Underlying objective — what changes if this exists?",
    tag: "MOTIVATION",
    placeholder:
      "e.g. Acquisition cost has plateaued at IDR X and we can't grow consultations without a paid channel.",
    evidence: "Link to dashboard / doc",
  },
  {
    title: "Why is it true that",
    hint: "First-order cause — what produces that?",
    tag: "MECHANISM",
    placeholder:
      "e.g. Organic SEO traffic is capped by category search volume; partnerships have long cycles.",
    evidence: "Data source",
  },
  {
    title: "Why is it the case that",
    hint: "Second-order — system or process behind it",
    tag: "SYSTEM",
    placeholder:
      "e.g. We've optimised for content depth, not channel diversity — every new user comes from 2 sources.",
    evidence: "Cohort / channel mix data",
  },
  {
    title: "Why does",
    hint: "Third-order — incentives, structure, history",
    tag: "STRUCTURE",
    placeholder:
      "e.g. No one owns paid; the growth function has been a side-of-desk for the BD team.",
    evidence: "Org chart / OKRs",
  },
  {
    title: "Why is",
    hint: "Root — the load-bearing belief or constraint",
    tag: "ROOT",
    placeholder:
      "e.g. We have no internal muscle for measuring CAC/LTV, so paid has felt unaccountable and risky.",
    evidence: "Belief / past attempt",
  },
];

type WorksheetState = {
  steps: string[]; // index 0 = proposal, 1..5 = whys, 6 = root cause
  meta: { owner: string; date: string; squad: string; id: string };
  evidence: string[]; // length 5
  assumptions: boolean[]; // length 5
  verdict: "" | "build" | "reframe" | "park";
  actions: { text: string; owner: string }[]; // length 3
};

function emptyState(): WorksheetState {
  return {
    steps: [DEFAULT_PROBLEM, "", "", "", "", "", ""],
    meta: { owner: "", date: "", squad: "", id: "" },
    evidence: ["", "", "", "", ""],
    assumptions: [false, false, false, false, false],
    verdict: "",
    actions: [
      { text: "", owner: "" },
      { text: "", owner: "" },
      { text: "", owner: "" },
    ],
  };
}

// Persisted storage shape is flat to stay compatible with the prototype.
type StoredState = Record<string, unknown>;

function flatten(s: WorksheetState): StoredState {
  const out: StoredState = {};
  for (let i = 0; i <= 6; i++) out[`step-${i}`] = s.steps[i];
  out.owner = s.meta.owner;
  out.date = s.meta.date;
  out.squad = s.meta.squad;
  out.id = s.meta.id;
  for (let i = 0; i < 5; i++) {
    out[`ev-${i + 1}`] = s.evidence[i];
    out[`assume-${i + 1}`] = s.assumptions[i];
  }
  out.verdict = s.verdict;
  for (let i = 0; i < 3; i++) {
    out[`action-${i + 1}`] = s.actions[i].text;
    out[`action-${i + 1}-owner`] = s.actions[i].owner;
  }
  return out;
}

function hydrate(raw: StoredState | null): WorksheetState {
  const base = emptyState();
  if (!raw || typeof raw !== "object") return base;
  const s = { ...base };
  for (let i = 0; i <= 6; i++) {
    const v = raw[`step-${i}`];
    if (typeof v === "string") s.steps[i] = v;
  }
  for (const k of ["owner", "date", "squad", "id"] as const) {
    const v = raw[k];
    if (typeof v === "string") s.meta[k] = v;
  }
  for (let i = 0; i < 5; i++) {
    const ev = raw[`ev-${i + 1}`];
    if (typeof ev === "string") s.evidence[i] = ev;
    s.assumptions[i] = !!raw[`assume-${i + 1}`];
  }
  const verdict = raw.verdict;
  if (verdict === "build" || verdict === "reframe" || verdict === "park") {
    s.verdict = verdict;
  }
  for (let i = 0; i < 3; i++) {
    const t = raw[`action-${i + 1}`];
    const o = raw[`action-${i + 1}-owner`];
    if (typeof t === "string") s.actions[i].text = t;
    if (typeof o === "string") s.actions[i].owner = o;
  }
  return s;
}

function quotedFrom(prev: string): { text: string; empty: boolean } {
  const trimmed = (prev || "").trim();
  if (!trimmed) return { text: "…", empty: true };
  let txt = trimmed.replace(/\.+$/, "").replace(/\?+$/, "");
  if (txt.length > 90) txt = txt.slice(0, 88).trim() + "…";
  if (txt.length > 1) txt = txt.charAt(0).toLowerCase() + txt.slice(1);
  return { text: txt, empty: false };
}

function useAutosize<T extends HTMLTextAreaElement>(value: string) {
  const ref = useRef<T | null>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }, [value]);
  return ref;
}

function AutoTextarea(props: {
  value: string;
  onChange: (v: string) => void;
  className?: string;
  placeholder?: string;
  rows?: number;
  registerRef?: (el: HTMLTextAreaElement | null) => void;
  id?: string;
  "data-step"?: number;
}) {
  const ref = useAutosize<HTMLTextAreaElement>(props.value);
  const { registerRef } = props;
  useEffect(() => {
    if (registerRef) registerRef(ref.current);
    return () => {
      if (registerRef) registerRef(null);
    };
  }, [registerRef, ref]);
  return (
    <textarea
      ref={ref}
      id={props.id}
      rows={props.rows ?? 2}
      className={props.className}
      placeholder={props.placeholder}
      value={props.value}
      onChange={(e: ChangeEvent<HTMLTextAreaElement>) =>
        props.onChange(e.target.value)
      }
    />
  );
}

export default function Worksheet() {
  const [state, setState] = useState<WorksheetState>(() => emptyState());
  const [hydrated, setHydrated] = useState(false);
  const [savedAt, setSavedAt] = useState<string>("Autosaved to this browser");
  const [copyLabel, setCopyLabel] = useState<string>("Copy");
  const textareaRefs = useRef<(HTMLTextAreaElement | null)[]>([]);

  // Hydrate from localStorage on mount.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed: StoredState | null = raw ? JSON.parse(raw) : null;
      const next = hydrate(parsed);
      // Default the date if missing.
      if (!next.meta.date) {
        next.meta.date = new Date().toISOString().slice(0, 10);
      }
      setState(next);
    } catch {
      // ignore
    }
    setHydrated(true);
  }, []);

  // Save to localStorage whenever state changes (after hydration).
  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(flatten(state)));
      const now = new Date();
      setSavedAt(
        "Saved " +
          now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
      );
    } catch {
      // ignore
    }
  }, [state, hydrated]);

  const filledCount = useMemo(
    () => state.steps.filter((v) => v.trim().length > 0).length,
    [state.steps]
  );

  const setStep = useCallback((idx: number, value: string) => {
    setState((s) => {
      const steps = s.steps.slice();
      steps[idx] = value;
      return { ...s, steps };
    });
  }, []);

  const setMeta = useCallback(
    (key: keyof WorksheetState["meta"], value: string) => {
      setState((s) => ({ ...s, meta: { ...s.meta, [key]: value } }));
    },
    []
  );

  const setEvidence = useCallback((idx: number, value: string) => {
    setState((s) => {
      const ev = s.evidence.slice();
      ev[idx] = value;
      return { ...s, evidence: ev };
    });
  }, []);

  const setAssumption = useCallback((idx: number, value: boolean) => {
    setState((s) => {
      const a = s.assumptions.slice();
      a[idx] = value;
      return { ...s, assumptions: a };
    });
  }, []);

  const setVerdict = useCallback((v: WorksheetState["verdict"]) => {
    setState((s) => ({ ...s, verdict: v }));
  }, []);

  const setActionText = useCallback((idx: number, value: string) => {
    setState((s) => {
      const a = s.actions.map((x) => ({ ...x }));
      a[idx].text = value;
      return { ...s, actions: a };
    });
  }, []);

  const setActionOwner = useCallback((idx: number, value: string) => {
    setState((s) => {
      const a = s.actions.map((x) => ({ ...x }));
      a[idx].owner = value;
      return { ...s, actions: a };
    });
  }, []);

  const handleReset = useCallback(() => {
    if (
      typeof window !== "undefined" &&
      !window.confirm("Clear every field on this worksheet? This cannot be undone.")
    ) {
      return;
    }
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    const next = emptyState();
    next.meta.date = new Date().toISOString().slice(0, 10);
    setState(next);
  }, []);

  const handlePrint = useCallback(() => {
    if (typeof window !== "undefined") window.print();
  }, []);

  const handleCopy = useCallback(async () => {
    const lines: string[] = [];
    lines.push("# Five Whys — Prixa Decision Worksheet");
    lines.push("");
    const meta = [state.meta.owner, state.meta.date, state.meta.squad, state.meta.id]
      .map((v) => v.trim())
      .filter(Boolean);
    if (meta.length) lines.push("_" + meta.join(" · ") + "_");
    lines.push("");
    lines.push("**Proposal:** " + (state.steps[0].trim() || "—"));
    lines.push("");
    for (let i = 1; i <= 5; i++) {
      const a = state.steps[i].trim() || "—";
      const ev = state.evidence[i - 1].trim();
      const assume = state.assumptions[i - 1] ? " _(assumption)_" : "";
      lines.push(`**Why ${i}.** ${a}${assume}`);
      if (ev) lines.push(`   ↳ evidence: ${ev}`);
      lines.push("");
    }
    lines.push("**Root cause:** " + (state.steps[6].trim() || "—"));
    lines.push("");
    lines.push("**Verdict:** " + (state.verdict || "—"));
    lines.push("");
    const horizons = ["7d", "30d", "90d"];
    for (let i = 0; i < 3; i++) {
      const txt = state.actions[i].text.trim();
      const own = state.actions[i].owner.trim();
      if (txt) lines.push(`- [${horizons[i]}] ${txt}${own ? " — " + own : ""}`);
    }
    const md = lines.join("\n");
    try {
      await navigator.clipboard.writeText(md);
      setCopyLabel("✓ Copied");
      setTimeout(() => setCopyLabel("Copy"), 1400);
    } catch {
      window.alert(md);
    }
  }, [state]);

  const scrollToStep = useCallback((step: number) => {
    const el = textareaRefs.current[step];
    if (!el) return;
    const rect = el.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + rect.top - 120, behavior: "smooth" });
    el.focus({ preventScroll: true });
  }, []);

  const registerStepRef = useCallback(
    (step: number) => (el: HTMLTextAreaElement | null) => {
      textareaRefs.current[step] = el;
    },
    []
  );

  const stepLabels = ["Proposal", "First why", "Second why", "Third why", "Fourth why", "Fifth why", "Root cause"];
  const stepGlyphs = ["P", "1", "2", "3", "4", "5", "R"];

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/prixa-logo.png" alt="Prixa" />
          </div>
          <span className="brand-sub">Five Whys · Decision Worksheet</span>
        </div>
        <div className="top-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={handleReset}
            title="Clear all fields"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M3 12a9 9 0 1 0 3-6.7" />
              <path d="M3 4v5h5" />
            </svg>
            Reset
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={handleCopy}
            title="Copy as markdown"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <rect x="9" y="9" width="11" height="11" rx="2" />
              <path d="M5 15V5a2 2 0 0 1 2-2h10" />
            </svg>
            {copyLabel}
          </button>
          <button type="button" className="btn primary" onClick={handlePrint}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M6 9V3h12v6" />
              <rect x="4" y="9" width="16" height="8" rx="1" />
              <path d="M6 17h12v4H6z" />
            </svg>
            Export
          </button>
        </div>
      </header>

      <main className="wrap">
        {/* HEADER CARD */}
        <section className="header">
          <div className="header-left">
            <span className="eyebrow">
              <span className="dot"></span>Method · Root cause analysis
            </span>
            <h1>
              The <span className="accent">Five Whys</span>
              <br />
              baseline for any new bet.
            </h1>
            <p className="lede">
              A structured way to interrogate a decision before you commit roadmap to it. Start with the proposal. Ask <em>why</em> five times. Each answer becomes the question for the next. If the root cause is real, build. If it&apos;s a symptom, reframe.
            </p>

            <div className="meta">
              <div className="meta-cell">
                <span className="meta-label">Owner</span>
                <input
                  className="meta-input"
                  placeholder="Your name"
                  value={state.meta.owner}
                  onChange={(e) => setMeta("owner", e.target.value)}
                />
              </div>
              <div className="meta-cell">
                <span className="meta-label">Date</span>
                <input
                  className="meta-input"
                  type="date"
                  value={state.meta.date}
                  onChange={(e) => setMeta("date", e.target.value)}
                />
              </div>
              <div className="meta-cell">
                <span className="meta-label">Squad</span>
                <input
                  className="meta-input"
                  placeholder="e.g. Growth Pod"
                  value={state.meta.squad}
                  onChange={(e) => setMeta("squad", e.target.value)}
                />
              </div>
              <div className="meta-cell">
                <span className="meta-label">Decision ID</span>
                <input
                  className="meta-input mono"
                  placeholder="PRX-0042"
                  value={state.meta.id}
                  onChange={(e) => setMeta("id", e.target.value)}
                />
              </div>
            </div>
          </div>

          <aside className="header-right">
            <div>
              <div className="stepper-title">Progress</div>
              <div className="stepper">
                {stepLabels.map((label, i) => {
                  const filled = state.steps[i].trim().length > 0;
                  return (
                    <button
                      key={i}
                      type="button"
                      className={`step-pip${filled ? " filled" : ""}`}
                      onClick={() => scrollToStep(i)}
                    >
                      <span className="num">{stepGlyphs[i]}</span>
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="progress">
              <span>
                <strong>{filledCount}</strong> / 7
              </span>{" "}
              · fields complete
            </div>
          </aside>
        </section>

        {/* PROBLEM */}
        <section className="problem">
          <div className="problem-row">
            <div className="badge-circle">P</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="field-label">
                The proposal
                <span className="hint">— state it as a single, falsifiable sentence</span>
              </div>
              <AutoTextarea
                value={state.steps[0]}
                onChange={(v) => setStep(0, v)}
                placeholder="What are you considering building or doing?"
                rows={2}
                registerRef={registerStepRef(0)}
              />
            </div>
          </div>
        </section>

        {/* WHY CHAIN */}
        <div className="chain">
          {WHY_SEEDS.map((seed, i) => {
            const n = i + 1;
            const prev = state.steps[n - 1];
            const q = quotedFrom(prev);
            const filled = state.steps[n].trim().length > 0;
            const isAssumption = state.assumptions[i];
            return (
              <div key={n}>
                {i > 0 && (
                  <div className="connector">
                    <svg className="arrow" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 14L1 6h14z" />
                    </svg>
                  </div>
                )}
                <section
                  className={`why${filled ? " filled" : ""}${
                    isAssumption ? " is-assumption" : ""
                  }`}
                >
                  <div className="why-head">
                    <div className="why-num">
                      {n}
                      <small>WHY</small>
                    </div>
                    <div className="why-title">
                      {seed.title}{" "}
                      <span className={`quoted-prev${q.empty ? " empty" : ""}`}>
                        {q.text}
                      </span>
                      ?
                    </div>
                    <div className="why-tag">{seed.tag}</div>
                  </div>
                  <div className="why-body">
                    <AutoTextarea
                      className="answer"
                      value={state.steps[n]}
                      onChange={(v) => setStep(n, v)}
                      placeholder={seed.placeholder}
                      rows={2}
                      registerRef={registerStepRef(n)}
                    />
                    <div className="evidence-row">
                      <span className="evidence-label">Evidence ↳</span>
                      <input
                        className="evidence-input"
                        placeholder={seed.evidence}
                        value={state.evidence[i]}
                        onChange={(e) => setEvidence(i, e.target.value)}
                      />
                      <label className="assumption-flag">
                        <input
                          type="checkbox"
                          checked={state.assumptions[i]}
                          onChange={(e) => setAssumption(i, e.target.checked)}
                        />
                        <span className="swatch"></span>
                        <span>Assumption — needs validation</span>
                      </label>
                    </div>
                  </div>
                </section>
              </div>
            );
          })}
        </div>

        {/* ROOT CAUSE / DECISION */}
        <section className="root">
          <div className="root-head">
            <div>
              <div className="root-eyebrow">
                <strong>Root cause</strong> · the answer to the fifth why
              </div>
              <h2>So… should we build it?</h2>
            </div>
            <div style={{ display: "flex", gap: 8, position: "relative" }}>
              {(["build", "reframe", "park"] as const).map((v) => {
                const swatchColor =
                  v === "build" ? "#6FE6A1" : v === "reframe" ? "var(--amber)" : "var(--coral)";
                return (
                  <label
                    key={v}
                    className="assumption-flag"
                    style={{
                      background: "rgba(255,255,255,.08)",
                      border: "1px solid rgba(255,255,255,.18)",
                    }}
                  >
                    <input
                      type="radio"
                      name="verdict"
                      value={v}
                      checked={state.verdict === v}
                      onChange={() => setVerdict(v)}
                    />
                    <span
                      className="swatch"
                      style={{
                        borderColor: swatchColor,
                        background: state.verdict === v ? swatchColor : "transparent",
                      }}
                    ></span>
                    <span style={{ color: "rgba(255,255,255,.9)" }}>
                      {v.charAt(0).toUpperCase() + v.slice(1)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
          <AutoTextarea
            value={state.steps[6]}
            onChange={(v) => setStep(6, v)}
            placeholder="In plain English: the real reason this matters. If it's not a system-level cause, push one more why."
            rows={2}
            registerRef={registerStepRef(6)}
          />

          <div className="actions-grid">
            {[
              { head: "Next experiment", pill: "7 DAYS", placeholder: "Smallest thing that would falsify the root cause" },
              { head: "Success signal", pill: "30 DAYS", placeholder: "The metric that would prove this is worth building" },
              { head: "Kill criteria", pill: "90 DAYS", placeholder: "The signal that tells us to walk away" },
            ].map((card, i) => (
              <div className="action-card" key={i}>
                <div className="head">
                  <span>{card.head}</span>
                  <span className="pill">{card.pill}</span>
                </div>
                <AutoTextarea
                  value={state.actions[i].text}
                  onChange={(v) => setActionText(i, v)}
                  placeholder={card.placeholder}
                  rows={2}
                />
                <div className="action-meta">
                  <span>Owner →</span>
                  <input
                    placeholder="@name"
                    value={state.actions[i].owner}
                    onChange={(e) => setActionOwner(i, e.target.value)}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="foot">
          <div className="lhs">
            <span className="saved-pip">
              <span className="dot"></span>
              <span>{savedAt}</span>
            </span>
            <span>·</span>
            <span>
              Five Whys © Sakichi Toyoda, 1930s · Template for internal Prixa use
            </span>
          </div>
          <div>v1.0 · baseline</div>
        </div>
      </main>
    </>
  );
}
