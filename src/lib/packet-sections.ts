/**
 * v80 — the shared packet-structure list.
 *
 * Single source of truth for the submittal packet's default sections, used by
 * the PacketStructureRail (order / remove / add-back), the View Packet dialogs
 * and the packet PDF engine (auto-split display order). Lives in its own tiny
 * module so the rail and the PDF engine can both import it without a cycle.
 */

export const DEFAULT_PACKET_SECTIONS = [
  "Cover sheet",
  "Highlight",
  "Resume",
  "Skill checklist",
  "References",
  "License",
  "Certificate",
  "Covid card",
  "Driving license",
];

export const DEFAULT_PACKET_SECTION_ORDER = DEFAULT_PACKET_SECTIONS;
