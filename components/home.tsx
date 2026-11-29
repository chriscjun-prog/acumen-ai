"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { SurfaceRegion, usePageSurfaceBoundary, useSurfaceChromeStyle } from "./plugin-surfaces";
import { ArrowRightIcon, DumbbellIcon } from "lucide-react";
import { useFieldCycle } from "@/components/field-cycle";
import { MinimalHome } from "@/components/minimal-home";
import { SetupDialog } from "@/components/setup-dialog";
import { ComposerActions } from "@/components/composer-actions";
import { useModelSetup, startBlocker, openModelPicker, ZeroKeysPill } from "@/components/setup-cta";
import { SidebarToggle } from "@/components/sidebar";
import { StatsBar } from "@/components/stats-bar";
import { PasteQuestion } from "@/components/paste-question";
import { SessionStarter, StartRefused } from "@/components/start-session";
import { useServerEvent } from "@/components/server-events";
import { TOPICS, type Level, type Topic, type TurnUsage } from "@/src/core";

const START_FAILURE = "Couldn’t start the session. Try again.";
const MIXED_REVIEW = "Mixed review";
type WayIn = { readonly kind: "topic"; readonly topic: Topic; readonly level?: Level } | { readonly kind: "mixed" } | { readonly kind: "question"; readonly question: string };

const ACTION =
	"flex items-center gap-1 rounded-sm border border-border/60 px-2 py-0.5 text-[11px] uppercase tracking-wider text-muted-foreground transition-colors hover:bg-accent hover:text-foreground outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40";

export function TopicCards({ busy, onPractice, onQuestion, questionError = null, lines = {}, levels = [], graphPage }: {
	busy: boolean;
	onPractice: (topic?: Topic, level?: Level) => void;
	onQuestion: (question: string) => void;
	questionError?: string | null;
	lines?: Readonly<Record<string, string>>;
	levels?: readonly Level[];
	/** The knowledge graph page's path, while a deck's plugin draws one. */
	graphPage?: string;
}) {
	const cycleActions = useCallback(
		(): readonly HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>('[data-testid="topic-cards"] :is(a, button:enabled, textarea)')),
		[],
	);
	useFieldCycle(cycleActions);
	return (
		<div data-testid="topic-cards" className="@container pointer-events-auto max-h-[calc(100dvh-8rem)] overflow-y-auto rounded-2xl border bg-card p-1.5 shadow-lg">
			<ul className="grid grid-cols-1 gap-1.5 @xl:grid-cols-3">
				{TOPICS.map((topic) => (
					<li key={topic.id} data-testid={`topic-card-${topic.id}`} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 rounded-xl border border-border/60 bg-background px-3 py-2 @xl:grid-cols-1 @xl:py-2.5">
						<div className={levels.length ? "row-span-2 min-w-0 @xl:row-span-1" : "min-w-0"}>
							<span className="block truncate font-prose text-(length:--lh-prose-size)">{topic.label}</span>
							{lines[topic.id] && (
								<span data-testid={`topic-line-${topic.id}`} className="line-clamp-2 text-xs text-pretty text-muted-foreground">{lines[topic.id]}</span>
							)}
						</div>
						<span className="flex shrink-0 gap-1">
							<Link href={`/chat/new?topic=${topic.id}`} data-testid={`topic-learn-${topic.id}`} aria-label={`Learn ${topic.label}`} className={ACTION}>
								Learn
							</Link>
							<button type="button" disabled={busy} onClick={() => onPractice(topic)} data-testid={`topic-practice-${topic.id}`} aria-label={`Practice ${topic.label}`} className={ACTION}>
								<DumbbellIcon aria-hidden="true" className="size-3" />
								Practice
							</button>
						</span>
						{levels.length > 0 && (
							<span role="group" aria-label={`Levels in ${topic.label}`} className="flex gap-1">
								{levels.map((level) => (
									<button key={level.id} type="button" disabled={busy} onClick={() => onPractice(topic, level)} data-testid={`topic-level-${topic.id}-${level.id}`} aria-label={`Practice ${level.label} ${topic.label} cards`} className={ACTION}>
										{level.label}
									</button>
								))}
							</span>
						)}
					</li>
				))}
			</ul>
			<div data-testid="mixed-review" className="mt-1.5 flex items-center gap-3 rounded-xl border border-dashed border-border/60 px-3 py-2 @xl:py-2.5">
				<span className="min-w-0 flex-1 truncate">
					<span className="font-prose text-(length:--lh-prose-size)">{MIXED_REVIEW}</span>
					<span className="ml-2 text-xs text-muted-foreground">All Topics together, starting with your weakest</span>
				</span>
				<button type="button" disabled={busy} onClick={() => onPractice()} data-testid="mixed-review-practice" aria-label={`Practice ${MIXED_REVIEW}`} className={ACTION}>
					<DumbbellIcon aria-hidden="true" className="size-3" />
					Practice
				</button>
			</div>
			<PasteQuestion busy={busy} error={questionError} onPractice={onQuestion} actionClassName={ACTION} />
			{graphPage && (
				<div data-testid="graph-page-entry" className="mt-1.5 flex items-center gap-3 rounded-xl border border-dashed border-border/60 px-3 py-2 @xl:py-2.5">
					<span className="min-w-0 flex-1 truncate">
						<span className="font-prose text-(length:--lh-prose-size)">Knowledge graph</span>
						<span className="ml-2 text-xs text-muted-foreground">Every Subtopic, lit up as you show you know it</span>
					</span>
					<Link href={graphPage} data-testid="graph-page-link" aria-label="Open your knowledge graph" className={ACTION}>
						Open
						<ArrowRightIcon aria-hidden="true" className="size-3" />
					</Link>
				</div>
			)}
		</div>
	);
}

