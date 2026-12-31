"use client";
// One of the Audit page's three cards: the figure, its chart, then the things
// to look at, worst first. What's been marked OK folds away underneath.
import { useState, type ReactNode } from "react";
import Badge from "@/components/common/Badge";
import Card from "@/components/common/Card";
import type { AuditCard as AuditCardData, AuditFinding } from "@/lib/audit";

/** Rows shown before "Show all". */
const SHOWN = 6;

const ROW =
  "flex min-h-11 w-full items-center gap-3 px-4 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/50";

export default function AuditCard({
  title,
  card,
  onOpen,
  children,
}: {
  title: string;
  card: AuditCardData;
  onOpen: (finding: AuditFinding) => void;
  children?: ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const [showOkd, setShowOkd] = useState(false);
  const shown = showAll ? card.findings : card.findings.slice(0, SHOWN);

  return (
    <Card
      padded={false}
      role="region"
      aria-label={title}
      className="min-w-0 divide-y divide-gray-200 overflow-hidden dark:divide-gray-700"
    >
      <div className="p-4">
        <h2 className="text-sm font-semibold text-gray-600 dark:text-gray-300">{title}</h2>
        <p className="mt-1 flex flex-wrap items-baseline gap-x-2.5">
          {card.figure !== null && (
            <span className="text-3xl font-bold tabular">{card.figure}</span>
          )}
          <span className="font-semibold">{card.unit}</span>
        </p>
        {card.note && <p className="text-sm text-gray-600 dark:text-gray-300">{card.note}</p>}
        {children}
      </div>
      {shown.map((finding) => (
        <FindingRow key={finding.id} finding={finding} onOpen={onOpen} />
      ))}
      {card.findings.length > shown.length && (
        <Toggle onClick={() => setShowAll(true)}>Show all {card.findings.length}</Toggle>
      )}
      {card.okd.length > 0 && (
        <Toggle expanded={showOkd} onClick={() => setShowOkd((v) => !v)}>
          {card.okd.length} marked OK
        </Toggle>
      )}
      {showOkd &&
        card.okd.map((finding) => (
          <FindingRow key={finding.id} finding={finding} onOpen={onOpen} />
        ))}
    </Card>
  );
}

function FindingRow({
  finding,
  onOpen,
}: {
  finding: AuditFinding;
  onOpen: (finding: AuditFinding) => void;
}) {
  return (
    <button type="button" onClick={() => onOpen(finding)} className={`${ROW} py-2.5`}>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{finding.title}</span>
        <span className="block text-sm text-gray-600 dark:text-gray-300">
          {finding.okBy ? `OK, ${finding.okBy}` : finding.sub}
        </span>
      </span>
      <Badge tone={finding.okBy ? "gray" : finding.tone} className="shrink-0 whitespace-nowrap tabular">
        {finding.chip}
      </Badge>
      <Chevron />
    </button>
  );
}

function Toggle({
  onClick,
  expanded,
  children,
}: {
  onClick: () => void;
  expanded?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={expanded}
      onClick={onClick}
      className={`${ROW} justify-between text-sm font-medium text-gray-700 dark:text-gray-200`}
    >
      <span>{children}</span>
      <Chevron down={expanded !== undefined} up={expanded} />
    </button>
  );
}

export function Chevron({ down = false, up = false }: { down?: boolean; up?: boolean }) {
  const turn = up ? "-rotate-90" : down ? "rotate-90" : "";
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`h-4 w-4 shrink-0 text-gray-500 transition-transform dark:text-gray-400 ${turn}`}
    >
      <path d="M6 3l5 5-5 5" />
    </svg>
  );
}
