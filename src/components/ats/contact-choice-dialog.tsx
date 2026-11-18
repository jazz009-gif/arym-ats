"use client";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Mail, Briefcase, X } from "lucide-react";

interface ContactChoiceDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  candidateName: string;
  onSendEmail: () => void;
  onSendJob: () => void;
}

export function ContactChoiceDialog({
  open,
  onOpenChange,
  candidateName,
  onSendEmail,
  onSendJob,
}: ContactChoiceDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-lg"
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Do you want to:</DialogTitle>
        </DialogHeader>

        <p className="text-sm text-muted-foreground mb-4">
          Choose an action for{" "}
          <span className="font-medium text-slate-900">
            {candidateName || "selected candidates"}
          </span>
        </p>

        <div className="grid grid-cols-1 gap-3">
          <Button
            variant="outline"
            className="h-16 justify-start text-left hover:border-emerald-300 hover:bg-emerald-50"
            onClick={() => {
              onSendEmail();
              onOpenChange(false);
            }}
          >
            <Mail className="mr-3 h-5 w-5 text-emerald-600" />
            <div>
              <p className="text-sm font-medium text-slate-900">Send Email</p>
              <p className="text-xs text-muted-foreground">Compose and send an email</p>
            </div>
          </Button>

          <Button
            variant="outline"
            className="h-16 justify-start text-left hover:border-blue-300 hover:bg-blue-50"
            onClick={() => {
              onSendJob();
              onOpenChange(false);
            }}
          >
            <Briefcase className="mr-3 h-5 w-5 text-blue-600" />
            <div>
              <p className="text-sm font-medium text-slate-900">Send Job</p>
              <p className="text-xs text-muted-foreground">Go to Jobs page to submit</p>
            </div>
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
