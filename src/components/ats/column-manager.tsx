"use client";

import { useState, useEffect } from "react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { ArrowUp, ArrowDown, Columns3, GripVertical, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface ColumnConfig {
  id: string;
  label: string;
  visible: boolean;
  locked?: boolean;
}

interface ColumnManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  columns: ColumnConfig[];
  onChange: (columns: ColumnConfig[]) => void;
  storageKey?: string;
}

export function ColumnManager({ open, onOpenChange, columns, onChange, storageKey = "ats_candidate_columns_default" }: ColumnManagerProps) {
  const [localColumns, setLocalColumns] = useState<ColumnConfig[]>(columns);
  const [makeDefault, setMakeDefault] = useState(false);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);

  // Sync when opened
  useEffect(() => {
    if (open) {
      Promise.resolve().then(() => {
        setLocalColumns([...columns]);
        setMakeDefault(false);
      });
    }
  }, [open, columns]);

  function toggleVisible(id: string) {
    setLocalColumns((prev) =>
      prev.map((c) => (c.id === id ? { ...c, visible: !c.visible } : c))
    );
  }

  function moveUp(index: number) {
    if (index === 0) return;
    const newCols = [...localColumns];
    [newCols[index - 1], newCols[index]] = [newCols[index], newCols[index - 1]];
    setLocalColumns(newCols);
  }

  function moveDown(index: number) {
    if (index === localColumns.length - 1) return;
    const newCols = [...localColumns];
    [newCols[index], newCols[index + 1]] = [newCols[index + 1], newCols[index]];
    setLocalColumns(newCols);
  }

  // Drag and drop handlers
  function handleDragStart(index: number) {
    setDraggedIndex(index);
  }

  function handleDragOver(e: React.DragEvent, index: number) {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;
    const newCols = [...localColumns];
    const draggedItem = newCols[draggedIndex];
    newCols.splice(draggedIndex, 1);
    newCols.splice(index, 0, draggedItem);
    setLocalColumns(newCols);
    setDraggedIndex(index);
  }

  function handleDragEnd() {
    setDraggedIndex(null);
  }

  function handleApply() {
    onChange(localColumns);
    if (makeDefault) {
      localStorage.setItem(storageKey, JSON.stringify(localColumns));
      toast.success("Saved as your default column layout");
    }
    onOpenChange(false);
  }

  function handleCancel() {
    setLocalColumns([...columns]);
    onOpenChange(false);
  }

  function handleReset() {
    const reset = localColumns.map((c) => ({ ...c, visible: true }));
    setLocalColumns(reset);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full sm:max-w-md flex flex-col" onInteractOutside={(e) => e.preventDefault()}>
        <SheetHeader className="pb-4">
          <SheetTitle className="flex items-center gap-2 text-lg">
            <Columns3 className="h-5 w-5 text-emerald-600" />
            Manage Columns
          </SheetTitle>
          <p className="text-sm text-muted-foreground mt-1">
            Drag to reorder, toggle to show/hide. Click Apply to save changes.
          </p>
        </SheetHeader>

        {/* Scrollable column list */}
        <div className="flex-1 overflow-y-auto space-y-2 pr-1 py-2">
          {localColumns.map((col, index) => (
            <div
              key={col.id}
              draggable={!col.locked}
              onDragStart={() => handleDragStart(index)}
              onDragOver={(e) => handleDragOver(e, index)}
              onDragEnd={handleDragEnd}
              className={cn(
                "flex items-center gap-3 rounded-lg border border-slate-200 p-4 transition-all",
                !col.visible && "opacity-50",
                draggedIndex === index && "border-emerald-400 bg-emerald-50",
                !col.locked && "cursor-grab active:cursor-grabbing"
              )}
            >
              {/* Drag handle */}
              {!col.locked ? (
                <GripVertical className="h-4 w-4 text-slate-400 shrink-0" />
              ) : (
                <div className="w-4 shrink-0" />
              )}

              <Checkbox
                id={`col-${col.id}`}
                checked={col.visible}
                disabled={col.locked}
                onCheckedChange={() => toggleVisible(col.id)}
              />
              <Label htmlFor={`col-${col.id}`} className="flex-1 cursor-pointer text-sm font-medium">
                {col.label}
                {col.locked && <span className="ml-2 text-xs text-muted-foreground font-normal">(always shown)</span>}
              </Label>

              {/* Up/down arrows */}
              <div className="flex flex-col gap-0.5">
                <button
                  onClick={() => moveUp(index)}
                  disabled={index === 0 || col.locked}
                  className="text-slate-400 hover:text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <ArrowUp className="h-3 w-3" />
                </button>
                <button
                  onClick={() => moveDown(index)}
                  disabled={index === localColumns.length - 1}
                  className="text-slate-400 hover:text-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <ArrowDown className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Footer with Apply/Cancel + Make default */}
        <div className="border-t border-slate-200 pt-4 space-y-3">
          <Button variant="ghost" onClick={handleReset} className="w-full text-xs">
            Reset to default
          </Button>

          <div className="flex items-center gap-2 rounded-lg bg-slate-50 p-3">
            <Checkbox
              id="makeDefault"
              checked={makeDefault}
              onCheckedChange={(v) => setMakeDefault(v === true)}
            />
            <Label htmlFor="makeDefault" className="text-sm cursor-pointer flex items-center gap-1">
              <Check className="h-3 w-3" />
              Make this my default layout
            </Label>
          </div>

          <div className="flex gap-2">
            <Button variant="outline" onClick={handleCancel} className="flex-1">
              Cancel
            </Button>
            <Button onClick={handleApply} className="flex-1 bg-emerald-600 hover:bg-emerald-700">
              Apply
            </Button>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
