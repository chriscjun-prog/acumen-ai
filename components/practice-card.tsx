"use client";

import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { ArrowRightIcon, CheckIcon, GraduationCapIcon, KeyboardIcon, LightbulbIcon, MicIcon, SkipForwardIcon, SquareIcon } from "lucide-react";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { finishDictation, joinDictation, useDictationTarget, type Dictation } from "@/components/dictation";
import { useEnterSubmits } from "@/components/enter-submits";
import { useFieldCycle } from "@/components/field-cycle";
import { RoundSummary } from "@/components/round-summary";
import type { CardDraft } from "@/components/session-core";
import { SESSION_ENDED_TEXT, type ChatInput, type PracticeCardView, type PracticeRoundSummary } from "@/src/core";
import { cn } from "@/lib/utils";

export interface PracticeCardScreenProps {
	card: PracticeCardView | null;
	draft: CardDraft | null;
	busy: boolean;
	ended: boolean;
	available: boolean;
	dictation: Dictation;
	sendError?: string;
	send(input: ChatInput, onAccepted?: () => void): Promise<boolean>;
	move(move: "next" | "skip", problemId: string): Promise<string | null>;
	learnThis(): void;
	summary?: PracticeRoundSummary | null;
	/** Learn this on a round summary's Subtopic to revisit, by its label. */
	learnRevisit(label: string): void;
}

const LABEL = "text-xs font-medium uppercase tracking-wide text-muted-foreground";
const PLAIN = "lh-prose whitespace-pre-wrap";

const shownDrafts = new WeakMap<CardDraft, () => void>();