// Browser Back and Forward reuse Home's earlier server render, whose Topic lines can predate the last answer.
const shownHomes = new Set<string>();
function useFreshTopicLines(router: ReturnType<typeof useRouter>) {
	const [restored] = useState(() => shownHomes.has(router.bfcacheId));
	const refreshed = useRef(false);
	useEffect(() => {
		shownHomes.add(router.bfcacheId);
		if (restored && !refreshed.current) {
			refreshed.current = true;
			router.refresh();
		}
	}, [router, restored]);
	useServerEvent("turn-settled", () => router.refresh());
	useServerEvent("plugins-changed", () => router.refresh());
}

export function Home({
	initialConfigured,
	topicLines,
	levels,
	graphPage,
}: {
	initialConfigured: boolean;
	topicLines?: Readonly<Record<string, string>>;
	levels?: readonly Level[];
	graphPage?: string;
}) {
	const router = useRouter();
	useFreshTopicLines(router);
	const pathname = usePathname();
	const bodyRef = useRef<HTMLDivElement>(null);
	const surfaceTarget = usePageSurfaceBoundary({ active: pathname === "/", viewKey: "/", bodyRef });
	const chromeStyle = useSurfaceChromeStyle(surfaceTarget);
	const { catalog, configured, zeroKeys } = useModelSetup(initialConfigured);
	const [setupOpen, setSetupOpen] = useState(false);
	const [busy, setBusy] = useState(false);
	const startingRef = useRef(false);
	const starterRef = useRef(new SessionStarter());
	const [startError, setStartError] = useState(false);
	const [questionError, setQuestionError] = useState<string | null>(null);

	useEffect(() => {
		void fetch("/api/home/opened", { method: "POST" }).catch(() => {});
	}, []);

	const practice = async (way: WayIn) => {
		if (startingRef.current) return;
		const blocker = startBlocker({ catalog, configured, zeroKeys });
		if (blocker === "setup") return setSetupOpen(true);
		if (blocker === "model") return openModelPicker();
		startingRef.current = true;
		setBusy(true);
		setStartError(false);
		setQuestionError(null);
		try {
			const target = await starterRef.current.start(
				way.kind === "topic" ? { title: way.level ? `${way.topic.label} · ${way.level.label}` : way.topic.label, kind: "practice", deck: true, topic: way.topic.id, ...(way.level ? { level: way.level.id } : {}) }
					: way.kind === "mixed" ? { title: MIXED_REVIEW, kind: "practice", deck: true }
					: { title: way.question, kind: "practice", deck: true, question: way.question },
				fetch, JSON.stringify(catalog?.slots.strong));
			router.push(target);
		} catch (error) {
			startingRef.current = false;
			setBusy(false);
			if (error instanceof StartRefused) setQuestionError(error.message);
			else setStartError(true);
		}
	};

	return (
		<div className="relative h-dvh">
			{/* Window-drag strip (merged chrome, owner 2026-09-17): a dedicated
			    mask element, deliberately FIRST in the DOM. Electron's app-region
			    mask resolves by DOM order — a no-drag element subtracts only drag
			    regions that came EARLIER in the tree — not by z-index, so the
			    header's old inline drag region (after <main>) re-added itself over
			    the graph chrome row's carve-out and the buttons dragged the window.
			    Placed first, every carved control (chrome row, node detail card,
			    the toggle) comes later and subtracts correctly. Pure mask: it
			    never needs to receive events — the mask routes the pixels. */}
			<div className="lh-drag absolute inset-x-0 top-0 h-13" aria-hidden="true" />

			<div ref={bodyRef} className="absolute inset-0">
			<main className="absolute inset-0">
				<MinimalHome />
			</main>


			<div className="pointer-events-none absolute inset-x-0 bottom-0 pb-5">
				<div className="pointer-events-auto mx-auto w-full max-w-[46rem] px-4">
					<ComposerActions
						setup={zeroKeys ? (
							<ZeroKeysPill inline onOpen={() => setSetupOpen(true)} />
						) : (
							!configured && (
								<button
									type="button"
									data-testid="setup-cta"
									onClick={() => setSetupOpen(true)}
									className="rounded-sm border border-border bg-card px-3 py-1.5 font-ui text-xs text-foreground transition-colors hover:border-muted-foreground/50 hover:bg-accent cursor-pointer"
								>
									Set up your models
								</button>
							)
						)}
					/>
					{startError && <p role="alert" className="mb-2 text-sm text-destructive">{START_FAILURE}</p>}
					<TopicCards
						busy={busy}
						onPractice={(topic, level) => void practice(topic ? { kind: "topic", topic, level } : { kind: "mixed" })}
						onQuestion={(question) => void practice({ kind: "question", question })}
						questionError={questionError}
						lines={topicLines}
						levels={levels}
						graphPage={graphPage}
					/>
					<StatsBar turns={[] as TurnUsage[]} />
				</div>
			</div>

			<SurfaceRegion target={surfaceTarget} />
			</div>
			{/* Floating host chrome stays outside page-content coverage, after
			    the region at the same owned-surface rank. The drag mask remains
			    first so later controls retain their Electron no-drag carve-outs. */}
			<header style={chromeStyle} className="pointer-events-none absolute inset-x-0 top-0 flex items-center gap-2 px-3 py-2">
				<div className="pointer-events-auto">
					<SidebarToggle />
				</div>
			</header>

			<SetupDialog
				open={setupOpen}
				onClose={() => setSetupOpen(false)}
				onDone={() => setSetupOpen(false)}
				/>
		</div>
	);
}
