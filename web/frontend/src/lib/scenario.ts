import type { FoodReference } from "./foodComposition";
import type { PhysiologyEvent } from "./physiology";

export type ScenarioKind =
  "meal" | "insulin" | "medication" | "activity" | "stress" | "illness";
export type ScenarioEngine='physiology'|'conditional'|'auxiliary'|'integrated';
export interface ScenarioDraft {
  id: string;
  kind: ScenarioKind;
  at: string;
  description: string;
  amount: string;
  carbohydrate: string;
  carbohydrateSource?: "manual" | "usda-cooked-white-rice" | "food-composition";
  foodReference?: FoodReference;
  absorption: string;
  intensity: "moderate" | "intense";
  insulinFormulation?: 'rapid' | 'regular';
  protein?: string;
  fat?: string;
  fiber?: string;
  met?: string;
  activityId?: string;
}
// USDA SR28 NDB 20045: 28.17 g carbohydrate by difference and 0.4 g fibre / 100 g.
// Subtracting fibre is an explicit approximate available-carbohydrate convention.
export const cookedRiceReferenceUrl =
  "https://www.ars.usda.gov/ARSUserFiles/80400535/Data/SR/SR28/reports/sr28fg20.pdf#page=325";
export function cookedRiceCarbohydrate(foodGrams: number, convention: 'available' | 'total' = 'available'): number | null {
  if (!Number.isFinite(foodGrams) || foodGrams <= 0 || foodGrams > 2000)
    return null;
  return Number(((foodGrams * (convention === 'total' ? 28.17 : 28.17 - 0.4)) / 100).toFixed(1));
}
export const eventNames: Record<ScenarioKind, string> = {
  meal: "Food / drink",
  insulin: "Rapid-acting insulin injection",
  medication: "Oral / other diabetes medicine",
  activity: "Physical activity",
  stress: "Stress",
  illness: "Illness",
};
// Dataset timestamps without an offset follow the forecast service's UTC convention.
// datetime-local is intentionally a record-clock input, never the device timezone.
export function recordTime(value: string): number {
  return Date.parse(/[zZ]$|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
}
export function clockInput(value: number): string {
  return Number.isFinite(value)
    ? new Date(value).toISOString().slice(0, 16)
    : "";
}
/** Input bounds mirror the decoder window, including the whole activity. */
export function eventTimeBounds(start:string,hours:number,kind:ScenarioKind,duration:string,engine:ScenarioEngine) {
  const origin=recordTime(start),minute=60000;
  if(!Number.isFinite(origin)||!Number.isFinite(hours)||hours<=0)return {min:'',max:'',end:'',durationKnown:false};
  const rounded=Math.floor(origin/minute)*minute,end=rounded+hours*60*minute;
  const durationMinutes=Number(duration),durationKnown=kind==='activity'&&duration.trim()!==''&&Number.isInteger(durationMinutes)&&durationMinutes>0;
  const first=engine==='auxiliary'&&kind==='activity'?15:1;
  const last=durationKnown?hours*60-durationMinutes:hours*60-(['auxiliary','integrated'].includes(engine)&&kind!=='activity'?0:1);
  return {min:clockInput(rounded+first*minute),max:clockInput(rounded+last*minute),end:clockInput(end),durationKnown};
}

export function defaultEventOffset(kind: ScenarioKind, engine: ScenarioEngine): number {
  return engine === 'auxiliary' && kind === 'activity' ? 15 : 1;
}

export function relativeEventTime(start: string, offsetMinutes: number): string {
  const origin = recordTime(start);
  if (!Number.isFinite(origin) || !Number.isFinite(offsetMinutes)) return '';
  const rounded = Math.floor(origin / 60000) * 60000;
  return clockInput(rounded + Math.round(offsetMinutes) * 60000);
}

export interface RelativeTimeOption {
  minutes: number;
  label: string;
  shortLabel: string;
  at: string;
  disabled: boolean;
}

export function relativeTimeOptions(
  start: string,
  hours: number,
  kind: ScenarioKind,
  duration: string,
  engine: ScenarioEngine,
): RelativeTimeOption[] {
  const origin = recordTime(start);
  if (!Number.isFinite(origin) || !Number.isFinite(hours) || hours <= 0) return [];
  const first = defaultEventOffset(kind, engine);
  const durationMinutes = Number(duration);
  const durationKnown = kind === 'activity' && duration.trim() !== '' && Number.isInteger(durationMinutes) && durationMinutes > 0;
  const last = durationKnown
    ? hours * 60 - durationMinutes
    : hours * 60 - (['auxiliary', 'integrated'].includes(engine) && kind !== 'activity' ? 0 : 1);

  const presets: Array<{ minutes: number; label: string; shortLabel: string }> = [
    { minutes: first, label: 'Now (at last patient data)', shortLabel: 'Now' },
    ...(first < 15 ? [{ minutes: 15, label: 'In 15 minutes', shortLabel: '15 min' }] : []),
    { minutes: 30, label: 'In 30 minutes', shortLabel: '30 min' },
    { minutes: 60, label: 'In 1 hour', shortLabel: '1 hr' },
    { minutes: 120, label: 'In 2 hours', shortLabel: '2 hr' },
    { minutes: 180, label: 'In 3 hours', shortLabel: '3 hr' },
    { minutes: 240, label: 'In 4 hours', shortLabel: '4 hr' },
    { minutes: 300, label: 'In 5 hours', shortLabel: '5 hr' },
    ...(hours > 6
      ? [
          { minutes: 360, label: 'In 6 hours', shortLabel: '6 hr' },
          { minutes: 480, label: 'In 8 hours', shortLabel: '8 hr' },
          { minutes: 600, label: 'In 10 hours', shortLabel: '10 hr' },
        ]
      : []),
  ];

  return presets
    .filter((preset) => preset.minutes <= hours * 60)
    .map((preset) => ({
      ...preset,
      at: relativeEventTime(start, preset.minutes),
      disabled: preset.minutes < first || preset.minutes > last,
    }));
}
export function compileScenario(
  drafts: ScenarioDraft[],
  start: string,
  hours: number,
  engine: ScenarioEngine = 'physiology',
) {
  const origin = recordTime(start);
  if (!Number.isFinite(origin) || !(['auxiliary','integrated'].includes(engine) ? hours===6 : engine === 'conditional' ? [4,6].includes(hours) : engine === 'physiology' && [6, 12].includes(hours)))
    throw new Error(
      engine === 'conditional' ? 'A valid record time and four-hour model window are required.' : "A valid record time and 6- or 12-hour horizon are required.",
    );
  if (!drafts.length || drafts.length > 12)
    throw new Error("Add between 1 and 12 events before running the scenario.");
  const events: PhysiologyEvent[] = [];
  const unmodelled: string[] = [];
  const schedule = drafts
    .map((draft, index) => {
      const label = `Event ${index + 1}`;
      if (!Object.prototype.hasOwnProperty.call(eventNames, draft.kind))
        throw new Error(`${label}: select a supported event type.`);
      if (engine === 'conditional' && !['meal', 'insulin'].includes(draft.kind))
        throw new Error(`${label}: this trained model supports meal carbohydrate and rapid/regular bolus events only.`);
      if (engine === 'auxiliary' && !['meal','activity'].includes(draft.kind))
        throw new Error(`${label}: auxiliary prediction supports meal nutrition and activity only. Use the main model for insulin.`);
      if (engine === 'integrated' && !['meal','insulin','activity'].includes(draft.kind))
        throw Error(`${label}: this v3 checkpoint supports meals, boluses and physical activity.`);
      if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(draft.at))
        throw new Error(`${label}: enter a date and clock time.`);
      const at = recordTime(draft.at);
      if (clockInput(at) !== draft.at)
        throw new Error(`${label}: enter a valid calendar date and time.`);
      // Compare rounded minute boundaries, not fractional minutes in a recorded seed.
      const minute = (at - Math.floor(origin / 60000) * 60000) / 60000;
      if (!Number.isInteger(minute) || minute < 1 || (['auxiliary','integrated'].includes(engine) ? minute > hours*60 : minute >= hours * 60))
        throw new Error(
          `${label}: choose a time after the seed observation and inside the ${hours}-hour window.`,
        );
      if (!draft.description.trim())
        throw new Error(
          `${label}: describe the food, insulin, medicine or activity.`,
        );
      const amount = Number(draft.amount);
      if (
        ["meal", "insulin", "medication", "activity"].includes(draft.kind) &&
        (!draft.amount.trim() || !Number.isFinite(amount) || amount <= 0)
      )
        throw new Error(`${label}: enter a positive amount.`);
      const hasMacros=[draft.protein,draft.fat,draft.fiber].some(v=>typeof v==='string'&&v.trim()!=='');
      if(engine==='auxiliary'||(engine==='integrated'&&((draft.kind==='meal'&&hasMacros)||draft.kind==='activity'))) {
        if(draft.kind==='meal') {
          const fields=[draft.carbohydrate,draft.protein,draft.fat,draft.fiber];
          const [carbs,protein,fat,fiber]=fields.map(Number);
          if(fields.some(v=>typeof v!=='string'||v.trim()==='')||![carbs,protein,fat,fiber].every(Number.isFinite)||carbs<0||carbs>150||protein<0||protein>100||fat<0||fat>100||fiber<0||fiber>40||fiber>carbs||amount>2000||carbs+protein+fat>amount+.1)
            throw Error(`${label}: enter total carbohydrate, protein, fat and fiber in grams (including explicit zeros); totals must fit the food portion and fiber is part of carbohydrate.`);
          if(draft.carbohydrateSource==='food-composition'&&carbs!==foodCarbohydrate(draft.foodReference,amount,'conditional'))throw Error(`${label}: the food reference no longer matches this portion. Re-select the food.`);
          if(draft.carbohydrateSource==='usda-cooked-white-rice'&&carbs!==cookedRiceCarbohydrate(amount,'total'))throw Error(`${label}: the cooked-rice reference no longer matches this portion.`);
        } else {
          const met=Number(draft.met);
          if(engine==='integrated') {
            if(!draft.activityId||!draft.met?.trim()||!Number.isFinite(met)||met<1||met>8||!Number.isInteger(amount)||amount<1||amount>120||minute+amount>hours*60)
              throw Error(`${label}: choose an activity and 1-120 whole minutes, ending within six hours.`);
          } else if(!draft.met?.trim()||!Number.isFinite(met)||met<1||met>8||minute%15!==0||!Number.isInteger(amount)||amount<15||amount>120||amount%15!==0||minute+amount>hours*60)
            throw Error(`${label}: activity needs a 15-minute start/duration grid, duration 15–120 minutes and MET 1–8, finishing within six hours.`);
        }
      } else if (draft.kind === "meal") {
        const carbohydrate = Number(draft.carbohydrate);
        if (draft.carbohydrateSource === "food-composition" && carbohydrate !== foodCarbohydrate(draft.foodReference, amount, engine==='integrated'?'conditional':engine))
          throw new Error(`${label}: the food reference no longer matches this portion or model. Re-select the food or use manual entry.`);
        const absorptionMinutes = Number(draft.absorption);
        if (
          draft.carbohydrateSource === "usda-cooked-white-rice" &&
          carbohydrate !== cookedRiceCarbohydrate(amount, engine !== 'physiology' ? 'total' : 'available')
        )
          throw new Error(
            `${label}: the cooked-rice estimate no longer matches the portion. Re-select the reference or choose manual entry.`,
          );
        if (
          !draft.carbohydrate.trim() ||
          !Number.isFinite(carbohydrate) ||
          carbohydrate <= 0 ||
          carbohydrate > (engine !== 'physiology' ? 150 : 200) ||
          carbohydrate > amount ||
          amount > 2000 ||
          (engine === 'physiology' && ![25, 45, 75].includes(absorptionMinutes))
        )
          throw new Error(
            engine !== 'physiology' ? `${label}: enter food mass up to 2,000 g and total carbohydrate up to 150 g, no greater than food mass.` : `${label}: enter food mass up to 2,000 g and available carbohydrate up to 200 g (no greater than food mass), and select absorption speed.`,
          );
        events.push({
          kind: "carbohydrate",
          minute,
          amount: carbohydrate,
          absorptionMinutes,
        });
      } else if (draft.kind === "insulin") {
        if (['conditional','integrated'].includes(engine) && !['rapid','regular'].includes(draft.insulinFormulation ?? ''))
          throw new Error(`${label}: specify rapid or regular insulin; do not infer its action from a medicine name.`);
        if (amount > 20)
          throw new Error(
            `${label}: the research model supports up to 20 hypothetical units per injection.`,
          );
        events.push({ kind: "insulin", minute, amount });
      } else if (draft.kind === "activity") {
        if (
          !Number.isInteger(amount) ||
          amount > 120 ||
          minute + amount > hours * 60 ||
          !["moderate", "intense"].includes(draft.intensity)
        )
          throw new Error(
            `${label}: activity must last 1–120 whole minutes and finish inside the simulation window.`,
          );
        events.push({
          kind: "activity",
          minute,
          amount,
          intensity: draft.intensity,
        });
      } else {
        // A medicine name/dose cannot identify a patient-specific pharmacodynamic curve.
        // Keep these events visible rather than silently treating all medicines as insulin.
        unmodelled.push(
          `${eventNames[draft.kind]}: ${draft.description.trim()}`,
        );
      }
      return { ...draft, minute };
    })
    .sort((a, b) => a.minute - b.minute);
  return {
    events: events.sort((a, b) => a.minute - b.minute),
    unmodelled,
    schedule,
  };
}

export function foodCarbohydrate(reference: FoodReference | undefined, portion: number, engine: 'physiology' | 'conditional'): number | null {
  if (!reference || reference.basis !== 'available_carbohydrate_per_100g_edible_portion' ||
      !Number.isFinite(portion) || portion <= 0 || portion > 2000 ||
      !Number.isFinite(reference.available_per_100g) || reference.available_per_100g < 0 || reference.available_per_100g > 100) return null;
  if (engine === 'conditional' && (reference.fiber_per_100g === null || !Number.isFinite(reference.fiber_per_100g) || reference.fiber_per_100g < 0 || reference.fiber_per_100g > 100)) return null;
  const per100 = reference.available_per_100g + (engine === 'conditional' ? reference.fiber_per_100g! : 0);
  if (per100 > 100) return null;
  return Math.round(portion * per100 / 100 * 10) / 10;
}
