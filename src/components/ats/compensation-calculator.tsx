"use client";

import { useState, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Calculator, TrendingUp, DollarSign, CheckCircle2, XCircle, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export interface CalcInputs {
  is_extension: number; // 0 = New Offer, 1 = Extension
  lead_source: number; // 0 = Vivian, 1 = Other
  msp_fees_percent: number;
  bill_rate: number;
  pay_rate: number;
  guaranteed_hours: number;
  duration_weeks: number;
  non_billable_orientation_hours: number;
  bonus: number;
  reimbursement: number;
  bgc_cost: number;
  daily_lodging: number;
  daily_meals: number;
  load_percent: number;
  overhead_cost: number;
}

export interface CalcResults {
  // Weekly stipends
  weekly_lodging: number;
  weekly_meals: number;
  weekly_tax_free_stipend: number;
  hourly_tax_free_stipend: number;
  // Compensation breakdown
  w2_hourly_rate: number;
  overtime_pay_rate: number;
  total_weekly_gross: number;
  // Load calculations
  bill_rate_after_msp: number;
  pay_rate_with_load: number;
  straight_hours: number;
  overtime_hours: number;
  overtime_loaded_pay_rate: number;
  orientation_pay: number;
  loaded_orientation: number;
  loaded_bonus: number;
  loaded_reimbursement: number;
  loaded_bgc: number;
  total_loaded_one_time: number;
  // Weekly costs
  w2_weekly_pay: number;
  weekly_stipend: number;
  lead_cost: number;
  // Project totals
  total_revenue: number;
  total_remuneration_cost: number;
  // Profitability
  gp_per_hour: number;
  gp_margin_percent: number;
  // Decision
  go_ahead: boolean;
}

const DEFAULT_INPUTS: CalcInputs = {
  is_extension: 0,
  lead_source: 1,
  msp_fees_percent: 1,
  bill_rate: 63,
  pay_rate: 17.9,
  guaranteed_hours: 40,
  duration_weeks: 26,
  non_billable_orientation_hours: 16,
  bonus: 0,
  reimbursement: 0,
  bgc_cost: 0,
  daily_lodging: 110,
  daily_meals: 68,
  load_percent: 23,
  overhead_cost: 35.61,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function calculate(inputs: CalcInputs): CalcResults {
  const {
    is_extension, lead_source, msp_fees_percent, bill_rate, pay_rate,
    guaranteed_hours, duration_weeks, non_billable_orientation_hours,
    bonus, reimbursement, bgc_cost, daily_lodging, daily_meals,
    load_percent, overhead_cost,
  } = inputs;

  // Weekly stipends (7 days/week)
  const weekly_lodging = round2(daily_lodging * 7);
  const weekly_meals = round2(daily_meals * 7);
  const weekly_tax_free_stipend = round2(weekly_lodging + weekly_meals);
  const hourly_tax_free_stipend = round2(weekly_tax_free_stipend / (guaranteed_hours || 1));

  // W2 hourly rate = pay rate (taxable portion)
  const w2_hourly_rate = round2(pay_rate);
  // Overtime = 1.5x
  const overtime_pay_rate = round2(w2_hourly_rate * 1.5);

  // Total weekly gross = (W2 hours * W2 rate) + weekly stipend
  const total_weekly_gross = round2(w2_hourly_rate * guaranteed_hours + weekly_tax_free_stipend);

  // Bill rate after MSP fees
  const bill_rate_after_msp = round2(bill_rate * (1 - msp_fees_percent / 100));
  // Pay rate with load = pay_rate * (1 + load%)
  const pay_rate_with_load = round2(pay_rate * (1 + load_percent / 100));

  // Straight vs overtime hours (assume all guaranteed hours are straight for simplicity)
  const straight_hours = guaranteed_hours;
  const overtime_hours = 0;

  // Overtime loaded pay rate = overtime_pay_rate * (1 + load%)
  const overtime_loaded_pay_rate = round2(overtime_pay_rate * (1 + load_percent / 100));

  // Orientation pay = orientation hours * W2 rate (no stipend during orientation)
  const orientation_pay = round2(non_billable_orientation_hours * w2_hourly_rate);
  // Loaded orientation = orientation_pay * (1 + load%)
  const loaded_orientation = round2(orientation_pay * (1 + load_percent / 100));

  // Loaded one-time costs
  const loaded_bonus = round2(bonus * (1 + load_percent / 100));
  const loaded_reimbursement = round2(reimbursement * (1 + load_percent / 100));
  const loaded_bgc = round2(bgc_cost * (1 + load_percent / 100));
  const total_loaded_one_time = round2(loaded_orientation + loaded_bonus + loaded_reimbursement + loaded_bgc);

  // Weekly costs
  const w2_weekly_pay = round2(w2_hourly_rate * guaranteed_hours);
  const weekly_stipend = weekly_tax_free_stipend;
  // Lead cost: Vivian = $0, Other = varies (use 0 for now, can be configured)
  const lead_cost = lead_source === 0 ? 0 : 0;

  // Total weeks = duration - orientation weeks (orientation is non-billable)
  const orientation_weeks = non_billable_orientation_hours / (guaranteed_hours || 1);
  const billable_weeks = duration_weeks - orientation_weeks;

  // Total revenue = bill_rate_after_msp * guaranteed_hours * billable_weeks
  const total_revenue = round2(bill_rate_after_msp * guaranteed_hours * billable_weeks);

  // Total remuneration cost = (w2_weekly_pay + weekly_stipend) * duration_weeks + total_loaded_one_time + (lead_cost * duration_weeks)
  const total_remuneration_cost = round2(
    (w2_weekly_pay + weekly_stipend) * duration_weeks + total_loaded_one_time + (lead_cost * duration_weeks)
  );

  // GP = Revenue - Cost - Overhead
  const total_gp = round2(total_revenue - total_remuneration_cost - overhead_cost);
  // GP per hour = GP / (billable_weeks * guaranteed_hours)
  const total_billable_hours = billable_weeks * guaranteed_hours;
  const gp_per_hour = round2(total_gp / (total_billable_hours || 1));
  // GP margin % = GP / Revenue * 100
  const gp_margin_percent = round2((total_gp / (total_revenue || 1)) * 100);

  // Decision: go ahead if GP margin >= 10%
  const go_ahead = gp_margin_percent >= 10;

  return {
    weekly_lodging, weekly_meals, weekly_tax_free_stipend, hourly_tax_free_stipend,
    w2_hourly_rate, overtime_pay_rate, total_weekly_gross,
    bill_rate_after_msp, pay_rate_with_load, straight_hours, overtime_hours,
    overtime_loaded_pay_rate, orientation_pay, loaded_orientation,
    loaded_bonus, loaded_reimbursement, loaded_bgc, total_loaded_one_time,
    w2_weekly_pay, weekly_stipend, lead_cost,
    total_revenue, total_remuneration_cost,
    gp_per_hour, gp_margin_percent, go_ahead,
  };
}

function money(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function money0(n: number): string {
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function CompensationCalculator({ initialInputs, onSave }: {
  initialInputs?: Partial<CalcInputs>;
  onSave?: (inputs: CalcInputs, results: CalcResults) => void;
}) {
  const [inputs, setInputs] = useState<CalcInputs>({ ...DEFAULT_INPUTS, ...initialInputs });
  const results = useMemo(() => calculate(inputs), [inputs]);

  const set = (key: keyof CalcInputs, value: number) => {
    setInputs((prev) => ({ ...prev, [key]: value }));
  };

  return (
    <div className="space-y-4">
      {/* Input Parameters */}
      <Card className="border-amber-200">
        <CardHeader className="bg-amber-50/50">
          <CardTitle className="text-base flex items-center gap-2">
            <Calculator className="h-4 w-4 text-amber-600" />
            Input Parameters
            <span className="text-xs font-normal text-muted-foreground ml-2">Yellow cells = editable inputs</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3">
            <InputField label="Offer Type" tooltip="0 = New Offer, 1 = Extension">
              <Select value={String(inputs.is_extension)} onValueChange={(v) => set("is_extension", parseInt(v))}>
                <SelectTrigger className="h-9 bg-yellow-50 border-yellow-300"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">New Offer</SelectItem>
                  <SelectItem value="1">Extension</SelectItem>
                </SelectContent>
              </Select>
            </InputField>
            <InputField label="Lead Source" tooltip="0 = Vivian, 1 = Other">
              <Select value={String(inputs.lead_source)} onValueChange={(v) => set("lead_source", parseInt(v))}>
                <SelectTrigger className="h-9 bg-yellow-50 border-yellow-300"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Vivian</SelectItem>
                  <SelectItem value="1">Other</SelectItem>
                </SelectContent>
              </Select>
            </InputField>
            <InputField label="MSP Fees (%)">
              <Input type="number" step="0.01" value={inputs.msp_fees_percent} onChange={(e) => set("msp_fees_percent", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Bill Rate ($/hr)">
              <Input type="number" step="0.01" value={inputs.bill_rate} onChange={(e) => set("bill_rate", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Pay Rate ($/hr)">
              <Input type="number" step="0.01" value={inputs.pay_rate} onChange={(e) => set("pay_rate", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Guaranteed Hours">
              <Input type="number" value={inputs.guaranteed_hours} onChange={(e) => set("guaranteed_hours", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Duration (weeks)">
              <Input type="number" value={inputs.duration_weeks} onChange={(e) => set("duration_weeks", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Non-Billable Orientation Hours">
              <Input type="number" value={inputs.non_billable_orientation_hours} onChange={(e) => set("non_billable_orientation_hours", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Bonus ($)">
              <Input type="number" value={inputs.bonus} onChange={(e) => set("bonus", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Reimbursement ($)">
              <Input type="number" value={inputs.reimbursement} onChange={(e) => set("reimbursement", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="BGC Cost ($)">
              <Input type="number" value={inputs.bgc_cost} onChange={(e) => set("bgc_cost", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Daily Lodging ($)">
              <Input type="number" value={inputs.daily_lodging} onChange={(e) => set("daily_lodging", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Daily Meals & Incidental ($)">
              <Input type="number" value={inputs.daily_meals} onChange={(e) => set("daily_meals", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Load (%)">
              <Input type="number" step="0.01" value={inputs.load_percent} onChange={(e) => set("load_percent", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
            <InputField label="Overhead Cost ($)">
              <Input type="number" step="0.01" value={inputs.overhead_cost} onChange={(e) => set("overhead_cost", parseFloat(e.target.value) || 0)} className="bg-yellow-50 border-yellow-300" />
            </InputField>
          </div>

          {/* Calculated stipends */}
          <div className="mt-4 grid grid-cols-2 md:grid-cols-4 gap-3">
            <CalcBox label="Weekly Lodging" value={money0(results.weekly_lodging)} />
            <CalcBox label="Weekly Meals & Incidental" value={money0(results.weekly_meals)} />
            <CalcBox label="Weekly Tax-Free Stipend" value={money0(results.weekly_tax_free_stipend)} highlight />
            <CalcBox label="Hourly Tax-Free Stipend" value={money(results.hourly_tax_free_stipend)} highlight />
          </div>
        </CardContent>
      </Card>

      {/* Compensation Breakdown */}
      <Card className="border-blue-200">
        <CardHeader className="bg-blue-50/50">
          <CardTitle className="text-base flex items-center gap-2">
            <DollarSign className="h-4 w-4 text-blue-600" />
            Compensation Breakdown
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <CalcRow label="Guaranteed Hours" value={String(inputs.guaranteed_hours)} />
            <CalcRow label="W2 Hourly Rate (Taxable)" value={money(results.w2_hourly_rate)} />
            <CalcRow label="Overtime Pay Rate (Taxable)" value={money(results.overtime_pay_rate)} />
            <CalcRow label="Weekly Per Diem (Lodging + Meals)" value={money0(results.weekly_tax_free_stipend)} />
            <CalcRow label="Total Weekly Gross" value={money(results.total_weekly_gross)} bold />
          </div>
          <div className="mt-3 rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs text-slate-600 space-y-1">
            <p>• Orientation Hours, On Call Hours and Call Back Hours will not be included in the guaranteed Hours.</p>
            <p>• Orientation Rate is equal to W2 Hourly Rate (Taxable)</p>
            <p>• PS: You will require to complete guaranteed hours to take the benefits of the full weekly per diem amount. If Orientation is required, it will be paid as per only W2 Hourly Rate and no other compensation will be paid for Orientation.</p>
          </div>
        </CardContent>
      </Card>

      {/* Load Calculations */}
      <Card className="border-slate-200">
        <CardHeader className="bg-slate-50/50">
          <CardTitle className="text-base flex items-center gap-2">
            <Calculator className="h-4 w-4 text-slate-600" />
            Load Calculations & One-Time Costs
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <CalcRow label="Load (%)" value={`${inputs.load_percent}%`} />
            <CalcRow label="Bill Rate after MSP Fees / hr" value={money(results.bill_rate_after_msp)} />
            <CalcRow label="Pay Rate with Load / hr" value={money(results.pay_rate_with_load)} />
            <CalcRow label="Straight Hours / week" value={String(results.straight_hours)} />
            <CalcRow label="Overtime Hours / week" value={String(results.overtime_hours)} />
            <CalcRow label="Overtime Loaded Pay Rate / hr" value={money(results.overtime_loaded_pay_rate)} />
            <CalcRow label="Orientation Pay" value={money0(results.orientation_pay)} />
            <CalcRow label="Loaded Orientation (A)" value={money0(results.loaded_orientation)} highlight />
            <CalcRow label="Loaded Bonus (B)" value={money0(results.loaded_bonus)} />
            <CalcRow label="Loaded Reimbursement (C)" value={money0(results.loaded_reimbursement)} />
            <CalcRow label="Loaded BGC Cost (D)" value={money0(results.loaded_bgc)} />
            <CalcRow label="Total Orient + Bonus + Reimb + BGC (A+B+C+D)" value={money0(results.total_loaded_one_time)} bold />
          </div>
        </CardContent>
      </Card>

      {/* Weekly Costs & Project Totals */}
      <Card className="border-slate-200">
        <CardHeader className="bg-slate-50/50">
          <CardTitle className="text-base flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-slate-600" />
            Weekly Costs & Project Totals
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <CalcRow label="W2 Weekly Pay" value={money0(results.w2_weekly_pay)} />
            <CalcRow label="Weekly Stipend" value={money0(results.weekly_stipend)} />
            <CalcRow label="Lead Cost / week" value={money0(results.lead_cost)} />
          </div>
          <div className="mt-3 grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-4">
              <p className="text-xs text-emerald-700 font-medium mb-1">Revenue from this project</p>
              <p className="text-2xl font-bold text-emerald-700">{money0(results.total_revenue)}</p>
              <p className="text-[10px] text-emerald-600 mt-1">
                Bill Rate after MSP × Gtd Hours × {Math.max(0, inputs.duration_weeks - inputs.non_billable_orientation_hours / (inputs.guaranteed_hours || 1)).toFixed(1)} billable weeks
              </p>
            </div>
            <div className="rounded-lg bg-red-50 border border-red-200 p-4">
              <p className="text-xs text-red-700 font-medium mb-1">Total Remuneration Cost to Company</p>
              <p className="text-2xl font-bold text-red-700">{money0(results.total_remuneration_cost)}</p>
              <p className="text-[10px] text-red-600 mt-1">
                (W2 Weekly + Stipend) × {inputs.duration_weeks} weeks + One-time costs
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Profitability & Decision */}
      <Card className={cn("border-2", results.go_ahead ? "border-emerald-300" : "border-red-300")}>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-xs text-muted-foreground mb-1">Overhead Cost (Ceipal)</p>
              <p className="text-lg font-bold text-slate-700">{money0(inputs.overhead_cost)}</p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-xs text-muted-foreground mb-1">GP Per Hour</p>
              <p className={cn("text-lg font-bold", results.gp_per_hour >= 0 ? "text-emerald-700" : "text-red-700")}>
                {money(results.gp_per_hour)}
              </p>
            </div>
            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3">
              <p className="text-xs text-muted-foreground mb-1">GP Margin (%)</p>
              <p className={cn("text-lg font-bold", results.gp_margin_percent >= 10 ? "text-emerald-700" : "text-red-700")}>
                {results.gp_margin_percent}%
              </p>
            </div>
          </div>

          {/* Decision banner */}
          <div className={cn(
            "mt-4 rounded-lg p-4 text-center",
            results.go_ahead ? "bg-emerald-100 border border-emerald-300" : "bg-red-100 border border-red-300"
          )}>
            <div className="flex items-center justify-center gap-2">
              {results.go_ahead ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              ) : (
                <XCircle className="h-6 w-6 text-red-600" />
              )}
              <p className={cn("text-lg font-bold", results.go_ahead ? "text-emerald-700" : "text-red-700")}>
                {results.go_ahead
                  ? "Congratulations, Please Go Ahead for this candidate"
                  : "Margin too low — review bill rate or pay rate before proceeding"}
              </p>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Decision threshold: GP Margin ≥ 10%
            </p>
          </div>

          {onSave && (
            <div className="mt-3 flex justify-end">
              <Button
                size="sm"
                onClick={() => onSave(inputs, results)}
                className="bg-emerald-600 hover:bg-emerald-700"
              >
                Save Calculation to Job
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function InputField({ label, tooltip, children }: { label: string; tooltip?: string; children: React.ReactNode }) {
  return (
    <div>
      <Label className="text-xs flex items-center gap-1 mb-1">
        {label}
        {tooltip && <Info className="h-3 w-3 text-slate-400" />}
      </Label>
      {children}
    </div>
  );
}

function CalcBox({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className={cn(
      "rounded-lg border p-3",
      highlight ? "bg-orange-50 border-orange-300" : "bg-slate-50 border-slate-200"
    )}>
      <p className="text-xs text-muted-foreground mb-1">{label}</p>
      <p className={cn("text-lg font-bold", highlight ? "text-orange-700" : "text-slate-900")}>{value}</p>
    </div>
  );
}

function CalcRow({ label, value, bold, highlight }: { label: string; value: string; bold?: boolean; highlight?: boolean }) {
  return (
    <div className={cn(
      "flex items-center justify-between rounded-lg border p-3",
      highlight ? "bg-orange-50 border-orange-300" : "bg-white border-slate-200"
    )}>
      <span className="text-xs text-slate-600">{label}</span>
      <span className={cn(
        "text-sm",
        bold ? "font-bold text-slate-900" : "font-medium text-slate-700",
        highlight && "text-orange-700 font-bold"
      )}>{value}</span>
    </div>
  );
}
