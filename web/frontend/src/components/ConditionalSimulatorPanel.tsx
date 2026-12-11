import React, { useEffect, useId, useRef, useState } from 'react';
import { Activity, Download, RefreshCw, Settings2 } from 'lucide-react';
import type { Patient } from '../types';
import type { GlucoseForecast } from '../lib/forecast';
import { getForecastApiUrl, saveForecastApiUrl } from '../lib/forecast';
import { loadConditionalSession, forecastConditionalSession, defaultConditionalEngine, type ConditionalEngine, type ConditionalSession, type ConditionalSource } from '../lib/conditionalSession';
import { conditionalPlanFromSchedule, emptyConditionalPlan } from '../lib/conditionalScenario';
import { predictionHighlights } from '../lib/resultHighlights';
import { savePrediction } from '../lib/predictionResults';
import type { ScenarioDraft, compileScenario } from '../lib/scenario';
import type { ConditionalResult } from '../lib/conditionalPrediction';
import { ScenarioBuilder } from './ScenarioBuilder';
import { PredictionChart } from './PredictionChart';
import { ForecastIntervalControl } from './ForecastIntervalControl';
import { sampleForecast, type ForecastInterval } from '../lib/forecastSampling';

const card = 'rounded-2xl border border-slate-200/80 bg-white p-5 shadow-sm sm:p-6';
const field = 'rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm';
type Compiled = ReturnType<typeof compileScenario>;

