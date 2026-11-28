"use client";

import { useRouter } from "next/navigation";
import { ArrowRightIcon, CheckIcon, RotateCcwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { newSessionPath } from "@/components/plugin-manager";
import type { PracticeRoundSummary } from "@/src/core";

const LABEL = "text-xs font-medium uppercase tracking-wide text-muted-foreground";

/** What a card session's answers improved, and what to revisit, each with Learn this (DECISIONS, Round summary). */
export function RoundSummary({ summary, children }: { summary: PracticeRoundSummary; children?: React.ReactNode }) {
	const router = useRouter();
	return (
		<section data-testid="round-summary" aria-labelledby="round-summary-title" className="lh-card-enter flex h-fit w-full max-w-[46rem] shrink-0 flex-col gap-4 rounded-2xl border bg-card p-6 shadow-sm">
			<h2 id="round-summary-title" className={LABEL}>Round summary</h2>
			{summary.improved.length > 0 && (
				<div data-testid="round-summary-improved" className="flex flex-col gap-2">
					<h3 className="text-sm font-medium">Improved</h3>
					<ul className="flex flex-col gap-1.5">
						{summary.improved.map(label => (
							<li key={label} data-testid="round-summary-item" className="flex items-center gap-2 text-[15px]">
								<CheckIcon className="size-4 shrink-0 text-success" aria-hidden />
								<span data-testid="round-summary-label">{label}</span>
							</li>
						))}
					</ul>
				</div>
			)}
			{summary.revisit.length > 0 && (
				<div data-testid="round-summary-revisit" className="flex flex-col gap-2">
					<h3 className="text-sm font-medium">To revisit</h3>
					<ul className="flex flex-col gap-1.5">
						{summary.revisit.map(({ label, learn }) => (
							<li key={label} data-testid="round-summary-item" className="flex flex-wrap items-center gap-2 text-[15px]">
								<RotateCcwIcon className="size-4 shrink-0 text-warning" aria-hidden />
								<span data-testid="round-summary-label" className="min-w-0 flex-1">{label}</span>
								<Button type="button" size="sm" data-testid="round-summary-learn" aria-label={`Learn ${label}`} onClick={() => router.push(newSessionPath(learn))}>
									Learn this <ArrowRightIcon />
								</Button>
							</li>
						))}
					</ul>
				</div>
			)}
			{children}
		</section>
	);
}