export function PracticeCardScreen({ card, draft, busy, ended, available, dictation, sendError, send, move, learnThis, summary, learnRevisit }: PracticeCardScreenProps) {
	const rootRef = useRef<HTMLElement>(null);
	const problemId = card?.snapshot.problemId;
	const phase = card?.phase.kind;
	const draftRef = useRef(draft); draftRef.current = draft;
	const [open, setOpen] = useState(() => !!draft?.answer);
	const [, render] = useReducer((n: number) => n + 1, 0);
	const answerText = draft?.answer ?? "";
	const hintsShown = draft?.hints ?? 1;
	const chatText = draft?.chat ?? "";
	const [submitting, setSubmitting] = useState(false);
	const [chatting, setChatting] = useState(false);
	const [refused, setRefused] = useState(false);
	const [moving, setMoving] = useState(false);
	const [error, setError] = useState<string | null>(null);

	useLayoutEffect(() => {
		if (!draft) return;
		shownDrafts.set(draft, render);
		return () => { if (shownDrafts.get(draft) === render) shownDrafts.delete(draft); };
	}, [draft]);
	const edit = (patch: Partial<CardDraft>, shared = draftRef.current) => {
		if (!shared) return;
		Object.assign(shared, patch);
		(shownDrafts.get(shared) ?? render)();
	};
	useEffect(() => { setOpen(!!draftRef.current?.answer); setError(null); setRefused(false); }, [problemId]);
	const answered = card?.answers.length ?? 0;
	useEffect(() => { setSubmitting(false); }, [answered, problemId]);
	useEffect(() => { if (!busy) setSubmitting(false); }, [busy]);

	const answering = !ended && (phase === "front" || phase === "retry" || (phase === "grading" && !busy && !submitting));
	const done = phase === "right" || phase === "wrong-again";
	const checking = submitting || (phase === "grading" && busy);
	const lastFlip = card?.flips.at(-1);
	const retry = card?.phase.kind === "retry" ? card.phase.flip : phase === "grading" && lastFlip?.state === "retry" ? lastFlip : null;
	const hints = retry?.hints ?? [];
	const flipped = !!lastFlip;
	const unanswered = card?.chat.at(-1)?.from === "learner";
	const replying = chatting || (busy && unanswered);
	const replyFailed = !busy && !chatting && unanswered && !!sendError;
	const shownError = error ?? (refused ? sendError : undefined);

	const controls = useCallback((): readonly HTMLElement[] => [
		...(rootRef.current?.querySelectorAll<HTMLElement>("textarea, button:enabled") ?? []),
		...document.querySelectorAll<HTMLElement>('button[data-testid="done-for-now"]:enabled, button[data-testid="round-summary-learn"]'),
	], []);
	useFieldCycle(controls);

	useDictationTarget((text: string) => edit({ answer: joinDictation(draftRef.current?.answer ?? "", text) }), answering);

	const submit = async () => {
		const shared = draftRef.current;
		if (!card || !shared?.answer.trim() || !answering || busy || !available || submitting) return;
		setSubmitting(true);
		setError(null);
		setRefused(false);
		await finishDictation();
		const sent = shared.answer;
		const accepted = await send({
			type: "plugin-problem-submission", problemId: card.snapshot.problemId, occurrence: card.occurrence,
			submission: { answer: sent.trim(), hints: retry ? shared.hints : 0 }, thinking: "",
		}, () => { if (shared.answer === sent) edit({ answer: "" }, shared); });
		if (!accepted) { setSubmitting(false); setRefused(true); }
	};
	const sendChat = async (input?: ChatInput) => {
		const shared = draftRef.current, sent = shared?.chat ?? "";
		if (!card || !shared || (!input && !sent.trim()) || busy || chatting || moving || ended || !available) return;
		setChatting(true);
		setError(null);
		setRefused(false);
		const accepted = await send(input ?? { type: "text", text: sent.trim() }, () => { if (!input && shared.chat === sent) edit({ chat: "" }, shared); });
		setChatting(false);
		if (!accepted) setRefused(true);
	};
	const go = async (which: "next" | "skip") => {
		if (!card || moving || busy || ended) return;
		setMoving(true);
		setError(null);
		if (dictation.active) dictation.cancel();
		const refused = await move(which, card.snapshot.problemId);
		setMoving(false);
		if (refused) setError(refused);
	};
	useEnterSubmits(() => {
		if (done) void go("next");
		else if (answering && !open) setOpen(true);
		else if (open) void submit();
	}, rootRef);
	const speak = () => { setOpen(true); dictation.toggle(); };

	if (ended && summary) {
		return (
			<div className={COLUMN}>
				<RoundSummary summary={summary} onLearn={learnRevisit}>
					<p data-testid="session-ended" className="text-sm text-muted-foreground">{SESSION_ENDED_TEXT}</p>
				</RoundSummary>
			</div>
		);
	}

	if (!card) {
		return (
			<CardFrame rootRef={rootRef}>
				<p data-testid="card-deck-empty" className="text-sm text-muted-foreground">{ended ? SESSION_ENDED_TEXT : "There are no more cards here for now."}</p>
			</CardFrame>
		);
	}

	const { face } = card;
	return (
		<CardFrame rootRef={rootRef} phase={phase} problemId={card.snapshot.problemId} before={summary && <RoundSummary summary={summary} onLearn={learnRevisit} />}>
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
				<div data-testid="card-flip-right" className="flex items-start gap-2.5 rounded-lg border border-success/40 bg-success/10 p-3">
					<CheckIcon className="mt-0.5 size-5 shrink-0 text-success" aria-label="Right" />
					<p data-testid="card-flip-line" className={PLAIN}>{card.phase.flip.line}</p>
				</div>
			)}

			{retry && (
				<div data-testid="card-flip-retry" className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/5 p-3">
					<p data-testid="card-flip-line" className={PLAIN}>{retry.line}</p>
					<ol className="flex flex-col gap-2">
						{hints.slice(0, hintsShown).map((hint, i) => (
							<li key={i} data-testid="card-hint" className="flex items-start gap-2">
								<LightbulbIcon className="mt-1 size-4 shrink-0 text-warning" aria-hidden />
								<div><div className={LABEL}>Hint {i + 1}</div><p className={PLAIN}>{hint}</p></div>
							</li>
						))}
					</ol>
					{hintsShown < hints.length && answering && (
						<Button type="button" variant="outline" size="sm" data-testid="card-another-hint" className="self-start" onClick={() => edit({ hints: hintsShown + 1 })}>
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
						<p className={PLAIN}>{card.phase.flip.answer ?? card.snapshot.input.modelSolution}</p>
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
						value={answerText}
						autoFocus
						onChange={e => edit({ answer: e.target.value })}
						onKeyDown={e => {
							if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void submit(); }
							if (e.key === "Escape" && dictation.active) { e.preventDefault(); dictation.cancel(); }
						}}
						placeholder="Type your answer and any working."
						className="lh-input field-sizing-content max-h-64 min-h-20 w-full resize-none bg-transparent px-3 pt-2.5 pb-1 text-[15px] outline-none placeholder:text-muted-foreground"
					/>
					<div className="flex items-center justify-between gap-2 p-1.5">
						<span aria-hidden className="pl-1.5 text-xs text-muted-foreground">↵ submits · ⇧↵ newline</span>
						<Button type="button" data-testid="card-submit" disabled={!answerText.trim() || busy || submitting || !available} onClick={() => void submit()} className="h-9 rounded-[6px] px-3.5">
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

			{flipped && !ended && (face.learn || done) && (
				<div className="flex flex-wrap items-center justify-between gap-3">
					{face.learn && (
						<Button type="button" size="lg" data-testid="card-learn-this" onClick={learnThis}>
							<GraduationCapIcon /> Learn this <ArrowRightIcon />
						</Button>
					)}
					{done && (
						<Button type="button" size="lg" variant="outline" data-testid="card-next" disabled={moving || busy} onClick={() => void go("next")} className="ml-auto">
							Next <ArrowRightIcon />
						</Button>
					)}
				</div>
			)}

			{flipped && (!ended || card.chat.length > 0) && (
				<section data-testid="card-chat" aria-label="Chat with the tutor about this card" className="flex flex-col gap-3 border-t border-border/70 pt-4">
					{card.chat.map(line => (
						<p key={line.id} data-testid="card-chat-line" data-from={line.from}
							className={cn(PLAIN, "text-sm", line.from === "learner" ? "max-w-[85%] self-end rounded-lg bg-muted px-3 py-2" : "max-w-[92%]")}>
							{line.text}
						</p>
					))}
					{replying && <div className={LABEL}><Shimmer duration={1}>The tutor is replying…</Shimmer></div>}
				{replyFailed && !ended && (
					<div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
						<span>The tutor did not reply. {sendError}</span>
						<Button type="button" variant="outline" size="sm" data-testid="card-chat-retry" disabled={!available} onClick={() => void sendChat({ type: "retry" })}>Try again</Button>
					</div>
				)}
					{!ended && (
						<div className="flex items-end gap-1 rounded-[10px] border border-border/70 bg-background/60 transition-colors focus-within:border-primary/50">
							<textarea
								data-testid="card-chat-input"
								aria-label="Ask the tutor about this card"
								value={chatText}
								rows={1}
								onChange={e => edit({ chat: e.target.value })}
								onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void sendChat(); } }}
								placeholder="Ask the tutor about this card"
								className="lh-input field-sizing-content max-h-40 min-h-10 flex-1 resize-none bg-transparent px-3 py-2.5 text-sm outline-none placeholder:text-muted-foreground"
							/>
							<Button type="button" variant="ghost" size="sm" data-testid="card-chat-send" disabled={!chatText.trim() || busy || chatting || moving || !available} onClick={() => void sendChat()} className="m-1">
								Send
							</Button>
						</div>
					)}
				</section>
			)}

			{shownError && <p role="alert" className="text-sm text-destructive">{shownError}</p>}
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

const COLUMN = "flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto px-4 py-10";

function CardFrame({ rootRef, phase, problemId, before, children }: { rootRef: React.RefObject<HTMLElement | null>; phase?: string; problemId?: string; before?: React.ReactNode; children: React.ReactNode }) {
	return (
		<div className={COLUMN}>
			{before}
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