/** Keep the chart + existing event editor; run both curves through the v3 model. */
export function ConditionalSimulatorPanel({patient, allowInsulin = false, initialTab = 'forecast', onForecastUpdate}: {patient: Patient; allowInsulin?: boolean; initialTab?: 'forecast'|'events'; onForecastUpdate?: (forecast: GlucoseForecast | null, updatedAt: string | null) => void}) {
  const [source, setSource] = useState<ConditionalSource>('supabase');
  const [engine, setEngine] = useState<ConditionalEngine>(() => defaultConditionalEngine());
  const [workspaceTab,setWorkspaceTab]=useState<'forecast'|'events'>('forecast');
  const tabId=useId();
  const [showHistory, setShowHistory] = useState(false);
  const [interval,setInterval]=useState<ForecastInterval>(15);
  const [resultLabel,setResultLabel]=useState('');
  const [revision, setRevision] = useState(0);
  const [session, setSession] = useState<ConditionalSession | null>(null);
  const [baseline, setBaseline] = useState<GlucoseForecast | null>(null);
  const [forecast, setForecast] = useState<GlucoseForecast | null>(null);
  const [drafts, setDrafts] = useState<ScenarioDraft[]>([]);
  const [schedule, setSchedule] = useState<Compiled['schedule']>([]);
  const [applied, setApplied] = useState('');
  const [explanations, setExplanations] = useState<ConditionalResult['explanations']>([]);
  const [busy, setBusy] = useState(true), [saving, setSaving] = useState(false);
  const [error, setError] = useState(''), [saveError, setSaveError] = useState(''), [notice, setNotice] = useState('');
  const [snapshot, setSnapshot] = useState('');
  const [connectionOpen, setConnectionOpen] = useState(false), [apiUrl, setApiUrl] = useState(getForecastApiUrl);
  const controller = useRef<AbortController | null>(null);
  const resultRevision = useRef(0);
  const current = session?.patientId === patient.id && session.source === source && (session.engine ?? 'browser') === engine && forecast?.patient_id === patient.id ? forecast : null;
  const integrated=session?.model?.version===2;
  const dirty = drafts.length > 0 && applied !== JSON.stringify(drafts);

  useEffect(() => {
    controller.current?.abort();
    const abort = new AbortController(); controller.current = abort;
    setSession(null); setForecast(null); setBaseline(null); setDrafts([]); setSchedule([]); setApplied('');
    onForecastUpdate?.(null, null);
    setBusy(true); setError(''); setNotice(''); setSaveError(''); setExplanations([]); resultRevision.current++;
    (async () => {
      try {
        const loaded = await loadConditionalSession(patient, source, abort.signal, engine);
        const output = await forecastConditionalSession(loaded, emptyConditionalPlan, emptyConditionalPlan, abort.signal);
        if (abort.signal.aborted) return;
        setSession(loaded); setBaseline(output.forecast); setForecast(output.forecast); setExplanations(output.comparison.explanations ?? []); setSnapshot(crypto.randomUUID());
      } catch (failure) { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'Forecast unavailable.'); }
      finally { if (!abort.signal.aborted) setBusy(false); }
    })();
    return () => {abort.abort(); controller.current?.abort();};
  }, [patient.id, source, revision, engine, onForecastUpdate]);

  useEffect(() => { setWorkspaceTab(initialTab); }, [initialTab]);

  useEffect(() => {
    if (current && !busy) onForecastUpdate?.(current, new Date().toISOString());
  }, [current, busy, onForecastUpdate]);

  function edit(next: ScenarioDraft[]) {
    controller.current?.abort(); setBusy(false);
    setDrafts(next); setForecast(baseline); setSchedule([]); setApplied(''); setExplanations([]);
    setError(''); setNotice(''); setSaveError(''); setSnapshot(crypto.randomUUID()); resultRevision.current++;
  }

  async function runScenario(compiled: Compiled) {
    if (!session || !current) return false;
    controller.current?.abort(); const abort = new AbortController(); controller.current = abort;
    const draftKey = JSON.stringify(drafts);
    setBusy(true); setError(''); setNotice(''); setSaveError(''); resultRevision.current++;
    try {
      const output = await forecastConditionalSession(session, emptyConditionalPlan, conditionalPlanFromSchedule(compiled), abort.signal);
      if (abort.signal.aborted) return false;
      setForecast(output.forecast); setSchedule(compiled.schedule); setApplied(draftKey);
      setExplanations(output.comparison.explanations); setSnapshot(crypto.randomUUID()); setWorkspaceTab('forecast');
      return true;
    } catch (failure) {
      if (!abort.signal.aborted) {setForecast(baseline); setSchedule([]); setApplied(''); setError(failure instanceof Error ? failure.message : 'The model comparison could not run.');}
      return false;
    } finally {if (!abort.signal.aborted) setBusy(false);}
  }

  async function save() {
    if (!current || busy || dirty) return;
    const savedRevision = resultRevision.current;
    setSaving(true); setSaveError('');
    try {
      const events = schedule.map(row => `${row.at} source clock | ${row.description} | ${row.kind === 'meal' ? `${row.amount} g food; ${row.carbohydrate} g total carbohydrate${row.protein?.trim()?`; protein ${row.protein} g; fat ${row.fat} g; fiber ${row.fiber} g`:''}` : row.kind==='activity'?`${row.amount} min; ${row.met} MET; ${(Number(row.amount)*Number(row.met)).toFixed(1)} MET-min; activity reference ${row.activityId}` : `${row.amount} U ${row.insulinFormulation} bolus`}`).join('\n');
      await savePrediction({id:snapshot,patient_id:patient.id,engine:'gru',model_sha256:current.model_sha256,output:{...current,result_label:resultLabel.trim()||undefined},scenario:null,
        event_summary:events ? `Baseline: no added future events.\nChanged plan:\n${events}\nOther future intake/exposure is unknown.` : 'Baseline only: no added future events; unrecorded intake and insulin remain unknown.'});
      if (resultRevision.current === savedRevision) {
        setNotice('Saved to prediction history with model version and complete event inputs.');
        onForecastUpdate?.(current, new Date().toISOString());
      }
    } catch (failure) {if (resultRevision.current === savedRevision) setSaveError(failure instanceof Error ? failure.message : 'Unable to save.');}
    finally {setSaving(false);}
  }

  function download() {
    if (!current) return;
    const csv = ['timestamp,baseline_mg_dl,scenario_mg_dl,model_version,checkpoint_sha256',...current.baseline.map((point,i)=>`${point.timestamp},${point.value},${current.scenario[i].value},${current.model_version},${current.model_sha256}`)].join('\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'})), link=document.createElement('a');
    link.href=url; link.download=`glucose-v3-${patient.id}-6h.csv`; link.click(); URL.revokeObjectURL(url);
  }

  return <div className="space-y-5" data-testid="conditional-simulator">
    <section className={`${card} flex flex-wrap items-center justify-between gap-4 !py-4`}>
      <div><p className="flex items-center gap-2 text-sm font-semibold"><Activity size={17} className="text-teal-700"/>Digital twin</p><p className="mt-1 text-xs text-slate-500">Conditional GRU v3{integrated?' with nutrition & activity':''} ({engine==='server'?'Render Python server':'browser inference'})</p></div>
      <details className="min-w-0"><summary className="cursor-pointer text-xs font-semibold text-slate-600">Data &amp; connection</summary><div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">Engine<select className={`${field} max-w-full`} aria-label="Simulator inference engine" value={engine} onChange={event => setEngine(event.target.value as ConditionalEngine)}><option value="browser">Browser GRU v3 (6h · Fast)</option><option value="server">Render Server (PyTorch GRU v3)</option></select></label>
        <label className="flex flex-wrap items-center gap-2 text-xs text-slate-600">Data source<select className={`${field} max-w-full`} aria-label="Simulator data source" value={source} onChange={event => setSource(event.target.value as ConditionalSource)}><option value="supabase">Authorized Supabase visit</option><option value="local">Local workbook, Python service</option></select></label>
        <span className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600">{engine==='server'?'4-horizon PyTorch server':'6-hour forecast · 24 trained outputs'}</span>
        <button type="button" className="rounded-lg border border-slate-200 p-2 text-slate-600" aria-label="Refresh forecast history" disabled={busy} onClick={()=>setRevision(v=>v+1)}><RefreshCw size={16}/></button>
        {(source==='local'||engine==='server')&&<button type="button" aria-label="Model service connection" className="rounded-lg border border-slate-200 p-2 text-slate-600" onClick={()=>setConnectionOpen(v=>!v)}><Settings2 size={16}/></button>}
      </div></details>
    </section>
    {connectionOpen&&(source==='local'||engine==='server')&&<form className={`${card} flex flex-wrap gap-3`} onSubmit={event=>{event.preventDefault();try{saveForecastApiUrl(apiUrl);setConnectionOpen(false);setRevision(v=>v+1);}catch(failure){setError(failure instanceof Error?failure.message:'Invalid service address.');}}}><label className="grow text-sm">Python model service address<input className={`${field} mt-2 w-full`} value={apiUrl} onChange={event=>setApiUrl(event.target.value)} placeholder="https://your-service.onrender.com"/></label><button className="rounded-xl bg-teal-700 px-4 py-2 text-sm text-white">Connect</button></form>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
      {[['Latest recorded CGM',current?`${current.latest_glucose.toFixed(1)} mg/dL`:'Awaiting history'],['Estimated bolus IOB',current?.exposure?`${current.exposure.iob_units.toFixed(2)} U`:'Unavailable'],['What-if difference at 6h',current?.scenario_enabled?`${current.scenario_end-current.baseline_end>=0?'+':''}${(current.scenario_end-current.baseline_end).toFixed(1)} mg/dL`:'No events applied']].map(([label,value])=><section key={label} className={`${card} !p-4`}><p className="text-xs text-slate-500">{label}</p><p className="mt-2 text-xl font-semibold text-slate-900">{value}</p></section>)}
    </div>
    {error&&<div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950"><p className="font-semibold">Prediction results are unavailable</p><p className="mt-2">{error}</p><button className="mt-3 font-semibold underline" onClick={()=>setRevision(v=>v+1)}>Reload history and model</button></div>}
    <div className="min-w-0 space-y-4" data-testid="twin-workspace">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-2">
        <div role="tablist" aria-label="Digital twin workspace" className="flex min-w-0 gap-1">{(['forecast','events'] as const).map(tab=><button key={tab} type="button" role="tab" id={`${tabId}-${tab}-tab`} aria-controls={`${tabId}-${tab}`} aria-selected={workspaceTab===tab} onClick={()=>setWorkspaceTab(tab)} className={`rounded-xl px-4 py-2.5 text-xs font-semibold transition ${workspaceTab===tab?'bg-teal-700 text-white':'text-slate-600 hover:bg-slate-50'}`}>{tab==='forecast'?'Prediction':`What-if events (${drafts.length})`}</button>)}</div>
        <span className="px-2 text-xs text-slate-500">{dirty?'Draft changes':current?.scenario_enabled?'Plan applied':'Recorded baseline'}</span>
      </div>
      {workspaceTab==='forecast'&&<div id={`${tabId}-forecast`} role="tabpanel" aria-labelledby={`${tabId}-forecast-tab`} className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-3"><p className="text-xs leading-5 text-slate-600">{drafts.length?`${drafts.length} event${drafts.length===1?'':'s'} in your plan. ${dirty?'Run your draft to compare.':'Review or adjust your what-if plan.'}`:'Compare your recorded baseline with a food, insulin or activity plan.'}</p><button type="button" onClick={()=>setWorkspaceTab('events')} className="shrink-0 rounded-lg bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-800">{drafts.length?'Edit events':'Add what-if events'}</button></div>
        <section className={card} data-testid="prediction-panel" aria-busy={busy}>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><ForecastIntervalControl value={interval} onChange={setInterval}/><label className="text-xs text-slate-600">Result name<input aria-label="Result name" maxLength={120} value={resultLabel} onChange={e=>{setResultLabel(e.target.value);setNotice('');setSnapshot(crypto.randomUUID());}} placeholder="Optional name for prediction history" className="ml-2 rounded-lg border border-slate-200 px-3 py-2"/></label></div>
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-semibold tracking-tight text-black sm:text-lg">Glucose prediction</h2><p className="mt-1 text-xs leading-5 text-slate-500">{integrated?'One v3 decoder combines the same history with scheduled food, bolus IOB, meal composition and physical activity.':'Both curves use the same history and trained decoder. The changed plan recalculates future bolus IOB.'}</p></div><div className="flex gap-2"><button type="button" disabled={!current||busy} onClick={download} className="rounded-lg border border-slate-200 p-2 disabled:opacity-40" aria-label="Download prediction CSV"><Download size={16}/></button><button type="button" onClick={()=>void save()} disabled={!current||busy||saving||dirty||!!notice} className="rounded-xl bg-teal-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">{saving?'Saving…':notice?'Saved':'Save to prediction history'}</button></div></div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><span className="rounded-full bg-slate-50 px-2.5 py-1 text-xs font-semibold text-black">CGM &middot; mg/dL</span><div className="flex gap-1 rounded-xl bg-slate-50 p-1" role="group" aria-label="Chart time window">{[false,true].map(history=><button key={String(history)} type="button" aria-pressed={showHistory===history} onClick={()=>setShowHistory(history)} className={`rounded-lg px-3 py-2 text-xs font-medium ${showHistory===history?'bg-white text-black shadow-sm':'text-slate-600'}`}>{history?'History + forecast':'Forecast only'}</button>)}</div></div>
          <PredictionChart markSamples clockLabel="source clock" forecastStart={showHistory?current?.forecast_start:undefined} loading={busy} events={current?.scenario_enabled?schedule.map(row=>({id:row.id,kind:row.kind,at:row.at,label:row.kind==='meal'?`Meal: ${row.description} (${row.carbohydrate} g carbs)`:row.kind==='insulin'?`Insulin: ${row.amount} U`:row.kind==='activity'?`Activity: ${row.description} (${row.amount} min)`:row.description,shortLabel:row.kind==='meal'?'Food':row.kind==='insulin'?`Insulin ${row.amount}U`:row.kind==='activity'?`Activity ${row.amount}m`:row.kind,durationMinutes:row.kind==='activity'?Number(row.amount)||undefined:undefined})):[]} series={[...(showHistory?[{key:'observed',label:'Observed CGM',color:'#64748b',points:current?.observed??[]}]:[]),{key:'baseline',label:'Baseline estimate',color:'#2563eb',points:current?sampleForecast(current.baseline,current.forecast_start,interval):[]},...(current?.scenario_enabled?[{key:'scenario',label:'What-if estimate',color:'#7c3aed',points:sampleForecast(current.scenario,current.forecast_start,interval)}]:[])]}/>
          {!busy&&!dirty&&current?.shap_explanation&&current.shap_explanation.features.length>0&&(()=>{
            const shap=current.shap_explanation!;
            const maxAbs=Math.max(...shap.features.map(f=>f.abs_shap_value),0.01);
            return <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4" data-testid="shap-attributions">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-slate-900">Feature attributions (Exact Grouped SHAP)</h3>
                  <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-800">+{shap.target_horizon_min} min</span>
                </div>
                <p className="text-xs font-medium text-slate-600">Base {shap.base_value_mg_dl.toFixed(1)} &rarr; Predicted {shap.predicted_value_mg_dl.toFixed(1)} mg/dL</p>
              </div>
              <ul className="mt-3 space-y-2">
                {shap.features.map(feature=>{
                  const positive=feature.direction==='positive';
                  const widthPct=Math.min(100,Math.max(feature.abs_shap_value>0.01?4:0,(feature.abs_shap_value/maxAbs)*100));
                  const signed=`${feature.shap_value>=0?'+':''}${feature.shap_value.toFixed(1)} mg/dL`;
                  return <li key={feature.feature_key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate font-medium text-slate-700"><span className="mr-1.5 text-slate-400">#{feature.rank}</span>{feature.label}</span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${positive?'border-rose-200 bg-rose-50 text-rose-700':'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{signed}</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/70">
                      <div className={`h-full rounded-full ${positive?'bg-rose-500':'bg-emerald-500'}`} style={{width:`${widthPct}%`}}/>
                    </div>
                  </li>;
                })}
              </ul>
            </div>;
          })()}
          {!busy&&!dirty&&!current?.shap_explanation&&explanations.length>0&&(
            <div className="mt-5 rounded-xl border border-slate-200/80 bg-slate-50/70 p-4" data-testid="shap-attributions">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-slate-900">Feature sensitivity (Legacy grouped ablation)</h3>
                <span className="rounded-full bg-slate-200/70 px-2 py-0.5 text-[11px] font-medium text-slate-600">+360 min</span>
              </div>
              <ul className="mt-3 space-y-1.5">
                {explanations.map(item=>{
                  const positive=item.change>=0;
                  return <li key={item.name} className="flex items-center justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate text-slate-700">{item.name}</span>
                    <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-semibold ${positive?'border-rose-200 bg-rose-50 text-rose-700':'border-emerald-200 bg-emerald-50 text-emerald-700'}`}>{positive?'+':''}{item.change.toFixed(1)} mg/dL</span>
                  </li>;
                })}
              </ul>
            </div>
          )}
          <details className="mt-5 rounded-xl bg-slate-50 p-4 text-xs leading-6" data-testid="range-explanation"><summary className="cursor-pointer font-semibold">Forecast explanation &amp; limitations</summary><p className="mt-3">The decoder directly predicts each 15-minute step through six hours. The 30/60-minute views select those outputs; no missing horizons are interpolated. Both plans use the same recorded history. Unrecorded events remain unknown. No calibrated uncertainty band or causal treatment effect is available.</p></details>
          {dirty&&<p role="status" className="mt-3 rounded-xl bg-blue-50 p-3 text-xs text-blue-900">Draft events are not applied. The chart shows the baseline until you run the what-if simulation.</p>}
          {busy&&<p role="status" className="mt-3 text-sm text-teal-700">{engine==='server'?'Contacting Render PyTorch server (may take ~30s if waking from sleep)…':session?'Running the v3 decoder for both plans…':'Loading authorized history and verified model…'}</p>}
          {notice&&<p role="status" className="mt-3 text-xs text-teal-700">{notice}</p>}{saveError&&<p role="alert" className="mt-3 text-xs text-rose-700">{saveError}</p>}
        </section>
        {current&&<details className={card}><summary className="cursor-pointer font-semibold">Forecast values</summary><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm"><caption className="sr-only">Direct model outputs in mg/dL</caption><thead className="text-xs text-slate-500"><tr><th className="pb-3">Horizon</th><th>Baseline</th><th>What-if</th><th>Difference</th></tr></thead><tbody>{(current.horizons_minutes?.length ? current.horizons_minutes.map((h, i) => [h, i] as const) : Array.from({length:24},(_,i)=>[(i+1)*15,i] as const).filter(([h])=>h%interval===0)).filter(([,i])=>Boolean(current.baseline[i+1]&&current.scenario[i+1])).map(([h,i])=><tr key={h} className="border-t border-slate-100"><th className="py-3 font-medium">+{h} min</th><td>{current.baseline[i+1].value.toFixed(1)}</td><td>{current.scenario[i+1].value.toFixed(1)}</td><td>{(current.scenario[i+1].value-current.baseline[i+1].value).toFixed(1)}</td></tr>)}</tbody></table></div><details className="mt-5"><summary className="cursor-pointer text-sm font-semibold text-teal-700">Written prediction highlights</summary><ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-slate-700">{predictionHighlights(current).map(line=><li key={line}>{line}</li>)}</ul></details></details>}
        {current&&<details className={card}><summary className="cursor-pointer text-sm font-semibold">Model, data coverage & sensitivity</summary><p className="mt-4 text-sm leading-6">{current.model_version} · {session?.cohort} · origin {current.forecast_start.replace('T',' ').slice(0,19)} source clock.</p><p className="mt-2 text-xs leading-6 text-slate-500">{integrated?'One v3 GRU is jointly trained on Shanghai T2DM and CGMacros T2D-group targets. Activity is learned as MET intensity, without named sport labels. These sources lack joint insulin/activity observations; combined intervention effects are unvalidated. Missing activity and macros remain unknown.':'Age/BMI and supported carbohydrate/bolus exposure are included. Activity is not trained for this cohort.'} Basal, premixed, long-acting, IV and unresolved insulin remain outside estimated bolus IOB.</p>{explanations.length>0&&<ul className="mt-3 list-disc space-y-2 pl-5 text-xs leading-6">{explanations.map(item=><li key={item.name}>{item.name}: {item.change.toFixed(1)} mg/dL sensitivity at 360 min.</li>)}</ul>}<p className="mt-3 text-xs text-slate-500">Grouped ablations show model sensitivity, not causal treatment effects or recommended doses.</p><p className="mt-3 break-all text-xs text-slate-400">Checkpoint: {current.model_sha256}</p></details>}
      </div>}
      <section id={`${tabId}-events`} role="tabpanel" aria-labelledby={`${tabId}-events-tab`} hidden={workspaceTab!=='events'} className={`${card} min-w-0`}><h2 className="text-lg font-semibold">What-if simulator</h2><p className="mt-2 text-xs leading-6 text-slate-500">Schedule food{allowInsulin?' or a hypothetical supported bolus':''}{integrated?', or physical activity':''} within six hours of the recorded origin. {integrated?'Search and select an activity, then enter its duration. ':''}The baseline keeps the same observed history without these additional future events.</p><ScenarioBuilder value={drafts} onChange={edit} start={current?.forecast_start} hours={6} engine={integrated?'integrated':'conditional'} allowedKinds={integrated?(allowInsulin?['meal','insulin','activity']:['meal','activity']):allowInsulin?['meal','insulin']:['meal']} disabled={!current||busy||saving} onRun={runScenario} onReset={()=>edit([])}/></section>
    </div>
  </div>;
}
