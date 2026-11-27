"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRightIcon, CheckIcon, KeyboardIcon, LightbulbIcon, MicIcon, SkipForwardIcon, SquareIcon } from "lucide-react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { finishDictation, joinDictation, useDictationTarget, type Dictation } from "@/components/dictation";
import { useEnterSubmits } from "@/components/enter-submits";
import { SESSION_ENDED_TEXT, type ChatInput, type PracticeCardView } from "@/src/core";
import { cn } from "@/lib/utils";

/**
 * THE CARD SCREEN (Practice as cards, BUILD-PLAN D2): a card session shows
 * one card at a time, never the transcript. The front: the Level and the
 * tag that says why the card is here, the question, Type / Speak / Skip and
 * the deck's progress. An answer starts the tutor's grading turn; its flip
 * turns the card over: right (Next), one more try with the first hint
 * (Another hint opens the next), or wrong again with the model answer saved
 * when the card was posed. Code poses every card: Next and Skip go through
 * the card route, with no model call.
 *
 * A card's text is plain, not Markdown: a bank answer such as "falls by
 * $7, the $10 expense less $3 of tax" must not render as math, and its
 * line breaks stay.
 */

export interface PracticeCardScreenProps {
	/** The active card, or null when the deck has no card for this session. */
	card: PracticeCardView | null;
	/** The tutor's turn runs, or the record is syncing: no answer or move now. */
	busy: boolean;
	ended: boolean;
	/** The card's problem type is live (the IB plugin is on). */
	available: boolean;
	dictation: Dictation;
	send(input: ChatInput, onAccepted?: () => void): Promise<boolean>;
	/** Resolves to the refusal's message, or null once the next card is in. */
	move(move: "next" | "skip"): Promise<string | null>;
}

const LABEL = "text-xs font-medium uppercase tracking-wide text-muted-foreground";
const PLAIN = "lh-prose whitespace-pre-wrap";

