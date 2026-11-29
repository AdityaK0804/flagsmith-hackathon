import React from 'react';
import { Columns2, GitCompare, ShieldCheck, Sliders, Sparkles, X } from 'lucide-react';

export type WorkbenchTab = 'flags' | 'audit' | 'drift' | 'split' | 'personas' | 'traffic';

interface JudgeTourBannerProps {
  activeTab: WorkbenchTab;
  onSelectTab: (tab: WorkbenchTab) => void;
  onDismiss: () => void;
}

const STEPS: Array<{
  num: string;
  tab: WorkbenchTab;
  title: string;
  desc: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    num: '01',
    tab: 'split',
    title: 'Split A/B & Segments',
    desc: 'Compare variants side-by-side + flip Enterprise segment live',
    icon: Columns2,
  },
  {
    num: '02',
    tab: 'audit',
    title: 'Statistical Auditor',
    desc: 'Simulate traffic, catch SRM χ² & view Bayesian 95% CI',
    icon: ShieldCheck,
  },
  {
    num: '03',
    tab: 'flags',
    title: 'Remote & Local Eval',
    desc: 'Override backend Local Eval flags, share link, or Push to Flagsmith',
    icon: Sliders,
  },
  {
    num: '04',
    tab: 'drift',
    title: '2 AM Multi-Env Drift',
    desc: 'Spot Staging vs Prod drift, Sync safely, or export flags.yaml',
    icon: GitCompare,
  },
];

export function JudgeTourBanner({
  activeTab,
  onSelectTab,
  onDismiss,
}: JudgeTourBannerProps) {
  return (
    <div className="rounded-lg bg-gradient-to-r from-indigo-950/70 via-slate-900 to-violet-950/60 border border-indigo-500/30 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-indigo-200">
          <Sparkles className="w-4 h-4 text-indigo-400" />
          <span>Interactive 60-Second Walkthrough — Everything Unified on One Screen</span>
        </div>
        <button
          onClick={onDismiss}
          title="Dismiss walkthrough"
          className="p-1 rounded-lg text-slate-400 hover:text-slate-50 hover:bg-slate-800/80 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        {STEPS.map((step) => {
          const Icon = step.icon;
          const active = activeTab === step.tab;
          return (
            <button
              key={step.num}
              onClick={() => onSelectTab(step.tab)}
              className={`text-left p-3 rounded-md border transition cursor-pointer ${
                active
                  ? 'bg-indigo-600/20 border-indigo-400 text-slate-50'
                  : 'bg-slate-950/60 border-slate-800 text-slate-300 hover:border-indigo-500/50 hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold">
                  <Icon className="w-3.5 h-3.5 text-indigo-400" />
                  {step.title}
                </span>
                <span className="text-[10px] font-mono text-indigo-300/80">{step.num}</span>
              </div>
              <p className="text-[11px] text-slate-400 mt-1 leading-snug">{step.desc}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
