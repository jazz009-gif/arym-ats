"use client";

import { useAuth } from "@/lib/auth-context";
import { useAppStore, type ViewType } from "@/lib/app-store";
import { canSeeView } from "@/lib/view-perms";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Bell,
  Settings,
  Stethoscope,
  Power,
  Send,
  FileText,
  UserPlus,
  ArrowRight,
  CalendarClock,
  Undo2,
  Monitor,
  ChevronLeft,
  ChevronRight,
  Inbox,
  ListTodo,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useEffect, useState, useCallback, useRef } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { apiFetch, type Activity } from "@/lib/api-client";
import { formatDistanceToNow } from "date-fns";
import { LayoutDashboard, Users, Briefcase, Building2, ShieldCheck, BarChart3, Network, FileSpreadsheet, KeyRound, History, CreditCard, Filter, Bug } from "lucide-react";
import { UsersRound, UserCog, ArrowLeft, HelpCircle, DollarSign, Check, Percent } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
