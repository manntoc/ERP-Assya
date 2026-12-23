import React, { useEffect, useState } from 'react';
import { Calculator, Droplets, Flame, Syringe } from 'lucide-react';

export interface CalculatorApplyPayload {
  category: 'FLUID_THERAPY' | 'FEEDING' | 'MEDICATION';
  instruction: string;
  dosageNotes: string;
  intervalHours?: number;
}

interface InpatientCalculatorsPanelProps {
  patientName?: string | null;
  species?: string | null;
  initialWeightKg?: number | null;
  onApplyToTask?: (payload: CalculatorApplyPayload) => void;
}

type CalcMode = 'FLUID' | 'CALORIE' | 'DOSE';

/**
 * Interactive veterinary clinical calculators for fluid infusion rate (ml/hr & gtt/min),
 * Resting/Daily Energy Requirement (RER/DER), and weight-based drug dosage (mg/kg -> ml).
 */
export const InpatientCalculatorsPanel: React.FC<InpatientCalculatorsPanelProps> = ({
  patientName,
  species,
  initialWeightKg,
  onApplyToTask,
}) => {
  const [mode, setMode] = useState<CalcMode>('FLUID');
  const [weightKg, setWeightKg] = useState<string>(() => (initialWeightKg && initialWeightKg > 0 ? String(initialWeightKg) : '4'));

  useEffect(() => {
    if (initialWeightKg && initialWeightKg > 0) {
      setWeightKg(String(initialWeightKg));
    }
  }, [initialWeightKg]);

  const w = Math.max(0.1, Number(weightKg) || 0.1);

  // Fluid therapy inputs
  const [fluidName, setFluidName] = useState('Ringer Laktat (RL)');
  const [maintMlKg, setMaintMlKg] = useState('50');
  const [dehydrationPct, setDehydrationPct] = useState('5');
  const [ongoingLossMl, setOngoingLossMl] = useState('0');
  const [correctionHours, setCorrectionHours] = useState('24');

  const maint24 = w * (Number(maintMlKg) || 50);
  const deficitMl = w * (Number(dehydrationPct) || 0) * 10;
  const corrHrs = Math.max(1, Number(correctionHours) || 24);
  const deficitPerHr = deficitMl / corrHrs;
  const maintPerHr = maint24 / 24;
  const lossPerHr = (Number(ongoingLossMl) || 0) / 24;
  const hourlyMl = Math.round((maintPerHr + deficitPerHr + lossPerHr) * 10) / 10;
  const total24hMl = Math.round(maint24 + deficitMl + (Number(ongoingLossMl) || 0));
  const macro20Drip = Math.round(((hourlyMl * 20) / 60) * 10) / 10;
  const micro60Drip = Math.round(((hourlyMl * 60) / 60) * 10) / 10;

  // Calorie inputs (RER = 70 * BB^0.75)
  const [foodName, setFoodName] = useState('Royal Canin Recovery Wet');
  const [derFactor, setDerFactor] = useState(() => (species?.toLowerCase().includes('cat') || species?.toLowerCase().includes('kucing') ? '1.2' : '1.4'));
  const [kcalPer100g, setKcalPer100g] = useState('116');
  const [feedingsPerDay, setFeedingsPerDay] = useState('3');

  const rerKcal = Math.round(70 * Math.pow(w, 0.75));
  const derKcal = Math.round(rerKcal * (Number(derFactor) || 1));
  const foodGramsDay = Number(kcalPer100g) > 0 ? Math.round((derKcal / Number(kcalPer100g)) * 100) : 0;
  const feedCount = Math.max(1, Number(feedingsPerDay) || 3);
  const gramsPerMeal = Math.round((foodGramsDay / feedCount) * 10) / 10;

  // Drug dosage inputs
  const [drugName, setDrugName] = useState('Amoxicillin / Clavulanat Inj');
  const [doseMgKg, setDoseMgKg] = useState('12.5');
  const [concMgMl, setConcMgMl] = useState('50');
  const [freqHours, setFreqHours] = useState('12');

  const totalMg = Math.round(w * (Number(doseMgKg) || 0) * 100) / 100;
  const volumeMl = Number(concMgMl) > 0 ? Math.round((totalMg / Number(concMgMl)) * 100) / 100 : 0;

  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-4 space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-bold text-sm text-teal-950">
          <Calculator className="h-4 w-4 text-teal-700" /> Kalkulator Klinis Rawat Inap
          {patientName && <span className="text-xs font-normal text-teal-800">• {patientName}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 font-semibold text-teal-900">
            Berat (kg):
            <input
              type="number"
              min={0.1}
              step="0.1"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
              className="w-20 rounded-lg border bg-white px-2 py-1 font-bold tabular-nums"
            />
          </label>
          <div className="inline-flex rounded-lg border bg-white p-0.5">
            {([
              ['FLUID', 'Infus / Cairan', <Droplets className="h-3 w-3" />],
              ['CALORIE', 'Kalori RER/DER', <Flame className="h-3 w-3" />],
              ['DOSE', 'Dosis mg/kg', <Syringe className="h-3 w-3" />],
            ] as const).map(([key, label, icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold ${mode === key ? 'bg-teal-700 text-white' : 'text-slate-600'}`}
              >
                {icon} {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {mode === 'FLUID' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-6">
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700 sm:col-span-3">
              <span>Jenis Cairan</span>
              <input value={fluidName} onChange={(e) => setFluidName(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700 sm:col-span-3">
              <span>Maintenance (ml/kg/hr)</span>
              <input type="number" min={20} max={120} value={maintMlKg} onChange={(e) => setMaintMlKg(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700 sm:col-span-2">
              <span>Dehidrasi (%)</span>
              <input type="number" min={0} max={15} step="0.5" value={dehydrationPct} onChange={(e) => setDehydrationPct(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700 sm:col-span-2">
              <span>Ongoing Loss (ml/24j)</span>
              <input type="number" min={0} value={ongoingLossMl} onChange={(e) => setOngoingLossMl(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700 sm:col-span-2">
              <span>Koreksi (Jam)</span>
              <input type="number" min={1} max={48} value={correctionHours} onChange={(e) => setCorrectionHours(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-teal-200 bg-white px-3 py-2.5">
            <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
              <span>Total 24j: <strong className="text-teal-800">{total24hMl} ml</strong></span>
              <span>Infusion Pump: <strong className="text-teal-800">{hourlyMl} ml/jam</strong></span>
              <span>Macro 20 gtt: <strong className="text-slate-800">{macro20Drip} tetes/mnt</strong></span>
              <span>Micro 60 gtt: <strong className="text-slate-800">{micro60Drip} tetes/mnt</strong></span>
            </div>
            {onApplyToTask && (
              <button
                type="button"
                onClick={() =>
                  onApplyToTask({
                    category: 'FLUID_THERAPY',
                    instruction: `Terapi Infus ${fluidName}`,
                    dosageNotes: `${hourlyMl} ml/jam (${macro20Drip} macro / ${micro60Drip} micro gtt/mnt • Total 24j: ${total24hMl} ml, Dehidrasi ${dehydrationPct}%)`,
                    intervalHours: 24,
                  })
                }
                className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
              >
                Terapkan ke Form Observasi / Standing Order
              </button>
            )}
          </div>
        </div>
      )}

      {mode === 'CALORIE' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Menu Pakan</span>
              <input value={foodName} onChange={(e) => setFoodName(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Faktor Kondisi (DER)</span>
              <select value={derFactor} onChange={(e) => setDerFactor(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600">
                <option value="1.0">1.0x (Kritis / Bedrest Inap)</option>
                <option value="1.2">1.2x (Kucing Dewasa / Post-Op)</option>
                <option value="1.4">1.4x (Anjing Rawat Inap / Pemulihan)</option>
                <option value="1.6">1.6x (Anjing Aktif Dewasa)</option>
                <option value="2.0">2.0x (Anakan / Growth / Laktasi)</option>
              </select>
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Energi Pakan (kcal/100g)</span>
              <input type="number" min={10} value={kcalPer100g} onChange={(e) => setKcalPer100g(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Frekuensi / Hari</span>
              <input type="number" min={1} max={12} value={feedingsPerDay} onChange={(e) => setFeedingsPerDay(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-teal-200 bg-white px-3 py-2.5">
            <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
              <span>RER (70×BB^0.75): <strong className="text-teal-800">{rerKcal} kcal/hr</strong></span>
              <span>Target DER: <strong className="text-teal-800">{derKcal} kcal/hr</strong></span>
              <span>Porsi Harian: <strong className="text-slate-800">{foodGramsDay} g/hr ({gramsPerMeal} g/kali × {feedCount})</strong></span>
            </div>
            {onApplyToTask && (
              <button
                type="button"
                onClick={() =>
                  onApplyToTask({
                    category: 'FEEDING',
                    instruction: `Pemberian Pakan ${foodName}`,
                    dosageNotes: `${gramsPerMeal} g per pemberian (${feedCount}x/hari • Target ${derKcal} kcal/hari)`,
                    intervalHours: Math.max(1, Math.round(24 / feedCount)),
                  })
                }
                className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
              >
                Terapkan ke Form Pakan / Standing Order
              </button>
            )}
          </div>
        </div>
      )}

      {mode === 'DOSE' && (
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Nama Obat</span>
              <input value={drugName} onChange={(e) => setDrugName(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Dosis (mg/kg)</span>
              <input type="number" min={0.01} step="0.1" value={doseMgKg} onChange={(e) => setDoseMgKg(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Konsentrasi (mg/ml)</span>
              <input type="number" min={0.1} step="0.1" value={concMgMl} onChange={(e) => setConcMgMl(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600 tabular-nums" />
            </label>
            <label className="flex flex-col justify-between gap-1 font-medium text-slate-700">
              <span>Interval</span>
              <select value={freqHours} onChange={(e) => setFreqHours(e.target.value)} className="h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 text-slate-900 outline-none focus:border-teal-600">
                <option value="6">q6h (Setiap 6 jam)</option>
                <option value="8">q8h (Setiap 8 jam)</option>
                <option value="12">q12h (Setiap 12 jam)</option>
                <option value="24">q24h (Sekali sehari)</option>
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-teal-200 bg-white px-3 py-2.5">
            <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
              <span>Total Dosis: <strong className="text-teal-800">{totalMg} mg</strong></span>
              <span>Volume Sediaan: <strong className="text-teal-800">{volumeMl} ml</strong> per pemberian (q{freqHours}h)</span>
            </div>
            {onApplyToTask && (
              <button
                type="button"
                onClick={() =>
                  onApplyToTask({
                    category: 'MEDICATION',
                    instruction: drugName,
                    dosageNotes: `${volumeMl} ml (${totalMg} mg @ ${doseMgKg} mg/kg, q${freqHours}h)`,
                    intervalHours: Number(freqHours) || 12,
                  })
                }
                className="rounded-lg bg-teal-700 px-3 py-1.5 font-semibold text-white hover:bg-teal-800"
              >
                Terapkan ke Form Obat / Standing Order
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
