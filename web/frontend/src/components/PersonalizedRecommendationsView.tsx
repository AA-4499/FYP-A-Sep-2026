import React from 'react';
import { Activity, ArrowRight, BrainCircuit, Clock3, Database, Utensils, MoonStar, ShieldCheck } from 'lucide-react';
import type { PersonalizedRecommendation, RecommendationKnowledgeSummary } from '../lib/patientRecommendations';

const icons = { 'Meal planning': Utensils, Movement: Activity, Rest: MoonStar };

export function PersonalizedRecommendationsView({
  recommendations,
  knowledge,
  updatedAt,
  onOpenHealth,
  onOpenWhatIf,
}: {
  recommendations: PersonalizedRecommendation[];
  knowledge: RecommendationKnowledgeSummary;
  updatedAt: string;
  onOpenHealth: () => void;
  onOpenWhatIf: () => void;
}) {
  return <div className="space-y-5" data-testid="personalized-recommendations">
    <header className="rounded-3xl border border-teal-100 bg-gradient-to-br from-teal-50 to-white p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-200 bg-white px-2.5 py-1 text-[11px] font-bold text-teal-800"><BrainCircuit size={14}/> Updated from your health data</span>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">My recommendations</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">Suggestions use dated readings, your latest What-if forecast and reviewed Knowledge Graph links when available. They refresh when health data or a forecast changes.</p>
        </div>
        <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-500"><Clock3 size={13}/> Updated {updatedAt}</p>
      </div>
      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={onOpenHealth} className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700 hover:border-teal-300">Review My health <ArrowRight size={14}/></button>
        <button type="button" onClick={onOpenWhatIf} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800">Plan a What-if meal <Utensils size={14}/></button>
      </div>
    </header>

    <section className="grid gap-3 sm:grid-cols-3" aria-label="Recommendation data connections">
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="flex items-center gap-2 text-xs font-bold text-slate-800"><Activity size={15} className="text-teal-700"/>Recorded health</p><p className="mt-2 text-xs leading-5 text-slate-500">Uses dated readings and keeps old records labelled as historical.</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="flex items-center gap-2 text-xs font-bold text-slate-800"><Database size={15} className="text-blue-700"/>What-if forecast</p><p className="mt-2 text-xs leading-5 text-slate-500">Uses the latest available baseline and changed-plan curves; simulated values are not measurements.</p></div>
      <div className="rounded-2xl border border-slate-200 bg-white p-4"><p className="flex items-center gap-2 text-xs font-bold text-slate-800"><BrainCircuit size={15} className="text-purple-700"/>Knowledge Graph</p><p className="mt-2 text-xs leading-5 text-slate-500">{knowledge.available ? `${knowledge.matchedConcepts} patient-linked concepts; ${knowledge.reviewedLinks} reviewed relationships matched these suggestions. ${knowledge.reviewedLinks === 0 ? 'No reviewed link is being used; suggestions still use health data.' : ''}` : 'Not connected. Data-based suggestions still work without it.'}</p></div>
    </section>

    <div className="grid gap-4 lg:grid-cols-2">
      {recommendations.map(item => {
        const Icon = icons[item.category as keyof typeof icons] ?? ShieldCheck;
        const open = item.action === 'open_what_if' ? onOpenWhatIf : onOpenHealth;
        return <article key={item.id} className={`rounded-2xl border bg-white p-5 shadow-sm ${item.priority === 'For review' ? 'border-amber-200' : 'border-slate-200'}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-teal-50 px-2.5 py-1 text-[10px] font-bold text-teal-800"><Icon size={13}/>{item.category}</span>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${item.priority === 'For review' ? 'bg-amber-50 text-amber-800' : 'bg-slate-100 text-slate-600'}`}>{item.priority}</span>
          </div>
          <h2 className="mt-4 text-base font-bold leading-6 text-slate-900">{item.title}</h2>
          <p className="mt-2 text-sm leading-6 text-slate-700">{item.patientMessage}</p>
          <div className="mt-4 rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">When</p>
            <p className="mt-1 text-xs font-semibold text-slate-800">{item.timing}</p>
          </div>
          <details className="mt-3 text-xs">
            <summary className="cursor-pointer font-semibold text-teal-800">Why this suggestion</summary>
            <p className="mt-2 leading-5 text-slate-600">{item.rationale}</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-slate-500">{item.basis.map((basis, index) => <li key={`${item.id}-basis-${index}`}>{basis}</li>)}</ul>
            {item.knowledgeLinks.length > 0 && <p className="mt-2 flex items-center gap-1.5 text-purple-700"><BrainCircuit size={12}/>Related to reviewed Knowledge Graph concepts.</p>}
          </details>
          {item.action && <button type="button" onClick={open} className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-teal-800 hover:text-teal-950">{item.action === 'open_what_if' ? 'Open My digital twin What-if' : 'Open My health'}<ArrowRight size={14}/></button>}
        </article>;
      })}
    </div>

    <p className="rounded-xl border border-slate-200 bg-white p-4 text-[11px] leading-5 text-slate-500">These are transparent, optional planning suggestions, not a diagnosis or treatment plan. Forecasts are model outputs and cannot establish cause or benefit. Do not change medication from this page; follow your care team’s instructions.</p>
  </div>;
}