export function PracticeCardScreen({ card, busy, ended, available, dictation, send, move }: PracticeCardScreenProps) {
	const rootRef = useRef<HTMLElement>(null);
	const problemId = card?.snapshot.problemId;
	const phase = card?.phase.kind;
	const [open, setOpen] = useState(false);
	const [draft, setDraft] = useState("");
	const draftRef = useRef(draft); draftRef.current = draft;
	const [hintsShown, setHintsShown] = useState(1);
	const [submitting, setSubmitting] = useState(false);
	const [moving, setMoving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	// A new card starts closed, with its first hint only and no stale error.
	useEffect(() => { setOpen(false); setDraft(""); setHintsShown(1); setError(null); }, [problemId]);
	// The submission landed (its card answers grew) or the turn ended: the card shows the truth.
	const answered = card?.answers.length ?? 0;
	useEffect(() => { setSubmitting(false); }, [answered, problemId]);
	useEffect(() => { if (!busy) setSubmitting(false); }, [busy]);

	const answering = !ended && (phase === "front" || phase === "retry" || (phase === "grading" && !busy && !submitting));
	const done = phase === "right" || phase === "wrong-again";
	const checking = submitting || (phase === "grading" && busy);
	const hints = card?.phase.kind === "retry" ? card.phase.flip.hints : [];

	useDictationTarget((text: string) => {
		const next = joinDictation(draftRef.current, text);
		draftRef.current = next;
		setDraft(next);
	}, open && answering);

	const submit = async () => {
		const answer = draftRef.current.trim();
		if (!card || !answer || !answering || busy || !available || submitting) return;
		setSubmitting(true);
		setError(null);
		await finishDictation();
		const accepted = await send({
			type: "plugin-problem-submission", problemId: card.snapshot.problemId, occurrence: card.occurrence,
			submission: { answer: draftRef.current.trim(), hints: phase === "retry" ? hintsShown : 0 }, thinking: "",
		}, () => { draftRef.current = ""; setDraft(""); });
		if (!accepted) setSubmitting(false);
	};
	const go = async (which: "next" | "skip") => {
		if (moving || busy || ended) return;
		setMoving(true);
		setError(null);
		if (dictation.active) dictation.cancel();
		const refused = await move(which);
		setMoving(false);
		if (refused) setError(refused);
	};
	useEnterSubmits(() => { if (done) void go("next"); }, rootRef);
	const speak = () => { setOpen(true); dictation.toggle(); };

	if (!card) {
		return (
			<CardFrame rootRef={rootRef}>
				<p data-testid="card-deck-empty" className="text-sm text-muted-foreground">{ended ? SESSION_ENDED_TEXT : "There are no more cards here for now."}</p>
			</CardFrame>
		);
	}

	const { face } = card;
	return (
		<CardFrame rootRef={rootRef} phase={phase} problemId={card.snapshot.problemId}>
			<div className="flex flex-wrap items-center gap-2">
				{face.tags.map((tag, i) => (
					<span key={tag} data-testid="card-tag" className={cn("rounded-full border px-2 py-0.5 text-xs", i === 0 ? "border-primary/40 text-primary" : "border-border/80 text-muted-foreground")}>
						{tag}
					</span>
				))}
			</div>

			<p data-testid="card-question" className={cn(PLAIN, "text-[17px] leading-relaxed")}>{card.snapshot.input.statement}</p>

			{card.phase.kind !== "front" && card.answers.length > 0 && (
				<div data-testid="card-your-answer" className="border-l-2 border-border pl-3">
					<div className={LABEL}>Your answer</div>
					<p className={cn(PLAIN, "text-sm text-muted-foreground")}>{card.answers.at(-1)}</p>
				</div>
			)}

			{checking && (
				<div data-testid="card-checking" className={LABEL}><Shimmer duration={1}>Checking your answer…</Shimmer></div>
			)}

			{card.phase.kind === "right" && (
				<div data-testid="card-flip-right" className="flex items-start gap-2.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3">
					<CheckIcon className="mt-0.5 size-5 shrink-0 text-emerald-500" aria-label="Right" />
					<p data-testid="card-flip-line" className={PLAIN}>{card.phase.flip.line}</p>
				</div>
			)}

			{card.phase.kind === "retry" && (
				<div data-testid="card-flip-retry" className="flex flex-col gap-3 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
					<p data-testid="card-flip-line" className={PLAIN}>{card.phase.flip.line}</p>
					<ol className="flex flex-col gap-2">
						{hints.slice(0, hintsShown).map((hint, i) => (
							<li key={i} data-testid="card-hint" className="flex items-start gap-2">
								<LightbulbIcon className="mt-1 size-4 shrink-0 text-amber-500" aria-hidden />
								<div><div className={LABEL}>Hint {i + 1}</div><p className={PLAIN}>{hint}</p></div>
							</li>
						))}
					</ol>
					{hintsShown < hints.length && !ended && (
						<Button type="button" variant="outline" size="sm" data-testid="card-another-hint" className="self-start" onClick={() => setHintsShown(n => n + 1)}>
							Another hint
						</Button>
					)}
					<p className={LABEL}>One more try</p>
				</div>
			)}

			{card.phase.kind === "wrong-again" && (
				<div data-testid="card-flip-wrong-again" className="flex flex-col gap-3 rounded-lg border border-border bg-muted/30 p-3">
					<p data-testid="card-flip-line" className={PLAIN}>{card.phase.flip.line}</p>
					<div data-testid="card-model-answer">
						<div className={LABEL}>Model answer</div>
						<p className={PLAIN}>{card.snapshot.input.modelSolution}</p>
					</div>
					{card.phase.flip.misconception && (
						<div data-testid="card-misconception">
							<div className={LABEL}>The misconception</div>
							<p className={PLAIN}>{card.phase.flip.misconception}</p>
						</div>
					)}
				</div>
			)}

			{phase === "grading" && !busy && !submitting && !ended && (
				<p className="text-sm text-muted-foreground">The tutor did not grade that answer. Answer again, or skip the card.</p>
			)}

			{!available && !ended && <p role="status" className="text-sm text-muted-foreground">Cards are unavailable while the IB plugin is off.</p>}

			{answering && open && (
				<div className="rounded-[10px] border border-border/70 bg-background/60 transition-colors focus-within:border-primary/50">
					<textarea
						data-testid="card-answer"
						aria-label="Your answer"
						value={draft}
						autoFocus
						onChange={e => { draftRef.current = e.target.value; setDraft(e.target.value); }}
						onKeyDown={e => {
							if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); }
							if (e.key === "Escape" && dictation.active) { e.preventDefault(); dictation.cancel(); }
						}}
						placeholder="Type your answer and any working."
						className="lh-input field-sizing-content max-h-64 min-h-20 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[15px] outline-none placeholder:text-muted-foreground"
					/>
					<div className="flex items-center justify-between gap-2 p-1.5">
						<span aria-hidden className="pl-1.5 text-xs text-muted-foreground">↵ submits · ⇧↵ newline</span>
						<Button type="button" data-testid="card-submit" disabled={!draft.trim() || busy || submitting || !available} onClick={() => void submit()} className="h-9 rounded-[6px] px-3.5">
							Submit
						</Button>
					</div>
				</div>
			)}

			{dictation.error && open && answering && <p role="alert" className="text-xs text-destructive">{dictation.error}</p>}

			{answering && (
				<div className="flex flex-wrap items-center gap-2">
					{!open && (
						<Button type="button" variant="outline" data-testid="card-type" onClick={() => setOpen(true)}>
							<KeyboardIcon /> Type
						</Button>
					)}
					<Button type="button" variant="outline" data-testid="card-speak" disabled={dictation.blocked} onClick={speak} aria-pressed={dictation.active}>
						{dictation.active ? <><SquareIcon className="text-destructive" /> Stop</> : <><MicIcon /> Speak</>}
					</Button>
					<Button type="button" variant="ghost" data-testid="card-skip" disabled={moving || busy || submitting} onClick={() => void go("skip")}>
						<SkipForwardIcon /> Skip
					</Button>
				</div>
			)}

			{done && !ended && (
				<Button type="button" size="lg" data-testid="card-next" disabled={moving || busy} onClick={() => void go("next")} className="self-end">
					Next <ArrowRightIcon />
				</Button>
			)}

			{error && <p role="alert" className="text-sm text-destructive">{error}</p>}
			{ended && <p data-testid="session-ended" className="text-sm text-muted-foreground">{SESSION_ENDED_TEXT}</p>}

			{face.progress && (
				<div data-testid="card-progress" className="mt-2 flex items-center gap-3">
					<div className="h-1 flex-1 overflow-hidden rounded-full bg-muted-foreground/20" role="progressbar" aria-valuemin={0} aria-valuemax={face.progress.total} aria-valuenow={face.progress.done}>
						<div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${face.progress.total ? (100 * face.progress.done) / face.progress.total : 0}%` }} />
					</div>
					<span className="shrink-0 font-ui text-xs tabular-nums text-muted-foreground">{face.progress.done} / {face.progress.total} cards</span>
				</div>
			)}
		</CardFrame>
	);
}

function CardFrame({ rootRef, phase, problemId, children }: { rootRef: React.RefObject<HTMLElement | null>; phase?: string; problemId?: string; children: React.ReactNode }) {
	return (
		<div className="flex min-h-0 flex-1 justify-center overflow-y-auto px-4 py-10">
			<section
				ref={rootRef}
				data-testid="practice-card"
				data-phase={phase}
				data-card={problemId}
				className="lh-card-enter flex h-fit w-full max-w-[46rem] flex-col gap-5 rounded-2xl border bg-card p-6 shadow-sm"
			>
				{children}
			</section>
		</div>
	);
}
